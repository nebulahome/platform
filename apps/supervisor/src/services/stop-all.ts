/**
 * Stopping several containers before a restore swaps the folders they keep their data in.
 */
import { UpstreamError } from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { DockerEngine } from '../docker/engine.js';

/**
 * Stops containers, every one asked although another did not stop.
 *
 * @param engine - The engine.
 * @param names - The containers.
 * @param logger - Where each that did not stop is said.
 * @throws {UpstreamError} Naming those still running: a restore must not go on under them.
 */
export async function stopAll(
  engine: Pick<DockerEngine, 'control'>,
  names: readonly string[],
  logger: PlatformLogger,
): Promise<void> {
  const failed: string[] = [];

  for (const name of names) {
    try {
      // eslint-disable-next-line no-await-in-loop -- one at a time, so the log says which failed
      await engine.control(name, 'stop');
    } catch (error: unknown) {
      logger.error({ err: error, container: name }, 'Could not stop a container');
      failed.push(name);
    }
  }

  if (failed.length > 0) {
    throw new UpstreamError(`Could not stop ${failed.join(', ')}`, { details: { names: failed } });
  }
}
