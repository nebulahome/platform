-- 0023_house_radius_is_its_area.sql
--
-- The house radius becomes the area the house itself covers - 10 m to 200 m round it - and no longer
-- the map kept on the hub, which stays a fixed kilometre. A radius set under the old meaning that is
-- out of the new range goes back to the default (null).
--
-- Rollback: ALTER TABLE registry.areas DROP CONSTRAINT areas_radius_range;
--           UPDATE registry.areas SET radius = NULL WHERE radius < 100;
--           ALTER TABLE registry.areas ADD CONSTRAINT areas_radius_range
--             CHECK (radius IS NULL OR radius BETWEEN 100 AND 2000);
--           DELETE FROM system.schema_migrations WHERE name = '0023_house_radius_is_its_area.sql';

ALTER TABLE registry.areas DROP CONSTRAINT areas_radius_range;

UPDATE registry.areas SET radius = NULL WHERE radius NOT BETWEEN 10 AND 200;

ALTER TABLE registry.areas
  ADD CONSTRAINT areas_radius_range CHECK (radius IS NULL OR radius BETWEEN 10 AND 200);
