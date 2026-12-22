-- 0030_logs.sql
--
-- What `logger` writes: every service's lines, with who wrote them (a service, an integration, a
-- package, the browser), the device they are about, and what makes two problems the same one.
--
-- `history.logs` is made again rather than altered. Nothing ever wrote to it, and TimescaleDB
-- refuses `ADD COLUMN` with a computed default on a table that has compression. The check below
-- stops the migration if a house has rows all the same.
--
-- Durations that are chosen in Settings and were never applied: `system.apply_retention` moves the
-- policy of one key to what is stored. It is called here for the logs and the audit trail only. A
-- shorter duration deletes history, so the others wait until somebody saves them.
--
-- Rollback: none. Forward-only; restore a backup taken before the upgrade.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM history.logs LIMIT 1) THEN
    RAISE EXCEPTION 'history.logs has rows: 0030 would delete them';
  END IF;
END
$$;

DROP TABLE history.logs;

CREATE TABLE history.logs (
  time        timestamptz NOT NULL,
  -- Made from the file and the offset the line was read at, so reading it twice stores it once.
  id          uuid        NOT NULL,
  level       smallint    NOT NULL,
  source_kind text        NOT NULL,
  -- The service's name, the vendor's id or the package's id.
  source_id   text        NOT NULL,
  -- The device's slug, which is what the hub calls an instance.
  instance_id text,
  message     text        NOT NULL,
  trace_id    text,
  -- The same for two lines that are the same problem; only from level 40.
  fingerprint text,
  context     jsonb       NOT NULL DEFAULT '{}'::jsonb,

  CONSTRAINT logs_level_range CHECK (level BETWEEN 10 AND 60),
  CONSTRAINT logs_source_kind CHECK (source_kind IN ('service', 'integration', 'package', 'browser'))
);

SELECT create_hypertable('history.logs', by_range('time', INTERVAL '1 day'),
  create_default_indexes => false);

-- One index for the order of the page and for writing a line only once.
CREATE UNIQUE INDEX logs_time_id_idx ON history.logs (time DESC, id DESC);
CREATE INDEX logs_source_time_idx ON history.logs (source_kind, source_id, time DESC);
CREATE INDEX logs_instance_time_idx ON history.logs (instance_id, time DESC)
  WHERE instance_id IS NOT NULL;
CREATE INDEX logs_level_time_idx ON history.logs (level, time DESC) WHERE level >= 40;
CREATE INDEX logs_fingerprint_time_idx ON history.logs (fingerprint, time DESC)
  WHERE fingerprint IS NOT NULL;
CREATE INDEX logs_trace_id_idx ON history.logs (trace_id, time DESC) WHERE trace_id IS NOT NULL;
CREATE INDEX logs_message_trgm_idx ON history.logs USING gin (message gin_trgm_ops);

ALTER TABLE history.logs SET (
  timescaledb.compress,
  timescaledb.compress_segmentby = 'source_kind, source_id',
  timescaledb.compress_orderby = 'time DESC, id'
);

SELECT add_compression_policy('history.logs', INTERVAL '2 days');

GRANT INSERT, SELECT ON history.logs TO nebula_logger;
GRANT SELECT ON history.logs TO nebula_api;

-- A scheduled backup is recorded in the audit trail by the service that ran it.
GRANT INSERT ON system.audit_log TO nebula_backup;

INSERT INTO system.settings (key, value, schema_ref) VALUES
  ('logs.docker.level', '"problems"'::jsonb, 'settings:logs.docker.level'),
  ('logs.docker.hidden', '["lock", "camera", "position", "calendar"]'::jsonb, 'settings:logs.docker.hidden');

-- A lock commanded by hand left the whole command in the audit trail, the code it was opened with
-- included. From here on an entry keeps the command's name, as a scene's always did, and the codes
-- already written are taken out: this is the only thing ever changed in what the trail says.
UPDATE system.audit_log
  SET details = jsonb_set(details, '{command}', details #> '{command,command}')
  WHERE action = 'entity.command'
    AND jsonb_typeof(details -> 'command') = 'object'
    AND details #> '{command,command}' IS NOT NULL;

-- Nothing read this value before, and 20 meant "with every step".
UPDATE system.settings SET value = '30'::jsonb
  WHERE key = 'history.logs.min_level' AND value = '20'::jsonb;

-- Moves one retention policy to the duration stored for it; null keeps everything.
--
-- Policies belong to who owns the tables, so it runs as its owner. It takes the key of a setting,
-- never a table or a number, and reads the duration itself.
CREATE FUNCTION system.apply_retention(setting_key text) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  target regclass;
  days   integer;
BEGIN
  target := CASE setting_key
    WHEN 'history.telemetry.raw_retention_days'     THEN 'history.telemetry'::regclass
    WHEN 'history.telemetry.tier_1m_retention_days' THEN 'history.telemetry_1m'::regclass
    WHEN 'history.telemetry.tier_1h_retention_days' THEN 'history.telemetry_1h'::regclass
    WHEN 'history.telemetry.tier_1d_retention_days' THEN 'history.telemetry_1d'::regclass
    WHEN 'history.state_history.retention_days'     THEN 'history.state_history'::regclass
    WHEN 'history.automation_runs.retention_days'   THEN 'history.automation_runs'::regclass
    WHEN 'history.logs.retention_days'              THEN 'history.logs'::regclass
    WHEN 'system.audit_log.retention_days'          THEN 'system.audit_log'::regclass
  END;

  IF target IS NULL THEN
    RAISE EXCEPTION 'No retention for the setting %', setting_key;
  END IF;

  SELECT (value #>> '{}')::integer INTO days FROM system.settings WHERE key = setting_key;

  PERFORM remove_retention_policy(target, if_exists => true);

  IF days IS NOT NULL THEN
    PERFORM add_retention_policy(target, make_interval(days => days));
  END IF;
END
$$;

REVOKE EXECUTE ON FUNCTION system.apply_retention(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION system.apply_retention(text) TO nebula_api;

SELECT system.apply_retention('history.logs.retention_days');
SELECT system.apply_retention('system.audit_log.retention_days');
