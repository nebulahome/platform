/**
 * Targets: what an automation block, alias step, or gathering card points at.
 *
 * A target names one entity, an explicit list of entities, an area (including floors and the
 * house), or a tag, optionally narrowed to one effective domain and minus excluded entities.
 * The resolver turns any target into concrete entity ids against a snapshot of the house, so
 * core, the API and the web UI agree on membership without re-implementing the rules.
 */
import { z } from 'zod';

import { ALIAS_TYPES } from './alias-types.js';
import { areaKeySchema } from './areas.js';
import {
  ENTITY_DOMAINS,
  entityIdSchema,
  isEntityId,
  parseEntityId,
  splitEntityId,
  type EntityDomain,
} from './entity-id.js';
import { tagKeySchema } from './tags.js';

/** The kinds of target. */
export const TARGET_KINDS = ['entity', 'entities', 'area', 'tag'] as const;

/** One kind of target. */
export type TargetKind = (typeof TARGET_KINDS)[number];

/** Maximum number of ids in an explicit `entities` list. */
export const MAX_TARGET_ENTITIES = 64;

/** Maximum number of excluded entity ids on an `area` or `tag` target. */
export const MAX_TARGET_EXCLUDE = 64;

/** Maximum number of resolved members one block may act on. */
export const MAX_TARGET_MEMBERS = 256;

/** How a condition evaluates a group target. */
export const TARGET_MEMBERS = ['all', 'any'] as const;

/** Every entity domain except `alias`: an alias always resolves to the domain it behaves as. */
export const TARGET_DOMAINS = ENTITY_DOMAINS.filter(
  (domain): domain is Exclude<EntityDomain, 'alias'> => domain !== 'alias',
);

/** Validates a target domain. */
export const targetDomainSchema = z.enum(TARGET_DOMAINS);

/** A domain a target may narrow to. */
export type TargetDomain = z.output<typeof targetDomainSchema>;

const targetUnionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('entity'),
    entityId: entityIdSchema,
  }),
  z.object({
    kind: z.literal('entities'),
    entityIds: z.array(entityIdSchema).min(2).max(MAX_TARGET_ENTITIES),
    domain: targetDomainSchema.optional(),
  }),
  z.object({
    kind: z.literal('area'),
    areaKey: areaKeySchema,
    domain: targetDomainSchema.optional(),
    exclude: z.array(entityIdSchema).max(MAX_TARGET_EXCLUDE).default([]),
  }),
  z.object({
    kind: z.literal('tag'),
    tagKey: tagKeySchema,
    domain: targetDomainSchema.optional(),
    exclude: z.array(entityIdSchema).max(MAX_TARGET_EXCLUDE).default([]),
  }),
]);

/**
 * Adds a custom validation issue for the second and later occurrences of any duplicate id.
 *
 * @param ids - The list of entity ids to check.
 * @param field - The field name used in the issue path.
 * @param message - The validation message reported for each duplicate.
 * @param context - The Zod refinement context receiving issues.
 */
function reportDuplicateIds(
  ids: readonly string[],
  field: 'entityIds' | 'exclude',
  message: string,
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();

  for (let index = 0; index < ids.length; index++) {
    const id = ids[index];
    if (id === undefined) {
      continue;
    }

    if (seen.has(id)) {
      context.addIssue({
        code: 'custom',
        path: [field, index],
        message,
      });
    } else {
      seen.add(id);
    }
  }
}

/** Validates any target, rejecting duplicate ids in `entityIds` or `exclude`. */
export const targetSchema = targetUnionSchema.superRefine((target, context) => {
  if (target.kind === 'entities') {
    reportDuplicateIds(target.entityIds, 'entityIds', 'An entity is listed twice', context);
  } else if (target.kind === 'area' || target.kind === 'tag') {
    reportDuplicateIds(target.exclude, 'exclude', 'An excluded entity is listed twice', context);
  }
});

/** A validated target. */
export type Target = z.output<typeof targetSchema>;

/** Validates a target that acts on or watches a group, requiring `domain` for group kinds. */
export const actingTargetSchema = targetSchema.superRefine((target, context) => {
  if (target.kind !== 'entity' && target.domain === undefined) {
    context.addIssue({
      code: 'custom',
      path: ['domain'],
      message: 'A group needs a domain',
    });
  }
});

/** Validates a target restricted to explicitly named entities (`entity` or `entities`). */
export const explicitTargetSchema = actingTargetSchema.refine(
  (target) => target.kind === 'entity' || target.kind === 'entities',
  { message: 'Only named entities here' },
);

/** What the target picker returns; `domain` and `exclude` are applied around it. */
export type TargetChoice =
  | { kind: 'entity'; entityId: string }
  | { kind: 'entities'; entityIds: readonly string[] }
  | { kind: 'area'; areaKey: string }
  | { kind: 'tag'; tagKey: string };

/**
 * Reports whether a target or picker choice addresses a group rather than one entity.
 *
 * @param target - The target or picker choice to inspect.
 * @returns True for `entities`, `area`, and `tag`; false for `entity`.
 */
export function isGroupTarget(target: Target | TargetChoice): boolean {
  return target.kind !== 'entity';
}

/**
 * Builds the stored target from a picker choice, applying the chosen domain and resetting
 * `exclude` for dynamic groups.
 *
 * @param unused - Previously stored target (kept in the signature; dynamic groups reset exclude).
 * @param choice - Selection returned by the picker.
 * @param domain - Effective domain to store for group targets; omitted for `entity`.
 * @returns The stored target object.
 * @throws {z.ZodError} When an entity id or non-empty group domain fails validation.
 */
export function withChoice(
  unused: Target | null,
  choice: TargetChoice,
  domain: string | undefined,
): Target {
  if (choice.kind === 'entity') {
    return { kind: 'entity', entityId: parseEntityId(choice.entityId) };
  }

  const parsedDomain = domain === undefined ? undefined : targetDomainSchema.parse(domain);

  if (choice.kind === 'entities') {
    const entityIds = choice.entityIds.map(parseEntityId);
    return parsedDomain === undefined
      ? { kind: 'entities', entityIds }
      : { kind: 'entities', entityIds, domain: parsedDomain };
  }

  if (choice.kind === 'area') {
    return parsedDomain === undefined
      ? { kind: 'area', areaKey: choice.areaKey, exclude: [] }
      : { kind: 'area', areaKey: choice.areaKey, domain: parsedDomain, exclude: [] };
  }

  return parsedDomain === undefined
    ? { kind: 'tag', tagKey: choice.tagKey, exclude: [] }
    : { kind: 'tag', tagKey: choice.tagKey, domain: parsedDomain, exclude: [] };
}

/**
 * Computes an entity's effective domain: its display override wins, then the domain an alias
 * behaves as, then the prefix of its entity id.
 *
 * @param entity - Entity domain fields.
 * @param entity.entityId - The entity identifier.
 * @param entity.shownDomain - Optional domain override chosen by the owner.
 * @param entity.aliasBehavesAs - Optional alias type id whose domain applies.
 * @returns The effective domain string.
 */
export function effectiveDomainOf(entity: {
  readonly entityId: string;
  readonly shownDomain: string | null;
  readonly aliasBehavesAs: string | null;
}): string {
  return (
    entity.shownDomain ??
    ALIAS_TYPES.find((type) => type.id === entity.aliasBehavesAs)?.domain ??
    (isEntityId(entity.entityId)
      ? splitEntityId(entity.entityId).domain
      : entity.entityId.slice(0, Math.max(0, entity.entityId.indexOf('.'))))
  );
}

/** An entity entry in a {@link TargetHouse} snapshot. */
export type TargetHouseEntity = {
  readonly entityId: string;
  readonly domain: string;
  readonly areaKey: string | null;
  readonly tagKeys: readonly string[];
  readonly isEnabled: boolean;
  readonly isHidden: boolean;
  readonly isLinked: boolean;
};

/** An area entry in a {@link TargetHouse} snapshot. */
export type TargetHouseArea = {
  readonly key: string;
  readonly parentKey: string | null;
};

/** In-memory house snapshot consumed by {@link areaKeysWithin} and {@link membersOf}. */
export type TargetHouse = {
  readonly entities: ReadonlyMap<string, TargetHouseEntity>;
  readonly areas: ReadonlyMap<string, TargetHouseArea>;
  readonly tagKeys: ReadonlySet<string>;
};

/** Structural row shape produced by `@nebulahome/db`'s house reader. */
export type TargetHouseRowsLike = {
  readonly entities: readonly {
    readonly entityId: string;
    readonly shownDomain: string | null;
    readonly aliasBehavesAs: string | null;
    readonly isEnabled: boolean;
    readonly isHidden: boolean;
    readonly isLinked: boolean;
    readonly areaKey: string | null;
    readonly tagKeys: readonly string[];
  }[];
  readonly areas: readonly TargetHouseArea[];
  readonly tagKeys: readonly string[];
};

/**
 * Indexes entity, area, and tag iterables into a {@link TargetHouse}.
 *
 * @param entities - House entities with effective domain, effective area key, and merged tag keys.
 * @param areas - Areas with parent keys.
 * @param tagKeys - All existing tag keys in the house.
 * @returns The indexed house snapshot.
 */
export function targetHouseOf(
  entities: Iterable<TargetHouseEntity>,
  areas: Iterable<TargetHouseArea>,
  tagKeys: Iterable<string>,
): TargetHouse {
  const entityMap = new Map<string, TargetHouseEntity>();
  for (const entity of entities) {
    entityMap.set(entity.entityId, entity);
  }

  const areaMap = new Map<string, TargetHouseArea>();
  for (const area of areas) {
    areaMap.set(area.key, area);
  }

  return {
    entities: entityMap,
    areas: areaMap,
    tagKeys: new Set(tagKeys),
  };
}

/**
 * Converts plain database rows into a {@link TargetHouse}, resolving each entity's effective
 * domain with {@link effectiveDomainOf}.
 *
 * @param rows - Entity, area, and tag rows read from the database.
 * @returns The indexed house snapshot.
 */
export function targetHouseFromRows(rows: TargetHouseRowsLike): TargetHouse {
  return targetHouseOf(
    rows.entities.map((row) => ({
      entityId: row.entityId,
      domain: effectiveDomainOf(row),
      areaKey: row.areaKey,
      tagKeys: row.tagKeys,
      isEnabled: row.isEnabled,
      isHidden: row.isHidden,
      isLinked: row.isLinked,
    })),
    rows.areas,
    rows.tagKeys,
  );
}

/**
 * Returns the given area key and every descendant area key beneath it (a floor's rooms, or a
 * house's floors and rooms). Returns an empty set when the area key is not in the house.
 *
 * @param house - House snapshot to traverse.
 * @param areaKey - Starting area key.
 * @returns Set of area keys covered by `areaKey`, including itself.
 */
export function areaKeysWithin(house: TargetHouse, areaKey: string): ReadonlySet<string> {
  if (!house.areas.has(areaKey)) {
    return new Set();
  }

  const childrenByParent = new Map<string, string[]>();
  for (const area of house.areas.values()) {
    if (area.parentKey === null) {
      continue;
    }

    const siblings = childrenByParent.get(area.parentKey);
    if (siblings === undefined) {
      childrenByParent.set(area.parentKey, [area.key]);
    } else {
      siblings.push(area.key);
    }
  }

  const within = new Set<string>([areaKey]);
  const queue: string[] = [areaKey];

  for (const current of queue) {
    const children = childrenByParent.get(current);
    if (children === undefined) {
      continue;
    }

    for (const child of children) {
      if (!within.has(child)) {
        within.add(child);
        queue.push(child);
      }
    }
  }

  return within;
}

/**
 * Resolves the entity ids a target names in the given house without applying any member cap.
 *
 * @param target - Target to resolve.
 * @param house - House snapshot to resolve against.
 * @returns Resolved entity ids: explicit order for `entities`, sorted for `area` and `tag`.
 */
export function membersOf(target: Target, house: TargetHouse): string[] {
  switch (target.kind) {
    case 'entity':
      return house.entities.has(target.entityId) ? [target.entityId] : [];
    case 'entities':
      return target.entityIds.filter((entityId) => {
        const entity = house.entities.get(entityId);
        return (
          entity !== undefined && (target.domain === undefined || entity.domain === target.domain)
        );
      });
    case 'area': {
      const within = areaKeysWithin(house, target.areaKey);
      if (within.size === 0) {
        return [];
      }

      const excluded = new Set<string>(target.exclude);
      const result: string[] = [];

      for (const entity of house.entities.values()) {
        if (
          entity.isEnabled &&
          !entity.isHidden &&
          !entity.isLinked &&
          entity.areaKey !== null &&
          within.has(entity.areaKey) &&
          (target.domain === undefined || entity.domain === target.domain) &&
          !excluded.has(entity.entityId)
        ) {
          result.push(entity.entityId);
        }
      }

      return result.sort();
    }
    case 'tag': {
      if (!house.tagKeys.has(target.tagKey)) {
        return [];
      }

      const excluded = new Set<string>(target.exclude);
      const result: string[] = [];

      for (const entity of house.entities.values()) {
        if (
          entity.isEnabled &&
          !entity.isHidden &&
          !entity.isLinked &&
          entity.tagKeys.includes(target.tagKey) &&
          (target.domain === undefined || entity.domain === target.domain) &&
          !excluded.has(entity.entityId)
        ) {
          result.push(entity.entityId);
        }
      }

      return result.sort();
    }
  }
}
