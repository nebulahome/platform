-- 0021_hub_reads_entities.sql
--
-- The hub binds a device it already knows from its row and from the ids of its entities, read by
-- key and index, every time an instance starts. Its role was never granted that read, so where
-- each service has a role of its own a device failed at its first restart. The grant is
-- column-level: `core` stays the one that writes entities, and the hub reads only what it binds by.
--
-- Rollback: REVOKE SELECT (device_id, entity_id, key, index) ON registry.entities FROM nebula_hub;
--           DELETE FROM system.schema_migrations WHERE name = '0021_hub_reads_entities.sql';

GRANT SELECT (device_id, entity_id, key, index) ON registry.entities TO nebula_hub;
