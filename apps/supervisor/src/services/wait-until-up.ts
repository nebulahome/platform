/**
 * Waiting for a container just started to show it stays up: what decides whether an update is kept
 * or undone, for the platform's own container as for any other.
 */
import { setTimeout as delay } from 'node:timers/promises';

import type { DockerEngine } from '../docker/engine.js';

/** How often the container is looked at. */
const LOOK_EVERY_MS = 1000;

/** How a container is judged. */
export type WaitUntilUpOptions = {
  /** How long one without a health check must keep running. */
  readonly settleMs: number;

  /** How long a health check has to say healthy. */
  readonly healthTimeoutMs: number;

  /**
   * Whether one whose health check still says it is starting by then is taken as up: for the
   * owner's containers, whose images may ask for a long start. Refused when not said.
   */
  readonly isSlowStartAccepted?: boolean;

  /**
   * How many times it may have been restarted: none for a container just made, which is crashing
   * then; any number for one that has run before.
   */
  readonly allowedRestarts?: number;

  /** How often it is looked at; a second when not said. */
  readonly pollMs?: number;
};

/**
 * Waits for a container to be healthy or, when it has no health check, to keep running a while.
 *
 * It fails at the first sign: a container that stops, that Docker starts again - a crash loop shows
 * as running between two crashes - or whose health check gives up.
 *
 * @param engine - The engine.
 * @param id - The container's id or name.
 * @param options - How long it is given.
 * @returns Why it is not up; null when it is.
 */
export async function waitUntilUp(
  engine: Pick<DockerEngine, 'inspectContainer'>,
  id: string,
  options: WaitUntilUpOptions,
): Promise<string | null> {
  const startedAt = Date.now();

  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- one look after another, until it is clear
    const { State: state, RestartCount: restarts = 0 } = await engine.inspectContainer(id);
    const health = state.Health?.Status;
    const waitedMs = Date.now() - startedAt;

    if (state.Status !== 'running' || restarts > (options.allowedRestarts ?? 0)) {
      return `it did not stay running (${state.Status}, restarted ${String(restarts)} times)`;
    }

    if (health === 'unhealthy') {
      return 'its health check says it is unhealthy';
    }

    if (health === 'healthy') {
      return null;
    }

    if (health === 'starting') {
      if (waitedMs >= options.healthTimeoutMs) {
        if (options.isSlowStartAccepted === true) {
          return null;
        }

        return `it was not healthy after ${String(Math.round(options.healthTimeoutMs / 1000))} seconds`;
      }
    } else if (waitedMs >= options.settleMs) {
      return null;
    }

    // eslint-disable-next-line no-await-in-loop -- see above
    await delay(options.pollMs ?? LOOK_EVERY_MS);
  }
}
