/**
 * The scene engine: applying a scene from `core`, for the API's Apply button and for an
 * automation's "Apply a scene" block alike; and trying a part of one being edited.
 *
 * Reads the scene fresh, works out which entity is sent what against the house as it is now
 * (`domain/scene-apply.ts`), and sends through the same dispatcher as every other command in
 * `core`, carrying the cause the caller gave so history can say why the light moved. A scene that
 * was saved keeps a row of how it went, and every open page is told.
 */
import { randomUUID } from 'node:crypto';

import type { BusClient } from '@nebulahome/bus';
import {
  busSubjects,
  ConflictError,
  MAX_SCENE_ENTITIES,
  NotFoundError,
  referencesOfScene,
  sceneMemberKey,
  type ApplySceneReply,
  type AutomationRunTrigger,
  type CapabilityName,
  type ChangeContext,
  type EntityId,
  type JsonObject,
  type OnFailure,
  type SceneMember,
  type SceneOutcome,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import type { EntityDirectory } from '../domain/entity-directory.js';
import type { EntityRegistry } from '../domain/entity-registry.js';
import { sendToMembers } from '../domain/fan-out.js';
import { missingWords, type HouseIndex } from '../domain/house-index.js';
import { sceneResultOf, sceneWork } from '../domain/scene-apply.js';
import { loadScene, type SceneRef } from '../persistence/scene-loader.js';

import type { CommandDispatcher } from './command-dispatch.js';

/** What the scene engine needs. */
export type SceneEngineOptions = {
  readonly db: Database;
  readonly client: Pick<BusClient, 'publish'>;

  /** The live states, snapshotted before an apply for its rollback. */
  readonly registry: EntityRegistry;

  /** What each entity can do, and which one it is commanded as. */
  readonly directory: EntityDirectory;

  /** Who is in each room and under each tag. */
  readonly house: HouseIndex;

  /** How commands go out. */
  readonly dispatcher: CommandDispatcher;

  readonly logger: PlatformLogger;
};

/** One apply. */
export type SceneApplyRequest = {
  /** The entities whoever asks may command; all of them for an automation. */
  readonly mayControl?: readonly string[];

  /** What applied it, for its history. */
  readonly startedBy: AutomationRunTrigger;

  /** The cause the commands carry. */
  readonly context: ChangeContext;

  readonly traceId: string;

  /** How long the apply may take; a rollback after it has its own time. */
  readonly deadlineMs: number;

  /** Abandons the apply between commands: a run cancelled or out of time. */
  readonly signal?: AbortSignal;
};

/** What to send, whether it comes from a saved scene or from one being edited. */
type SceneDocument = {
  readonly members: readonly SceneMember[];
  readonly onFailure: OnFailure;
  readonly only?: readonly string[];
};

/** Applies scenes. */
export class SceneEngine {
  readonly #options: SceneEngineOptions;

  /**
   * Builds the engine.
   *
   * @param options - See {@link SceneEngineOptions}.
   */
  public constructor(options: SceneEngineOptions) {
    this.#options = options;
  }

  /**
   * Applies one saved scene, and keeps how it went.
   *
   * @param ref - Which scene, by id or key.
   * @param request - Who is applying it, what they may command, and how long it may take.
   * @returns How each entity fared, with what was sent.
   * @throws {NotFoundError} When there is no such scene.
   * @throws {ConflictError} When it names something the house does not have, or sets too much.
   */
  public async apply(ref: SceneRef, request: SceneApplyRequest): Promise<ApplySceneReply> {
    const { db, client, logger } = this.#options;
    const scene = await loadScene(db, ref);

    if (scene === undefined) {
      throw new NotFoundError('No scene has that id', { details: { ...ref } });
    }

    const reply = await this.#send(scene, request);
    const runId = randomUUID();

    try {
      await db.insert(schema.history.sceneRuns).values({
        id: runId,
        time: reply.time,
        sceneId: scene.id,
        startedBy: request.startedBy,
        ...reply.outcome,
      });
      client.publish(busSubjects.libraryEvent(), { kind: 'scenes' });
    } catch (error: unknown) {
      // The lights have already moved: that it could not be written down does not undo it.
      logger.warn({ err: error, scene: scene.key }, 'Could not keep how a scene was applied');
    }

    logger.info(
      { scene: scene.key, result: reply.outcome.result, cause: request.startedBy.kind },
      'Applied a scene',
    );

    return { ...reply, runId };
  }

  /**
   * Tries some members of a scene being edited. Nothing is put back and nothing is recorded:
   * somebody is watching.
   *
   * @param members - All the scene's members, which decide together who sets what.
   * @param only - The keys of those to send.
   * @param request - Who is trying it, what they may command, and how long it may take.
   * @returns How each entity fared, with what was sent.
   * @throws {ConflictError} When one names something the house does not have.
   */
  public async try(
    members: readonly SceneMember[],
    only: readonly string[],
    request: SceneApplyRequest,
  ): Promise<ApplySceneReply> {
    return this.#send({ members, only, onFailure: 'partial' }, request);
  }

  /**
   * Sends a scene's commands.
   *
   * @param document - What to send.
   * @param request - Who for, and how long it may take.
   * @returns How it went; no run recorded.
   */
  async #send(document: SceneDocument, request: SceneApplyRequest): Promise<ApplySceneReply> {
    const { directory, house, registry, dispatcher, logger } = this.#options;
    const only = document.only === undefined ? undefined : new Set(document.only);
    /**
     * The entity one is commanded as, when it is linked to another.
     *
     * @param entityId - The entity.
     * @returns Its holder, or itself.
     */
    const holderOf = (entityId: string): string =>
      directory.resolve(entityId as EntityId)?.entityId ?? entityId;
    const work = sceneWork(document.members, house.house, {
      holderOf,
      only,
      mayControl:
        request.mayControl === undefined ? undefined : new Set(request.mayControl.map(holderOf)),
    });
    // A member tried alone is not held up by another that is missing something.
    const missing = missingWords(
      referencesOfScene(
        document.members.filter(
          (member) => only === undefined || only.has(sceneMemberKey(member.target)),
        ),
      ),
      house.house,
      (entityId) => directory.get(entityId as EntityId) !== undefined,
    );

    if (missing !== '') {
      throw new ConflictError(`The scene names things that do not exist: ${missing}`, {
        details: { missing },
      });
    }

    if (work.length > MAX_SCENE_ENTITIES) {
      throw new ConflictError(
        `The scene sets ${String(work.length)} entities; it may set at most ${String(MAX_SCENE_ENTITIES)}`,
      );
    }

    const time = new Date();
    const inTime = AbortSignal.any([
      AbortSignal.timeout(request.deadlineMs),
      ...(request.signal === undefined ? [] : [request.signal]),
    ]);
    const outcomes = await sendToMembers(work, document.onFailure, {
      /**
       * What an entity can do.
       *
       * @param entityId - The entity.
       * @returns Its capabilities, or undefined when it is not registered.
       */
      capabilitiesOf: (entityId) => {
        const record = directory.get(entityId as EntityId);

        return record === undefined ? undefined : new Set(record.capabilities.keys());
      },
      /**
       * The limits it declared for one of them.
       *
       * @param entityId - The entity.
       * @param capability - Which.
       * @returns Its params, or undefined.
       */
      paramsOf: (entityId, capability) =>
        directory.get(entityId as EntityId)?.capabilities.get(capability),
      /**
       * Its state now.
       *
       * @param entityId - The entity.
       * @returns The state, or undefined when it never reported.
       */
      snapshot: (entityId) => registry.get(entityId as EntityId)?.state,
      /**
       * Sends one command through the dispatcher, carrying the apply's cause.
       *
       * @param entityId - The entity.
       * @param step - The command.
       * @param undoing - Ends a rollback, which has its own time after the scene's is up.
       */
      send: async (entityId, step, undoing) => {
        const signal = undoing ?? inTime;

        if (signal.aborted) {
          throw new Error('The scene ran out of time');
        }

        await dispatcher.dispatch({
          entityId: entityId as EntityId,
          capability: step.capability as CapabilityName,
          command: step.params as JsonObject,
          context: request.context,
          traceId: request.traceId,
          logger,
          signal,
        });
      },
    });
    const memberOf = new Map(work.map((entry) => [entry.entityId, entry.member]));
    const outcome: SceneOutcome = {
      result: sceneResultOf(outcomes),
      durationMs: Date.now() - time.getTime(),
      entities: outcomes.map(({ entityId, result, detail, error }) => ({
        entityId,
        member: memberOf.get(entityId) ?? entityId,
        result,
        ...(detail === undefined ? {} : { detail }),
        ...(error === undefined ? {} : { error }),
      })),
    };

    return {
      runId: null,
      time,
      outcome,
      sent: outcomes.flatMap(({ entityId, sent }) =>
        sent.map((step) => ({
          entityId: entityId as EntityId,
          capability: step.capability as CapabilityName,
          command: step.params as JsonObject,
        })),
      ),
    };
  }
}
