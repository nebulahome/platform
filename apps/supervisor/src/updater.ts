/**
 * Entry point of the throwaway updater container (ARCHITECTURE.md 14).
 *
 * The supervisor starts it from the new image when the owner updates Nebula Home: it replaces the
 * platform's container, or puts the old one back (`services/platform-updater.ts`), writes how it
 * ended to the data folder, and removes itself. Until then Docker starts it again whenever it ends,
 * so that a power cut half-way does not leave the house without a platform.
 */
import os from 'node:os';

import { loadConfigOrExit } from '@nebulahome/config';
import { EXIT_CODES } from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';

import { updaterEnvSchema } from './config.js';
import { DockerEngine } from './docker/engine.js';
import { updatePlatform } from './services/platform-updater.js';

const config = loadConfigOrExit(updaterEnvSchema);
const logger = createLogger({
  service: 'updater',
  version: config.NEBULA_VERSION,
  level: config.LOG_LEVEL,
  pretty: false,
});
const engine = new DockerEngine({
  socketPath: config.SUPERVISOR_DOCKER_SOCKET,
  timeoutMs: config.SUPERVISOR_DOCKER_TIMEOUT_MS,
});
// A container's host name is its own short id, when nobody gave it another.
const updaterId = os.hostname();

await engine.negotiate();

const outcome = await updatePlatform({
  engine,
  logger,
  updaterId,
  targetId: config.NEBULA_UPDATER_TARGET,
  image: config.NEBULA_UPDATER_IMAGE,
  fromVersion: config.NEBULA_UPDATER_FROM,
  toVersion: config.NEBULA_UPDATER_TO,
  dataDir: config.NEBULA_UPDATER_DATA,
});

if (outcome !== null) {
  logger.info(outcome, 'The update ended');
}

// The last thing it does: Docker ends this process with it.
await engine.removeContainer(updaterId, true).catch((error: unknown) => {
  logger.error({ err: error }, 'The updater could not remove itself');
});
process.exitCode =
  outcome === null || outcome.status === 'success'
    ? EXIT_CODES.SUCCESS
    : EXIT_CODES.UNHANDLED_ERROR;
