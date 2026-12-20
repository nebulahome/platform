-- 0027_sso.sql
--
-- Single Sign-On (OIDC & LDAP) and people lifecycle: the singleton provider configuration,
-- per-group access policies, group-to-role mappings, external identity records, 20-minute
-- reachability health samples, and lifecycle columns on auth.users, auth.sessions and
-- registry.automations.
--
-- Only `api` accesses the `auth.sso_*` tables. Nothing here is granted to `core` or the
-- integration host.
--
-- Rollback:
--   DROP TABLE auth.sso_health_samples, auth.sso_identities, auth.sso_role_mappings,
--     auth.sso_access_groups, auth.sso_providers;
--   ALTER TABLE registry.automations DROP COLUMN paused_reason;
--   ALTER TABLE auth.sessions DROP CONSTRAINT sessions_revoked_reason;
--   ALTER TABLE auth.sessions ADD CONSTRAINT sessions_revoked_reason
--     CHECK (revoked_reason IS NULL
--            OR revoked_reason IN ('logout', 'expired', 'token_reuse', 'admin', 'password_change',
--                                  'restore'));
--   ALTER TABLE auth.sessions DROP COLUMN auth_method;
--   ALTER TABLE auth.users DROP COLUMN merged_into, DROP COLUMN deactivated_by;

-- ---- SSO tables ----------------------------------------------------------------------------------------------

-- Singleton configuration for the active identity provider (OIDC or LDAP). Secrets inside `config`
-- are sealed with NEBULA_SECRETS_KEY (`{ "$sealed": "v1:..." }`).
CREATE TABLE auth.sso_providers (
  id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind                    text        NOT NULL,
  realm                   text        NOT NULL,
  label                   text        NOT NULL,
  is_enabled              boolean     NOT NULL DEFAULT false,
  config                  jsonb       NOT NULL,
  public_url              text,
  default_access_policy   text        NOT NULL DEFAULT 'blocked',
  default_role_id         uuid        NOT NULL REFERENCES auth.roles (id) ON DELETE RESTRICT,
  allow_local_credentials boolean     NOT NULL DEFAULT false,
  last_sync_at            timestamptz,
  last_sync_result        jsonb,
  unreachable_since       timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sso_providers_kind CHECK (kind IN ('oidc', 'ldap')),
  CONSTRAINT sso_providers_default_access_policy
    CHECK (default_access_policy IN ('blocked', 'approve')),
  CONSTRAINT sso_providers_ldap_default_policy
    CHECK (kind <> 'ldap' OR default_access_policy = 'blocked')
);

CREATE UNIQUE INDEX sso_providers_singleton_key ON auth.sso_providers ((true));

CREATE TRIGGER sso_providers_touch_updated_at
  BEFORE UPDATE ON auth.sso_providers
  FOR EACH ROW EXECUTE FUNCTION system.touch_updated_at();

-- Per-group access policy matrix and observed membership counts from the provider.
CREATE TABLE auth.sso_access_groups (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id       uuid        NOT NULL REFERENCES auth.sso_providers (id) ON DELETE CASCADE,
  group_name        text        NOT NULL,
  policy            text        NOT NULL,
  seen_member_count integer     NOT NULL DEFAULT 0,
  last_seen_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sso_access_groups_provider_group_key UNIQUE (provider_id, group_name),
  CONSTRAINT sso_access_groups_policy CHECK (policy IN ('blocked', 'approve', 'auto')),
  CONSTRAINT sso_access_groups_seen_member_count CHECK (seen_member_count >= 0)
);

CREATE INDEX sso_access_groups_provider_idx ON auth.sso_access_groups (provider_id);

CREATE TRIGGER sso_access_groups_touch_updated_at
  BEFORE UPDATE ON auth.sso_access_groups
  FOR EACH ROW EXECUTE FUNCTION system.touch_updated_at();

-- Ordered group-to-role mappings (one role per group; lowest sort_order wins on overlap).
CREATE TABLE auth.sso_role_mappings (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid        NOT NULL REFERENCES auth.sso_providers (id) ON DELETE CASCADE,
  group_name  text        NOT NULL,
  role_id     uuid        NOT NULL REFERENCES auth.roles (id) ON DELETE RESTRICT,
  sort_order  integer     NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sso_role_mappings_provider_group_key UNIQUE (provider_id, group_name),
  CONSTRAINT sso_role_mappings_sort_order CHECK (sort_order >= 0)
);

CREATE INDEX sso_role_mappings_order_idx ON auth.sso_role_mappings (provider_id, sort_order);

-- External identities seen through the configured provider, covering linked accounts, pending
-- approvals, conflicts with existing local accounts, exclusions, revocations and relink candidates.
CREATE TABLE auth.sso_identities (
  id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id             uuid        NOT NULL REFERENCES auth.sso_providers (id) ON DELETE CASCADE,
  user_id                 uuid        REFERENCES auth.users (id) ON DELETE SET NULL,
  external_id             text        NOT NULL,
  external_username       text,
  email                   citext,
  email_verified          boolean     NOT NULL DEFAULT false,
  display_name            text,
  groups                  text[]      NOT NULL DEFAULT '{}',
  status                  text        NOT NULL,
  conflict_user_id        uuid        REFERENCES auth.users (id) ON DELETE SET NULL,
  profile_from_directory  boolean     NOT NULL DEFAULT true,
  directory_password_hash text,
  provider_refresh_token  jsonb,
  last_verified_at        timestamptz,
  last_seen_at            timestamptz,
  excluded_reason         text,
  excluded_by             uuid        REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sso_identities_provider_external_key UNIQUE (provider_id, external_id),
  CONSTRAINT sso_identities_status CHECK (status IN (
    'linked', 'pending', 'conflict', 'excluded', 'disabled', 'reverify', 'relink'
  )),
  CONSTRAINT sso_identities_excluded_reason
    CHECK (excluded_reason IS NULL OR excluded_reason IN ('rejected', 'deleted'))
);

CREATE UNIQUE INDEX sso_identities_user_key
  ON auth.sso_identities (provider_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX sso_identities_status_idx
  ON auth.sso_identities (provider_id, status, created_at DESC, id DESC);
CREATE INDEX sso_identities_conflict_idx
  ON auth.sso_identities (conflict_user_id) WHERE conflict_user_id IS NOT NULL;

CREATE TRIGGER sso_identities_touch_updated_at
  BEFORE UPDATE ON auth.sso_identities
  FOR EACH ROW EXECUTE FUNCTION system.touch_updated_at();

-- 20-minute aligned UTC reachability buckets backing the 24-hour uptime strip and overview rollup.
CREATE TABLE auth.sso_health_samples (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid        NOT NULL REFERENCES auth.sso_providers (id) ON DELETE CASCADE,
  bucket_at   timestamptz NOT NULL,
  status      text        NOT NULL,
  ok_count    integer     NOT NULL DEFAULT 0,
  fail_count  integer     NOT NULL DEFAULT 0,
  latency_ms  integer,
  last_error  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sso_health_samples_provider_bucket_key UNIQUE (provider_id, bucket_at),
  CONSTRAINT sso_health_samples_status CHECK (status IN ('up', 'degraded', 'down')),
  CONSTRAINT sso_health_samples_ok_count CHECK (ok_count >= 0),
  CONSTRAINT sso_health_samples_fail_count CHECK (fail_count >= 0),
  CONSTRAINT sso_health_samples_latency_ms CHECK (latency_ms IS NULL OR latency_ms >= 0)
);

CREATE INDEX sso_health_samples_bucket_idx
  ON auth.sso_health_samples (provider_id, bucket_at DESC);

CREATE TRIGGER sso_health_samples_touch_updated_at
  BEFORE UPDATE ON auth.sso_health_samples
  FOR EACH ROW EXECUTE FUNCTION system.touch_updated_at();

-- ---- Lifecycle columns on existing tables --------------------------------------------------------------------

ALTER TABLE auth.users
  ADD COLUMN deactivated_by text CHECK (deactivated_by IS NULL OR deactivated_by IN ('admin', 'directory', 'sso_off')),
  ADD COLUMN merged_into uuid REFERENCES auth.users (id) ON DELETE SET NULL;

ALTER TABLE auth.sessions
  ADD COLUMN auth_method text NOT NULL DEFAULT 'password' CHECK (auth_method IN ('password', 'ldap', 'oidc'));

ALTER TABLE auth.sessions DROP CONSTRAINT sessions_revoked_reason;

ALTER TABLE auth.sessions ADD CONSTRAINT sessions_revoked_reason
  CHECK (revoked_reason IS NULL
         OR revoked_reason IN (
           'logout', 'expired', 'token_reuse', 'admin', 'password_change', 'restore',
           'sso_disabled', 'sso_unreachable', 'sso_off', 'sso_relink', 'merged'
         ));

ALTER TABLE registry.automations
  ADD COLUMN paused_reason text CHECK (paused_reason IS NULL OR paused_reason IN ('creator_deactivated'));

-- ---- grants: migrations run as `nebula`, the default privileges of 0001 do not reach these ------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON auth.sso_providers, auth.sso_access_groups, auth.sso_role_mappings, auth.sso_identities, auth.sso_health_samples TO nebula_api;
