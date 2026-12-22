/**
 * The scenes of a home: what each sets, and how each time it was applied went.
 *
 * A scene is a row, its members one document in it, like an automation's definition: saving one is
 * complete in itself, durable and audited. Something a scene names and the house does not have is
 * kept and reported (`missing`), never dropped: until somebody says what it stands for, the scene
 * cannot be applied. Applying is `core`'s (`scene-apply.ts`), which also writes the runs read here.
 */
import { and, asc, desc, eq, inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';

import {
  ConflictError,
  houseChecks,
  missingOf,
  NotFoundError,
  ownersOf,
  referencesOfScene,
  sceneMembersSchema,
  sceneRunSchema,
  sceneViewSchema,
  targetHouseFromRows,
  ValidationError,
  type AutomationRunTrigger,
  type SceneCreate,
  type SceneLastRun,
  type SceneMember,
  type SceneRun,
  type SceneUpdate,
  type SceneUsers,
  type SceneView,
  type TargetHouse,
} from '@nebulahome/contracts';
import { isUniqueViolation, readTargetHouseRows, schema, type Database } from '@nebulahome/db';

import { toPage, type PageResult } from '../http/pagination.js';

import { olderThan } from './run-pages.js';

/** The columns a scene's view is read from. */
const SCENE_COLUMNS = {
  id: schema.registry.scenes.id,
  key: schema.registry.scenes.key,
  name: schema.registry.scenes.name,
  icon: schema.registry.scenes.icon,
  areaKey: schema.registry.areas.key,
  onFailure: schema.registry.scenes.onFailure,
  members: schema.registry.scenes.members,
};

/** A scene as its row has it. */
type SceneRow = Omit<SceneView, 'members' | 'missing' | 'counts' | 'lastRun'> & {
  readonly members: unknown;
};

/**
 * How many entities of each domain a scene sets now, its rooms and tags resolved.
 *
 * @param members - Its members.
 * @param house - The house.
 * @returns The counts, the largest first.
 */
function countsOf(members: readonly SceneMember[], house: TargetHouse): SceneView['counts'] {
  const counts = new Map<string, number>();

  for (const entityId of ownersOf(members, house).keys()) {
    const domain = house.entities.get(entityId)?.domain ?? '';

    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }

  return [...counts]
    .map(([domain, count]) => ({ domain, count }))
    .sort((one, other) => other.count - one.count || one.domain.localeCompare(other.domain));
}

/**
 * Reads the last time each of some scenes was applied.
 *
 * @param db - The database.
 * @param sceneIds - Which scenes.
 * @returns Their last runs, by scene.
 */
async function lastRunsOf(
  db: Database,
  sceneIds: readonly string[],
): Promise<Map<string, SceneLastRun>> {
  const runs = schema.history.sceneRuns;
  const rows = await db
    .selectDistinctOn([runs.sceneId], {
      sceneId: runs.sceneId,
      id: runs.id,
      time: runs.time,
      result: runs.result,
    })
    .from(runs)
    .where(inArray(runs.sceneId, [...sceneIds]))
    .orderBy(runs.sceneId, desc(runs.time));

  return new Map(
    rows.map(({ sceneId, ...run }) => [
      sceneId,
      { ...run, result: run.result as SceneLastRun['result'] },
    ]),
  );
}

/**
 * Reads scenes with what the house makes of them now.
 *
 * @param db - The database.
 * @param rows - The scenes' rows.
 * @returns Their views, in the same order.
 */
async function viewsOf(db: Database, rows: readonly SceneRow[]): Promise<SceneView[]> {
  if (rows.length === 0) {
    return [];
  }

  const [houseRows, lastRuns] = await Promise.all([
    readTargetHouseRows(db),
    lastRunsOf(
      db,
      rows.map((row) => row.id),
    ),
  ]);
  const house = targetHouseFromRows(houseRows);

  return rows.map((row) => {
    const members = sceneMembersSchema.parse(row.members);

    return sceneViewSchema.parse({
      ...row,
      members,
      missing: missingOf(referencesOfScene(members), houseChecks(house)),
      counts: countsOf(members, house),
      lastRun: lastRuns.get(row.id) ?? null,
    });
  });
}

/**
 * Lists scenes.
 *
 * @param db - The database.
 * @returns The scenes, alphabetically.
 */
export async function listScenes(db: Database): Promise<SceneView[]> {
  const rows = await db
    .select(SCENE_COLUMNS)
    .from(schema.registry.scenes)
    .leftJoin(schema.registry.areas, eq(schema.registry.areas.id, schema.registry.scenes.areaId))
    .orderBy(asc(schema.registry.scenes.name));

  return viewsOf(db, rows);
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
  const rows = await db
    .select(SCENE_COLUMNS)
    .from(schema.registry.scenes)
    .leftJoin(schema.registry.areas, eq(schema.registry.areas.id, schema.registry.scenes.areaId))
    .where(eq(schema.registry.scenes.id, id))
    .limit(1);
  const [scene] = await viewsOf(db, rows);

  if (scene === undefined) {
    throw new NotFoundError('No scene has that id', { details: { id } });
  }

  return scene;
}

/**
 * Finds what applies a scene: the automations and the aliases with a step that does, however deep.
 *
 * @param db - The database.
 * @param id - The scene.
 * @returns Their names, alphabetically.
 * @throws {NotFoundError} When no scene has that id.
 */
export async function sceneUsersOf(db: Database, id: string): Promise<SceneUsers> {
  const { aliases, automations, entities, scenes } = schema.registry;
  const [scene] = await db
    .select({ key: scenes.key })
    .from(scenes)
    .where(eq(scenes.id, id))
    .limit(1);

  if (scene === undefined) {
    throw new NotFoundError('No scene has that id', { details: { id } });
  }

  /**
   * Whether a document has a step that applies the scene.
   *
   * @param document - The column it is in.
   * @returns The condition.
   */
  const applies = (document: AnyColumn): SQL =>
    sql`jsonb_path_exists(${document}, '$.** ? (@.type == "scene" && @.sceneKey == $key)', ${JSON.stringify({ key: scene.key })}::jsonb)`;
  const [byAutomations, byAliases] = await Promise.all([
    db
      .select({ name: automations.name })
      .from(automations)
      .where(applies(automations.definition))
      .orderBy(asc(automations.name)),
    db
      .select({ name: entities.name })
      .from(aliases)
      .innerJoin(entities, eq(entities.id, aliases.entityId))
      .where(applies(aliases.parts))
      .orderBy(asc(entities.name)),
  ]);

  return {
    automations: byAutomations.map((row) => row.name),
    aliases: byAliases.map((row) => row.name),
  };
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
 * @throws {ValidationError} When a member sets something its entity does not have, or the area is
 *   none.
 */
export async function createScene(
  db: Database,
  body: SceneCreate,
  userId: string,
): Promise<SceneView> {
  const taken = new ConflictError('A scene already has that key', { details: { key: body.key } });
  const [existing] = await db
    .select({ id: schema.registry.scenes.id })
    .from(schema.registry.scenes)
    .where(eq(schema.registry.scenes.key, body.key))
    .limit(1);

  if (existing !== undefined) {
    throw taken;
  }

  await checkArea(db, body.areaId);
  await checkMembers(db, body.members);

  const [row] = await db
    .insert(schema.registry.scenes)
    .values({
      key: body.key,
      name: body.name,
      icon: body.icon ?? null,
      areaId: body.areaId ?? null,
      onFailure: body.onFailure,
      members: body.members,
      createdBy: userId,
    })
    .returning({ id: schema.registry.scenes.id })
    .catch((error: unknown) => {
      // Two saves racing for one key: the check above let both through, the unique index one.
      throw isUniqueViolation(error) ? taken : error;
    });

  if (row === undefined) {
    throw taken;
  }

  return readScene(db, row.id);
}

/**
 * Changes a scene. When `members` is present it replaces them all, so a save from the editor is
 * exactly what ends up stored.
 *
 * @param db - The database.
 * @param id - Which one.
 * @param body - The fields to change.
 * @returns The scene as it now stands.
 * @throws {NotFoundError} When no scene has that id.
 * @throws {ValidationError} When a member sets something its entity does not have, or the area is
 *   none.
 */
export async function updateScene(db: Database, id: string, body: SceneUpdate): Promise<SceneView> {
  await checkArea(db, body.areaId);
  await checkMembers(db, body.members ?? []);

  await db
    .update(schema.registry.scenes)
    .set({
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.icon === undefined ? {} : { icon: body.icon }),
      ...(body.areaId === undefined ? {} : { areaId: body.areaId }),
      ...(body.onFailure === undefined ? {} : { onFailure: body.onFailure }),
      ...(body.members === undefined ? {} : { members: body.members }),
      updatedAt: new Date(),
    })
    .where(eq(schema.registry.scenes.id, id));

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
 * Says the area a scene is being hung under actually exists.
 *
 * @param db - The database.
 * @param areaId - Which area; nothing to check without one.
 * @throws {ValidationError} Naming the field.
 */
async function checkArea(db: Database, areaId: string | null | undefined): Promise<void> {
  if (areaId === null || areaId === undefined) {
    return;
  }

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
 * Refuses a member whose entity can do nothing of what it sets. An entity the house does not have
 * is let through: the scene keeps it, and says it is missing.
 *
 * @param db - The database.
 * @param members - What the caller asked for.
 * @throws {ValidationError} Naming the entity and the capability.
 */
async function checkMembers(db: Database, members: readonly SceneMember[]): Promise<void> {
  const wanted = new Map(
    members.flatMap(({ target, commands }) =>
      target.kind === 'entity' ? [[String(target.entityId), commands]] : [],
    ),
  );

  if (wanted.size === 0) {
    return;
  }

  const { entities, entityCapabilities } = schema.registry;
  const rows = await db
    .select({ entityId: entities.entityId, capability: entityCapabilities.capability })
    .from(entities)
    .leftJoin(entityCapabilities, eq(entityCapabilities.entityId, entities.id))
    .where(inArray(entities.entityId, [...wanted.keys()]));
  const declared = new Map<string, (string | null)[]>();

  for (const { entityId, capability } of rows) {
    declared.set(entityId, [...(declared.get(entityId) ?? []), capability]);
  }

  for (const [entityId, commands] of wanted) {
    const has = declared.get(entityId);
    const isAble = has === undefined || commands.some((step) => has.includes(step.capability));

    if (!isAble) {
      const capability = commands[0]?.capability ?? '';

      throw new ValidationError(`Entity ${entityId} has no ${capability} capability`, {
        details: { entityId, capability },
      });
    }
  }
}

/** What a run's row says of what started it, before it has a name. */
type UnnamedRun = Omit<SceneRun, 'startedByName'>;

/**
 * Names what started some runs: the person, the automation, the alias.
 *
 * @param db - The database.
 * @param runs - The runs.
 * @returns The same runs, each with a name; null for what is gone, or for a name nobody has.
 */
export async function nameRuns(db: Database, runs: readonly UnnamedRun[]): Promise<SceneRun[]> {
  /**
   * The ids of one kind of starter, each once.
   *
   * @param idOf - Finds it in what started a run.
   * @returns The ids.
   */
  const idsOf = (idOf: (startedBy: AutomationRunTrigger) => string | undefined): string[] => [
    ...new Set(runs.flatMap((run) => idOf(run.startedBy) ?? [])),
  ];
  const userIds = idsOf(({ userId }) => userId);
  const automationIds = idsOf(({ automationId }) => automationId);
  const aliasIds = idsOf(({ aliasId }) => aliasId);
  const { users } = schema.auth;
  const { automations, aliases, entities } = schema.registry;
  const rows = await Promise.all([
    userIds.length === 0
      ? []
      : db
          .select({ id: users.id, name: users.displayName })
          .from(users)
          .where(inArray(users.id, userIds)),
    automationIds.length === 0
      ? []
      : db
          .select({ id: automations.id, name: automations.name })
          .from(automations)
          .where(inArray(automations.id, automationIds)),
    aliasIds.length === 0
      ? []
      : db
          .select({ id: aliases.id, name: entities.name })
          .from(aliases)
          .innerJoin(entities, eq(entities.id, aliases.entityId))
          .where(inArray(aliases.id, aliasIds)),
  ]);
  const names = new Map(rows.flat().map((row) => [row.id, row.name]));

  return runs.map((run) => {
    const { userId, automationId, aliasId } = run.startedBy;

    return {
      ...run,
      startedByName: names.get(userId ?? automationId ?? aliasId ?? '') ?? null,
    };
  });
}

/**
 * Reads one page of the times a scene was applied, newest first.
 *
 * @param db - The database.
 * @param sceneId - Which scene; it must exist.
 * @param page - How many and from where.
 * @param page.limit - The page size.
 * @param page.cursor - Where the previous page ended.
 * @returns A page of runs.
 * @throws {NotFoundError} When no scene has that id.
 */
export async function listSceneRuns(
  db: Database,
  sceneId: string,
  page: { limit: number; cursor?: string },
): Promise<PageResult<SceneRun>> {
  const [scene] = await db
    .select({ id: schema.registry.scenes.id })
    .from(schema.registry.scenes)
    .where(eq(schema.registry.scenes.id, sceneId))
    .limit(1);

  if (scene === undefined) {
    throw new NotFoundError('No scene has that id', { details: { id: sceneId } });
  }

  const runs = schema.history.sceneRuns;
  const rows = await db
    .select()
    .from(runs)
    .where(and(eq(runs.sceneId, sceneId), olderThan(runs, page.cursor)))
    .orderBy(desc(runs.time), desc(runs.id))
    .limit(page.limit + 1);
  const named = await nameRuns(
    db,
    rows.map((row) => sceneRunSchema.omit({ startedByName: true }).parse(row)),
  );

  return toPage(named, page.limit, (run) => ({ key: run.time.toISOString(), id: run.id }));
}
