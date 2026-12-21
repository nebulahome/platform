/**
 * Removing a container with the volumes nobody named.
 *
 * Docker removes the anonymous volumes it made with a container, but not one the container was given
 * by name - and an update does exactly that, so that the data follows (`domain/recreate.ts`). Such a
 * volume then has no container left that knows it, and would stay on the disk for good.
 */
import type { PlatformLogger } from '@nebulahome/logging';

import type { DockerEngine } from '../docker/engine.js';
import { isAnonymousVolume } from '../domain/volumes.js';

/**
 * Removes a container, running or not, and its anonymous volumes.
 *
 * @param engine - The engine.
 * @param id - The container's id or name.
 * @param logger - Where a volume that would not go is said: it is clutter, not a failure.
 * @returns Once they are gone.
 */
export async function removeWithVolumes(
  engine: Pick<DockerEngine, 'inspectContainer' | 'removeContainer' | 'removeVolume'>,
  id: string,
  logger: PlatformLogger,
): Promise<void> {
  const { Mounts: mounts } = await engine.inspectContainer(id);

  await engine.removeContainer(id, true);
  await Promise.all(
    mounts.map(async (mount) => {
      if (mount.Type === 'volume' && mount.Name !== undefined && isAnonymousVolume(mount.Name)) {
        await engine.removeVolume(mount.Name).catch((error: unknown) => {
          logger.warn({ err: error, volume: mount.Name }, 'Could not remove an anonymous volume');
        });
      }
    }),
  );
}
