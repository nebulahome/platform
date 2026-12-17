-- 0024_house_radius_in_tenths.sql
--
-- The house radius is kept to a tenth of a metre (the API refuses finer), so the column becomes a
-- double precision, as the house's latitude and longitude are. areas_radius_range (10..200) stays.
--
-- Rollback: UPDATE registry.areas SET radius = round(radius) WHERE radius IS NOT NULL;
--           ALTER TABLE registry.areas ALTER COLUMN radius TYPE smallint;
--           DELETE FROM system.schema_migrations WHERE name = '0024_house_radius_in_tenths.sql';

ALTER TABLE registry.areas ALTER COLUMN radius TYPE double precision;
