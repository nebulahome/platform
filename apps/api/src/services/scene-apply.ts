/**
 * Applying a scene from the API, and trying a part of one being edited: who may command which
 * entity is checked here, and `core`'s scene engine does the rest (ARCHITECTURE.md 6.2).
 *
 * Holding `scene:apply` is permission to press the button, not a way around what each entity
 * allows: the entities the caller may control (`entity:control` on each), named by the scene or
 * reached through a room or a tag, are listed for `core`, which sends to no other - also one that
 * entered the room a moment ago. `core` answers with what it sent, so a lock moved by a scene is
 * audited as `entity.command` like one moved by hand, with the scene it came from.
 */
import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import type { BusClient } from '@nebulahome/bus';
import {
  applySceneReplySchema,
  busSubjects,
  commandNameOf,
  ConflictError,
  CORE_APPLY_SCENE_METHOD,
  CORE_SERVICE,
  MAX_SCENE_ENTITIES,
  NotFoundError,
  ownersOf,
  sceneMembersSchema,
  targetHouseFromRows,
  type ApplySceneReply,
  type ApplySceneRequest,
  type CapabilityName,
  type Identity,
  type SceneMember,
  type SceneOutcome,
  type SceneRun,
  type SceneTryRequest,
} from '@nebulahome/contracts';
import { readTargetHouseRows, schema, type Database } from '@nebulahome/db';

import { entityScopes, isPermitted } from '../auth/permissions.js';

import { isAuditedCapability } from './commands.js';
import { nameRuns } from './scenes.js';

/**
 * How much longer than the apply's own deadline the API waits for `core`'s answer: a command sent
 * just before the deadline may take 11 seconds to be answered, the rollback after it has ten, and
 * so may the last command of the rollback; then the way back. Given up sooner, a lock that moved
 * would be left out of the audit log.
 */
const ANSWER_MARGIN_MS = 35_000;

/** What applying a scene needs beyond the database. */
export type ApplySceneOptions = {
  /** The bus client. */
  readonly client: BusClient;

  /** Who asked. */
  readonly identity: Identity;

  /** The request's trace id. */
  readonly traceId: string;

  /** How long the whole apply may take. */
  readonly deadlineMs: number;

  /**
   * Records a command the audit log must carry - a lock, today - once it has been accepted,
   * as the entity command route does for the same command sent by hand.
   */
  readonly recordCommand: (
    entityId: string,
    capability: CapabilityName,
    command: string,
  ) => Promise<void>;
};

/**
 * Asks `core` to send a scene's commands to what the caller may control.
 *
 * @param db - The database.
 * @param members - The scene's members.
 * @param request - Which scene, or which part of one being edited, and the commands' cause.
 * @param options - The bus, who asked, how long it may take, and where audited commands go.
 * @returns How each entity fared.
 * @throws {ConflictError} When the scene sets more entities than one may.
 */
async function askCore(
  db: Database,
  members: readonly SceneMember[],
  request: Pick<ApplySceneRequest, 'scene' | 'context'>,
  options: ApplySceneOptions,
): Promise<ApplySceneReply> {
  const { client, identity, deadlineMs, traceId, recordCommand } = options;
  const house = targetHouseFromRows(await readTargetHouseRows(db));
  const mayControl = [...ownersOf(members, house).keys()].filter((entityId) => {
    const entity = house.entities.get(entityId);

    return isPermitted(
      identity.permissions,
      'entity:control',
      entityScopes(entityId, entity?.areaKey ?? null, entity?.tagKeys ?? []),
    );
  });

  if (mayControl.length > MAX_SCENE_ENTITIES) {
    throw new ConflictError(
      `The scene sets ${String(mayControl.length)} entities; it may set at most ${String(MAX_SCENE_ENTITIES)}`,
    );
  }

  const reply = await client.request(
    busSubjects.service(CORE_SERVICE, CORE_APPLY_SCENE_METHOD),
    {
      ...request,
      mayControl,
      startedBy: { kind: 'manual', userId: identity.userId },
      deadlineMs,
    },
    applySceneReplySchema,
    // Expires: an apply reported as failed must not start late, once those before it are done.
    { traceId, timeoutMs: deadlineMs + ANSWER_MARGIN_MS, expires: true },
  );

  for (const { entityId, capability, command } of reply.sent) {
    if (isAuditedCapability(capability)) {
      // In order, as each was sent.
      // eslint-disable-next-line no-await-in-loop -- see above
      await recordCommand(entityId, capability, commandNameOf(command));
    }
  }

  return reply;
}

/**
 * Applies a scene, through `core`.
 *
 * Does not wait for devices to converge - an acknowledgement means the adapter accepted the
 * command, not that the device has reached its target.
 *
 * @param db - The database.
 * @param sceneId - Which scene.
 * @param options - The bus, who asked, how long it may take, and where audited commands go.
 * @returns The run, as the scene's history has it.
 * @throws {NotFoundError} When no scene has that id.
 * @throws {ConflictError} When it names something the house does not have.
 * @throws {DeviceUnavailableError} When `core` does not answer in time.
 */
export async function applyScene(
  db: Database,
  sceneId: string,
  options: ApplySceneOptions,
): Promise<SceneRun> {
  const [scene] = await db
    .select({ members: schema.registry.scenes.members })
    .from(schema.registry.scenes)
    .where(eq(schema.registry.scenes.id, sceneId))
    .limit(1);

  if (scene === undefined) {
    throw new NotFoundError('No scene has that id', { details: { id: sceneId } });
  }

  const { runId, time, outcome } = await askCore(
    db,
    sceneMembersSchema.parse(scene.members),
    { scene: { id: sceneId }, context: { type: 'scene', id: sceneId } },
    options,
  );
  const [run] = await nameRuns(db, [
    {
      ...outcome,
      // `core` always gives one for a saved scene.
      id: runId ?? randomUUID(),
      sceneId,
      time,
      startedBy: { kind: 'manual', userId: options.identity.userId },
    },
  ]);

  if (run === undefined) {
    throw new NotFoundError('No scene has that id', { details: { id: sceneId } });
  }

  return run;
}

/**
 * Tries some members of a scene as the editor holds them: the commands go out on behalf of who
 * asked, nothing is saved, and no history keeps it.
 *
 * @param db - The database.
 * @param body - The scene's members, and which to try.
 * @param options - The bus, who asked, how long it may take, and where audited commands go.
 * @returns How each entity fared.
 * @throws {ConflictError} When a member names something the house does not have.
 * @throws {DeviceUnavailableError} When `core` does not answer in time.
 */
export async function tryScene(
  db: Database,
  body: SceneTryRequest,
  options: ApplySceneOptions,
): Promise<SceneOutcome> {
  const { outcome } = await askCore(
    db,
    body.members,
    { scene: body, context: { type: 'user', id: options.identity.userId } },
    options,
  );

  return outcome;
}
