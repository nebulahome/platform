/**
 * The subject the API applies a scene on.
 *
 * The API checks who pressed Apply and which entities they may command; `core` sends to no other.
 * Served a few at a time: an apply waits on every member's acknowledgement, and one scene of
 * slow lamps must not hold another scene's apply behind it.
 */
import type { BusClient, BusSubscription, MessageContext } from '@nebulahome/bus';
import {
  applySceneRequestSchema,
  busSubjects,
  CORE_APPLY_SCENE_METHOD,
  CORE_SERVICE,
  type ApplySceneReply,
  type ApplySceneRequest,
} from '@nebulahome/contracts';

import type { SceneEngine } from './scene-engine.js';

/** How many scenes may be applying at once. */
const APPLY_CONCURRENCY = 4;

/** What the scene service needs. */
export type SceneServiceOptions = {
  readonly client: BusClient;
  readonly engine: SceneEngine;
};

/**
 * Serves the subject the API applies scenes on.
 *
 * @param options - The bus client and the engine.
 * @returns The subscription, to unsubscribe on shutdown.
 */
export function startSceneService(options: SceneServiceOptions): BusSubscription {
  return options.client.serve(
    busSubjects.service(CORE_SERVICE, CORE_APPLY_SCENE_METHOD),
    applySceneRequestSchema,

    /**
     * Applies one scene, or tries some members of one being edited.
     *
     * @param request - Which, what may be commanded, the cause and the deadline.
     * @param context - The request's envelope, for its trace id.
     * @returns How each entity fared.
     */
    async (request: ApplySceneRequest, context: MessageContext): Promise<ApplySceneReply> => {
      const { scene, ...rest } = request;
      const how = { ...rest, traceId: context.header.traceId };

      return 'id' in scene
        ? options.engine.apply({ id: scene.id }, how)
        : options.engine.try(scene.members, scene.only, how);
    },
    { concurrency: APPLY_CONCURRENCY },
  );
}
