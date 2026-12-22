-- 0029_entity_display.sql
--
-- How the owner reads a numeric sensor: the unit and the decimals its value is written with. Null
-- is the class's own way (`sensor-classes.json`). Only the interface reads them: what is stored,
-- compared and sent stays in the entity's unit. No registration or sync writes these.
--
-- Also the house's system of units, beside `units.temperature`.
--
-- Rollback: UPDATE registry.entities SET display_precision = display_decimals
--            WHERE source = 'derived' AND display_decimals IS NOT NULL;
--           UPDATE registry.entities SET config = config - 'display';
--           ALTER TABLE registry.entities DROP COLUMN display_unit, DROP COLUMN display_decimals;
--           DELETE FROM system.settings WHERE key = 'units.system';
--           DELETE FROM system.schema_migrations
--            WHERE id = (SELECT max(id) FROM system.schema_migrations);

ALTER TABLE registry.entities
  ADD COLUMN display_unit     text,
  ADD COLUMN display_decimals smallint,
  ADD CONSTRAINT entities_display_decimals_range
    CHECK (display_decimals IS NULL OR display_decimals BETWEEN 0 AND 6);

-- An alias's precision is its owner's choice, not an integration's word.
UPDATE registry.entities
   SET display_decimals = display_precision,
       display_precision = NULL
 WHERE source = 'derived'
   AND display_precision IS NOT NULL;

-- A device already in the house is not registered again when its bundle is updated, so what the
-- bundles now force (`config.display`) would never reach it. The one quantity they force is a
-- voltage read to the hundredth or finer - a battery cell - which the class's one decimal flattens.
UPDATE registry.entities
   SET config = config || jsonb_build_object(
         'display', jsonb_build_object('unit', 'V', 'decimals', display_precision))
 WHERE source = 'adapter'
   AND device_class = 'voltage'
   AND unit_of_measurement = 'V'
   AND display_precision >= 2;

INSERT INTO system.settings (key, value, schema_ref) VALUES
  ('units.system', '"metric"'::jsonb, 'settings:units.system');

-- A house that chose Imperial at the first run had only its °F kept.
UPDATE system.settings
   SET value = '"imperial"'::jsonb
 WHERE key = 'units.system'
   AND EXISTS (SELECT 1 FROM system.settings
                WHERE key = 'units.temperature' AND value = '"fahrenheit"'::jsonb);
