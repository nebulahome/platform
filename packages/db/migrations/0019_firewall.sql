-- 0019_firewall.sql
--
-- The firewall (HANDOFF_FIREWALL.md §8, PLAN_FIREWALL.md F1.3): its rules and the ladder of the automatic blocks,
-- what it saw (connections a minute per address, requests to the API, its own events), the trusted sessions and
-- tokens with the last address they came from, the country and network of a webhook call, and a read-only role
-- for `netwatch`, the root service that applies the rules in the kernel.
--
-- Only `api` writes the rules and the firewall's settings; `netwatch` reads them through its own role and a view
-- that shows the firewall's settings alone. `core` writes what was seen. Nothing here is granted to `hub`, whose
-- process runs the integrations.
--
-- Rollback:
--   DROP VIEW system.firewall_settings;
--   DROP MATERIALIZED VIEW history.firewall_traffic_1d; DROP MATERIALIZED VIEW history.firewall_traffic_ip_1d;
--   DROP TABLE history.firewall_traffic, history.firewall_requests, history.firewall_events;
--   DROP TABLE system.firewall_rules, system.firewall_auto_state;
--   ALTER TABLE auth.sessions DROP COLUMN last_ip, DROP COLUMN last_ip_at, DROP COLUMN trusted;
--   ALTER TABLE auth.access_tokens DROP COLUMN last_ip, DROP COLUMN trusted;
--   ALTER TABLE history.webhook_calls DROP COLUMN country, DROP COLUMN asn;
--   DELETE FROM auth.permissions WHERE key LIKE 'firewall:%'; DELETE FROM system.settings WHERE key LIKE 'firewall.%';
--   DROP ROLE nebula_netwatch;

-- ---- rules ---------------------------------------------------------------------------------------------------

-- An address, a range or a network the owner blocks or always lets in, or a block made automatically.
CREATE TABLE system.firewall_rules (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text        NOT NULL,                  -- block, allow, or auto (an automatic block)
  target     cidr,                                  -- an address or a range; null for a network by AS number
  asn        integer,                               -- a network, by its AS number; null for an address or range
  scope      text        NOT NULL DEFAULT 'nebula', -- nebula: every port of Nebula; web: the web interface only
  until      timestamptz,                           -- when it ends by itself; null: always
  note       text        NOT NULL DEFAULT '',
  created_by uuid        REFERENCES auth.users (id) ON DELETE SET NULL, -- null: made automatically
  auto_level smallint,                              -- for an automatic block, its step on the ladder (0 = 15 min)
  hits       bigint      NOT NULL DEFAULT 0,        -- connections it stopped, or let in for an allow rule
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT firewall_rules_kind CHECK (kind IN ('block', 'allow', 'auto')),
  CONSTRAINT firewall_rules_scope CHECK (scope IN ('nebula', 'web')),
  CONSTRAINT firewall_rules_one_target CHECK ((target IS NULL) <> (asn IS NULL)),
  CONSTRAINT firewall_rules_auto_level CHECK ((kind = 'auto') = (auto_level IS NOT NULL)),
  CONSTRAINT firewall_rules_note CHECK (length(note) <= 200)
);

CREATE INDEX firewall_rules_until_idx ON system.firewall_rules (until) WHERE until IS NOT NULL;

CREATE TRIGGER firewall_rules_touch_updated_at
  BEFORE UPDATE ON system.firewall_rules
  FOR EACH ROW EXECUTE FUNCTION system.touch_updated_at();

-- Where an address stands on the ladder of automatic blocks: 15 minutes, 1 hour, 1 day, 1 week. After 30 days
-- without a block it starts again from the bottom. An IPv6 address is kept as its /64.
CREATE TABLE system.firewall_auto_state (
  address inet        PRIMARY KEY,
  level   smallint    NOT NULL,
  last_at timestamptz NOT NULL,

  CONSTRAINT firewall_auto_state_level CHECK (level BETWEEN 0 AND 3)
);

-- The firewall's settings alone, for `netwatch`: the view runs with its owner's rights, so the role needs no grant
-- on system.settings and never sees the rest of it.
CREATE VIEW system.firewall_settings AS
  SELECT key, value FROM system.settings WHERE key LIKE 'firewall.%';

-- ---- what the firewall saw -----------------------------------------------------------------------------------

-- Connections, a minute per remote address, service and outcome. `remote` is null for the bucket of addresses past
-- the per-minute cap and for the count of the computer's other programs, which is never kept address by address.
CREATE TABLE history.firewall_traffic (
  time        timestamptz NOT NULL,      -- the minute
  remote      inet,
  direction   text        NOT NULL,      -- in: to the server; out: opened by Nebula
  service     text        NOT NULL,      -- web, mqtt, a container's name, other (not Nebula)
  port        integer,
  outcome     text        NOT NULL,      -- let_in, stopped, out, lan (your network), other (not Nebula)
  connections integer     NOT NULL,
  bytes_in    bigint      NOT NULL DEFAULT 0,
  bytes_out   bigint      NOT NULL DEFAULT 0,
  country     text,                      -- ISO 3166-1 alpha-2; null for your network or when unknown
  asn         integer,

  CONSTRAINT firewall_traffic_direction CHECK (direction IN ('in', 'out')),
  CONSTRAINT firewall_traffic_outcome CHECK (outcome IN ('let_in', 'stopped', 'out', 'lan', 'other')),
  CONSTRAINT firewall_traffic_country CHECK (country ~ '^[A-Z]{2}$')
);

SELECT create_hypertable('history.firewall_traffic', by_range('time', INTERVAL '1 day'));

CREATE INDEX firewall_traffic_remote_time_idx ON history.firewall_traffic (remote, time DESC);

SELECT add_retention_policy('history.firewall_traffic', INTERVAL '30 days');

-- A day per address, for the list of addresses up to 30 days back.
CREATE MATERIALIZED VIEW history.firewall_traffic_ip_1d
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT time_bucket(INTERVAL '1 day', time) AS day,
       remote, country, asn, service, outcome,
       sum(connections)::bigint AS connections,
       sum(bytes_in)::bigint AS bytes_in,
       sum(bytes_out)::bigint AS bytes_out,
       min(time) AS first_seen,
       max(time) AS last_seen
  FROM history.firewall_traffic
 WHERE remote IS NOT NULL
 GROUP BY day, remote, country, asn, service, outcome
WITH NO DATA;

SELECT add_continuous_aggregate_policy('history.firewall_traffic_ip_1d',
  start_offset => INTERVAL '3 days', end_offset => INTERVAL '1 hour', schedule_interval => INTERVAL '1 hour');
SELECT add_retention_policy('history.firewall_traffic_ip_1d', INTERVAL '30 days');

-- A day per country, service and outcome without addresses: the totals kept a year.
CREATE MATERIALIZED VIEW history.firewall_traffic_1d
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT time_bucket(INTERVAL '1 day', time) AS day,
       country, direction, service, outcome,
       sum(connections)::bigint AS connections,
       sum(bytes_in)::bigint AS bytes_in,
       sum(bytes_out)::bigint AS bytes_out
  FROM history.firewall_traffic
 GROUP BY day, country, direction, service, outcome
WITH NO DATA;

SELECT add_continuous_aggregate_policy('history.firewall_traffic_1d',
  start_offset => INTERVAL '3 days', end_offset => INTERVAL '1 hour', schedule_interval => INTERVAL '1 hour');
SELECT add_retention_policy('history.firewall_traffic_1d', INTERVAL '365 days');

-- Calls to the API, a row per run of repeats: the same address, method, path and status in a row. The path has its
-- secrets hidden and no query. The username tried at a sign-in is kept; a password never.
CREATE TABLE history.firewall_requests (
  time        timestamptz NOT NULL,      -- the first of the run
  last_at     timestamptz NOT NULL,      -- the last of the run; equal to time for a single request
  remote      inet        NOT NULL,
  method      text        NOT NULL,
  path        text        NOT NULL,
  status      smallint    NOT NULL,
  repeats     integer     NOT NULL DEFAULT 1,
  bytes       integer     NOT NULL DEFAULT 0,
  duration_ms integer     NOT NULL DEFAULT 0,
  user_agent  text,
  username    text,

  CONSTRAINT firewall_requests_path CHECK (length(path) <= 300),
  CONSTRAINT firewall_requests_repeats CHECK (repeats >= 1)
);

SELECT create_hypertable('history.firewall_requests', by_range('time', INTERVAL '1 day'));

CREATE INDEX firewall_requests_remote_time_idx ON history.firewall_requests (remote, time DESC);

SELECT add_retention_policy('history.firewall_requests', INTERVAL '7 days');

-- What the firewall itself did or noticed, shown among an address's requests and as toasts.
CREATE TABLE history.firewall_events (
  time    timestamptz NOT NULL,
  remote  inet,                          -- null for events about the firewall as a whole
  kind    text        NOT NULL,
  details jsonb       NOT NULL DEFAULT '{}'::jsonb,

  CONSTRAINT firewall_events_kind CHECK (kind IN (
    'slowed_down', 'stopped', 'blocked_auto', 'blocked', 'unblocked', 'allowed', 'rule_changed',
    'off', 'on', 'paused', 'geoip_updated', 'geoip_failed', 'sign_in_failed', 'mqtt_sign_in_failed'
  ))
);

SELECT create_hypertable('history.firewall_events', by_range('time', INTERVAL '1 day'));

CREATE INDEX firewall_events_remote_time_idx ON history.firewall_events (remote, time DESC);

SELECT add_retention_policy('history.firewall_events', INTERVAL '30 days');

-- ---- trusted sessions and tokens, the last address, a webhook call's place ----------------------------------

-- A trusted session or token passes the country rule and is never blocked automatically (U18). The last address
-- is the one it was last seen from, not only the one it signed in from.
ALTER TABLE auth.sessions
  ADD COLUMN last_ip    inet,
  ADD COLUMN last_ip_at timestamptz,
  ADD COLUMN trusted    boolean NOT NULL DEFAULT false;

ALTER TABLE auth.access_tokens
  ADD COLUMN last_ip inet,
  ADD COLUMN trusted boolean NOT NULL DEFAULT false;

ALTER TABLE history.webhook_calls
  ADD COLUMN country text,
  ADD COLUMN asn     integer;

-- ---- the role of netwatch ------------------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nebula_netwatch') THEN
    CREATE ROLE nebula_netwatch LOGIN;
  END IF;
END;
$$;

-- ---- grants: migrations run as `nebula`, the default privileges of 0001 do not reach these ------------------

GRANT USAGE ON SCHEMA system TO nebula_netwatch;
GRANT SELECT ON system.firewall_rules, system.firewall_settings TO nebula_netwatch;

GRANT SELECT, INSERT, UPDATE, DELETE ON system.firewall_rules, system.firewall_auto_state TO nebula_api;
GRANT SELECT, INSERT ON history.firewall_requests, history.firewall_events TO nebula_api;
GRANT SELECT ON history.firewall_traffic, history.firewall_traffic_ip_1d, history.firewall_traffic_1d TO nebula_api;

GRANT SELECT ON system.firewall_rules TO nebula_core;
GRANT SELECT, INSERT ON history.firewall_traffic TO nebula_core;

-- ---- permissions and settings: from PERMISSIONS and SETTINGS in @nebulahome/contracts -------------------------

-- The owner's grant of 0001 covered only the permissions there were then. Members and guests get neither: the
-- firewall shows where the people of the house connect from.
INSERT INTO auth.permissions (key, resource, action, description, is_scopable) VALUES
  ('firewall:read', 'firewall', 'read', 'See every connection to and from the server: addresses, countries, requests and sign-ins that failed', false),
  ('firewall:write', 'firewall', 'write', 'Block and allow addresses, choose who may connect from the internet, change firewall settings', false);

INSERT INTO auth.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM auth.roles r, auth.permissions p
WHERE r.key IN ('owner', 'admin') AND p.key IN ('firewall:read', 'firewall:write');

INSERT INTO system.settings (key, value, schema_ref) VALUES
  ('firewall.enabled', 'true'::jsonb, 'settings:firewall.enabled'),
  ('firewall.off_until', 'null'::jsonb, 'settings:firewall.off_until'),
  ('firewall.internet', '"everyone"'::jsonb, 'settings:firewall.internet'),
  ('firewall.countries', '[]'::jsonb, 'settings:firewall.countries'),
  ('firewall.auto.passwords', '{"enabled": true, "threshold": 10}'::jsonb, 'settings:firewall.auto.passwords'),
  ('firewall.auto.requests', '{"enabled": true}'::jsonb, 'settings:firewall.auto.requests'),
  ('firewall.auto.mqtt', '{"enabled": true}'::jsonb, 'settings:firewall.auto.mqtt'),
  ('firewall.proxies', '[]'::jsonb, 'settings:firewall.proxies'),
  ('firewall.geoip.auto', 'true'::jsonb, 'settings:firewall.geoip.auto'),
  ('firewall.geoip.schedule', '{"mode": "quietest", "time": "04:00", "timezone": "UTC"}'::jsonb, 'settings:firewall.geoip.schedule');
