/**
 * Assembling `core` out of its parts, and taking it apart again.
 *
 * Startup order matters and is not arbitrary:
 *
 * 1. load the registry, so there is something to answer with;
 * 2. start serving, so a request arriving during startup is answered rather than timed out;
 * 3. ask the adapters to resynchronise, which produces reports the ingest pipeline is by then
 *    already listening for.
 *
 * Doing (3) before (2) would drop every report the adapters sent in reply.
 *
 * The system device and its entities are written before (1), so the registry loads them like
 * any other, and the system monitor starts once the ingest pipeline its states go through exists.
 */
import {
  ensureTelemetryStream,
  newTraceId,
  BusClient,
  followLogPolicy,
  type BusConnection,
  type BusSubscription,
} from '@nebulahome/bus';
import { resolveDataLayout } from '@nebulahome/config';
import {
  BLUETOOTH_COMMAND_TIMEOUT_MS,
  busSubjects,
  libraryEventSchema,
  targetHouseFromRows,
  updateEventSchema,
  type EntityId,
  type LibraryKind,
  type StateReport,
} from '@nebulahome/contracts';
import { readTargetHouseRows, secretsKeyFrom, type Database } from '@nebulahome/db';
import { openGeo } from '@nebulahome/geoip';
import { withTraceId, type PlatformLogger } from '@nebulahome/logging';

import type { CoreConfig } from './config.js';
import { SERVICE_NAME } from './config.js';
import { AliasCatalog } from './domain/alias-catalog.js';
import { ChangeAttribution } from './domain/change-attribution.js';
import { EntityDirectory, type EntityRecord } from './domain/entity-directory.js';
import { EntityRegistry, type IngestResult } from './domain/entity-registry.js';
import { HouseIndex } from './domain/house-index.js';
import { PackageTypes } from './domain/package-types.js';
import { TelemetrySampler } from './domain/telemetry-sampler.js';
import { loadHouse } from './persistence/automation-store.js';
import type { BatchWriter } from './persistence/batch-writer.js';
import {
  createHistoryWriter,
  createStateCacheWriter,
  type EntityStateRow,
  type StateHistoryRow,
} from './persistence/history-writer.js';
import { loadRegistry } from './persistence/registry-loader.js';
import { ensureSystemDevice, syncSunEntities } from './persistence/system-entities.js';
import { AliasCodeRuntime } from './services/alias-code-runtime.js';
import { AliasEngine } from './services/alias-engine.js';
import { startAliasService } from './services/alias-service.js';
import { AutomationEngine } from './services/automation-engine.js';
import { startAutomationService } from './services/automation-service.js';
import { CalendarMonitor } from './services/calendar-monitor.js';
import { startCalendarService } from './services/calendar-service.js';
import { createCommandDispatcher } from './services/command-dispatch.js';
import { startCommandRouter } from './services/command-router.js';
import { startContainersService } from './services/containers.js';
import { startEntityService } from './services/entity-service.js';
import { FirewallTrafficService } from './services/firewall-traffic.js';
import { startHistoryImportService } from './services/history-import.js';
import { startHistoryService } from './services/history-service.js';
import { startHouseService } from './services/house-service.js';
import { IcsFetcher } from './services/ics-fetcher.js';
import { LinkEngine } from './services/link-engine.js';
import { startLinkService, syncLinks } from './services/link-service.js';
import { loadPackageTypes, startPackagesService } from './services/packages.js';
import { QuietTimeMonitor } from './services/quiet-time-monitor.js';
import { startRegistrationService } from './services/registration.js';
import { requestResync } from './services/resync.js';
import { SceneEngine } from './services/scene-engine.js';
import { startSceneService } from './services/scene-service.js';
import { announceChange } from './services/state-events.js';
import { startStateIngest } from './services/state-ingest.js';
import { startEntityReadService, startSnapshotService } from './services/state-queries.js';
import { SunMonitor } from './services/sun-monitor.js';
import { startSystemMonitorService } from './services/system-monitor-service.js';
import { SystemMonitor } from './services/system-monitor.js';
import { createSystemProbes } from './services/system-probes.js';
import { runTelemetryIngest } from './services/telemetry-ingest.js';
import { UpdatingSources } from './services/updating-sources.js';

/** How often the location data is read again, in case `api` downloaded a new copy. */
const GEO_REFRESH_MS = 60_000;

/** Library event kinds that can change target membership or area/tag existence. */
const HOUSE_KINDS: ReadonlySet<LibraryKind> = new Set([
  'areas',
  'tags',
  'entities',
  'devices',
  'aliases',
]);

/** What the service is built from. */
export type CoreServiceOptions = {
  /** The validated environment. */
  readonly config: CoreConfig;

  /** A connected, schema-checked database handle. */
  readonly db: Database;

  /** A connected bus. */
  readonly bus: BusConnection;

  /** The service logger. */
  readonly logger: PlatformLogger;
};

/**
 * How long a device command waits for its adapter's answer: the configured time, but never less
 * than a Bluetooth command's, which the hub gives 10 s, and a second to hear back. The adapter's
 * own deadline still decides; core only must not give up first.
 *
 * @param configuredMs - `CORE_COMMAND_TIMEOUT_MS`.
 * @returns The wait, in milliseconds.
 */
function adapterReplyMsOf(configuredMs: number): number {
  return Math.max(configuredMs, BLUETOOTH_COMMAND_TIMEOUT_MS + 1000);
}

/**
 * A change, told under another address that means the same entity.
 *
 * @param result - The change.
 * @param address - The address of an entity linked to the one that changed.
 * @returns The same change, named by that address.
 */
function asAddress(result: IngestResult, address: EntityId): IngestResult {
  return {
    ...result,
    entityId: address,
    current: { ...result.current, entityId: address },
    previous: result.previous === undefined ? undefined : { ...result.previous, entityId: address },
  };
}

/** `core`, assembled. */
export class CoreService {
  readonly #options: CoreServiceOptions;
  readonly #registry = new EntityRegistry();
  readonly #shutdown = new AbortController();

  #directory = new EntityDirectory();
  #houseIndex: HouseIndex | undefined;
  #unsubscribeDirectory: (() => void) | undefined;
  #aliases = new AliasCatalog();
  #aliasEngine: AliasEngine | undefined;
  #aliasCode: AliasCodeRuntime | undefined;
  #automationEngine: AutomationEngine | undefined;
  #systemMonitor: SystemMonitor | undefined;
  #sunMonitor: SunMonitor | undefined;
  #quietTimeMonitor: QuietTimeMonitor | undefined;
  #calendarMonitor: CalendarMonitor | undefined;
  #icsFetcher: IcsFetcher | undefined;
  #geoRefresh: NodeJS.Timeout | undefined;
  #firewallTraffic: FirewallTrafficService | undefined;
  #updating: UpdatingSources | undefined;
  #client: BusClient | undefined;
  #subscriptions: BusSubscription[] = [];
  #history: BatchWriter<StateHistoryRow> | undefined;
  #stateCache: BatchWriter<EntityStateRow> | undefined;
  #telemetry: Promise<void> | undefined;
  readonly #attribution = new ChangeAttribution();

  /**
   * Hands a change to everything in this process that reacts to one: aliases reading the
   * entity recompute, and automations watching it may wake.
   *
   * @param result - What changed.
   */
  readonly #onChange = (result: IngestResult): void => {
    // A time or date entity shown in a calendar moves its time there.
    this.#calendarMonitor?.onStateChanged(result);

    // A linked entity changes under every address that means it: an automation watching the
    // address of an entity linked to it is woken, and sees the address it watches.
    for (const address of this.#directory.addressesOf(result.entityId)) {
      const change = address === result.entityId ? result : asAddress(result, address);

      this.#aliasEngine?.onSourceChanged(change.entityId);
      this.#automationEngine?.onStateChanged(change);
    }
  };

  #linkEngine: LinkEngine | undefined;

  /**
   * Builds the service without starting anything.
   *
   * @param options - Configuration, database, bus and logger.
   */
  public constructor(options: CoreServiceOptions) {
    this.#options = options;
  }

  /**
   * The in-memory registry, exposed so an integration test can assert on what was ingested.
   *
   * @returns The registry this service is the single writer of.
   */
  public get registry(): EntityRegistry {
    return this.#registry;
  }

  /**
   * The configured entities, exposed for the same reason.
   *
   * @returns The directory loaded at startup.
   */
  public get directory(): EntityDirectory {
    return this.#directory;
  }

  /**
   * Loads the registry, starts serving, and asks the adapters to resynchronise.
   *
   * @returns A promise that settles once the service is serving. The resynchronisation it
   * triggers is still in flight: waiting for it would mean a service that cannot start while one
   * adapter is down, and the whole point of marking those entities unavailable is that it can.
   */
  public async start(): Promise<void> {
    const { config, db, bus, logger } = this.#options;
    const startupLogger = withTraceId(logger, newTraceId());

    const client = new BusClient({
      transport: bus.transport,
      source: SERVICE_NAME,
      logger,
      requestTimeoutMs: config.CORE_COMMAND_TIMEOUT_MS,
    });

    this.#client = client;
    followLogPolicy(client, logger, { kind: 'service', id: SERVICE_NAME });

    const probes = createSystemProbes({ netDevPath: config.CORE_NET_DEV_PATH, logger });
    const host = probes.readHost();

    await ensureSystemDevice(
      db,
      {
        manufacturer: 'NebulaHome',
        model: `${host.osName} · ${host.arch}`,
        swVersion: config.NEBULA_VERSION,
        hwVersion: host.cpuModel,
        externalId: host.hostname,
      },
      startupLogger,
    );

    // The sun's entities follow the house's position; written before the registry is read, so
    // the directory holds them from the start.
    const house = await loadHouse(db, startupLogger);

    await syncSunEntities(db, house.position !== null, startupLogger);

    const loaded = await loadRegistry(db, startupLogger);

    this.#directory = loaded.directory;

    for (const state of loaded.states) {
      this.#registry.seed(state);
    }

    startupLogger.info(
      {
        entities: loaded.directory.size,
        recoveredStates: loaded.states.length,
        discardedStates: loaded.discardedStates,
      },
      'Registry rebuilt from the database',
    );

    const history = createHistoryWriter({
      db,
      logger,
      batchSize: config.CORE_HISTORY_BATCH_SIZE,
      flushIntervalMs: config.CORE_HISTORY_FLUSH_INTERVAL_MS,
    });

    const stateCache = createStateCacheWriter({
      db,
      logger,
      batchSize: config.CORE_HISTORY_BATCH_SIZE,
      flushIntervalMs: config.CORE_HISTORY_FLUSH_INTERVAL_MS,
    });

    history.start();
    stateCache.start();

    this.#history = history;
    this.#stateCache = stateCache;

    // Before anything can report: the ingest pipeline publishes numeric readings to the stream,
    // and a reading published before the stream exists is captured by nothing.
    await ensureTelemetryStream({ connection: bus.connection, logger });

    const packageTypes = new PackageTypes();
    const packages = await loadPackageTypes(db, packageTypes);

    startupLogger.info({ packages }, 'Package entity types loaded');

    const ingest = {
      client,
      registry: this.#registry,
      directory: this.#directory,
      history,
      stateCache,
      telemetry: new TelemetrySampler(),
      packageTypes,
      logger,
      attribution: this.#attribution,
      onNotableChange: this.#onChange,
      links: {
        /**
         * Hands a source's report to the link engine.
         *
         * @param record - The source.
         * @param report - What it said.
         * @param traceId - The unit of work.
         */
        report: (record: EntityRecord, report: StateReport, traceId: string): void => {
          this.#linkEngine?.report(record, report, traceId);
        },
      },
    };

    const linkEngine = new LinkEngine({
      directory: this.#directory,
      registry: this.#registry,
      ingest,
      logger,
      newTraceId,
    });

    this.#linkEngine = linkEngine;
    startupLogger.info({ linked: linkEngine.start() }, 'Linked entities read through another');

    const aliasCode = new AliasCodeRuntime({
      db,
      registry: this.#registry,
      directory: this.#directory,
      logger,
    });

    this.#aliasCode = aliasCode;

    const aliasEngine = new AliasEngine({
      db,
      directory: this.#directory,
      registry: this.#registry,
      catalog: this.#aliases,
      ingest,
      logger,
      newTraceId,
      code: aliasCode,

      /**
       * Runs the steps of an alias's action. The automation engine is built after the alias engine
       * (the dispatcher needs the one, and the other needs the dispatcher), so it is looked up as
       * each run starts.
       *
       * @param request - The steps and on whose behalf.
       * @returns How it went, or undefined before the automation engine is there.
       */
      runActions: async (request) => this.#automationEngine?.runActions(request),

      /**
       * Checks the conditions of an alias's action, looked up late for the same reason.
       *
       * @param nodes - The conditions.
       * @returns What they came to, or undefined before the automation engine is there.
       */
      checkConditions: (nodes) => this.#automationEngine?.checkConditions(nodes),

      /**
       * The fields of a package entity type, for a custom alias.
       *
       * @param packageId - The package.
       * @param type - The entity type.
       * @returns Its state fields, or undefined when the package does not have it.
       */
      customFields: (packageId, type) => packageTypes.get(packageId, type)?.state,
    });

    this.#aliasEngine = aliasEngine;
    const aliasCount = await aliasEngine.load();

    startupLogger.info({ aliases: aliasCount }, 'Alias catalogue loaded');

    const systemMonitor = new SystemMonitor({
      probes,
      db,
      dataDir: resolveDataLayout(config).root,
      ingest,
      logger,
      newTraceId,
      sampleIntervalMs: config.CORE_SYSTEM_SAMPLE_INTERVAL_MS,
      publishIntervalMs: config.CORE_SYSTEM_PUBLISH_INTERVAL_MS,
    });

    this.#systemMonitor = systemMonitor;
    await systemMonitor.start();

    const sunMonitor = new SunMonitor({ db, ingest, logger, newTraceId });

    this.#sunMonitor = sunMonitor;
    sunMonitor.start(house.position);

    const quietTimeMonitor = new QuietTimeMonitor({ db, ingest, logger, newTraceId });

    this.#quietTimeMonitor = quietTimeMonitor;
    quietTimeMonitor.start(house.timeZone);

    // Before the automation engine: its calendar triggers are armed by the times read here.
    const calendarMonitor = new CalendarMonitor({
      db,
      ingest,
      logger,
      newTraceId,
      /** Arms the calendar triggers again by the times worked out anew. */
      onChanged: () => {
        this.#automationEngine?.rearmCalendars();
      },
    });

    this.#calendarMonitor = calendarMonitor;

    // A calendar that cannot be read leaves the house running without its calendar entities.
    const calendarCount = await calendarMonitor.start(house.timeZone).catch((error: unknown) => {
      startupLogger.error({ err: error }, 'Could not read the calendars');

      return 0;
    });

    startupLogger.info({ calendars: calendarCount }, 'Calendars loaded');

    // A package or an integration being updated: its entities say so, its commands wait.
    const updating = new UpdatingSources({
      /**
       * Marks a source's entities as being updated, or no longer.
       *
       * @param source - The package or the integration instance.
       * @param isUpdating - Whether it is being updated now.
       */
      onChange: (source, isUpdating) => {
        for (const entityId of this.#registry.entitiesOf(source)) {
          const result = this.#registry.setUpdating(entityId, isUpdating);

          if (result !== undefined) {
            announceChange(client, result, undefined, this.#onChange);
          }
        }

        logger.info({ source, isUpdating }, 'An adapter is being updated');
      },
    });

    this.#updating = updating;

    const dispatcher = createCommandDispatcher({
      client,
      directory: this.#directory,
      aliases: this.#aliases,
      aliasEngine,
      commandTimeoutMs: adapterReplyMsOf(config.CORE_COMMAND_TIMEOUT_MS),
      packageTypes,
      attribution: this.#attribution,
      links: linkEngine,
      updating,
      updateWaitMs: config.CORE_UPDATE_WAIT_MS,
    });

    // The location data `api` downloads: countries and networks of webhook callers and of the firewall's
    // connections. Read again every minute, so a new copy is picked up without telling core.
    const geo = await openGeo(resolveDataLayout(config).geoip);

    this.#geoRefresh = setInterval(() => {
      void geo.refresh().catch((error: unknown) => {
        logger.warn({ err: error }, 'Could not read the location data again');
      });
    }, GEO_REFRESH_MS);
    this.#geoRefresh.unref();
    this.#firewallTraffic = new FirewallTrafficService({ client, db, geo, logger });

    const houseIndex = new HouseIndex(
      async () => targetHouseFromRows(await readTargetHouseRows(db)),
      (error) => {
        logger.warn({ err: error }, 'Could not reload the house index');
      },
    );

    this.#houseIndex = houseIndex;
    await houseIndex.reload();
    this.#unsubscribeDirectory = this.#directory.onChange(() => {
      houseIndex.scheduleReload();
    });

    const sceneEngine = new SceneEngine({
      db,
      client,
      registry: this.#registry,
      directory: this.#directory,
      house: houseIndex,
      dispatcher,
      logger,
    });

    const automationEngine = new AutomationEngine({
      db,
      client,
      registry: this.#registry,
      directory: this.#directory,
      house: houseIndex,
      dispatcher,
      scenes: sceneEngine,
      logger,
      newTraceId,
      secretsKey: secretsKeyFrom(config.NEBULA_SECRETS_KEY),
      calendar: calendarMonitor,
      geo,
    });

    this.#automationEngine = automationEngine;
    const automationCount = await automationEngine.load();

    startupLogger.info({ automations: automationCount }, 'Automations loaded');

    const icsFetcher = new IcsFetcher({
      db,
      client,
      logger,
      /**
       * Reads the calendars again after a source brought events in.
       *
       * @returns How many calendars there are.
       */
      onImported: async () => calendarMonitor.reload(),
    });

    this.#icsFetcher = icsFetcher;
    icsFetcher.start(house.timeZone);

    this.#subscriptions = [
      this.#firewallTraffic.start(),
      client.subscribe(busSubjects.libraryEvent(), libraryEventSchema, (event) => {
        if (HOUSE_KINDS.has(event.kind)) {
          houseIndex.scheduleReload();
        }

        return Promise.resolve();
      }),
      client.subscribe(busSubjects.updateEvent(), updateEventSchema, (event) => {
        for (const source of event.sources) {
          if (event.phase === 'start') {
            updating.start(source);
          } else {
            updating.end(source);
          }
        }

        return Promise.resolve();
      }),
      startStateIngest(ingest),
      startSnapshotService({ client, registry: this.#registry }),
      ...startHistoryService({ client, db, directory: this.#directory }),
      startHouseService({ client, db }),
      startEntityReadService({ client, registry: this.#registry }),
      startCommandRouter({
        client,
        directory: this.#directory,
        aliases: this.#aliases,
        aliasEngine,
        commandTimeoutMs: adapterReplyMsOf(config.CORE_COMMAND_TIMEOUT_MS),
        packageTypes,
        dispatcher,
      }),
      ...startPackagesService({
        client,
        db,
        directory: this.#directory,
        registry: this.#registry,
        stateCache,
        history,
        packageTypes,
        logger,
        onNotableChange: this.#onChange,
      }),
      ...startRegistrationService({
        client,
        db,
        directory: this.#directory,
        registry: this.#registry,
        stateCache,
        logger,
        /**
         * Reads every link again after a released device took linked entities with it.
         *
         * @returns A promise that settles once the links are in line.
         */
        onLinksChanged: async (): Promise<void> => {
          await syncLinks({ db, directory: this.#directory, engine: linkEngine });
        },
      }),
      ...startLinkService({ client, db, directory: this.#directory, engine: linkEngine, logger }),
      startHistoryImportService({ client, db, directory: this.#directory, logger }),
      startContainersService({
        client,
        db,
        directory: this.#directory,
        registry: this.#registry,
        stateCache,
        history,
        logger,
        onNotableChange: this.#onChange,
      }),
      ...startAliasService({ client, engine: aliasEngine, logger }),
      startEntityService({ client, db, directory: this.#directory, logger }),
      startSystemMonitorService({ client, monitor: systemMonitor }),
      startSceneService({ client, engine: sceneEngine }),
      ...startAutomationService({
        client,
        engine: automationEngine,
        sun: sunMonitor,
        quietTime: quietTimeMonitor,
        calendars: calendarMonitor,
        ics: icsFetcher,
        logger,
      }),
      ...startCalendarService({ client, monitor: calendarMonitor, fetcher: icsFetcher, logger }),
    ];

    this.#telemetry = runTelemetryIngest({
      connection: bus.connection,
      db,
      directory: this.#directory,
      logger,
      signal: this.#shutdown.signal,
      batchSize: config.CORE_TELEMETRY_BATCH_SIZE,
    });

    // Changes wake automations once the adapters have answered, or the grace has run out.
    const goLive = setTimeout(() => {
      automationEngine.goLive();
    }, config.CORE_AUTOMATION_STARTUP_GRACE_MS);

    // Deliberately not awaited: a resynchronisation waits out the command timeout for every
    // adapter that is not running, and the service is already serving by this point.
    void requestResync({
      client,
      directory: this.#directory,
      registry: this.#registry,
      history,
      stateCache,
      logger: startupLogger,
      timeoutMs: config.CORE_COMMAND_TIMEOUT_MS,
      reason: 'startup',
      onNotableChange: this.#onChange,
      links: linkEngine,
    })
      .catch((error: unknown) => {
        startupLogger.error({ err: error }, 'Startup resynchronisation failed');
      })
      .finally(() => {
        clearTimeout(goLive);
        automationEngine.goLive();
      });

    logger.info({ service: SERVICE_NAME }, 'Core is serving');
  }

  /**
   * Stops serving, drains what is buffered and closes every connection.
   *
   * Order matters here too: stop accepting new work, then write what is already buffered, then
   * close the connections the writing needed (RULES.md 9).
   *
   * @returns A promise that settles once everything is closed.
   */
  public async stop(): Promise<void> {
    for (const subscription of this.#subscriptions) {
      subscription.unsubscribe();
    }

    this.#subscriptions = [];
    this.#unsubscribeDirectory?.();
    this.#unsubscribeDirectory = undefined;
    this.#houseIndex?.stop();
    this.#updating?.clear();
    this.#systemMonitor?.stop();
    this.#aliasEngine?.stop();
    this.#sunMonitor?.stop();
    this.#quietTimeMonitor?.stop();
    this.#calendarMonitor?.stop();
    this.#icsFetcher?.stop();
    clearInterval(this.#geoRefresh);
    this.#shutdown.abort();

    // Before the writers drain: a cancelled run is still written down.
    await this.#automationEngine?.stop();

    await Promise.allSettled([
      this.#history?.stop() ?? Promise.resolve(),
      this.#stateCache?.stop() ?? Promise.resolve(),
      this.#telemetry ?? Promise.resolve(),
      this.#aliasCode?.flush() ?? Promise.resolve(),
      this.#firewallTraffic?.stop() ?? Promise.resolve(),
    ]);

    await this.#client?.drain();

    this.#options.logger.info({ service: SERVICE_NAME }, 'Core has stopped');
  }
}
