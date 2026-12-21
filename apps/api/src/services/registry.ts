/**
 * The configured shape of a home: scenes, automations, aliases and installed packages. Devices
 * have a service of their own, being two halves under one id, and areas theirs, being a tree.
 *
 * Scenes and automations are written here. A definition is a row, and saving one is complete in
 * itself: durable and audited. `core` runs automations and applies scenes; after a write the
 * route asks it to take the row in (`automations-core.ts`), and a `core` that does not answer
 * reads the row when it next starts. An automation's runs are `core`'s to write and this
 * service's to read: the latest one rides on every automation, and the rest page here.
 *
 * Aliases are written in `aliases.ts`. Package rows belong to `packet-manager`
 * ([DATABASE.md 12](../../../../DATABASE.md)); `nebula_api` holds `SELECT` on `system.packages`
 * and nothing more.
 */
import { and, asc, desc, eq, inArray, lt, lte, or, sql } from 'drizzle-orm';

import {
  CAPABILITIES,
  capabilityStateSchema,
  ConflictError,
  NotFoundError,
  ValidationError,
  AUTOMATION_RECENT_RUNS,
  automationDefinitionSchema,
  automationRecentRunSchema,
  automationRunSchema,
  automationViewSchema,
  missingOf,
  referencesOfDefinition,
  sceneViewSchema,
  targetHouseFromRows,
  type AutomationHouse,
  type AutomationLastRun,
  type AutomationRecentRun,
  type AutomationRun,
  type AutomationCreate,
  type AutomationUpdate,
  type AutomationView,
  type CapabilityName,
  type CapabilityState,
  type JsonObject,
  type SceneCreate,
  type SceneMemberInput,
  type SceneUpdate,
  type SceneView,
} from '@nebulahome/contracts';
import { isUniqueViolation, readTargetHouseRows, schema, type Database } from '@nebulahome/db';

import { decodeCursor, toPage, type PageResult } from '../http/pagination.js';

import { maskSecrets } from './automation-secrets.js';

/** Capabilities a scene may target: settable, with a stable resting state. */
const SCENE_TARGET_CAPABILITIES = new Set<CapabilityName>([
  'on_off',
  'level',
  'color_hs',
  'color_temp',
  'cover',
  'lock',
  'thermostat',
  'media_player',
]);

/** One member resolved to the row uuid the join table stores. */
type ResolvedSceneMember = {
  readonly entityRowId: string;
  readonly targetState: CapabilityState;
};

/**
 * Lists scenes, each with the entity states it sets.
 *
 * @param db - The database.
 * @returns The scenes, alphabetically.
 */
export async function listScenes(db: Database): Promise<SceneView[]> {
  const rows = await db
    .select({
      id: schema.registry.scenes.id,
      key: schema.registry.scenes.key,
      name: schema.registry.scenes.name,
      icon: schema.registry.scenes.icon,
      areaKey: schema.registry.areas.key,
      onFailure: schema.registry.scenes.onFailure,
      unresolvedMembers: schema.registry.scenes.unresolvedMembers,
    })
    .from(schema.registry.scenes)
    .leftJoin(schema.registry.areas, eq(schema.registry.areas.id, schema.registry.scenes.areaId))
    .orderBy(asc(schema.registry.scenes.name));

  const byScene = await loadSceneMembers(
    db,
    rows.map((row) => row.id),
  );

  return rows.map((row) => sceneViewSchema.parse({ ...row, members: byScene.get(row.id) ?? [] }));
}

/**
 * Reads one scene, or says it is not there.
 *
 * @param db - The database.
 * @param id - Which one.
 * @returns The scene.
 * @throws {NotFoundError} When no scene has that id.
 */
export async function readScene(db: Database, id: string): Promise<SceneView> {
  const [row] = await db
    .select({
      id: schema.registry.scenes.id,
      key: schema.registry.scenes.key,
      name: schema.registry.scenes.name,
      icon: schema.registry.scenes.icon,
      areaKey: schema.registry.areas.key,
      onFailure: schema.registry.scenes.onFailure,
      unresolvedMembers: schema.registry.scenes.unresolvedMembers,
    })
    .from(schema.registry.scenes)
    .leftJoin(schema.registry.areas, eq(schema.registry.areas.id, schema.registry.scenes.areaId))
    .where(eq(schema.registry.scenes.id, id))
    .limit(1);

  if (row === undefined) {
    throw new NotFoundError('No scene has that id', { details: { id } });
  }

  const byScene = await loadSceneMembers(db, [row.id]);

  return sceneViewSchema.parse({ ...row, members: byScene.get(row.id) ?? [] });
}

/**
 * Creates a scene.
 *
 * The key is checked before the insert as well as being unique in the database. Both are needed:
 * the check is what turns a duplicate into a sentence somebody can act on, and the constraint is
 * what makes it true when two people press save at the same moment.
 *
 * @param db - The database.
 * @param body - What to create.
 * @param userId - Who is creating it, recorded on the row.
 * @returns The scene as it now stands.
 * @throws {ConflictError} When that key is already taken.
 * @throws {ValidationError} When a member names no entity, targets a capability it does not
 * declare, or carries a state a scene cannot set.
 */
export async function createScene(
  db: Database,
  body: SceneCreate,
  userId: string,
): Promise<SceneView> {
  const [existing] = await db
    .select({ id: schema.registry.scenes.id })
    .from(schema.registry.scenes)
    .where(eq(schema.registry.scenes.key, body.key))
    .limit(1);

  if (existing !== undefined) {
    throw new ConflictError('A scene already has that key', { details: { key: body.key } });
  }

  if (body.areaId !== null && body.areaId !== undefined) {
    await checkSceneArea(db, body.areaId);
  }

  const members = await resolveSceneMembers(db, body.members);

  let sceneId: string;

  try {
    sceneId = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.registry.scenes)
        .values({
          key: body.key,
          name: body.name,
          icon: body.icon ?? null,
          areaId: body.areaId ?? null,
          onFailure: body.onFailure,
          unresolvedMembers: body.unresolvedMembers,
          createdBy: userId,
        })
        .returning({ id: schema.registry.scenes.id });

      if (row === undefined) {
        throw new ConflictError('A scene already has that key', { details: { key: body.key } });
      }

      await replaceSceneMembers(tx, row.id, members);

      return row.id;
    });
  } catch (error: unknown) {
    // Two saves racing for one key: the check above let both through, the unique index lets
    // one. The second is the same conflict the check would have reported.
    if (isUniqueViolation(error)) {
      throw new ConflictError('A scene already has that key', {
        cause: error,
        details: { key: body.key },
      });
    }

    throw error;
  }

  return readScene(db, sceneId);
}

/**
 * Changes a scene.
 *
 * A partial map. When `members` is present the whole set is replaced in the same transaction as
 * the row update, so a half-applied editor save cannot leave the join table pointing at a mix of
 * old and new entities.
 *
 * @param db - The database.
 * @param id - Which one.
 * @param body - The fields to change.
 * @returns The scene as it now stands.
 * @throws {NotFoundError} When no scene has that id.
 * @throws {ValidationError} When a member is not something a scene can set.
 */
export async function updateScene(db: Database, id: string, body: SceneUpdate): Promise<SceneView> {
  if (body.areaId !== undefined && body.areaId !== null) {
    await checkSceneArea(db, body.areaId);
  }

  const members =
    body.members === undefined ? undefined : await resolveSceneMembers(db, body.members);

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(schema.registry.scenes)
      .set({
        ...(body.name === undefined ? {} : { name: body.name }),
        ...(body.icon === undefined ? {} : { icon: body.icon }),
        ...(body.areaId === undefined ? {} : { areaId: body.areaId }),
        ...(body.onFailure === undefined ? {} : { onFailure: body.onFailure }),
        ...(body.unresolvedMembers === undefined
          ? {}
          : { unresolvedMembers: body.unresolvedMembers }),
        updatedAt: new Date(),
      })
      .where(eq(schema.registry.scenes.id, id))
      .returning({ id: schema.registry.scenes.id });

    if (row === undefined) {
      return undefined;
    }

    if (members !== undefined) {
      await replaceSceneMembers(tx, id, members);
    }

    return row.id;
  });

  if (updated === undefined) {
    throw new NotFoundError('No scene has that id', { details: { id } });
  }

  return readScene(db, id);
}

/**
 * Deletes a scene.
 *
 * Answers with what was deleted, because the caller has just lost its only copy and the audit
 * entry is written from it.
 *
 * @param db - The database.
 * @param id - Which one.
 * @returns The scene as it was.
 * @throws {NotFoundError} When no scene has that id.
 */
export async function deleteScene(db: Database, id: string): Promise<SceneView> {
  const scene = await readScene(db, id);

  await db.delete(schema.registry.scenes).where(eq(schema.registry.scenes.id, id));

  return scene;
}

/**
 * Loads the members of a set of scenes, keyed by scene id.
 *
 * @param db - The database.
 * @param sceneIds - Which scenes.
 * @returns Members grouped by scene.
 */
async function loadSceneMembers(
  db: Database,
  sceneIds: readonly string[],
): Promise<Map<string, unknown[]>> {
  const byScene = new Map<string, unknown[]>();

  if (sceneIds.length === 0) {
    return byScene;
  }

  const memberRows = await db
    .select({
      sceneId: schema.registry.sceneEntities.sceneId,
      entityId: schema.registry.entities.entityId,
      entityName: schema.registry.entities.name,
      targetState: schema.registry.sceneEntities.targetState,
    })
    .from(schema.registry.sceneEntities)
    .innerJoin(
      schema.registry.entities,
      eq(schema.registry.entities.id, schema.registry.sceneEntities.entityId),
    )
    .where(inArray(schema.registry.sceneEntities.sceneId, [...sceneIds]));

  for (const row of memberRows) {
    byScene.set(row.sceneId, [
      ...(byScene.get(row.sceneId) ?? []),
      {
        entityId: row.entityId,
        entityName: row.entityName,
        targetState: row.targetState ?? {},
      },
    ]);
  }

  return byScene;
}

/**
 * Says the area a scene is being hung under actually exists.
 *
 * @param db - The database.
 * @param areaId - Which area.
 * @throws {ValidationError} Naming the field.
 */
async function checkSceneArea(db: Database, areaId: string): Promise<void> {
  const [area] = await db
    .select({ id: schema.registry.areas.id })
    .from(schema.registry.areas)
    .where(eq(schema.registry.areas.id, areaId))
    .limit(1);

  if (area === undefined) {
    throw new ValidationError('The area is not an area', {
      details: { issues: [{ path: 'areaId', message: `No area has the id ${areaId}` }] },
    });
  }
}

/**
 * Resolves member addresses to row ids and checks each target state is something a scene can set
 * on that entity.
 *
 * An entity named twice is refused here rather than by the join table's primary key, which
 * would surface as an internal error instead of a sentence about the member.
 *
 * @param db - The database.
 * @param members - What the caller asked for.
 * @returns Members ready to insert.
 * @throws {ValidationError} Naming the entity or the capability.
 */
async function resolveSceneMembers(
  db: Database,
  members: readonly SceneMemberInput[],
): Promise<ResolvedSceneMember[]> {
  if (members.length === 0) {
    return [];
  }

  const addresses = members.map((member) => member.entityId);
  const repeated = addresses.find((address, index) => addresses.indexOf(address) !== index);

  if (repeated !== undefined) {
    throw new ValidationError(`Entity ${repeated} is in the scene twice`, {
      details: {
        entityId: repeated,
        issues: [{ path: 'members.entityId', message: `${repeated} is listed more than once` }],
      },
    });
  }
  const entityRows = await db
    .select({
      id: schema.registry.entities.id,
      entityId: schema.registry.entities.entityId,
    })
    .from(schema.registry.entities)
    .where(inArray(schema.registry.entities.entityId, [...addresses]));

  const byAddress = new Map(entityRows.map((row) => [row.entityId, row.id]));
  const capabilityRows =
    entityRows.length === 0
      ? []
      : await db
          .select({
            entityRowId: schema.registry.entityCapabilities.entityId,
            capability: schema.registry.entityCapabilities.capability,
          })
          .from(schema.registry.entityCapabilities)
          .where(
            inArray(
              schema.registry.entityCapabilities.entityId,
              entityRows.map((row) => row.id),
            ),
          );

  const capabilitiesByRow = new Map<string, Set<string>>();

  for (const row of capabilityRows) {
    const set = capabilitiesByRow.get(row.entityRowId) ?? new Set<string>();

    set.add(row.capability);
    capabilitiesByRow.set(row.entityRowId, set);
  }

  const resolved: ResolvedSceneMember[] = [];

  for (const member of members) {
    const entityRowId = byAddress.get(member.entityId);

    if (entityRowId === undefined) {
      throw new ValidationError(`No entity ${member.entityId}`, {
        details: {
          entityId: member.entityId,
          issues: [{ path: 'members.entityId', message: `No entity ${member.entityId}` }],
        },
      });
    }

    const targetState = assertSceneTargetState(member.entityId, member.targetState);
    const declared = capabilitiesByRow.get(entityRowId) ?? new Set<string>();

    for (const capability of CAPABILITIES) {
      if (targetState[capability] === undefined) {
        continue;
      }

      if (!declared.has(capability)) {
        throw new ValidationError(`Entity ${member.entityId} has no ${capability} capability`, {
          details: {
            entityId: member.entityId,
            capability,
            declared: [...declared],
          },
        });
      }
    }

    resolved.push({
      entityRowId,
      targetState,
    });
  }

  return resolved;
}

/**
 * Checks a member's target state is a scene target: schema-valid, writable, and not a
 * sensor, camera, button, jammed lock or idle media player.
 *
 * @param entityId - The address, for the error sentence.
 * @param state - What was asked for.
 * @returns The parsed state.
 * @throws {ValidationError} When it is not something a scene can set.
 */
function assertSceneTargetState(entityId: string, state: CapabilityState): CapabilityState {
  const parsed = capabilityStateSchema.safeParse(state);

  if (!parsed.success) {
    throw new ValidationError(`Entity ${entityId} target state is not valid`, {
      details: { entityId, issues: parsed.error.issues },
    });
  }

  const target = parsed.data;
  let writableCount = 0;

  for (const capability of CAPABILITIES) {
    if (target[capability] === undefined) {
      continue;
    }

    if (
      capability === 'sensor_numeric' ||
      capability === 'sensor_binary' ||
      capability === 'sensor_text' ||
      capability === 'camera' ||
      capability === 'button' ||
      capability === 'update' ||
      capability === 'lawn_mower' ||
      capability === 'select' ||
      capability === 'number' ||
      capability === 'time_of_day' ||
      capability === 'date' ||
      capability === 'datetime' ||
      capability === 'vacuum' ||
      capability === 'image' ||
      capability === 'custom'
    ) {
      throw new ValidationError(`Entity ${entityId} target cannot include ${capability}`, {
        details: { entityId, capability },
      });
    }

    if (capability === 'lock' && target.lock?.lockState === 'jammed') {
      throw new ValidationError(`Entity ${entityId} target cannot set a lock to jammed`, {
        details: { entityId, capability },
      });
    }

    if (
      capability === 'media_player' &&
      (target.media_player?.playback === 'idle' || target.media_player?.playback === 'buffering')
    ) {
      throw new ValidationError(
        `Entity ${entityId} target cannot set media playback to ${target.media_player.playback}`,
        { details: { entityId, capability } },
      );
    }

    if (SCENE_TARGET_CAPABILITIES.has(capability)) {
      writableCount += 1;
    }
  }

  if (writableCount === 0) {
    throw new ValidationError(`Entity ${entityId} target must include a writable capability`, {
      details: { entityId },
    });
  }

  return target;
}

/**
 * Replaces every member of a scene with the given set.
 *
 * @param db - The transaction or connection.
 * @param sceneId - Which scene.
 * @param members - What to store.
 */
async function replaceSceneMembers(
  db: Database,
  sceneId: string,
  members: readonly ResolvedSceneMember[],
): Promise<void> {
  await db
    .delete(schema.registry.sceneEntities)
    .where(eq(schema.registry.sceneEntities.sceneId, sceneId));

  if (members.length === 0) {
    return;
  }

  await db.insert(schema.registry.sceneEntities).values(
    members.map((member) => ({
      sceneId,
      entityId: member.entityRowId,
      targetState: member.targetState,
    })),
  );
}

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
  const has = {
    /**
     * Whether the house has an entity with this id.
     *
     * @param id - Entity id to look up.
     * @returns True when present.
     */
    entity: (id: string) => house.entities.has(id),
    /**
     * Whether the house has an area with this key.
     *
     * @param key - Area key to look up.
     * @returns True when present.
     */
    area: (key: string) => house.areas.has(key),
    /**
     * Whether the house has a tag with this key.
     *
     * @param key - Tag key to look up.
     * @returns True when present.
     */
    tag: (key: string) => house.tagKeys.has(key),
  };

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
  const cursor = page.cursor === undefined ? undefined : decodeCursor(page.cursor);
  const ofAutomation = eq(runs.automationId, automationId);
  const where =
    cursor === undefined
      ? ofAutomation
      : and(
          ofAutomation,
          or(
            lt(runs.time, new Date(cursor.key)),
            and(eq(runs.time, new Date(cursor.key)), lt(runs.id, cursor.id ?? '')),
          ),
        );
  const rows = await db
    .select()
    .from(runs)
    .where(where)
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
