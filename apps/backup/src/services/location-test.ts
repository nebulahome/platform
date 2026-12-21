/**
 * Trying a location, one step at a time: can the server be reached, will it let us in, can a
 * file be written there. A step that fails says why in words, and the ones after it are not
 * tried - they would only repeat it.
 *
 * Each step has its own limit, so the whole fits in the 60 s the bus gives a slow request.
 */
import { stat } from 'node:fs/promises';
import path from 'node:path';

import {
  errorMessage,
  localPathProblem,
  type BACKUP_TEST_STEPS,
  type BackupLocationTestResult,
} from '@nebulahome/contracts';

import {
  openLocation,
  type LocationTarget,
  type OpenDependencies,
} from '../transports/open-location.js';
import { reachHost } from '../transports/reach.js';
import type { LocationSession } from '../transports/session.js';

/** How long mounting, or signing in, and writing a small file may each take. */
const STEP_TIMEOUT_MS = 20_000;

/** One step of a try. */
type TestStep = BackupLocationTestResult['steps'][number];

/** A step's name. */
type StepId = (typeof BACKUP_TEST_STEPS)[number];

/** The steps, in the order they are tried. */
const ORDER: readonly StepId[] = ['reach', 'authenticate', 'write'];

/** The port each kind of network location answers on, when it has no choice. */
const PORTS = { smb: 445, nfs: 2049 } as const;

/**
 * Gives a promise a limit.
 *
 * @param work - What is awaited.
 * @param timeoutMs - How long it may take.
 * @param message - What the failure says.
 * @returns What the work returned.
 * @throws {Error} With the message, when it took longer.
 */
async function within<T>(work: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      work,
      new Promise<never>((resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(message));
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The folder a backup would be written in, as it is shown beside the last step.
 *
 * @param target - The location.
 * @returns The folder: `/` for the top of a share or a server.
 */
function folderOf(target: Exclude<LocationTarget, { kind: 'system' }>): string {
  if (target.kind === 'local') {
    return target.path;
  }

  const inside = target.path.split('/').filter((part) => part !== '' && part !== '.');

  return `/${inside.join('/')}`;
}

/**
 * Whether the folder of a local location is there, or the one it would be made in.
 *
 * @param folder - The folder.
 * @returns True when it is.
 */
async function canBeMade(folder: string): Promise<boolean> {
  for (const candidate of [folder, path.posix.dirname(folder)]) {
    // eslint-disable-next-line no-await-in-loop -- the folder, then the one above it.
    if ((await stat(candidate).catch(() => null))?.isDirectory() === true) {
      return true;
    }
  }

  return false;
}

/**
 * Tries a location: reaches it, signs in, writes a small file and removes it.
 *
 * @param target - Where it writes, its password in clear.
 * @param dependencies - See {@link OpenDependencies}.
 * @returns How each step went, and what the location said about itself.
 */
export async function checkLocation(
  target: Exclude<LocationTarget, { kind: 'system' }>,
  dependencies: OpenDependencies,
): Promise<BackupLocationTestResult> {
  const steps: TestStep[] = [];

  /**
   * Ends the try at a step that failed: the steps after it are skipped.
   *
   * @param id - The step.
   * @param error - What went wrong.
   * @returns The result.
   */
  const fail = (id: StepId, error: unknown): BackupLocationTestResult => {
    const message = errorMessage(error);

    for (const each of ORDER.slice(steps.length)) {
      steps.push(
        each === id
          ? { id, status: 'failed', detail: null, message }
          : { id: each, status: 'skipped', detail: null, message: null },
      );
    }

    return {
      isReachable: false,
      message,
      freeBytes: null,
      archiveCount: null,
      steps,
      totalBytes: null,
    };
  };

  try {
    if (target.kind === 'local') {
      const problem = localPathProblem(target.path, dependencies.dataDirectory);

      if (problem !== null) {
        throw new Error(problem);
      }

      if (!(await canBeMade(target.path))) {
        throw new Error('The folder is not there, and nor is the one it would be made in.');
      }

      steps.push({ id: 'reach', status: 'ok', detail: null, message: null });
    } else {
      const port =
        target.kind === 'ftp'
          ? (target.port ?? (target.security === 'implicit' ? 990 : 21))
          : PORTS[target.kind];
      const ms = await reachHost(target.host, port);

      steps.push({ id: 'reach', status: 'ok', detail: `${String(ms)} ms`, message: null });
    }
  } catch (error: unknown) {
    return fail('reach', error);
  }

  let session: LocationSession;

  try {
    session = await openLocation(target, {
      ...dependencies,
      timeoutMs: Math.min(dependencies.timeoutMs, STEP_TIMEOUT_MS),
    });
    steps.push(
      target.kind === 'local'
        ? { id: 'authenticate', status: 'skipped', detail: null, message: null }
        : { id: 'authenticate', status: 'ok', detail: null, message: null },
    );
  } catch (error: unknown) {
    // A local folder has no sign-in: being unable to open it is being unable to write there.
    if (target.kind === 'local') {
      steps.push({ id: 'authenticate', status: 'skipped', detail: null, message: null });

      return fail('write', error);
    }

    return fail('authenticate', error);
  }

  try {
    await within(
      session.probe(),
      STEP_TIMEOUT_MS,
      `The location did not take a small file within ${String(STEP_TIMEOUT_MS / 1000)} s.`,
    );

    const [archives, freeBytes, totalBytes] = await Promise.all([
      session.list(),
      session.freeBytes(),
      session.totalBytes(),
    ]);

    steps.push({ id: 'write', status: 'ok', detail: folderOf(target), message: null });

    return {
      isReachable: true,
      message: null,
      freeBytes,
      archiveCount: archives.length,
      steps,
      totalBytes,
    };
  } catch (error: unknown) {
    return fail('write', error);
  } finally {
    await session.close();
  }
}
