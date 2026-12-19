-- 0026_targets.sql
--
-- Targets: automation blocks, alias steps, run traces and dashboard cards name a target (one entity,
-- several, an area or a tag) instead of one entity id; scenes say what a partial failure does with
-- on_failure. The definition version column, never read, goes.
--
-- Rollback: none. Forward-only; restore a backup taken before the upgrade.

-- 1. A block that names one entity names a target of one entity. Walks any JSON: entity triggers and
--    conditions, command blocks and event triggers are recognised by their type and fields.
CREATE FUNCTION registry.targets_block(node jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  result jsonb;
  field text;
  item jsonb;
BEGIN
  IF jsonb_typeof(node) = 'array' THEN
    SELECT coalesce(jsonb_agg(registry.targets_block(element) ORDER BY position), '[]'::jsonb)
      INTO result
      FROM jsonb_array_elements(node) WITH ORDINALITY AS t(element, position);
    RETURN result;
  END IF;
  IF jsonb_typeof(node) <> 'object' THEN
    RETURN node;
  END IF;
  result := '{}'::jsonb;
  FOR field, item IN SELECT key, value FROM jsonb_each(node) LOOP
    result := result || jsonb_build_object(field, registry.targets_block(item));
  END LOOP;
  IF result ->> 'type' IN ('entity', 'command') AND jsonb_typeof(result -> 'entityId') = 'string' THEN
    result := (result - 'entityId') || jsonb_build_object(
      'target', jsonb_build_object('kind', 'entity', 'entityId', result -> 'entityId'));
    IF result ->> 'type' = 'entity' AND result ? 'match' THEN
      result := result || '{"members": "all"}'::jsonb;
    END IF;
    IF result ->> 'type' = 'command' THEN
      result := result || '{"onFailure": "partial"}'::jsonb;
    END IF;
  ELSIF result ->> 'type' = 'event' AND result ? 'entityId' THEN
    IF jsonb_typeof(result -> 'entityId') = 'string' THEN
      result := (result - 'entityId') || jsonb_build_object(
        'target', jsonb_build_object('kind', 'entity', 'entityId', result -> 'entityId'));
    ELSE
      result := result - 'entityId';
    END IF;
  END IF;
  RETURN result;
END
$$;

UPDATE registry.automations
   SET definition = registry.targets_block(definition)
 WHERE definition::text LIKE '%"entityId"%';

ALTER TABLE registry.automations DROP COLUMN definition_version;

-- 2. Alias steps live in parts -> <key> -> actions[] -> then[].
CREATE FUNCTION registry.targets_parts(parts jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_object_agg(part.key,
           CASE WHEN jsonb_typeof(part.value -> 'actions') = 'array'
             THEN jsonb_set(part.value, '{actions}', (
               SELECT coalesce(jsonb_agg(
                        CASE WHEN action ? 'then'
                          THEN jsonb_set(action, '{then}', registry.targets_block(action -> 'then'))
                          ELSE action END
                        ORDER BY position), '[]'::jsonb)
                 FROM jsonb_array_elements(part.value -> 'actions') WITH ORDINALITY AS t(action, position)))
             ELSE part.value END), '{}'::jsonb)
    FROM jsonb_each(parts) AS part
$$;

UPDATE registry.aliases
   SET parts = registry.targets_parts(parts)
 WHERE parts::text LIKE '%"entityId"%';

-- 3. A trace step about one entity lists it in entities.
CREATE FUNCTION registry.targets_trace(trace jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_agg(
           CASE WHEN jsonb_typeof(step -> 'entityId') = 'string'
             THEN (step - 'entityId') || jsonb_build_object('entities',
                    jsonb_build_array(jsonb_build_object('entityId', step -> 'entityId')))
             ELSE step - 'entityId' END
           ORDER BY position), '[]'::jsonb)
    FROM jsonb_array_elements(trace) WITH ORDINALITY AS t(step, position)
$$;

UPDATE history.automation_runs
   SET trace = registry.targets_trace(trace)
 WHERE trace::text LIKE '%"entityId"%';

UPDATE history.alias_action_runs
   SET trace = registry.targets_trace(trace)
 WHERE trace::text LIKE '%"entityId"%';

-- 4. Dashboards: the together, activity and list cards name a target. Containers hold one level of
--    cards, so two passes cover every card (as in 0020). Deduplicate entity id arrays (preserving
--    first-occurrence order) so legacy cards with duplicates satisfy targetSchema.
CREATE FUNCTION registry.targets_dedupe(items jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(items) = 'array' THEN coalesce((
    SELECT jsonb_agg(element ORDER BY first_pos)
      FROM (
        SELECT element, min(position) AS first_pos
          FROM jsonb_array_elements(items) WITH ORDINALITY AS t(element, position)
         GROUP BY element
      ) deduped
  ), '[]'::jsonb) ELSE '[]'::jsonb END
$$;

CREATE FUNCTION registry.targets_card(card jsonb, house_key text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE card ->> 'type'
    WHEN 'together' THEN (card - 'domain' - 'members') || jsonb_build_object('target',
      CASE
        WHEN card -> 'members' ->> 'mode' = 'rule' THEN jsonb_build_object(
          'kind', 'area',
          'areaKey', coalesce(card -> 'members' ->> 'areaKey', house_key),
          'domain', CASE card ->> 'domain' WHEN 'thermostat' THEN 'climate' ELSE card ->> 'domain' END,
          'exclude', registry.targets_dedupe(card -> 'members' -> 'exclude'))
        WHEN jsonb_array_length(registry.targets_dedupe(card -> 'members' -> 'entityIds')) >= 2 THEN jsonb_build_object(
          'kind', 'entities',
          'entityIds', registry.targets_dedupe(card -> 'members' -> 'entityIds'),
          'domain', CASE card ->> 'domain' WHEN 'thermostat' THEN 'climate' ELSE card ->> 'domain' END)
        ELSE jsonb_build_object(
          'kind', 'area',
          'areaKey', house_key,
          'domain', CASE card ->> 'domain' WHEN 'thermostat' THEN 'climate' ELSE card ->> 'domain' END,
          'exclude', '[]'::jsonb)
      END)
    WHEN 'activity' THEN (card - 'scope') || jsonb_build_object('target',
      CASE
        WHEN card -> 'scope' ->> 'kind' = 'area' THEN jsonb_build_object(
          'kind', 'area', 'areaKey', card -> 'scope' -> 'areaKey', 'exclude', '[]'::jsonb)
        WHEN card -> 'scope' ->> 'kind' = 'entities'
         AND jsonb_array_length(registry.targets_dedupe(card -> 'scope' -> 'entityIds')) >= 2 THEN jsonb_build_object(
          'kind', 'entities', 'entityIds', registry.targets_dedupe(card -> 'scope' -> 'entityIds'))
        WHEN card -> 'scope' ->> 'kind' = 'entities'
         AND jsonb_array_length(registry.targets_dedupe(card -> 'scope' -> 'entityIds')) = 1 THEN jsonb_build_object(
          'kind', 'entity', 'entityId', registry.targets_dedupe(card -> 'scope' -> 'entityIds') -> 0)
        ELSE jsonb_build_object('kind', 'area', 'areaKey', house_key, 'exclude', '[]'::jsonb)
      END)
    WHEN 'list' THEN (card - 'entityIds') || jsonb_build_object('target',
      CASE
        WHEN jsonb_array_length(registry.targets_dedupe(card -> 'entityIds')) >= 2 THEN jsonb_build_object(
          'kind', 'entities', 'entityIds', registry.targets_dedupe(card -> 'entityIds'))
        WHEN jsonb_array_length(registry.targets_dedupe(card -> 'entityIds')) = 1 THEN jsonb_build_object(
          'kind', 'entity', 'entityId', registry.targets_dedupe(card -> 'entityIds') -> 0)
        ELSE 'null'::jsonb
      END)
    ELSE card END
$$;

CREATE FUNCTION registry.targets_cards(cards jsonb, house_key text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(jsonb_agg(
           CASE WHEN card ->> 'type' = 'container'
             THEN jsonb_set(card, '{cards}', coalesce((
               SELECT jsonb_agg(registry.targets_card(inner_card, house_key) ORDER BY position)
                 FROM jsonb_array_elements(card -> 'cards') WITH ORDINALITY AS t(inner_card, position)
             ), '[]'::jsonb))
             ELSE registry.targets_card(card, house_key) END
           ORDER BY position), '[]'::jsonb)
    FROM jsonb_array_elements(cards) WITH ORDINALITY AS t(card, position)
$$;

UPDATE registry.dashboards
   SET layout = jsonb_set(layout, '{cards}', registry.targets_cards(layout -> 'cards',
         coalesce((SELECT key FROM registry.areas WHERE kind = 'house' LIMIT 1), 'home'))),
       layout_version = 2;

-- 5. Scenes: what a partial failure does.
ALTER TABLE registry.scenes
  ADD COLUMN on_failure text NOT NULL DEFAULT 'partial'
  CONSTRAINT scenes_on_failure_check CHECK (on_failure IN ('partial', 'rollback'));
UPDATE registry.scenes SET on_failure = 'rollback' WHERE rollback_on_partial_failure;
ALTER TABLE registry.scenes DROP COLUMN rollback_on_partial_failure;

DROP FUNCTION registry.targets_cards(jsonb, text);
DROP FUNCTION registry.targets_card(jsonb, text);
DROP FUNCTION registry.targets_dedupe(jsonb);
DROP FUNCTION registry.targets_trace(jsonb);
DROP FUNCTION registry.targets_parts(jsonb);
DROP FUNCTION registry.targets_block(jsonb);
