/**
 * Entry point of `netwatch`.
 *
 * The same order as every service: the environment, the bus - retried until it is there - then the work. It runs
 * as root in the container, the one process that touches the kernel's firewall. It is not in the health check:
 * when it stops, Nebula works on and the firewall page says so (HANDOFF_FIREWALL.md §6.3.2).
 */
import { BusClient, connectBus, followLogPolicy } from '@nebulahome/bus';
import { loadConfigOrExit, resolveDataLayout } from '@nebulahome/config';
import { EXIT_CODES } from '@nebulahome/contracts';
import { createDatabase } from '@nebulahome/db';
import { armShutdownTimeout, createLogger, guardProcess } from '@nebulahome/logging';

import { SERVICE_NAME, netwatchEnvSchema } from './config.js';
import { NetwatchService } from './service.js';

/** How long a graceful shutdown is given before the process ends regardless. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

/** Signals that mean "stop". */
const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/**
 * Starts the service and keeps it running until it is asked to stop.
 *
 * @returns A promise that settles once the service is watching.
 */
async function start(): Promise<void> {
  const config = loadConfigOrExit(netwatchEnvSchema);
  const logger = createLogger({
    service: SERVICE_NAME,
    version: config.NEBULA_VERSION,
    level: config.LOG_LEVEL,
    pretty: config.NODE_ENV === 'development',
  });

  guardProcess(logger, 'Netwatch failed with an error it did not catch');

  const startupAbort = new AbortController();

  for (const signal of SHUTDOWN_SIGNALS) {
    process.once(signal, () => {
      startupAbort.abort();
    });
  }

  const bus = await connectBus({
    url: config.NATS_URL,
    name: SERVICE_NAME,
    logger,
    signal: startupAbort.signal,
  });
  const client = new BusClient({ transport: bus.transport, source: SERVICE_NAME, logger });

  followLogPolicy(client, logger, { kind: 'service', id: SERVICE_NAME });

  // The rules, read with a role that can only read them; no pool to speak of: a reading now and then.
  const database =
    config.DATABASE_URL === undefined
      ? undefined
      : createDatabase({
          connectionString: config.DATABASE_URL,
          applicationName: SERVICE_NAME,
          role: config.NEBULA_DB_ROLES === 'superuser' ? undefined : 'nebula_netwatch',
          maxConnections: 2,
        });
  const layout = resolveDataLayout(config);
  const service = new NetwatchService({
    config,
    client,
    logger,
    db: database?.db,
    geoipDir: layout.geoip,
    stateDir: layout.netwatch,
  });

  await service.start();

  let isStopping = false;

  /**
   * Stops everything. The kernel's table is left in place: a stop must not open the server (U19).
   *
   * @param signal - Which signal asked for it.
   */
  const shutdown = (signal: string): void => {
    if (isStopping) {
      return;
    }

    isStopping = true;
    logger.info({ signal }, 'Shutting down');

    const timeout = armShutdownTimeout(logger, SHUTDOWN_TIMEOUT_MS);

    void (async (): Promise<void> => {
      try {
        service.stop();
        await client.drain();
        await database?.close();
      } catch (error: unknown) {
        logger.error({ err: error }, 'Shutdown did not complete cleanly');
      } finally {
        clearTimeout(timeout);
        process.exit(EXIT_CODES.SUCCESS);
      }
    })();
  };

  for (const signal of SHUTDOWN_SIGNALS) {
    process.once(signal, () => {
      shutdown(signal);
    });
  }
}

await start();
