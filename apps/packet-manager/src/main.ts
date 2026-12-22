/**
 * Entry point of the `packet-manager` service.
 *
 * The same order as every service: the environment, the schema version, the bus - retried until it
 * is there - then the packages, read and started in order, and the methods served. On a signal
 * every package's process is stopped before the service leaves, so none is left behind with no
 * one to restart it.
 */
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { BusClient, connectBus, followLogPolicy } from '@nebulahome/bus';
import { loadConfigOrExit, notifyReady, resolveDataLayout } from '@nebulahome/config';
import { ERROR_CODES, EXIT_CODES, isNebulaError } from '@nebulahome/contracts';
import { assertSchemaVersion, createDatabase, secretsKeyFrom } from '@nebulahome/db';
import { armShutdownTimeout, createLogger, guardProcess } from '@nebulahome/logging';

import { servePacketManager } from './bus-service.js';
import {
  INTEGRATION_RUNTIME_VERSION,
  integrationIndexUrlOf,
  localIntegrationsDirectory,
  localPackagesDirectory,
  packageIndexUrlOf,
  packetManagerEnvSchema,
  SERVICE_NAME,
} from './config.js';
import { createLineRelay } from './domain/line-relay.js';
import { IntegrationManager } from './integrations/integration-manager.js';
import { PackageManager } from './packages/package-manager.js';
import { databaseHubInstallationStore } from './persistence/hub-installations.js';
import { databasePackageStore } from './persistence/packages.js';
import { readChannel } from './persistence/update-settings.js';
import { ArchiveStore } from './services/archives.js';
import { CommunityHubClient } from './services/hub-client.js';
import { HubReporter } from './services/hub-reporter.js';
import { IntegrationIndexClient, PackageIndexClient } from './services/index-client.js';
import { removeInstallLeftovers } from './services/installer.js';
import { LocalIntegrationReleases, LocalPackageReleases } from './services/local-releases.js';
import { UpdateRunner } from './services/update-runner.js';

/** How long a graceful shutdown is given before the process ends regardless. */
const SHUTDOWN_TIMEOUT_MS = 20_000;

/** Signals that mean "stop". */
const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/** How long a shutdown waits for the install reports still waiting to go. */
const REPORT_FLUSH_MS = 2000;

/**
 * Starts the service and keeps it running until it is asked to stop.
 *
 * @returns A promise that settles once the service is serving.
 */
async function start(): Promise<void> {
  const config = loadConfigOrExit(packetManagerEnvSchema);
  const logger = createLogger({
    service: SERVICE_NAME,
    version: config.NEBULA_VERSION,
    level: config.LOG_LEVEL,
    pretty: config.NODE_ENV === 'development',
  });

  guardProcess(logger, 'The packet-manager failed with an error it did not catch');

  const database = createDatabase({
    connectionString: config.DATABASE_URL,
    applicationName: SERVICE_NAME,
    role: config.NEBULA_DB_ROLES === 'superuser' ? undefined : 'nebula_packet_manager',
    maxConnections: 4,
  });

  try {
    await assertSchemaVersion(database.db);
  } catch (error: unknown) {
    if (isNebulaError(error) && error.code === ERROR_CODES.SCHEMA_VERSION_MISMATCH) {
      logger.fatal(
        { details: error.details },
        'Refusing to start: run `pnpm db:migrate` and start again',
      );
      await database.close();
      process.exit(EXIT_CODES.SCHEMA_VERSION_MISMATCH);
    }

    throw error;
  }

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

  const layout = resolveDataLayout(config);
  const localPackagesFolder = localPackagesDirectory(config);
  const localPackages = new LocalPackageReleases(localPackagesFolder, logger);
  const localIntegrationsFolder = localIntegrationsDirectory(config);
  const localIntegrations = new LocalIntegrationReleases(localIntegrationsFolder, logger);
  const secretsKey = secretsKeyFrom(config.NEBULA_SECRETS_KEY);
  const hub = new CommunityHubClient({
    url: config.COMMUNITY_HUB_URL,
    logger,

    /**
     * The channel the house follows for a kind, which the Hub's search and descriptions follow.
     *
     * @param kind - Packages or integrations.
     * @returns The channel.
     */
    channelOf: async (kind) =>
      readChannel(database.db, kind === 'package' ? 'packages' : 'integrations'),
  });
  const reporter = new HubReporter({
    hub,
    store: databaseHubInstallationStore(database.db),
    secretsKey,
    platformVersion: config.NEBULA_VERSION,
    logger,
    isEnabled: config.COMMUNITY_HUB_REPORT_INSTALLS,
  });
  const archives = new ArchiveStore(`${layout.cache}/packages/.archives`, {
    timeoutMs: config.PACKET_MANAGER_DOWNLOAD_TIMEOUT_MS,
    githubToken: config.GITHUB_TOKEN,
  });
  const packages = new PackageManager({
    config,
    // In development this service's output is a terminal somebody reads, not what `logger` follows.
    ...(config.NODE_ENV === 'development'
      ? {}
      : {
          /**
           * Makes what takes a package's lines.
           *
           * @param packageId - The package.
           * @returns It.
           */
          relayOf: (packageId: string) =>
            createLineRelay({
              packageId,

              /**
               * Writes a line where this service writes its own.
               *
               * @param line - The line.
               */
              write: (line) => {
                process.stdout.write(`${line}\n`);
              },
            }),
        }),
    store: databasePackageStore(database.db),
    client,
    logger,
    index: new PackageIndexClient({
      /**
       * The package index of the house's channel for packages.
       *
       * @returns Its address.
       */
      url: async () => packageIndexUrlOf(config, await readChannel(database.db, 'packages')),
      ttlMs: config.PACKET_MANAGER_INDEX_TTL_MS,
      logger,

      /**
       * The local packages folder's releases.
       *
       * @returns Them, in the index's shape.
       */
      local: async () => localPackages.entries(),
    }),
    hub,
    reporter,
    secretsKey,
    runner:
      config.PACKET_MANAGER_RUNNER ??
      fileURLToPath(import.meta.resolve('@nebulahome/package-host/run')),
    packagesDir: layout.packages,
    cacheDir: `${layout.cache}/packages`,
    archives,
  });

  const integrations = new IntegrationManager({
    index: new IntegrationIndexClient({
      /**
       * The integrations index of the house's channel for integrations.
       *
       * @returns Its address.
       */
      url: async () =>
        integrationIndexUrlOf(config, await readChannel(database.db, 'integrations')),
      ttlMs: config.PACKET_MANAGER_INDEX_TTL_MS,
      logger,

      /**
       * The local integrations folder's releases.
       *
       * @returns Them, in the index's shape.
       */
      local: async () => localIntegrations.entries(),
    }),
    hub,
    client,
    logger,
    integrationsDir: layout.integrations,
    cacheDir: `${layout.cache}/integrations`,
    runtimeVersion: INTEGRATION_RUNTIME_VERSION,
    archives,
    reporter,
  });

  const updates = new UpdateRunner({
    client,
    db: database.db,
    packages,
    integrations,
    logger,
    runsFile: `${layout.cache}/updates/automatic-runs.json`,
  });

  // Before anything is served, so nothing is installing: what a crash cut short goes.
  await Promise.all([
    archives.clear(),
    removeInstallLeftovers(layout.packages, `${layout.cache}/integrations`),
  ]).catch((error: unknown) => {
    logger.warn({ err: error }, 'Could not remove what an install cut short left');
  });

  // Served before the packages start: each announces itself to the service as it comes up.
  const subscriptions = servePacketManager(client, packages, integrations, updates);

  await packages.start();
  void reporter.start();
  // A plan that cannot be made now is tried again every minute.
  await updates.start().catch((error: unknown) => {
    logger.error({ err: error }, 'Could not plan the automatic updates');
  });
  logger.info(
    {
      platform: packages.platformVersion,
      integrationRuntime: INTEGRATION_RUNTIME_VERSION,
      localPackagesFolder: localPackagesFolder ?? null,
      localIntegrationsFolder: localIntegrationsFolder ?? null,
      hubReports: config.COMMUNITY_HUB_URL !== undefined && config.COMMUNITY_HUB_REPORT_INSTALLS,
    },
    'The packet-manager is serving',
  );
  notifyReady();

  let isStopping = false;

  /**
   * Stops everything.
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
        for (const subscription of subscriptions) {
          subscription.unsubscribe();
        }

        // What was installed a moment ago goes out, if the Hub answers soon.
        await Promise.race([reporter.flush(), delay(REPORT_FLUSH_MS)]);
        reporter.stop();
        updates.stop();
        await packages.stop();
        await client.drain();
        await database.close();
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
