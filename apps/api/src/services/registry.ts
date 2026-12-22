/**
 * The configured shape of a home: automations, and the packages installed. Devices have a service
 * of their own, being two halves under one id, and areas theirs, being a tree; scenes are in
 * `scenes.ts`.
 *
 * Automations are written here. A definition is a row, and saving one is complete in itself:
 * durable and audited. `core` runs them; after a write the route asks it to take the row in (`automations-core.ts`), and a `core` that does not answer
 * reads the row when it next starts. An automation's runs are `core`'s to write and this
 * service's to read: the latest one rides on every automation, and the rest page here.
 *
 * Aliases are written in `aliases.ts`. Package rows belong to `packet-manager`
 * ([DATABASE.md 12](../../../../DATABASE.md)); `nebula_api` holds `SELECT` on `system.packages`
 * and nothing more.
 */
import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';

import {
  ConflictError,
  NotFoundError,
  AUTOMATION_RECENT_RUNS,
  automationDefinitionSchema,
  automationRecentRunSchema,
  automationRunSchema,
  automationViewSchema,
  houseChecks,
  missingOf,
  referencesOfDefinition,
  targetHouseFromRows,
  type AutomationHouse,
  type AutomationLastRun,
  type AutomationRecentRun,
  type AutomationRun,
  type AutomationCreate,
  type AutomationUpdate,
  type AutomationView,
  type JsonObject,
} from '@nebulahome/contracts';
import { isUniqueViolation, readTargetHouseRows, schema, type Database } from '@nebulahome/db';

import { toPage, type PageResult } from '../http/pagination.js';

import { maskSecrets } from './automation-secrets.js';
import { olderThan } from './run-pages.js';

/** The columns an automation view is read from. */
const AUTOMATION_COLUMNS = {
  id: schema.registry.automations.id,
  key: schema.registry.automations.key,
  name: schema.registry.automations.name,
  description: schema.registry.automations.description,
  icon: schema.registry.automations.icon,
  definition: schema.registry.automations.definition,
  mode: schema.registry.automations.mode,
  maxRuntimeMs: schema.registry.automations.maxRuntimeMs,
  isEnabled: schema.registry.automations.isEnabled,
  pausedReason: schema.registry.automations.pausedReason,
  createdById: schema.registry.automations.createdBy,
  lastTriggeredAt: schema.registry.automations.lastTriggeredAt,
};

/** Public creator summary attached to automation responses. */
type AutomationCreator = {
  readonly id: string;
  readonly displayName: string;
  readonly username: string;
  readonly isActive: boolean;
};

/**
 * Loads creator summaries for a batch of automations in one query.
 *
 * @param db - The database.
 * @param userIds - Creator user ids (nullable entries ignored).
 * @returns Creator summaries indexed by user id.
 */
async function creatorsOf(
  db: Database,
  userIds: readonly (string | null | undefined)[],
): Promise<Map<string, AutomationCreator>> {
  const uniqueIds = [
    ...new Set(userIds.filter((id): id is string => typeof id === 'string' && id.length > 0)),
  ];

  if (uniqueIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      id: schema.auth.users.id,
      displayName: schema.auth.users.displayName,
      username: schema.auth.users.username,
      isActive: schema.auth.users.isActive,
    })
    .from(schema.auth.users)
    .where(inArray(schema.auth.users.id, uniqueIds));

  return new Map(rows.map((row) => [row.id, row]));
}

/** How a latest run is read off a run row. */
const lastRunSchema = automationRunSchema.pick({
  id: true,
  time: true,
  finishedAt: true,
  result: true,
});

/**
 * The latest run of each of some automations.
 *
 * One `DISTINCT ON` down the `(automation_id, time DESC)` index: a step per automation.
 *
 * @param db - The database.
 * @param automationIds - Which automations.
 * @returns Their latest runs, by automation.
 */
async function lastRunsOf(
  db: Database,
  automationIds: readonly string[],
): Promise<Map<string, AutomationLastRun>> {
  if (automationIds.length === 0) {
    return new Map();
  }

  const runs = schema.history.automationRuns;
  const rows = await db
    .selectDistinctOn([runs.automationId], {
      automationId: runs.automationId,
      id: runs.id,
      time: runs.time,
      finishedAt: runs.finishedAt,
      result: runs.result,
    })
    .from(runs)
    .where(inArray(runs.automationId, [...automationIds]))
    .orderBy(runs.automationId, desc(runs.time));
  const latest = new Map<string, AutomationLastRun>();

  for (const row of rows) {
    const parsed = lastRunSchema.safeParse(row);

    if (parsed.success) {
      latest.set(row.automationId, parsed.data);
    }
  }

  return latest;
}

/**
 * The latest runs of each of some automations, oldest first: what a row's strip of results
 * shows.
 *
 * One query for all of them, numbering each automation's runs newest first down the
 * `(automation_id, time DESC)` index and keeping the first {@link AUTOMATION_RECENT_RUNS}.
 *
 * @param db - The database.
 * @param automationIds - Which automations.
 * @returns Their latest runs, by automation, oldest first.
 */
async function recentRunsOf(
  db: Database,
  automationIds: readonly string[],
): Promise<Map<string, AutomationRecentRun[]>> {
  if (automationIds.length === 0) {
    return new Map();
  }

  const runs = schema.history.automationRuns;
  const ranked = db
    .select({
      automationId: runs.automationId,
      id: runs.id,
      time: runs.time,
      result: runs.result,
      rank: sql<number>`row_number() over (partition by ${runs.automationId} order by ${runs.time} desc)`.as(
        'rank',
      ),
    })
    .from(runs)
    .where(inArray(runs.automationId, [...automationIds]))
    .as('ranked');
  const rows = await db
    .select()
    .from(ranked)
    .where(lte(ranked.rank, AUTOMATION_RECENT_RUNS))
    .orderBy(ranked.automationId, asc(ranked.time));
  const recent = new Map<string, AutomationRecentRun[]>();

  for (const row of rows) {
    const parsed = automationRecentRunSchema.safeParse(row);

    if (parsed.success) {
      recent.set(row.automationId, [...(recent.get(row.automationId) ?? []), parsed.data]);
    }
  }

  return recent;
}

/**
 * An automation's stored document with sealed secrets masked.
 *
 * @param stored - The column's value.
 * @returns The document.
 */
function currentDefinition(stored: unknown): JsonObject {
  // A sealed header leaves masked: it is stored to be sent, never to be read back.
  const masked: unknown = maskSecrets(stored ?? {});

  return typeof masked === 'object' && masked !== null && !Array.isArray(masked)
    ? (masked as JsonObject)
    : {};
}

/** Entities, areas, and tags an automation references that do not exist in the house. */
type MissingReferences = {
  readonly entities: string[];
  readonly areas: string[];
  readonly tags: string[];
};

/**
 * The entities, areas, and tags each document names that the house does not have, reading the
 * target house snapshot once per call. A document that does not parse names nothing here: the
 * editor already points at what is wrong.
 *
 * @param db - The database.
 * @param definitions - The documents.
 * @returns For each document, in order, the missing entities, areas, and tags.
 */
async function missingReferencesOf(
  db: Database,
  definitions: readonly JsonObject[],
): Promise<MissingReferences[]> {
  const referenced = definitions.map((definition) => {
    const parsed = automationDefinitionSchema.safeParse(definition);

    return parsed.success ? referencesOfDefinition(parsed.data) : undefined;
  });
  const hasAnyReference = referenced.some(
    (references) =>
      references !== undefined &&
      (references.entityIds.size > 0 ||
        references.areaKeys.size > 0 ||
        references.tagKeys.size > 0),
  );

  if (!hasAnyReference) {
    return referenced.map(() => ({ entities: [], areas: [], tags: [] }));
  }

  const house = targetHouseFromRows(await readTargetHouseRows(db));
  const has = houseChecks(house);

  return referenced.map((references) =>
    references === undefined ? { entities: [], areas: [], tags: [] } : missingOf(references, has),
  );
}

/**
 * What the automation editor needs of the house: its time zone and where it stands.
 *
 * @param db - The database.
 * @returns The zone (`UTC` until somebody sets one) and the position, null when there is none.
 */
export async function readAutomationHouse(db: Database): Promise<AutomationHouse> {
  const [setting] = await db
    .select({ value: schema.system.settings.value })
    .from(schema.system.settings)
    .where(eq(schema.system.settings.key, 'house.timezone'))
    .limit(1);
  const [house] = await db
    .select({
      latitude: schema.registry.areas.latitude,
      longitude: schema.registry.areas.longitude,
    })
    .from(schema.registry.areas)
    .where(eq(schema.registry.areas.kind, 'house'))
    .limit(1);
  const latitude = house?.latitude ?? null;
  const longitude = house?.longitude ?? null;
  const position = latitude === null || longitude === null ? null : { latitude, longitude };

  return {
    timeZone: typeof setting?.value === 'string' ? setting.value : 'UTC',
    position,
  };
}

/**
 * Lists automations.
 *
 * @param db - The database.
 * @returns The automations, alphabetically.
 */
export async function listAutomations(db: Database): Promise<AutomationView[]> {
  const rows = await db
    .select(AUTOMATION_COLUMNS)
    .from(schema.registry.automations)
    .orderBy(asc(schema.registry.automations.name));
  const lastRuns = await lastRunsOf(
    db,
    rows.map((row) => row.id),
  );
  const recentRuns = await recentRunsOf(
    db,
    rows.map((row) => row.id),
  );
  const definitions = rows.map((row) => currentDefinition(row.definition));
  const missing = await missingReferencesOf(db, definitions);
  const creators = await creatorsOf(
    db,
    rows.map((row) => row.createdById),
  );

  return rows.map((row, index) =>
    automationViewSchema.parse({
      ...row,
      definition: definitions[index],
      lastRun: lastRuns.get(row.id) ?? null,
      recentRuns: recentRuns.get(row.id) ?? [],
      missing: missing[index],
      createdBy: row.createdById === null ? null : (creators.get(row.createdById) ?? null),
      pausedReason: row.pausedReason === 'creator_deactivated' ? 'creator_deactivated' : null,
    }),
  );
}

/**
 * Reads one automation, or says it is not there.
 *
 * Separate from {@link listAutomations} because every write needs it: a change has to answer with
 * what now stands, and a missing row has to be a `404` rather than an update that quietly
 * affected nothing.
 *
 * @param db - The database.
 * @param id - Which one.
 * @returns The automation.
 * @throws {NotFoundError} When no automation has that id.
 */
export async function readAutomation(db: Database, id: string): Promise<AutomationView> {
  const [row] = await db
    .select(AUTOMATION_COLUMNS)
    .from(schema.registry.automations)
    .where(eq(schema.registry.automations.id, id))
    .limit(1);

  if (row === undefined) {
    throw new NotFoundError('No automation has that id', { details: { id } });
  }

  const lastRuns = await lastRunsOf(db, [id]);
  const recentRuns = await recentRunsOf(db, [id]);
  const definition = currentDefinition(row.definition);
  const [missing] = await missingReferencesOf(db, [definition]);
  const creators = await creatorsOf(db, [row.createdById]);

  return automationViewSchema.parse({
    ...row,
    definition,
    lastRun: lastRuns.get(id) ?? null,
    recentRuns: recentRuns.get(id) ?? [],
    missing,
    createdBy: row.createdById === null ? null : (creators.get(row.createdById) ?? null),
    pausedReason: row.pausedReason === 'creator_deactivated' ? 'creator_deactivated' : null,
  });
}

/**
 * Reads one automation's runs, newest first, a page at a time.
 *
 * The cursor is the last run's start and id, compared as a pair down the
 * `(automation_id, time DESC)` index. A run carries its whole trace: the interface opens one run
 * at a time, and a trace is a few kilobytes.
 *
 * @param db - The database.
 * @param automationId - Which automation; it must exist.
 * @param page - How many and from where.
 * @param page.limit - The page size.
 * @param page.cursor - Where the previous page ended.
 * @returns A page of runs.
 * @throws {NotFoundError} When no automation has that id.
 */
export async function listAutomationRuns(
  db: Database,
  automationId: string,
  page: { limit: number; cursor?: string },
): Promise<PageResult<AutomationRun>> {
  await readAutomation(db, automationId);

  const runs = schema.history.automationRuns;
  const rows = await db
    .select()
    .from(runs)
    .where(and(eq(runs.automationId, automationId), olderThan(runs, page.cursor)))
    .orderBy(desc(runs.time), desc(runs.id))
    .limit(page.limit + 1);

  return toPage(
    rows.map((row) => automationRunSchema.parse(row)),
    page.limit,
    (run) => ({ key: run.time.toISOString(), id: run.id }),
  );
}

/**
 * Creates an automation.
 *
 * The key is checked before the insert as well as being unique in the database. Both are needed:
 * the check is what turns a duplicate into a sentence somebody can act on, and the constraint is
 * what makes it true when two people press save at the same moment.
 *
 * @param db - The database.
 * @param body - What to create.
 * @param userId - Who is creating it, recorded on the row.
 * @returns The automation as it now stands.
 * @throws {ConflictError} When that key is already taken.
 */
export async function createAutomation(
  db: Database,
  body: AutomationCreate,
  userId: string,
): Promise<AutomationView> {
  const [existing] = await db
    .select({ id: schema.registry.automations.id })
    .from(schema.registry.automations)
    .where(eq(schema.registry.automations.key, body.key))
    .limit(1);

  if (existing !== undefined) {
    throw new ConflictError('An automation already has that key', { details: { key: body.key } });
  }

  const [row] = await db
    .insert(schema.registry.automations)
    .values({
      key: body.key,
      name: body.name,
      description: body.description,
      icon: body.icon ?? null,
      definition: body.definition,
      mode: body.mode,
      maxRuntimeMs: body.maxRuntimeMs,
      isEnabled: body.isEnabled,
      createdBy: userId,
    })
    .returning({ id: schema.registry.automations.id })
    .catch((error: unknown) => {
      // Two saves racing for one key: the check above let both through, the unique index one.
      if (isUniqueViolation(error)) {
        throw new ConflictError('An automation already has that key', {
          cause: error,
          details: { key: body.key },
        });
      }

      throw error;
    });

  if (row === undefined) {
    throw new ConflictError('An automation already has that key', { details: { key: body.key } });
  }

  return readAutomation(db, row.id);
}

/**
 * Changes an automation.
 *
 * A partial map, applied as one statement. `updatedAt` is set here rather than left to a trigger
 * so that a row changed by this service and a row changed by a future engine cannot disagree
 * about what "changed" means.
 *
 * @param db - The database.
 * @param id - Which one.
 * @param body - The fields to change.
 * @returns The automation as it now stands.
 * @throws {NotFoundError} When no automation has that id.
 */
export async function updateAutomation(
  db: Database,
  id: string,
  body: AutomationUpdate,
): Promise<AutomationView> {
  const [row] = await db
    .update(schema.registry.automations)
    .set({
      ...body,
      ...(body.isEnabled === true ? { pausedReason: null } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.registry.automations.id, id))
    .returning({ id: schema.registry.automations.id });

  if (row === undefined) {
    throw new NotFoundError('No automation has that id', { details: { id } });
  }

  return readAutomation(db, id);
}

/**
 * Deletes an automation.
 *
 * Answers with what was deleted, because the caller has just lost its only copy and the audit
 * entry is written from it.
 *
 * @param db - The database.
 * @param id - Which one.
 * @returns The automation as it was.
 * @throws {NotFoundError} When no automation has that id.
 */
export async function deleteAutomation(db: Database, id: string): Promise<AutomationView> {
  const automation = await readAutomation(db, id);

  await db.delete(schema.registry.automations).where(eq(schema.registry.automations.id, id));

  return automation;
}
