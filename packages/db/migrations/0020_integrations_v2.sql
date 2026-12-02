-- 0020: integrations v2 (ROOT PLAN_INTEGRATIONS_V2.md §5.10, decisions D14 and D15).
--
-- `registry.integrations` merges into `registry.devices`: one row per device. An integration
-- device keeps a uuid id and gains `slug`, its public id (URLs, the API, entity ids), with the
-- driver, its connection, its values and its runtime state. Entities gain their identity inside the
-- device, `key` and `index`, and lose `integration_id` and the generated `object_id`.
--
-- No compatibility (user's decision, 2026-12-02): the integration devices added before this have
-- no connection and their 1.x bundles do not load with the 2.0 SDK, so they are deleted with their
-- entities and history; the owner adds them again from the wizard.
--
-- Rollback: none in place. Restore the backup taken before the update: the deleted devices,
-- entities and the instances table cannot be rebuilt from what is left.

-- 1. The devices of integrations, and everything that hangs on them.
DO $$
BEGIN
  IF to_regclass('registry.alias_sources') IS NOT NULL THEN
    DELETE FROM registry.alias_sources
      WHERE entity_id IN (SELECT id FROM registry.entities WHERE integration_id IS NOT NULL);
  END IF;
END $$;
DELETE FROM registry.entities WHERE integration_id IS NOT NULL;
DELETE FROM registry.devices WHERE integration_id IS NOT NULL;

-- 2. The broker tables that pointed at an instance point at the device's slug.
ALTER TABLE registry.serial_ports DROP COLUMN holder_integration_id;
ALTER TABLE registry.infrared_remotes DROP COLUMN blaster_integration_id;
DELETE FROM registry.bluetooth_proxies;
ALTER TABLE registry.bluetooth_proxies DROP COLUMN integration_id;

-- 3. Entities: no instance column, no generated object id; a key and an index instead.
ALTER TABLE registry.entities
  DROP CONSTRAINT entities_source_consistency,
  DROP COLUMN integration_id,
  ADD COLUMN key text,
  ADD COLUMN index smallint;

-- A package's entities keep their object id as their key (D16). Unique by entity id already, they
-- may repeat one across domains, so the unique index below holds the integrations' keys alone.
UPDATE registry.entities SET key = object_id WHERE source = 'adapter';

ALTER TABLE registry.entities
  DROP COLUMN object_id,
  ADD CONSTRAINT entities_key_format CHECK (key IS NULL OR key ~ '^[a-z0-9][a-z0-9_]{0,63}$'),
  ADD CONSTRAINT entities_index_range CHECK (index IS NULL OR index BETWEEN 1 AND 999),
  ADD CONSTRAINT entities_index_needs_key CHECK (index IS NULL OR key IS NOT NULL),
  ADD CONSTRAINT entities_source_consistency CHECK (
    (source = 'adapter' AND device_id IS NOT NULL AND key IS NOT NULL)
    OR (source = 'derived' AND package_id IS NULL)
    OR (source = 'system')
    OR (source = 'container' AND device_id IS NOT NULL AND package_id IS NULL)
  );

CREATE UNIQUE INDEX entities_device_key_idx
  ON registry.entities (device_id, key, coalesce(index, 0))
  WHERE key IS NOT NULL AND package_id IS NULL;

-- 4. Devices: the instance columns. `model` becomes the catalogue model (picked or recognised);
-- what the hardware reports is `reported_model`.
ALTER TABLE registry.devices RENAME COLUMN model TO reported_model;
ALTER TABLE registry.devices
  DROP CONSTRAINT devices_owner_exclusive,
  DROP COLUMN integration_id,
  ADD COLUMN slug             text,
  ADD COLUMN kind             text,
  ADD COLUMN kind_version     text,
  ADD COLUMN connection_id    text,
  ADD COLUMN transport        text,
  ADD COLUMN transport_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN options          jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN model            text,
  ADD COLUMN state            text NOT NULL DEFAULT 'stopped',
  ADD COLUMN last_error       text,
  ADD COLUMN last_started_at  timestamptz,
  ADD CONSTRAINT devices_slug_format CHECK (slug IS NULL OR slug ~ '^[a-z0-9][a-z0-9-]{1,63}$'),
  ADD CONSTRAINT devices_state CHECK (state IN (
    'stopped', 'starting', 'identifying', 'running', 'failed', 'disabled'
  )),
  -- An integration device (an adapter with no package) has its slug, driver, connection and
  -- transport; no other device has any of them.
  ADD CONSTRAINT devices_integration_columns CHECK (
    (source = 'adapter' AND package_id IS NULL)
      = (slug IS NOT NULL AND kind IS NOT NULL AND kind_version IS NOT NULL
         AND connection_id IS NOT NULL AND transport IS NOT NULL)
  ),
  ADD CONSTRAINT devices_owner_exclusive CHECK (
    source = 'adapter' OR package_id IS NULL
  );

-- A constraint, not a partial index: the broker tables reference the slug.
ALTER TABLE registry.devices ADD CONSTRAINT devices_slug_key UNIQUE (slug);
CREATE INDEX devices_state_idx ON registry.devices (state);

ALTER TABLE registry.serial_ports
  ADD COLUMN holder_device_slug text REFERENCES registry.devices (slug) ON DELETE SET NULL;
CREATE INDEX serial_ports_holder_device_slug_idx ON registry.serial_ports (holder_device_slug);

ALTER TABLE registry.infrared_remotes
  ADD COLUMN blaster_device_slug text REFERENCES registry.devices (slug) ON DELETE SET NULL;
CREATE INDEX infrared_remotes_blaster_device_slug_idx ON registry.infrared_remotes (blaster_device_slug);

ALTER TABLE registry.bluetooth_proxies
  ADD COLUMN device_slug text NOT NULL REFERENCES registry.devices (slug) ON DELETE CASCADE,
  ADD PRIMARY KEY (device_slug);

-- 5. An integration device with entities is never deleted directly: `core` erases the entities
-- first (it checks the aliases that read them). This replaces the RESTRICT that
-- `entities.integration_id` gave.
CREATE FUNCTION registry.devices_keep_integration_entities() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.slug IS NOT NULL AND EXISTS (
    SELECT 1 FROM registry.entities WHERE device_id = OLD.id AND source = 'adapter'
  ) THEN
    RAISE EXCEPTION 'Device % still has entities: erase them first', OLD.slug
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER devices_keep_integration_entities
  BEFORE DELETE ON registry.devices
  FOR EACH ROW EXECUTE FUNCTION registry.devices_keep_integration_entities();

-- 6. The hub's status writes do not count as a change of the device.
DROP TRIGGER devices_touch_updated_at ON registry.devices;
CREATE TRIGGER devices_touch_updated_at
  BEFORE UPDATE ON registry.devices
  FOR EACH ROW
  WHEN ((to_jsonb(OLD) - 'state' - 'last_error' - 'last_started_at' - 'updated_at')
        IS DISTINCT FROM (to_jsonb(NEW) - 'state' - 'last_error' - 'last_started_at' - 'updated_at'))
  EXECUTE FUNCTION system.touch_updated_at();

-- 7. Grants: the hub reads devices already; it now writes their runtime status.
GRANT UPDATE (state, last_error, last_started_at) ON registry.devices TO nebula_hub;

-- 8. The instances table is gone.
DROP TABLE registry.integrations;

-- 9. Dashboards: a package's card is an extension card, which a package or an integration
-- draws. Containers hold one level of cards, so two passes cover every card.
CREATE FUNCTION registry.extension_card(card jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN card ->> 'type' = 'package'
    THEN (card - 'packageId') || jsonb_build_object(
      'type', 'extension',
      'source', jsonb_build_object('kind', 'package', 'id', card -> 'packageId'))
    ELSE card END
$$;

CREATE FUNCTION registry.extension_cards(cards jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_agg(
           CASE WHEN card ->> 'type' = 'container'
             THEN jsonb_set(card, '{cards}', coalesce((
               SELECT jsonb_agg(registry.extension_card(inner_card) ORDER BY position)
                 FROM jsonb_array_elements(card -> 'cards') WITH ORDINALITY AS t(inner_card, position)
             ), '[]'::jsonb))
             ELSE registry.extension_card(card) END
           ORDER BY position), '[]'::jsonb)
    FROM jsonb_array_elements(cards) WITH ORDINALITY AS t(card, position)
$$;

UPDATE registry.dashboards
   SET layout = jsonb_set(layout, '{cards}', registry.extension_cards(layout -> 'cards'))
 WHERE layout::text LIKE '%"package"%';

DROP FUNCTION registry.extension_cards(jsonb);
DROP FUNCTION registry.extension_card(jsonb);
