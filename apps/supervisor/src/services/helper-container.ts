/**
 * The containers made for one job and removed after it: the copies of an update's volumes, and the
 * reading and writing of a backup's.
 *
 * They are made of the platform's own image, which has a shell and is on the machine already. That
 * image declares three volumes, and Docker makes an anonymous one for each a container does not
 * mount: a helper is always removed with them, or every copy would leave three behind.
 */
import { randomUUID } from 'node:crypto';

import { PLATFORM_LABEL, UpstreamError, type JsonObject } from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { DockerEngine } from '../docker/engine.js';
import { parseLogs } from '../domain/log-frames.js';
import { HELPER_LABEL } from '../domain/system.js';

/** How many of a helper's last lines an error carries. */
const FAILURE_LINES = 3;

/** What a helper is made of. */
export type HelperSpec = {
  readonly image: string;

  /** The installation it works for, or `updater` during the platform's own update. */
  readonly owner: string;

  /** What it runs with `sh -c`, once started. */
  readonly script: string;

  /** Its side of the host: the mounts it works on. */
  readonly hostConfig: JsonObject;
};

/** What making a helper takes. */
export type HelperContext = {
  readonly engine: Pick<DockerEngine, 'createContainer' | 'removeContainer'>;
  readonly logger: PlatformLogger;
};

/** What running one takes besides. */
export type HelperRunner = {
  readonly engine: Pick<DockerEngine, 'control' | 'wait' | 'logs'>;
};

/**
 * Uses a helper, made but not started, and removes it after.
 *
 * @param context - The engine and the logger.
 * @param spec - What it is made of.
 * @param use - What to do with its id.
 * @returns What `use` gave.
 */
export async function withHelper<TResult>(
  context: HelperContext,
  spec: HelperSpec,
  use: (id: string) => Promise<TResult>,
): Promise<TResult> {
  const { engine, logger } = context;
  const id = await engine.createContainer(`nebulahome-helper-${randomUUID().slice(0, 8)}`, {
    Image: spec.image,
    Entrypoint: ['sh', '-c'],
    Cmd: [spec.script],
    // The platform's own: listed as a system container, never a device.
    Labels: { [PLATFORM_LABEL]: 'true', [HELPER_LABEL]: spec.owner },
    NetworkDisabled: true,
    HostConfig: { ...spec.hostConfig, NetworkMode: 'none' },
  });

  try {
    return await use(id);
  } finally {
    await engine.removeContainer(id, true).catch((error: unknown) => {
      logger.warn({ err: error, container: id }, 'Could not remove a helper container');
    });
  }
}

/**
 * Starts a helper and waits for its script to end.
 *
 * @param context - The engine.
 * @param id - The helper.
 * @param what - What it does, for the error: `Copying the data`.
 * @throws {UpstreamError} When the script fails, with the last lines it wrote: the code alone tells
 *   the owner nothing of a full disk.
 */
export async function runHelper(context: HelperRunner, id: string, what: string): Promise<void> {
  const { engine } = context;

  await engine.control(id, 'start');

  const code = await engine.wait(id);

  if (code === 0) {
    return;
  }

  const said = await engine.logs(id, FAILURE_LINES).then(
    (bytes) =>
      parseLogs(bytes, false)
        .map((line) => line.text)
        .join(' '),
    () => '',
  );

  throw new UpstreamError(
    `${what} exited with ${String(code)}${said === '' ? '' : `: ${said.slice(0, 500)}`}`,
    { details: { code } },
  );
}
