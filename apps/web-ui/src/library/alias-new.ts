/**
 * What a new alias starts from: the type that fits the devices picked, the name and the room they
 * suggest, and where each of its values comes from. Pure, so what New alias proposes is tested
 * without its dialog.
 */
import {
  ALIAS_RULES_BY_KIND,
  ALIAS_TYPES,
  aliasScalarFromState,
  aliasTypeParts,
  combineAliasValues,
  defaultAliasPart,
  readAliasPart,
  type AliasParts,
  type AliasPartDef,
  type AliasPartConfig,
  type AliasRule,
  type AliasTypeId,
  type AliasValue,
  type EntityView,
} from '@nebulahome/contracts';

import { isCommandable } from '@/library/entity-control';

/** The way in: from devices, a value the alias keeps, or one worked out. */
export const ALIAS_WAYS = ['devices', 'stored', 'formula', 'code'] as const;

/** One way in. */
export type AliasWay = (typeof ALIAS_WAYS)[number];

/** The types that make sense for a value the alias keeps, and for one worked out. */
const KEPT_TYPES: readonly AliasTypeId[] = ['switch', 'number', 'select', 'time_of_day', 'text'];
const WORKED_TYPES: readonly AliasTypeId[] = ['sensor', 'binary_sensor', 'text'];

/**
 * What a value reads from an entity now, as the engine does.
 *
 * @param def - The value.
 * @param entity - The entity.
 * @returns It, or undefined when the entity says nothing that fits.
 */
function readsNow(def: AliasPartDef, entity: Pick<EntityView, 'state'>): AliasValue | undefined {
  return readAliasPart(def, entity.state ?? undefined);
}

/**
 * What a value would be now, following some entities.
 *
 * @param def - The value.
 * @param entities - The entities.
 * @param rule - How several are taken together.
 * @returns It, or undefined when they say nothing that fits.
 */
export function wouldBe(
  def: AliasPartDef,
  entities: readonly Pick<EntityView, 'state'>[],
  rule: AliasRule | undefined,
): AliasValue | undefined {
  const values = entities.flatMap((entity) => {
    const value = readsNow(def, entity);

    return value === undefined ? [] : [value];
  });

  return rule === undefined || entities.length === 1 ? values[0] : combineAliasValues(rule, values);
}

/**
 * Whether an entity can be what a value follows: it has the same thing, or says a value of the
 * same kind.
 *
 * @param def - The value.
 * @param entity - The entity.
 * @returns True when it can.
 */
export function canFollow(def: AliasPartDef, entity: EntityView): boolean {
  return (
    entity.capabilities.some((each) => each.capability === def.capability) ||
    readsNow(def, entity) !== undefined
  );
}

/**
 * The types to propose first, the likeliest at the head.
 *
 * @param way - The way in.
 * @param entities - The devices picked, for the way from devices.
 * @returns The types; none while no device is picked.
 */
export function suggestedTypes(
  way: AliasWay,
  entities: readonly EntityView[],
): readonly AliasTypeId[] {
  if (way !== 'devices') {
    return way === 'stored' ? KEPT_TYPES : WORKED_TYPES;
  }

  const domains = new Set(entities.map((entity) => entity.domain));
  const [first] = entities;

  if (first === undefined) {
    return [];
  }

  const own =
    domains.size > 1
      ? []
      : ALIAS_TYPES.filter((type) => {
          const main = mainPart(aliasTypeParts(type));

          return type.domain === first.domain && main !== undefined && canFollow(main, first);
        }).map((type) => type.id);
  const scalars = entities.map((entity) =>
    entity.state === null ? undefined : aliasScalarFromState(entity.state),
  );
  const shared: readonly AliasTypeId[] = scalars.every((value) => typeof value === 'number')
    ? ['sensor']
    : scalars.every((value) => typeof value === 'boolean')
      ? entities.every((entity) => isCommandable(entity))
        ? ['switch', 'binary_sensor']
        : ['binary_sensor']
      : ['text'];

  return [...new Set([...own, ...shared])];
}

/**
 * Where each value of a new alias comes from: from the devices picked wherever they have one, else
 * as its kind starts. A value it can do without is there only when every device has it.
 *
 * @param defs - The type's values.
 * @param entities - The devices picked; none for the other ways.
 * @param rule - How several are taken together, for the first value.
 * @returns The parts; none for a value that has to follow something nobody picked.
 */
export function partsFrom(
  defs: readonly AliasPartDef[],
  entities: readonly EntityView[],
  rule?: AliasRule,
): AliasParts {
  const parts: Record<string, AliasPartConfig> = {};

  for (const def of defs) {
    const fitting = entities.filter((entity) => canFollow(def, entity));
    const [first] = fitting;
    const rules = ALIAS_RULES_BY_KIND[def.kind];
    const hasAll =
      fitting.length > 0 &&
      fitting.length === entities.length &&
      entities.every((entity) => (readsNow(def, entity) ?? null) !== null) &&
      (entities.length === 1 || rules.length > 0);

    if (!def.isRequired && (!hasAll || def.group !== undefined)) {
      continue;
    }

    const [standard] = rules;

    if (first !== undefined && fitting.length > 1 && standard !== undefined) {
      parts[def.key] = {
        from: 'entities',
        entities: fitting.map((entity) => entity.entityId),
        rule: rule !== undefined && rules.includes(rule) ? rule : standard,
      };
    } else if (first === undefined) {
      const start = defaultAliasPart(def);

      if (start !== null) {
        parts[def.key] = start;
      }
    } else {
      parts[def.key] = { from: 'entity', entity: first.entityId };
    }
  }

  return parts;
}

/**
 * The room the devices picked are all in.
 *
 * @param entities - The devices.
 * @returns Its key; null when they are in several, or in none.
 */
export function sharedRoom(entities: readonly Pick<EntityView, 'areaKey'>[]): string | null {
  const rooms = new Set(entities.map((entity) => entity.areaKey));
  const [only] = rooms;

  return rooms.size === 1 ? (only ?? null) : null;
}

/**
 * The first value a type cannot do without: what a new alias is about.
 *
 * @param defs - The type's values.
 * @returns It.
 */
export function mainPart(defs: readonly AliasPartDef[]): AliasPartDef | undefined {
  return defs.find((def) => def.isRequired) ?? defs[0];
}

/**
 * The type a new alias is, once the way in or the devices change: the one picked by hand while it
 * is still there, else the likeliest.
 *
 * @param picked - The type picked by hand, or null.
 * @param suggested - The types proposed.
 * @returns The type, or null while there is nothing to go by.
 */
export function typeFor(
  picked: AliasTypeId | null,
  suggested: readonly AliasTypeId[],
): AliasTypeId | null {
  return picked ?? suggested[0] ?? null;
}
