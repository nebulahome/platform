-- 0033_alias_values.sql
--
-- What the Stored parts of an alias hold leaves its setup: `parts` is what a person edits and saves,
-- `stored_values` what every command changes. Saving a setup can no longer put an old value back.
--
-- And the formulas of its actions read `value` in place of `command.<field>`.
--
-- Rollback: none. Forward-only; restore a backup taken before the upgrade.

ALTER TABLE registry.aliases
  ADD COLUMN stored_values jsonb NOT NULL DEFAULT '{}'::jsonb;  -- aliasStoredValuesSchema

UPDATE registry.aliases
   SET stored_values = (
         SELECT coalesce(jsonb_object_agg(part.key, part.value -> 'value'), '{}'::jsonb)
           FROM jsonb_each(parts) AS part
          WHERE part.value ->> 'from' = 'stored' AND part.value ? 'value'),
       parts = (
         SELECT coalesce(jsonb_object_agg(part.key,
                  CASE WHEN part.value ->> 'from' = 'stored'
                    THEN part.value - 'value' ELSE part.value END), '{}'::jsonb)
           FROM jsonb_each(parts) AS part);

UPDATE registry.aliases
   SET parts = regexp_replace(
         regexp_replace(parts::text, '\mcommand\.(hue|saturation)\M', 'value.\1', 'g'),
         '\mcommand\.[A-Za-z]+\M', 'value', 'g')::jsonb
 WHERE parts::text ~ '\mcommand\.[A-Za-z]';
