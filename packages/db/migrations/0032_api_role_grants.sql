-- 0032_api_role_grants.sql
--
-- What `api` does with tables its role was never granted. It reads the audit trail with the name
-- everything has now, infrared remotes, serial ports and Modbus devices among them; it counts and
-- moves the uses of an icon, a remote's buttons among them; and joining two accounts of one person
-- moves the packages and the backups one of them started to the other. In a house each failed with
-- "permission denied", and in development none did: there every service was the superuser, until
-- `createDatabase` took the service's own role (packages/db/src/client.ts).
--
-- By column, so that `api` still cannot read what `hub` keeps for itself: a button's code, a
-- port's holder, the Wi-Fi password of Matter's networks.
--
-- 0002 and 0003 left these grants out because of the default privileges 0001 sets, which never
-- apply: they are for what `nebula_migrator` creates, and the migrations run as `nebula`. They go
-- too, so nobody counts on them again. A migration grants what it creates, by name.
--
-- Rollback: REVOKE SELECT (id, name) ON registry.infrared_remotes, registry.serial_ports,
--             registry.modbus_devices FROM nebula_api;
--           REVOKE SELECT (id, name, icon), UPDATE (icon) ON registry.infrared_buttons
--             FROM nebula_api;
--           REVOKE SELECT (id, document) ON registry.modbus_templates FROM nebula_api;
--           REVOKE UPDATE (installed_by) ON system.packages FROM nebula_api;
--           REVOKE UPDATE (requested_by) ON system.backup_runs FROM nebula_api;
--           DELETE FROM system.schema_migrations
--             WHERE id = (SELECT max(id) FROM system.schema_migrations);
--           The default privileges need no restoring: they never applied.

GRANT SELECT (id, name)
  ON registry.infrared_remotes, registry.serial_ports, registry.modbus_devices
  TO nebula_api;
GRANT SELECT (id, name, icon), UPDATE (icon) ON registry.infrared_buttons TO nebula_api;
GRANT SELECT (id, document) ON registry.modbus_templates TO nebula_api;

GRANT UPDATE (installed_by) ON system.packages TO nebula_api;
GRANT UPDATE (requested_by) ON system.backup_runs TO nebula_api;

ALTER DEFAULT PRIVILEGES FOR ROLE nebula_migrator IN SCHEMA registry
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM nebula_core, nebula_api;
ALTER DEFAULT PRIVILEGES FOR ROLE nebula_migrator IN SCHEMA history
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM nebula_core;
ALTER DEFAULT PRIVILEGES FOR ROLE nebula_migrator IN SCHEMA history
  REVOKE SELECT ON TABLES FROM nebula_api;
