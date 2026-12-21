-- 0028_backup_archives.sql
--
-- The backup catalog: every archive in every location, read from its plain header, so the Backup
-- page lists a location's backups at once and knows which other locations hold a copy. Kept
-- archives are never removed by retention, and one that is not found stays noted as missing, so it
-- is still kept when its disk or its folder comes back. Each location keeps its space as last read, and when
-- its archives were last listed from the location itself. Runs gain the kind `upload`: a backup
-- uploaded from a computer.
--
-- Written by `backup` alone; `api` reads it. Nothing here is granted to `core` or the hub.
--
-- Rollback: none. Forward-only; restore a backup taken before the upgrade.

CREATE TABLE system.backup_archives (
  location_id         uuid        NOT NULL REFERENCES system.backup_locations (id) ON DELETE CASCADE,
  name                text        NOT NULL,
  bytes               bigint      NOT NULL,
  made_at             timestamptz NOT NULL,
  sections            text[]      NOT NULL,
  key_id              text,
  platform_version    text,
  schema_version      integer,
  schema_hash         text,
  timescaledb_version text,
  is_readable         boolean     NOT NULL,
  is_kept             boolean     NOT NULL DEFAULT false,
  is_missing          boolean     NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (location_id, name),
  CONSTRAINT backup_archives_name_length CHECK (char_length(name) BETWEEN 1 AND 255),
  CONSTRAINT backup_archives_bytes CHECK (bytes >= 0)
);

-- The copies of an archive: the same name in other locations.
CREATE INDEX backup_archives_name_idx ON system.backup_archives (name);

CREATE TRIGGER backup_archives_touch_updated_at
  BEFORE UPDATE ON system.backup_archives
  FOR EACH ROW EXECUTE FUNCTION system.touch_updated_at();

ALTER TABLE system.backup_locations
  ADD COLUMN free_bytes       bigint,
  ADD COLUMN total_bytes      bigint,
  ADD COLUMN space_checked_at timestamptz,
  ADD COLUMN scanned_at       timestamptz;

ALTER TABLE system.backup_runs
  DROP CONSTRAINT backup_runs_kind,
  ADD CONSTRAINT backup_runs_kind CHECK (kind IN ('backup', 'restore', 'upload'));

GRANT SELECT, INSERT, UPDATE, DELETE ON system.backup_archives TO nebula_backup;
GRANT SELECT ON system.backup_archives TO nebula_api;
GRANT UPDATE (free_bytes, total_bytes, space_checked_at, scanned_at) ON system.backup_locations
  TO nebula_backup;
