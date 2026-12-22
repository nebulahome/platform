/**
 * Entry point of `logger`.
 *
 * It starts before every service whose lines it reads, the database included, and stops after them.
 * So nothing here waits for the database or asserts its version: the database counts as away until
 * it answers, and the files hold the lines meanwhile.
 */
import { loadConfigOrExit, resolveDataLayout } from '@nebulahome/config';
import { EXIT_CODES } from '@nebulahome/contracts';
import { createDatabase } from '@nebulahome/db';
import { armShutdownTimeout, createLogger, guardProcess } from '@nebulahome/logging';

import { loggerEnvSchema, SERVICE_NAME } from './config.js';
import { ContainerOutput } from './destinations/console.js';
import { OwnLines } from './own-lines.js';
import { LoggerService } from './service.js';

/** How long a graceful shutdown is given before the process ends regardless. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

/** How long to wait for the database to answer, in seconds. */
const CONNECT_TIMEOUT_SECONDS = 3;

const config = loadConfigOrExit(loggerEnvSchema);
const output = new ContainerOutput();
const own = new OwnLines(output);
const logger = createLogger(
  { service: SERVICE_NAME, version: config.NEBULA_VERSION, level: config.LOG_LEVEL },
  own,
);

guardProcess(logger, 'The logger failed with an error it did not catch');

const layout = resolveDataLayout(config);
const database = createDatabase({
  connectionString: config.DATABASE_URL,
  applicationName: SERVICE_NAME,
  role: config.NEBULA_DB_ROLES === 'superuser' ? undefined : 'nebula_logger',
  maxConnections: 1,
  connectTimeoutSeconds: CONNECT_TIMEOUT_SECONDS,
});
const service = new LoggerService({
  logsDir: layout.logs,
  stateDir: layout.logsState,
  db: database.db,
  logger,
  output,
  own,
});

service.start();
logger.info('Following the services');

let isStopping = false;

/**
 * Stops the service.
 *
 * @param signal - Which signal asked for it.
 */
function shutdown(signal: string): void {
  if (isStopping) {
    return;
  }

  isStopping = true;
  logger.info({ signal }, 'Shutting down');

  const timeout = armShutdownTimeout(logger, SHUTDOWN_TIMEOUT_MS);

  void (async (): Promise<void> => {
    try {
      await service.stop();
      await database.close(1);
    } catch (error: unknown) {
      logger.error({ err: error }, 'Shutdown did not complete cleanly');
    } finally {
      clearTimeout(timeout);
      process.exit(EXIT_CODES.SUCCESS);
    }
  })();
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    shutdown(signal);
  });
}
