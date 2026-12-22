/**
 * Entry point of the `api` service.
 *
 * Three things must be true before it listens: the environment is valid, the database schema is
 * the version this build was written against, and the port is free. The first two are fail-fast
 * for the reasons ARCHITECTURE.md 11.2 gives - a gateway that starts half-configured hands out
 * tokens signed with a key nobody meant to use.
 *
 * The bus is deliberately not in that list. A broker that is down must not stop the interface
 * from showing a house (ARCHITECTURE.md 7.4), so `api` retries in the background and serves
 * everything it can read from the database in the meantime. Commands fail with
 * `DEVICE_UNAVAILABLE` while it is away, which is the truth.
 */
import { BusClient, connectBus, type BusConnection } from '@nebulahome/bus';
import { loadConfigOrExit, notifyReady, resolveDataLayout } from '@nebulahome/config';
import {
  busSubjects,
  ERROR_CODES,
  EXIT_CODES,
  isNebulaError,
  type LibraryEvent,
} from '@nebulahome/contracts';
import { assertSchemaVersion, createDatabase, secretsKeyFrom } from '@nebulahome/db';
import { openGeo, readHome } from '@nebulahome/geoip';
import { loadBuiltinIcons } from '@nebulahome/icons';
import { armShutdownTimeout, createLogger, guardProcess } from '@nebulahome/logging';

import { Authenticator } from './auth/authenticator.js';
import { ChallengeStore } from './auth/challenges.js';
import { ReauthStore } from './auth/reauth.js';
import { apiEnvSchema, SERVICE_NAME } from './config.js';
import type { ApiContext } from './context.js';
import { IdempotencyStore } from './http/idempotency.js';
import { forRequest } from './routes/devices.js';
import { switchFirewall } from './routes/firewall-rules.js';
import { buildServer } from './server.js';
import { AuditLog } from './services/audit.js';
import { AutoAdoption } from './services/auto-adoption.js';
import { stopCoreRetries } from './services/core-retry.js';
import { followDescribedDevices } from './services/described-devices.js';
import { EventFanout } from './services/events.js';
import { databaseAutoStore, FirewallAuto } from './services/firewall-auto.js';
import { FirewallEvents } from './services/firewall-events.js';
import { FirewallGate } from './services/firewall-gate.js';
import { AddressJudge } from './services/firewall-judge.js';
import { FirewallLiveCache } from './services/firewall-live.js';
import { FirewallRequestLog } from './services/firewall-requests.js';
import { AsnIndex } from './services/firewall-rules.js';
import { GeoipUpdater } from './services/geoip-updater.js';
import { createIconStore, IconService } from './services/icons.js';
import { libraryKindOfEntry } from './services/library-events.js';
import { LogPolicyKeeper } from './services/log-policy.js';
import { MaintenanceMonitor } from './services/maintenance.js';
import { createMapTileService } from './services/map-tiles.js';
import { createSsoContext } from './services/sso/runtime.js';
import { TrustedProxies } from './services/trusted-proxies.js';
import { WsRegistry } from './services/ws-registry.js';

/** How long a graceful shutdown is given before the process ends regardless. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

/** Signals that mean "stop", and which the platform requires every service to honour. */
const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/**
 * Strips the password out of a connection string before it is logged.
 *
 * The url is the most useful thing to name when a connection fails - it says which host was
 * tried - and it is also the one configuration value that carries a credential. RULES.md 10.1
 * forbids the second, so the host survives and the password does not.
 *
 * @param url - The connection string.
 * @returns The same url with any password replaced, or a placeholder if it will not parse.
 */
function redactCredentials(url: string): string {
  try {
    const parsed = new URL(url);

    if (parsed.password !== '') {
      parsed.password = '[redacted]';
    }

    return parsed.toString();
  } catch {
    return '[unparseable]';
  }
}

/**
 * Starts the service and keeps it running until it is asked to stop.
 *
 * @returns A promise that settles once the server is listening.
 */
async function start(): Promise<void> {
  const config = loadConfigOrExit(apiEnvSchema);

  const logger = createLogger({
    service: SERVICE_NAME,
    version: config.NEBULA_VERSION,
    level: config.LOG_LEVEL,
    pretty: config.NODE_ENV === 'development',
  });

  guardProcess(logger, 'The api failed with an error it did not catch');

  const database = createDatabase({
    connectionString: config.DATABASE_URL,
    applicationName: SERVICE_NAME,
    role: config.NEBULA_DB_ROLES === 'superuser' ? undefined : 'nebula_api',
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

    // Anything else at this point is the database not being there at all. Left to escape, it
    // arrives as a driver stack trace about a query nobody wrote, which says nothing about the
    // thing that is actually wrong: Postgres is not running, or `DATABASE_URL` points somewhere
    // it is not. Unlike the bus, this one is fatal - `api` can neither authenticate anybody nor
    // read anything without it.
    logger.fatal(
      { err: error, url: redactCredentials(config.DATABASE_URL) },
      'Refusing to start: the database is not reachable',
    );

    await database.close();
    process.exit(EXIT_CODES.UNHANDLED_ERROR);
  }

  const startupAbort = new AbortController();

  for (const signal of SHUTDOWN_SIGNALS) {
    process.once(signal, () => {
      startupAbort.abort();
    });
  }

  let connection: BusConnection | undefined;
  let client: BusClient | undefined;

  try {
    connection = await connectBus({
      url: config.NATS_URL,
      name: SERVICE_NAME,
      logger,
      signal: startupAbort.signal,
    });

    client = new BusClient({
      transport: connection.transport,
      source: SERVICE_NAME,
      logger,
      requestTimeoutMs: config.API_BUS_TIMEOUT_MS,
    });
  } catch (error: unknown) {
    // Not fatal, by design. Everything readable comes from the database, and refusing to serve
    // it because the broker is down would turn one outage into two.
    logger.error({ err: error }, 'The bus is not reachable, serving without it');
  }

  const events = new EventFanout(logger);

  if (client !== undefined) {
    events.start(client);
  }

  const firewall = new FirewallLiveCache({ db: database.db, events, logger });
  const firewallLog = new FirewallRequestLog({ db: database.db, logger });
  const firewallEvents = new FirewallEvents({ db: database.db, logger });

  firewallLog.start();
  firewallEvents.start();

  const firewallSubscriptions =
    client === undefined ? [] : [...firewall.start(client), firewallEvents.follow(client)];

  const idempotency = new IdempotencyStore();

  idempotency.start();

  const icons = await IconService.load({
    store: createIconStore(database.db),
    builtin: loadBuiltinIcons(),
    logger,
  });

  const layout = resolveDataLayout(config);
  const userAgent = `NebulaHome/${config.NEBULA_VERSION} (+https://github.com/nebulahome/platform)`;
  const geo = await openGeo(layout.geoip);
  const geoip = new GeoipUpdater({
    directory: layout.geoip,
    baseUrl: config.API_GEOIP_URL,
    userAgent,
    fetch: globalThis.fetch,
    db: database.db,
    geo,
    logger,

    /** Tells `netwatch` the country ranges changed. */
    onUpdated: (): void => {
      client?.publish(busSubjects.firewallChanged(), {});
    },

    /**
     * Says on every page that the location data did not update.
     *
     * @param error - Why.
     */
    onFailed: (error): void => {
      events.broadcast('firewall-events', {
        type: 'firewall_event',
        event: { kind: 'geoip_failed', error: error.slice(0, 300) },
      });
    },
  });

  const proxies = new TrustedProxies();
  const firewallGate = new FirewallGate({
    /**
     * Reads the rules, settings and trusted sessions, with your network as `netwatch` last said it.
     *
     * @returns The reading.
     */
    read: async () =>
      AddressJudge.read({
        db: database.db,
        geo,
        // Read here, in the same network as netwatch: never taken from a message on the bus.
        home: (await readHome('/proc')).ranges,
        hasGeoip: geo.version !== null,
        now: new Date(),
      }),
    geo,

    /**
     * Whether `FIREWALL_OFF` pauses every rule: this process's own, never a message on the bus.
     *
     * @returns True when it does.
     */
    isPaused: () => config.FIREWALL_OFF,

    /**
     * Turns the firewall back on once its while off has passed.
     *
     * @returns Once done.
     */
    onOffEnded: async () => switchFirewall(context, null, null),

    /**
     * Takes the trusted proxies of the new reading.
     *
     * @param judge - The reading.
     */
    onRead: (judge) => {
      proxies.set(judge.settings.proxies);
    },
    logger,
  });

  const firewallAuto = new FirewallAuto({
    store: databaseAutoStore(database.db),

    /**
     * The gate's reading of the rules.
     *
     * @returns The reading, or null before the first.
     */
    judge: () => firewallGate.judge,

    /**
     * Whether `FIREWALL_OFF` pauses every rule.
     *
     * @returns True when it does.
     */
    isPaused: () => config.FIREWALL_OFF,

    /**
     * Records the block, tells `netwatch` and the door, and says it on every page.
     *
     * @param block - The block made.
     * @returns Once told.
     */
    onBlocked: async (block) => {
      firewallEvents.record('blocked_auto', block.remote, {
        note: block.reason,
        level: block.level,
        until: block.until.toISOString(),
      });
      client?.publish(busSubjects.firewallChanged(), {});
      await firewallGate.reload();
      events.broadcast('firewall-events', {
        type: 'firewall_event',
        event: {
          kind: 'blocked_auto',
          remote: block.remote,
          target: block.target,
          ruleId: block.ruleId,
          until: block.until,
          reason: block.reason,
          cause: block.cause,
          count: block.count,
        },
      });
    },
    logger,
  });
  firewallEvents.listen((kind, remote, details) => {
    void firewallAuto.note(kind, remote, details);
  });

  const authenticator = new Authenticator({
    db: database.db,
    secret: new TextEncoder().encode(config.API_JWT_SECRET),
  });
  const maintenance = new MaintenanceMonitor({ authenticator, logger });

  await maintenance.start(client, database.db);

  const reauth = new ReauthStore();
  const wsRegistry = new WsRegistry();
  const audit = new AuditLog(database.db, logger, (entry) => {
    const kind = libraryKindOfEntry(entry);

    // Every open page listing that part reads it again, in whichever browser it is open.
    if (kind !== null && client !== undefined) {
      const event: LibraryEvent = { kind };

      client.publish(busSubjects.libraryEvent(), event);
    }
  });
  const secretsKey = secretsKeyFrom(config.NEBULA_SECRETS_KEY);
  /**
   * Reads the wall clock.
   *
   * @returns The current moment.
   */
  const now = (): Date => new Date();
  const sso = createSsoContext({
    db: database.db,
    bus: client,
    config,
    logger,
    authenticator,
    reauth,
    wsRegistry,
    audit,
    secretsKey,
    now,
  });

  const logPolicy = new LogPolicyKeeper({ db: database.db, bus: client, logger });

  const context: ApiContext = {
    config,
    db: database.db,
    bus: client,
    logger,
    authenticator,
    maintenance,
    challenges: new ChallengeStore(),
    reauth,
    idempotency,
    audit,
    events,
    logPolicy,
    wsRegistry,
    icons,
    mapTiles: createMapTileService({
      directory: layout.mapTiles,
      template: config.API_MAP_TILE_URL,
      userAgent,
      fetch: globalThis.fetch,
      logger,
    }),
    geo,
    geoip,
    firewall,
    firewallLog,
    firewallEvents,
    firewallGate,
    asns: new AsnIndex(layout.geoip, geo),
    proxies,
    jwtSecret: new TextEncoder().encode(config.API_JWT_SECRET),
    totpKey: Buffer.from(config.API_TOTP_ENCRYPTION_KEY, 'hex'),
    secretsKey,
    sso,
    now,
  };

  const server = await buildServer(context);
  const autoAdoption = new AutoAdoption({
    /**
     * The collaborators a device is added with, as a request would have them.
     *
     * @param traceId - The pass's trace id.
     * @returns The context.
     */
    contextFor: (traceId) => forRequest(context, traceId),
    audit: context.audit,
  });

  if (client !== undefined) {
    autoAdoption.start(client);
  }

  logPolicy.start();
  geoip.start();
  firewallGate.start();
  sso.health.start();
  sso.sync.start();
  sso.oidcCheck.start();

  const described =
    client === undefined
      ? undefined
      : followDescribedDevices(client, {
          /**
           * The collaborators, as a request would have them.
           *
           * @param traceId - The unit of work.
           * @returns The context.
           */
          contextFor: (traceId) => forRequest(context, traceId),
          audit: context.audit,
        });

  await server.listen({ host: config.API_HOST, port: config.API_PORT });

  logger.info(
    { host: config.API_HOST, port: config.API_PORT, bus: client !== undefined },
    'Listening',
  );
  notifyReady();

  let isStopping = false;

  /**
   * Stops everything, in the order that loses the least.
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

    // Deliberately not awaited: a signal handler cannot be async without turning a failed
    // shutdown into an unhandled rejection, which is a worse ending than a logged one.
    void (async (): Promise<void> => {
      try {
        // The server first, so in-flight requests finish before their dependencies go away.
        await server.close();
        stopCoreRetries();
        idempotency.stop();
        events.stop();
        autoAdoption.stop();
        logPolicy.stop();
        geoip.stop();
        firewallGate.stop();
        sso.health.stop();
        sso.sync.stop();
        sso.oidcCheck.stop();
        firewall.stop();
        await firewallLog.stop();
        await firewallEvents.stop();
        for (const subscription of firewallSubscriptions) subscription.unsubscribe();
        described?.unsubscribe();
        maintenance.stop();
        await connection?.close();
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
