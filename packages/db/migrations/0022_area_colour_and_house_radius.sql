-- 0022_area_colour_and_house_radius.sql
--
-- A room may be given a colour from the tag palette (null: the colour of its icon), and the house the
-- radius of the map kept on the hub for it (null: the default kilometre).
--
-- Rollback: ALTER TABLE registry.areas DROP CONSTRAINT areas_radius_range,
--             DROP CONSTRAINT areas_radius_on_house, DROP CONSTRAINT areas_color_on_room,
--             DROP CONSTRAINT areas_color_palette, DROP COLUMN radius, DROP COLUMN color;
--           DELETE FROM system.schema_migrations WHERE name = '0022_area_colour_and_house_radius.sql';

ALTER TABLE registry.areas
  ADD COLUMN color text,
  ADD COLUMN radius smallint;

ALTER TABLE registry.areas
  ADD CONSTRAINT areas_color_palette CHECK (color IS NULL OR color IN ('red', 'orange', 'amber',
    'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'pink')),
  ADD CONSTRAINT areas_color_on_room CHECK (kind = 'room' OR color IS NULL),
  ADD CONSTRAINT areas_radius_on_house CHECK (kind = 'house' OR radius IS NULL),
  ADD CONSTRAINT areas_radius_range CHECK (radius IS NULL OR radius BETWEEN 100 AND 2000);
