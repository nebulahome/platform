/**
 * A device's activity: what changed on it, newest first.
 *
 * Read from the state history that `core` already writes, not from a log of its own. Every
 * notable change is stored there with the state it left and the state it reached, so a second
 * table would hold the same rows twice. The activity keeps what a person scanning a device wants
 * to see - things switching, opening, changing mode, going offline - and leaves numeric readings
 * to the history charts, where a power meter's second-by-second values belong.
 */
import { z } from 'zod';

import { areaKeySchema } from './areas.js';
import { entityIdSchema } from './entity-id.js';
import { changeContextSchema, sourceRefSchema } from './entity-state.js';
import { jsonObjectSchema } from './json.js';
import { tagKeySchema } from './tags.js';
import {
  MAX_TARGET_EXCLUDE,
  TARGET_KINDS,
  targetDomainSchema,
  targetSchema,
  type Target,
} from './target.js';
import { timestampSchema } from './timestamp.js';

/**
 * What kind of thing happened.
 *
 * `state` when what the entity reports changed; `availability` when only its reachability did,
 * which is the device going offline or coming back; `described` when the device was set up
 * differently and its entities changed - `from.entities` names those removed, `to.entities` those
 * added, and `entityId` is the first of them.
 */
export const ACTIVITY_KINDS = ['state', 'availability', 'described'] as const;

/** What kind of thing happened. */
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** One thing that happened on a device. */
export const activityEntrySchema = z.object({
  /** When it happened. */
  time: timestampSchema,

  /** The entity it happened to. */
  entityId: entityIdSchema,

  kind: z.enum(ACTIVITY_KINDS),

  /** What the entity reported before, when anything had been reported. */
  from: jsonObjectSchema.nullable(),

  /** What it reported after. */
  to: jsonObjectSchema,

  /** Whether it was reachable after the change. */
  isAvailable: z.boolean(),

  /** Whether it was reachable before, when there was a before. */
  wasAvailable: z.boolean().nullable(),

  /** Which adapter or engine reported it. */
  source: sourceRefSchema,

  /** What caused it, when that is known. */
  context: changeContextSchema.optional(),
});

/** One thing that happened on a device. */
export type ActivityEntry = z.output<typeof activityEntrySchema>;

/**
 * Splits a comma-separated query parameter into trimmed non-empty items.
 *
 * @param value - Raw query parameter text.
 * @returns Non-empty trimmed items.
 */
const splitCommaList = (value: string): string[] =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');

/**
 * Builds a schema for a comma-separated list of entity ids bounded in length.
 *
 * @param min - Minimum number of entity ids.
 * @param max - Maximum number of entity ids.
 * @returns The validated list schema.
 */
const entityIdListSchema = (min: number, max: number) =>
  z.string().max(4096).transform(splitCommaList).pipe(z.array(entityIdSchema).min(min).max(max));

/**
 * What the activity of many entities may be narrowed by, for a dashboard's activity card: a
 * {@link Target} flattened into query string parameters.
 */
export const activityQuerySchema = z
  .object({
    kind: z.enum(TARGET_KINDS),
    entityId: entityIdSchema.optional(),
    entityIds: entityIdListSchema(2, 32).optional(),
    areaKey: areaKeySchema.optional(),
    tagKey: tagKeySchema.optional(),
    domain: targetDomainSchema.optional(),
    exclude: entityIdListSchema(0, MAX_TARGET_EXCLUDE).optional(),
  })
  .superRefine((query, context) => {
    switch (query.kind) {
      case 'entity':
        if (query.entityId === undefined) {
          context.addIssue({
            code: 'custom',
            path: ['entityId'],
            message: 'entityId is required when kind is entity',
          });
        }
        break;
      case 'entities':
        if (query.entityIds === undefined) {
          context.addIssue({
            code: 'custom',
            path: ['entityIds'],
            message: 'entityIds is required when kind is entities',
          });
        }
        break;
      case 'area':
        if (query.areaKey === undefined) {
          context.addIssue({
            code: 'custom',
            path: ['areaKey'],
            message: 'areaKey is required when kind is area',
          });
        }
        break;
      case 'tag':
        if (query.tagKey === undefined) {
          context.addIssue({
            code: 'custom',
            path: ['tagKey'],
            message: 'tagKey is required when kind is tag',
          });
        }
        break;
    }

    const candidate = buildTargetCandidate(query);
    if (candidate !== undefined) {
      const checked = targetSchema.safeParse(candidate);
      if (!checked.success) {
        for (const issue of checked.error.issues) {
          context.addIssue({
            code: 'custom',
            path: issue.path,
            message: issue.message,
          });
        }
      }
    }
  });

/** What the activity of many entities may be narrowed by. */
export type ActivityQuery = z.output<typeof activityQuerySchema>;

/**
 * Builds the unvalidated target candidate corresponding to a flattened activity query.
 *
 * @param query - The parsed query parameters.
 * @returns The target object, or `undefined` when the required field for `kind` is missing.
 */
function buildTargetCandidate(query: ActivityQuery): Target | undefined {
  switch (query.kind) {
    case 'entity':
      return query.entityId === undefined
        ? undefined
        : { kind: 'entity', entityId: query.entityId };
    case 'entities':
      return query.entityIds === undefined
        ? undefined
        : query.domain === undefined
          ? { kind: 'entities', entityIds: query.entityIds }
          : { kind: 'entities', entityIds: query.entityIds, domain: query.domain };
    case 'area':
      return query.areaKey === undefined
        ? undefined
        : query.domain === undefined
          ? { kind: 'area', areaKey: query.areaKey, exclude: query.exclude ?? [] }
          : {
              kind: 'area',
              areaKey: query.areaKey,
              domain: query.domain,
              exclude: query.exclude ?? [],
            };
    case 'tag':
      return query.tagKey === undefined
        ? undefined
        : query.domain === undefined
          ? { kind: 'tag', tagKey: query.tagKey, exclude: query.exclude ?? [] }
          : {
              kind: 'tag',
              tagKey: query.tagKey,
              domain: query.domain,
              exclude: query.exclude ?? [],
            };
  }
}

/**
 * Rebuilds a validated {@link Target} from flattened activity query parameters.
 *
 * @param query - The activity query parameters.
 * @returns The validated target.
 */
export function targetFromQuery(query: ActivityQuery): Target {
  return targetSchema.parse(buildTargetCandidate(query));
}
