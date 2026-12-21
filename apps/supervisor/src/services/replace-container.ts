/**
 * Replacing a container with one made the same way on another image.
 *
 * The old container is renamed, not removed, until the new one runs: a new container that cannot
 * be made or started, or does not stay up (`wait-until-up.ts`), gives its name back, and the old
 * one is started again, as it was. Only once the new one is up is the old removed - its volumes
 * stay, since the new container mounts them - and then its image, when nothing else uses it
 * (`remove-unused-image.ts`). A supervisor that dies in between finds the one set aside by its name
 * when it starts again (`leftovers.ts`).
 */
import { UpstreamError, type JsonObject } from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { DockerEngine } from '../docker/engine.js';
import { asideNameOf } from '../domain/container-name.js';
import type { ExtraNetwork } from '../domain/recreate.js';

import { removeUnusedImage } from './remove-unused-image.js';
import { waitUntilUp } from './wait-until-up.js';

/** How long a new container without a health check must keep running before the old one goes. */
const SETTLE_MS = 10_000;

/** How long its health check is waited for: one that needs longer is taken as up. */
const HEALTH_TIMEOUT_MS = 2 * 60_000;

/** What a replacement needs. */
export type ReplaceOptions = {
  readonly engine: DockerEngine;
  readonly logger: PlatformLogger;

  /** The container being replaced. */
  readonly id: string;
  readonly name: string;

  /** Whether it was running: the new one is started only then. */
  readonly wasRunning: boolean;

  /** The new container's configuration. */
  readonly body: JsonObject;

  /** Networks the new container joins after it is made. */
  readonly networks?: readonly ExtraNetwork[];

  /** How long a started container must keep running; 10 seconds when not said. */
  readonly settleMs?: number;
};

/**
 * Replaces a container.
 *
 * @param options - The engine, the old container, and how the new one is made.
 * @returns The new container's id.
 * @throws {Error} What went wrong, once the old container has been put back.
 */
export async function replaceContainer(options: ReplaceOptions): Promise<string> {
  const { engine, logger, name } = options;
  const aside = asideNameOf(name);
  const { Image: oldImage } = await engine.inspectContainer(options.id);

  await engine.renameContainer(options.id, aside);

  let created: string | null = null;

  try {
    if (options.wasRunning) {
      await engine.control(options.id, 'stop');
    }

    created = await engine.createContainer(name, options.body);

    const id = created;

    await Promise.all(
      (options.networks ?? []).map(async (network) =>
        engine.connectNetwork(network.name, id, network.aliases),
      ),
    );

    if (options.wasRunning) {
      await engine.control(created, 'start');

      // A new image that crashes would otherwise leave nothing to go back to.
      const failure = await waitUntilUp(engine, created, {
        settleMs: options.settleMs ?? SETTLE_MS,
        healthTimeoutMs: HEALTH_TIMEOUT_MS,
        isSlowStartAccepted: true,
      });

      if (failure !== null) {
        throw new UpstreamError(`${name} on its new image did not start: ${failure}`, {
          details: { container: name },
        });
      }
    }
  } catch (error: unknown) {
    logger.warn(
      { err: error, container: name },
      'Could not replace the container; putting it back',
    );

    if (created !== null) {
      // With the volumes its image asked for and the old container did not have.
      await engine.removeContainer(created, true).catch((cleanup: unknown) => {
        logger.error({ err: cleanup, container: name }, 'Could not remove the failed replacement');
      });
    }

    // Started under the name it was set aside with when its own is still taken: running matters more,
    // and the next start gives it back (`leftovers.ts`).
    await engine.renameContainer(options.id, name).catch((renaming: unknown) => {
      logger.error(
        { err: renaming, container: name },
        'Could not give the container its name back',
      );
    });

    if (options.wasRunning) {
      await engine.control(options.id, 'start');
    }

    throw error;
  }

  await engine.removeContainer(options.id).catch((error: unknown) => {
    // The new container runs; the old one left behind is clutter, not a failure.
    logger.warn({ err: error, container: aside }, 'Could not remove the replaced container');
  });
  // Left when the new container runs on the same image: it is in use.
  await removeUnusedImage(engine, oldImage, logger);

  return created;
}
