-- 0033_alias_values.sql
--
-- What the Stored parts of an alias hold leaves its setup: `parts` is what a person edits and saves,
-- `stored_values` what every command changes. Saving a setup can no longer put an old value back.
--
-- And the actions of a part keep doing what they did, in the words they have now:
--   * a command always reaches the devices, unless an action keeps it (`isInstead`). Until now an
--     action on a command always did, where its part follows devices, so those are marked;
--   * a formula reads `value` in place of `command.<field>`. Only formulas are touched, and only
--     where the field is the part's own: the other end of a range, a lock's code, how long to record,
--     the rooms to clean, stay as they are written, which the editor and the engine then say they do
--     not know;
--   * a match compares the part's own number: one on anything else is disabled.
-- An action on `toggle` is left too, and shown as one the part does not take: a toggle is now told
-- as the on or the off it comes to.
--
-- Rollback: none. Forward-only; restore a backup taken before the upgrade.

ALTER TABLE registry.aliases
  ADD COLUMN stored_values jsonb NOT NULL DEFAULT '{}'::jsonb;  -- aliasStoredValuesSchema

-- 1. The values.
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

-- 2. The formulas of some steps, wherever they are: a string under `formula`, and nothing else.
CREATE FUNCTION registry.alias_formulas(node jsonb, part_key text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  result jsonb;
  field text;
  item jsonb;
  own text := CASE part_key
    WHEN 'target_temperature_low' THEN 'low'
    WHEN 'target_temperature_high' THEN 'high'
    WHEN 'motion' THEN '(?!(?:position|code)\M)[A-Za-z]+'
    ELSE '(?!(?:low|high|code|hue|saturation|durationSeconds|rooms)\M)[A-Za-z]+' END;
BEGIN
  IF jsonb_typeof(node) = 'array' THEN
    SELECT coalesce(jsonb_agg(registry.alias_formulas(element, part_key) ORDER BY position), '[]'::jsonb)
      INTO result
      FROM jsonb_array_elements(node) WITH ORDINALITY AS t(element, position);
    RETURN result;
  END IF;
  IF jsonb_typeof(node) <> 'object' THEN
    RETURN node;
  END IF;
  result := '{}'::jsonb;
  FOR field, item IN SELECT key, value FROM jsonb_each(node) LOOP
    result := result || jsonb_build_object(field,
      CASE WHEN field = 'formula' AND jsonb_typeof(item) = 'string'
        THEN to_jsonb(regexp_replace(
               regexp_replace(item #>> '{}', '\mcommand\.(hue|saturation)\M', 'value.\1', 'g'),
               '\mcommand\.' || own || '\M', 'value', 'g'))
        ELSE registry.alias_formulas(item, part_key) END);
  END LOOP;
  RETURN result;
END
$$;

-- 3. Whether an action on a command kept it from the devices: its part follows some, and so does no
--    other part the same command moves, which had no action of its own and sent it on.
CREATE FUNCTION registry.alias_keeps(parts jsonb, part_key text, command text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT parts -> part_key ->> 'from' IN ('entity', 'entities')
     AND NOT EXISTS (
       SELECT 1
         FROM (VALUES
           ('open', 'position', 'motion'), ('close', 'position', 'motion'),
           ('set_position', 'position', 'motion'), ('open', 'lock_state', 'is_open'),
           ('set_target_range', 'target_temperature_low', 'target_temperature_high'),
           ('pause', 'activity', 'resumable'), ('resume', 'activity', 'resumable')
         ) AS pair(name, one, other)
         CROSS JOIN LATERAL (
           SELECT parts -> CASE part_key WHEN one THEN other ELSE one END AS config
         ) AS twin
        WHERE pair.name = command
          AND part_key IN (one, other)
          AND twin.config ->> 'from' IN ('entity', 'entities')
          AND NOT EXISTS (
            SELECT 1
              FROM jsonb_array_elements(coalesce(twin.config -> 'actions', '[]'::jsonb)) AS action
             WHERE action -> 'when' ->> 'kind' = 'command'
               AND action -> 'when' ->> 'command' = pair.name))
$$;

CREATE FUNCTION registry.alias_action(parts jsonb, part_key text, action jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT action
      || CASE WHEN action ? 'then'
           THEN jsonb_build_object('then', registry.alias_formulas(action -> 'then', part_key))
           ELSE '{}'::jsonb END
      || CASE WHEN action -> 'when' ->> 'kind' = 'command'
           THEN jsonb_build_object('when',
             (action -> 'when')
             || jsonb_build_object('isInstead',
                  registry.alias_keeps(parts, part_key, action -> 'when' ->> 'command'))
             || CASE WHEN action -> 'when' ? 'match'
                  THEN jsonb_build_object('match', (action -> 'when' -> 'match') - 'field')
                  ELSE '{}'::jsonb END)
           ELSE '{}'::jsonb END
      || CASE WHEN action -> 'when' -> 'match' ->> 'field' IN
                ('hue', 'saturation', 'durationSeconds')
                OR (part_key, action -> 'when' -> 'match' ->> 'field') IN
                (('target_temperature_low', 'high'), ('target_temperature_high', 'low'),
                 ('motion', 'position'))
           THEN '{"isEnabled": false}'::jsonb
           ELSE '{}'::jsonb END
$$;

UPDATE registry.aliases
   SET parts = (
         SELECT jsonb_object_agg(part.key,
                  CASE WHEN jsonb_typeof(part.value -> 'actions') = 'array'
                    THEN jsonb_set(part.value, '{actions}', (
                      SELECT coalesce(jsonb_agg(
                               registry.alias_action(parts, part.key, action) ORDER BY position),
                               '[]'::jsonb)
                        FROM jsonb_array_elements(part.value -> 'actions')
                             WITH ORDINALITY AS t(action, position)))
                    ELSE part.value END)
           FROM jsonb_each(parts) AS part)
 WHERE parts::text LIKE '%"actions"%';

DROP FUNCTION registry.alias_action(jsonb, text, jsonb);
DROP FUNCTION registry.alias_keeps(jsonb, text, text);
DROP FUNCTION registry.alias_formulas(jsonb, text);
