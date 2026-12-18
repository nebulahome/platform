-- 0025_automation_icon.sql
--
-- An automation can carry an icon (a catalogue icon id), as a scene does: shown in the list's rows
-- and the editor's identity. Null draws the default glyph.
--
-- Rollback: ALTER TABLE registry.automations DROP COLUMN icon;
--           DELETE FROM system.schema_migrations WHERE name = '0025_automation_icon.sql';

ALTER TABLE registry.automations
  ADD COLUMN icon text;
