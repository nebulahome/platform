/**
 * Assembling and tearing down `hub`.
 *
 * The order in `start` is not arbitrary. Bundles are loaded before instances, because an instance
 * names the bundle it runs; connections are opened before subjects are served, because a command
 * arriving for an instance with no connection has nowhere to go.
 *
 * **One instance failing never stops another.** A missing bundle, an unknown transport, settings
 * the transport will not accept - each of those leaves that instance in `failed` with the reason
 * recorded, and the rest of the house carries on. The alternative, refusing to start, means one
 * bad row in a configuration table takes every light offline.
 *
 * **An instance is a device.** It starts, binds the device it identified last time from what
 * the registry kept about it, and runs; or, the first time, it listens for the device it was
 * added for and asks `core` to complete the row before it runs. That listening is detached from
 * the start: the API is waiting on the other end of a reload, and a printer that is switched
 * off must not hold it.
 *
 * **Each instance speaks on the bus as itself.** `core` resolves the owner of an entity to the
 * instance that identified it - that is the token a command to it is addressed on - and
 * accepts a state report only from its owner. A report signed `hub` is a report from nobody
 * `core` knows, and is dropped with a warning, every three seconds, forever. So every instance
 * gets a client of its own whose `source` is the instance id; the transport underneath is the
 * one connection, and a client is a few fields over it.
 *
 * **Discovery starts last.** It proposes the devices that announce themselves and nobody has
 * added, so it needs the bundles to know what to listen for and the instances to know what is
 * already added; it is told again whenever an instance is added, removed or identified.
 */
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import type { BusConnection } from '@nebulahome/bus';
import { BusClient, followLogPolicy } from '@nebulahome/bus';
import { resolveDataLayout } from '@nebulahome/config';
import {
  BLUETOOTH_VENDOR,
  busSubjects,
  ConflictError,
  CORE_DEVICE_INFO_METHOD,
  CORE_REGISTER_METHOD,
  CORE_SERVICE,
  CORE_UNREGISTER_METHOD,
  deviceEventSchema,
  deviceInfoReplySchema,
  dockerStatusSchema,
  duplicateOf,
  INFRARED_TRANSPORT,
  ingressReplySchema,
  managedName,
  INFRARED_VENDOR,
  MATTER_TRANSPORT,
  MATTER_VENDOR,
  MODBUS_TRANSPORT,
  MODBUS_VENDOR,
  MQTT_HOUSE_TRANSPORT,
  MQTT_VENDOR,
  NotFoundError,
  registerDeviceReplySchema,
  serialDeviceConfigSchema,
  unregisterDeviceReplySchema,
  SUPERVISOR_METHODS,
  SUPERVISOR_SERVICE,
  supervisorAcknowledgementSchema,
  type DeviceEventPayload,
  type DeviceInfoRequest,
  type DuplicateDeviceDetails,
  type EntityId,
  type DiscoverReply,
  type DiscoveryEventPayload,
  type ForgetReply,
  type IntegrationEvent,
  type IntegrationState,
  type JsonObject,
  type ReloadReply,
  type BundleFailureView,
  type VendorLoadReply,
  type VendorLoadRequest,
  type FirewallAuthFailed,
} from '@nebulahome/contracts';
import { failureReason, secretsKeyFrom, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';
import {
  findVendorFolder,
  Registry,
  claimIdentityOf,
  type Claim,
  type GatewayHandle,
  type DeviceInfo,
  type Integration,
  type StreamSource,
  type Transport,
  type TransportSession,
  type TransportInbound,
  type TransportStatus,
} from '@nebulahome/package-runtime';

import { BluetoothBroker } from './bluetooth/broker.js';
import { createBluezHost } from './bluetooth/host.js';
import {
  developmentBundleDirectories,
  platformMqttOf,
  RUNTIME_VERSION,
  SERVICE_NAME,
  type HubConfig,
} from './config.js';
import { createPairingResolver } from './connections/resolver.js';
import { createMdnsSource, type MdnsSource } from './discovery/mdns-source.js';
import { DeviceBook, describeDevice, type DeviceBinding } from './domain/devices.js';
import { SetUpWaits } from './domain/set-up-waits.js';
import { planSubscriptions } from './domain/subscriptions.js';
import { withVendorSettings } from './domain/vendors.js';
import { InfraredBroker } from './infrared/broker.js';
import { MatterBroker } from './matter/broker.js';
import type { OpenMatterFabric } from './matter/fabric.js';
import { ModbusBroker } from './modbus/broker.js';
import { ModbusPool } from './modbus/client.js';
import { MqttBroker } from './mqtt/broker.js';
import { databaseAccountStore } from './persistence/accounts.js';
import { databaseBluetoothStore, loadBluetoothInstances } from './persistence/bluetooth.js';
import {
  configOf,
  loadBinding,
  loadDeviceName,
  loadEditedDevice,
  loadExternalId,
} from './persistence/devices.js';
import { createDismissalStore } from './persistence/dismissed.js';
import { databaseInfraredStore } from './persistence/infrared.js';
import {
  loadInstance,
  loadInstances,
  openInstance,
  readStatus,
  recordListening,
  recordStatus,
  type IntegrationInstance,
} from './persistence/instances.js';
import { databaseMatterNetworksStore } from './persistence/matter.js';
import { databaseModbusStore } from './persistence/modbus.js';
import { databaseSerialStore, loadSerialInstances } from './persistence/serial.js';
import { loadTakenDevices } from './persistence/taken.js';
import { databaseThreadStore } from './persistence/thread.js';
import { loadVendorSettings } from './persistence/vendors.js';
import { SerialBroker } from './serial/broker.js';
import { createLinuxSerialHost } from './serial/host.js';
import { vendorOfTransport, withAccountLookups } from './services/account-lookups.js';
import { AccountService } from './services/accounts.js';
import { serveBluetooth } from './services/bluetooth-management.js';
import { BrokerEvents } from './services/broker-events.js';
import {
  loadBundles,
  loadVendor,
  mergeBundleResults,
  type BundleFailure,
  type BundleOrigin,
  type HubPlatform,
  type LoadBundlesOptions,
  type LoadBundlesResult,
  type LoadedVendor,
} from './services/bundles.js';
import { CameraService, type CameraOwner } from './services/cameras.js';
import {
  discoveryVendorsOf,
  DiscoveryService,
  type DiscoveryVendor,
} from './services/discovery.js';
import { importHistory } from './services/history-import.js';
import {
  IdentificationService,
  type IdentifiableInstance,
  type Identified,
} from './services/identification.js';
import { ImageStore } from './services/images.js';
import { serveInfrared } from './services/infrared-management.js';
import { commandTimeoutOf, publishReports, startInstanceServices } from './services/instance.js';
import { ManagementService } from './services/management.js';
import { serveMatter } from './services/matter-management.js';
import { serveModbus } from './services/modbus-management.js';
import { serveMqtt } from './services/mqtt-management.js';
import { PackageWatch, type WatchedVendor } from './services/package-watch.js';
import { PairingService } from './services/pairing.js';
import {
  platformBluetoothVendor,
  platformInfraredVendor,
  platformMatterVendor,
  platformModbusVendor,
  platformMqttVendor,
} from './services/platform-vendors.js';
import { serveSerial } from './services/serial-management.js';
import { SessionPool } from './services/sessions.js';
import { serveThread } from './services/thread-management.js';
import { VendorContainersService } from './services/vendor-containers.js';
import { followVendors, vendorLoggerOf } from './services/vendor-loggers.js';
import { ThreadBroker } from './thread/broker.js';
import { createLinuxThreadHost } from './thread/host.js';
import { createBluetoothTransport } from './transports/bluetooth.js';
import { createInfraredTransport } from './transports/infrared.js';
import { createMatterTransport } from './transports/matter.js';
import { createModbusTransport } from './transports/modbus.js';
import { createMqttHouseTransport } from './transports/mqtt-house.js';

/** How long the Matter fabric has to close before the rest of the hub does. */
const MATTER_STOP_TIMEOUT_MS = 3000;

/** What the service needs. */
export type HubServiceOptions = {
  readonly config: HubConfig;
  readonly db: Database;
  readonly bus: BusConnection;
  readonly logger: PlatformLogger;

  /**
   * Transports available to open.
   *
   * Injected rather than imported so that a test can supply one without a network, and so that
   * the set is a deployment decision rather than an import graph.
   */
  readonly transports?: readonly Transport[];

  /**
   * The mDNS browser discovery listens with; the platform's own when not given.
   *
   * Injected so that a test can announce devices without a multicast network.
   */
  readonly mdns?: MdnsSource;

  /**
   * Opens the house's Matter fabric; no Matter when not given.
   *
   * Injected like the transports: a test runs the hub without a fabric, and the one deployment
   * that holds one says so in `main`.
   */
  readonly matter?: OpenMatterFabric;
};

/** One instance that started. */
type RunningInstance = {
  readonly instance: IntegrationInstance;
  readonly integration: Integration;
  readonly book: DeviceBook;
  readonly session: TransportSession;

  /** Publishes and answers as the instance, which is who `core` expects to hear from. */
  readonly client: BusClient;

  /** Says which device a line is about, and whose. */
  readonly logger: PlatformLogger;

  readonly subscriptions: { unsubscribe: () => void }[];
};

/** One search for an instance's device, and how to end it. */
type Listening = {
  readonly abort: AbortController;
  readonly done: Promise<void>;
};

/**
 * What a reply about a vendor says of the copy that runs.
 *
 * @param vendor - The copy, or undefined for none.
 * @returns Whether one runs, its version and where it was read from.
 */
function replyOf(
  vendor: LoadedVendor | undefined,
): Pick<VendorLoadReply, 'isLoaded' | 'version' | 'origin'> {
  return {
    isLoaded: vendor !== undefined,
    version: vendor?.manifest.version ?? null,
    origin: vendor?.origin ?? null,
  };
}

/** Everything `hub` runs. */
export class HubService {
  readonly #options: HubServiceOptions;
  readonly #integrations = new Registry<Integration>('integration');
  readonly #transports = new Registry<Transport>('transport');
  readonly #vendors = new Map<string, LoadedVendor>();
  readonly #running = new Map<string, RunningInstance>();

  /** The devices saying they are set up differently, waited on before they are described again. */
  readonly #setUps = new SetUpWaits();
  readonly #client: BusClient;

  /** What the Brokers pages are told changed, a burst at a time. */
  readonly #brokerEvents: BrokerEvents;
  readonly #pool: SessionPool;
  readonly #identification: IdentificationService;
  readonly #listening = new Map<string, Listening>();

  /** The imports of a device's past under way, by instance, and how to stop each. */
  readonly #importing = new Map<string, AbortController>();
  readonly #managementService: ManagementService;
  readonly #accounts: AccountService;

  /** Every pairing flow: signing in, adding a device through a connection, changing one. */
  readonly #pairing: PairingService;
  readonly #images: ImageStore;
  readonly #vendorContainers: VendorContainersService;
  readonly #packages: PackageWatch;
  readonly #matter: MatterBroker;
  readonly #mqtt: MqttBroker;
  readonly #modbus: ModbusBroker;
  readonly #serial: SerialBroker;
  readonly #bluetooth: BluetoothBroker;
  readonly #infrared: InfraredBroker;
  readonly #thread: ThreadBroker;

  /** Every Modbus socket of the hub: the polls', the tests', the search's and the vendors'. */
  readonly #modbusPool = new ModbusPool();
  readonly #secretsKey: Buffer;

  /** The stream sources the vendors ship, by id: `bambulab/camera`. */
  readonly #streams = new Map<string, StreamSource>();
  readonly #cameras: CameraService;

  /** The vendor of each instance forgotten and not yet removed by `core`, by instance id. */
  readonly #forgotten = new Map<string, string>();
  #management: { unsubscribe: () => void }[] = [];
  #discovery: DiscoveryService | undefined;

  /**
   * What the platform runs that bundle code may use: its broker, as it stands when asked, and the
   * vendors' own containers.
   */
  readonly #platform: HubPlatform;

  /** What could not be loaded, by vendor: what its page says, and a list of vendors cannot. */
  readonly #failures = new Map<string, readonly BundleFailure[]>();

  /** Vendors swapped while `hub` runs, one after another, the start's loading first. */
  #swaps: Promise<unknown> = Promise.resolve();

  /** Each instance's starts and stops, one after another, by instance id: the last one queued. */
  readonly #instanceTurns = new Map<string, Promise<unknown>>();

  /**
   * Prepares the service without starting anything.
   *
   * @param options - Its collaborators.
   */
  public constructor(options: HubServiceOptions) {
    this.#options = options;
    this.#secretsKey = secretsKeyFrom(options.config.NEBULA_SECRETS_KEY);
    this.#brokerEvents = new BrokerEvents((event) => {
      this.#client.publish(busSubjects.brokerEvent(), event);
    }, options.logger);

    const brokerChanged = this.#brokerEvents.changed;

    for (const transport of options.transports ?? []) {
      this.#transports.register(transport);
    }

    this.#mqtt = new MqttBroker({
      storageDir: resolveDataLayout(options.config).mqtt,
      port: options.config.HUB_MQTT_PORT,
      logger: options.logger,

      /**
       * Tells the firewall about a refused sign-in: `api` counts them per address (PLAN_FIREWALL.md F4.3).
       *
       * @param failure - Who, from where.
       */
      onSignInFailed: (failure): void => {
        if (failure.address === null) return;
        const event: FirewallAuthFailed = {
          remote: failure.address,
          clientId: failure.clientId,
          username: failure.username,
        };
        this.#client.publish(busSubjects.firewallAuthFailed(), event);
      },
    });
    this.#transports.register(createMqttHouseTransport(this.#mqtt));

    this.#modbus = new ModbusBroker({
      store: databaseModbusStore(options.db),
      pool: this.#modbusPool,
      logger: options.logger,

      /**
       * Every vendor loaded: their `modbus` rules, and the templates their drivers ship.
       *
       * @returns Them.
       */
      vendors: () => this.#vendorList(),

      /**
       * The addresses the house's devices reach, which a search never knocks on: a server a
       * vendor's own code polls may take one client at a time.
       *
       * @returns Them.
       */
      takenHosts: async () =>
        new Set(
          [...(await loadTakenDevices(options.db)).hosts].map((key) =>
            key.slice(key.indexOf('\n') + 1),
          ),
        ),

      /**
       * Tells the Modbus page what changed.
       *
       * @param part - Which part of it.
       */
      onChange: (part) => {
        brokerChanged({ broker: 'modbus', part });
      },
    });
    this.#transports.register(createModbusTransport(this.#modbus, this.#modbusPool));
    this.#modbus.onSaved((deviceKeys) => {
      void this.#reloadModbus(deviceKeys);
    });

    this.#serial = new SerialBroker({
      store: databaseSerialStore(options.db),
      host: createLinuxSerialHost(),
      logger: options.logger,

      /**
       * Every vendor loaded: their `serial` rules.
       *
       * @returns Them.
       */
      vendors: () => this.#vendorList(),

      /**
       * Reads the devices whose config names a port.
       *
       * @returns Them.
       */
      instances: async () => loadSerialInstances(options.db),

      /**
       * Reads the devices the managed containers are given.
       *
       * @returns Them.
       */
      containerPorts: async () => this.#vendorContainers.devices(),

      /**
       * Asks the supervisor whether Docker runs in Docker Desktop, which passes no USB.
       *
       * @returns True when it says so.
       */
      isDesktop: async () =>
        (
          await this.#client.request(
            busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.status),
            {},
            dockerStatusSchema,
            { timeoutMs: 5000 },
          )
        ).isDesktop === true,

      /**
       * Tells the Serial page what changed.
       *
       * @param part - Which part of it.
       */
      onChange: (part) => {
        brokerChanged({ broker: 'serial', part });
      },
    });
    this.#bluetooth = new BluetoothBroker({
      store: databaseBluetoothStore(options.db),
      host: createBluezHost(),
      logger: options.logger,

      /**
       * Every vendor loaded: their `bluetooth` rules, and the profiles that declare proxies.
       *
       * @returns Them.
       */
      vendors: () => this.#vendorList(),

      /**
       * Reads the instances of the house.
       *
       * @returns Them.
       */
      instances: async () => loadBluetoothInstances(options.db),
      roles: {
        /**
         * Sends an op to a device over its instance's connection, as a command would go.
         *
         * @param deviceId - The device.
         * @param op - The op.
         * @param args - Its arguments.
         * @param within - How long it may take, or the command's deadline it goes within.
         * @returns What the device answered.
         */
        send: async (deviceId, op, args, within) => this.#sendRole(deviceId, op, args, within),

        /**
         * Finds the device a scanner names.
         *
         * @param sessionKey - Its connection.
         * @param deviceKey - The device, as that connection names it.
         * @returns Its instance, when one running is it.
         */
        deviceOf: (sessionKey, deviceKey) =>
          [...this.#running.values()].find(
            (running) =>
              running.session.key === sessionKey &&
              running.book.claims().some((claim) => claim.deviceKey === deviceKey),
          )?.instance.id,
      },

      /**
       * Asks the supervisor whether Docker runs in Docker Desktop, which passes no D-Bus.
       *
       * @returns True when it says so.
       */
      isDesktop: async () =>
        (
          await this.#client.request(
            busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.status),
            {},
            dockerStatusSchema,
            { timeoutMs: 5000 },
          )
        ).isDesktop === true,

      /**
       * Tells the Bluetooth page what changed.
       *
       * @param part - Which part of it.
       */
      onChange: (part) => {
        brokerChanged({ broker: 'bluetooth', part });
      },
    });
    this.#transports.register(createBluetoothTransport(this.#bluetooth));

    this.#infrared = new InfraredBroker({
      store: databaseInfraredStore(options.db),
      logger: options.logger,

      /**
       * Every vendor loaded: the profiles that declare blasters.
       *
       * @returns Them.
       */
      vendors: () => this.#vendorList(),

      /**
       * Reads the instances of the house: the blasters, and the remotes' devices.
       *
       * @returns Them.
       */
      instances: async () => loadBluetoothInstances(options.db),
      roles: {
        /**
         * Sends an op to a blaster over its instance's connection, as a command would go.
         *
         * @param deviceId - The blaster.
         * @param op - The op.
         * @param args - Its arguments.
         * @param timeoutMs - How long it may take.
         * @returns What the blaster answered.
         */
        send: async (deviceId, op, args, timeoutMs) =>
          this.#sendRole(deviceId, op, args, timeoutMs),
      },

      /**
       * Tells the Infrared page what changed.
       *
       * @param part - Which part of it.
       */
      onChange: (part) => {
        brokerChanged({ broker: 'infrared', part });
      },
    });
    this.#transports.register(createInfraredTransport(this.#infrared));
    this.#infrared.onSaved((deviceIds) => {
      void this.#reloadAll(deviceIds, 'its remote changed');
    });

    this.#thread = new ThreadBroker({
      store: databaseThreadStore(options.db),
      host: createLinuxThreadHost({ configDir: resolveDataLayout(options.config).thread }),
      serial: this.#serial,
      supervisor: {
        /**
         * Asks the supervisor how the platform runs: its network, and Docker Desktop.
         *
         * @returns What it says.
         */
        status: async () =>
          this.#client.request(
            busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.status),
            {},
            dockerStatusSchema,
            { timeoutMs: 5000 },
          ),

        /**
         * Has the supervisor start, stop or restart the border router.
         *
         * @param action - Which.
         * @returns Once done; a stop once the service is down.
         */
        service: async (action) => {
          await this.#client.request(
            busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.platformService),
            { service: 'otbr', action },
            supervisorAcknowledgementSchema,
            // The supervisor waits up to 20 s for the service to go down.
            { timeoutMs: 30_000 },
          );
        },
      },
      mdns: createMdnsSource({ logger: options.logger }),
      logger: options.logger,

      /**
       * The Matter fabric's network: its Thread nodes, their roles and links.
       *
       * @returns It.
       */
      matterNetwork: () => this.#matter.network(),

      /**
       * Reads the instances of the house: the Matter devices among them.
       *
       * @returns Them.
       */
      instances: async () => loadBluetoothInstances(options.db),

      /**
       * Opens the Matter controller again with Thread's diagnostics, or without, and tells the
       * Thread page that a setup ended or the border router went.
       */
      onChange: () => {
        void this.#matter.refresh();
        brokerChanged({ broker: 'thread', part: 'status' });
        brokerChanged({ broker: 'thread', part: 'devices' });
        brokerChanged({ broker: 'thread', part: 'border-routers' });
      },
    });

    this.#matter = new MatterBroker({
      open: options.config.HUB_MATTER_ENABLED ? options.matter : undefined,
      storageDir: resolveDataLayout(options.config).matter,
      logger: options.logger,
      version: options.config.NEBULA_PLATFORM_VERSION,
      isLanReachable: options.config.HUB_DISCOVERY_ENABLED,

      /**
       * Reads which Matter devices the house has.
       *
       * @returns Their external ids.
       */
      inHouse: async () => new Set((await loadTakenDevices(options.db)).matter.keys()),
      bluetooth: this.#bluetooth,
      networks: databaseMatterNetworksStore(options.db, this.#secretsKey),
      thread: {
        /**
         * Whether Thread is set up.
         *
         * @returns True with a border router.
         */
        isSetUp: () => this.#thread.isSetUp(),

        /**
         * The dataset a new Thread device is given.
         *
         * @returns The TLV hex, or null.
         */
        dataset: async () => this.#thread.matterDataset(),

        /**
         * The network Matter's Settings show.
         *
         * @returns Its name and channel, or null.
         */
        network: async () => this.#thread.matterNetwork(),
      },

      /**
       * Tells the Matter page what changed.
       *
       * @param part - Which part of it.
       */
      onChange: (part) => {
        brokerChanged({ broker: 'matter', part });
      },
    });
    this.#transports.register(createMatterTransport(this.#matter));
    this.#followBrokers();

    this.#serial.onPlugged((port) => {
      // A device's port came back: started again, its code opens it again.
      if (port.holderIntegrationId !== null) {
        void this.reloadInstance(port.holderIntegrationId).catch((error: unknown) => {
          options.logger.warn({ err: error, portId: port.id }, 'Could not start a device again');
        });
      }
    });

    this.#client = new BusClient({
      transport: options.bus.transport,
      source: SERVICE_NAME,
      logger: options.logger,
      requestTimeoutMs: options.config.HUB_COMMAND_TIMEOUT_MS,
    });

    this.#pool = new SessionPool({
      transports: this.#transports,
      logger: options.logger,

      /**
       * Routes one inbound message to whichever instances share the connection.
       *
       * Every instance on the connection is offered it, and each one's book ignores what is not
       * its own. That is cheaper and less fragile than `hub` keeping its own index of which
       * device belongs to whom, which would be a second copy of what the book already knows.
       *
       * @param message - What arrived.
       */
      onInbound: (message: TransportInbound): void => {
        this.#ingest(message);
      },

      /**
       * Finds the account a connection is for.
       *
       * @param vendorId - The transport's vendor.
       * @param accountId - The account its configuration names.
       * @returns The account, or undefined.
       */
      accountOf: async (vendorId: string, accountId: string) =>
        this.#accounts.handleFor(vendorId, accountId),

      /**
       * Marks the entities reached over a connection that dropped as unreachable.
       *
       * Only the drop is acted on. When the connection comes back the devices say for themselves
       * that they are there - the transport reads them again, a broker hands its retained
       * messages back - and saying it for them would call a device reachable that is not.
       *
       * @param key - The connection.
       * @param status - Whether it is up or down.
       */
      onStatus: (key: string, status: TransportStatus): void => {
        if (status === 'down') {
          this.#connectionDropped(key);
        }
      },
    });

    this.#identification = new IdentificationService({
      client: this.#client,
      transports: this.#transports,
      logger: options.logger,
      attemptTimeoutMs: options.config.HUB_IDENTIFY_TIMEOUT_MS,
      retryMs: options.config.HUB_IDENTIFY_RETRY_MS,
      /**
       * Claims a declarative driver's device through its connection.
       *
       * @param instance - The instance, not bound yet.
       * @param signal - Ends the probe.
       * @returns The claim, or undefined when nothing answered for it yet.
       */
      claimThroughConnection: async (instance, signal) =>
        this.#claimThroughConnection(instance, signal),
    });

    this.#cameras = new CameraService({
      client: this.#client,
      logger: options.logger,

      /**
       * Finds a stream source the vendors ship.
       *
       * @param id - `<vendor>/<name>`.
       * @returns The source, when one is loaded.
       */
      sourceOf: (id: string): StreamSource | undefined => this.#streams.get(id),

      /**
       * Finds the running instance that owns a camera.
       *
       * @param entityId - The camera.
       * @returns Its owner, when an instance running now does.
       */
      ownerOf: (entityId: EntityId): CameraOwner | undefined => {
        for (const running of this.#running.values()) {
          if (running.book.byEntityId(entityId) !== undefined) {
            return {
              integration: running.integration,
              book: running.book,
              options: running.instance.options,
              transportConfig: running.instance.transportConfig,
            };
          }
        }

        return undefined;
      },
    });

    this.#managementService = new ManagementService({
      client: this.#client,
      logger: options.logger,
      secretsKey: this.#secretsKey,

      /**
       * Lists the vendors loaded, read when asked.
       *
       * @returns Every loaded vendor, drivers included.
       */
      vendors: (): readonly LoadedVendor[] => this.#vendorList(),

      /**
       * Lists what discovery proposes; nothing before it has started.
       *
       * @returns Every device heard and not yet added.
       */
      discovered: () => this.#discovery?.list() ?? [],

      /**
       * What one found device is added with beyond what it lists.
       *
       * @param id - The candidate.
       * @returns Its driver and configuration; null when it is no longer heard.
       */
      adoptionConfig: (id: string) => this.#discovery?.adoptionConfig(id) ?? null,

      /**
       * Sets found devices aside, or brings them back; nothing before discovery has started.
       *
       * @param ids - Which.
       * @param isDismissed - Which way.
       * @returns How many discovery still had.
       */
      dismiss: async (ids, isDismissed) => (await this.#discovery?.dismiss(ids, isDismissed)) ?? 0,

      /**
       * Says how a vendor's devices are being heard; nothing before discovery has started.
       *
       * @param vendorId - The vendor.
       * @returns What its listener says, and the devices heard and not added.
       */
      hearing: (vendorId: string) =>
        this.#discovery?.hearingOf(vendorId) ?? { listener: null, passedOver: [] },

      /**
       * Says what a vendor waits for.
       *
       * @param vendorId - The vendor.
       * @returns The packages it needs that do not run, in sentences.
       */
      packageProblems: (vendorId: string) => this.#packages.problemsOf(vendorId),

      /**
       * Asks discovery to look now; nothing when it is not listening.
       *
       * @param vendorId - The vendor.
       * @returns The vendor being looked for, and for how long.
       */
      rescan: (vendorId: string): DiscoverReply =>
        this.#discovery?.rescan(vendorId) ?? { vendors: [], lookingForMs: 0 },

      /**
       * Matches one instance to its registry row.
       *
       * @param integrationId - Which instance.
       * @returns Where it ended up.
       */
      reload: async (integrationId: string): Promise<ReloadReply> =>
        this.reloadInstance(integrationId),

      /**
       * Stops one instance and drops it.
       *
       * @param integrationId - Which instance.
       * @returns Whether it was running.
       */
      forget: async (integrationId: string): Promise<ForgetReply> =>
        this.forgetInstance(integrationId),

      /**
       * Hands the supervisor a vendor's containers again.
       *
       * @param vendorId - The vendor.
       * @returns Whether it is loaded.
       */
      vendorChanged: async (vendorId: string): Promise<boolean> => {
        const isLoaded = await this.#vendorContainers.vendorChanged(vendorId);

        // A container's settings name the port it is given.
        await this.#serial.refresh();

        return isLoaded;
      },

      /**
       * Says what could not be loaded.
       *
       * @returns Every failure, each with its vendor.
       */
      failures: (): BundleFailureView[] => this.#failureViews(),

      /**
       * Makes the vendor that runs match the data directory.
       *
       * @param request - Which vendor, and which build.
       * @returns What runs of it now.
       */
      vendorLoad: async (request: VendorLoadRequest): Promise<VendorLoadReply> =>
        this.loadVendor(request),
    });

    this.#images = new ImageStore({ logger: options.logger });

    this.#accounts = new AccountService({
      client: this.#client,
      store: databaseAccountStore(options.db, this.#secretsKey),
      logger: options.logger,
      secretsKey: this.#secretsKey,

      /**
       * Lists the vendors loaded.
       *
       * @returns Every loaded vendor.
       */
      vendors: (): readonly LoadedVendor[] => this.#vendorList(),

      /**
       * Starts a vendor's instances again, and has its listener look now, once an account of it
       * signed in or out.
       *
       * @param vendorId - The vendor.
       * @returns Once they are started again.
       */
      onSignedInOrOut: async (vendorId: string): Promise<void> =>
        this.#restartVendor(vendorId, 'an account of it signed in or out'),
    });
    this.#pairing = new PairingService({
      client: this.#client,
      logger: options.logger,
      secretsKey: this.#secretsKey,
      resolve: createPairingResolver({
        /**
         * Lists the vendors loaded.
         *
         * @returns Every loaded vendor.
         */
        vendors: (): readonly LoadedVendor[] => this.#vendorList(),

        /**
         * Discovery, once it is built: it asks the addresses typed and keeps the candidates.
         *
         * @returns It, or undefined.
         */
        discovery: () => this.#discovery,
        accounts: this.#accounts,
        secretsKey: this.#secretsKey,

        /**
         * Reads a device whose connection is changed.
         *
         * @param deviceId - Its slug.
         * @returns It, or undefined.
         */
        device: async (deviceId: string) => loadEditedDevice(options.db, deviceId),
      }),
    });

    const external = platformMqttOf(options.config);
    const mqtt = this.#mqtt;

    this.#platform = {
      /**
       * The house's broker as the bundles reach it: the one the environment names, or the hub's
       * own with the hub's username - given while it is still coming up, as a session retries.
       *
       * @returns It, or null while the hub's own has no username yet.
       */
      get mqtt() {
        return external ?? mqtt.hubConnection();
      },

      /**
       * Where one vendor's own container is reached, as the supervisor serves its page.
       *
       * @param vendorId - The vendor.
       * @param id - The container's id in its manifest.
       * @returns Its base URL; null while it is not running or has no page.
       */
      container: async (vendorId: string, id: string) => {
        const { target } = await this.#client.request(
          busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.ingress),
          { name: managedName({ vendorId, dependencyId: id, ownerKind: 'vendor' }) },
          ingressReplySchema,
          { timeoutMs: 5000 },
        );

        return target === null ? null : { url: target.url };
      },
    };
    this.#packages = new PackageWatch({
      client: this.#client,
      logger: options.logger,
      platformVersion: options.config.NEBULA_PLATFORM_VERSION,

      /**
       * Starts the instances of the vendors whose packages started or stopped again: they can
       * connect now, or say which package they wait for.
       *
       * @param vendorIds - The vendors whose standing changed.
       */
      onChange: (vendorIds: readonly string[]): void => {
        void (async () => {
          for (const vendorId of vendorIds) {
            // One vendor after another: the order they were told in.
            // eslint-disable-next-line no-await-in-loop -- see above
            await this.#restartVendor(vendorId, 'a package it needs started or stopped');
          }
        })();
      },
    });
    this.#vendorContainers = new VendorContainersService({
      client: this.#client,
      logger: options.logger,

      /**
       * Lists the vendors loaded.
       *
       * @returns Every loaded vendor.
       */
      vendors: (): readonly LoadedVendor[] => this.#vendorList(),

      /**
       * Reads a vendor's saved settings, secrets opened.
       *
       * @param vendorId - The vendor.
       * @returns What the owner saved, or undefined.
       */
      settings: async (vendorId: string) =>
        loadVendorSettings(options.db, vendorId, this.#secretsKey),
    });
  }

  /**
   * The instances currently running.
   *
   * @returns Each running instance by id, exposed for tests and diagnostics.
   */
  public get running(): ReadonlyMap<string, { readonly book: DeviceBook }> {
    return this.#running;
  }

  /**
   * Loads everything and starts every enabled instance.
   *
   * @param onServing - Told once every method is answered and the instances are about to start.
   * @returns A promise that settles once every instance has either started or been recorded as
   * failed. It does not reject for an instance that failed: that is a state, not an exception.
   */
  public async start(onServing?: () => void): Promise<void> {
    const { config, db, logger } = this.#options;
    let discovering: Promise<void> = Promise.resolve();

    // Held until discovery is built: a vendor installed meanwhile is swapped in after, rather than
    // into a hub half started.
    await this.#serialised(async () => {
      // No broker throws: one that cannot start says why on the Brokers page.
      await this.#mqtt.start();

      const bundles = await this.#loadAll();

      for (const failure of bundles.failures) {
        logger.error({ directory: failure.directory }, failure.message);
      }

      for (const vendor of bundles.vendors) {
        this.#registerVendor(vendor);
      }

      // The platform's own, after the bundles: no bundle may call itself `matter`, `mqtt`,
      // `modbus` or `bluetooth`.
      this.#registerVendor(platformMatterVendor(config.NEBULA_PLATFORM_VERSION, RUNTIME_VERSION));
      this.#registerVendor(platformMqttVendor(config.NEBULA_PLATFORM_VERSION, RUNTIME_VERSION));
      this.#registerVendor(platformModbusVendor(config.NEBULA_PLATFORM_VERSION, RUNTIME_VERSION));
      this.#registerVendor(
        platformBluetoothVendor(config.NEBULA_PLATFORM_VERSION, RUNTIME_VERSION),
      );
      this.#registerVendor(platformInfraredVendor(config.NEBULA_PLATFORM_VERSION, RUNTIME_VERSION));

      // After the vendors: a device read through an integration's template needs its driver.
      await this.#modbus.start();
      // Before the instances: a device claims its port as it starts.
      await this.#serial.start();
      // After the vendors: what is heard is recognised by their rules, proxies by their profiles.
      await this.#bluetooth.start();
      await this.#thread.start();
      // After Bluetooth and Thread: the controller opens with what they offer it - pairing over
      // the server's adapter, the border routers to look for - rather than open twice.
      await this.#matter.start();
      // After the vendors: blasters are the devices whose profiles declare one.
      await this.#infrared.start();

      this.#recordFailures(bundles.failures);
      logger.info(
        {
          vendors: this.#vendors.size,
          installed: bundles.vendors.filter((vendor) => vendor.origin === 'installed').length,
          development: bundles.vendors.filter((vendor) => vendor.origin === 'development').length,
          drivers: this.#integrations.size,
          transports: this.#transports.size,
        },
        'Loaded integration bundles',
      );

      this.#management = [
        ...this.#managementService.serve(),
        ...this.#accounts.serve(),
        ...this.#pairing.serve(),
        this.#images.serve(this.#client),
        ...this.#cameras.serve(),
        ...serveMatter({
          client: this.#client,
          broker: this.#matter,
          changed: this.#brokerEvents.changed,

          /**
           * Discovery, once it has started.
           *
           * @returns It, or undefined.
           */
          discovery: () => this.#discovery,

          /**
           * Reads what is added.
           *
           * @returns Every instance's ids, the Matter devices among them.
           */
          taken: async () => loadTakenDevices(db),
        }),
        ...serveModbus({
          client: this.#client,
          broker: this.#modbus,
          changed: this.#brokerEvents.changed,

          /**
           * Reads what is added.
           *
           * @returns Every instance's ids, the Modbus devices among them.
           */
          taken: async () => loadTakenDevices(db),
        }),
        ...serveSerial(this.#client, this.#serial, this.#brokerEvents.changed),
        ...serveBluetooth(this.#client, this.#bluetooth, this.#brokerEvents.changed),
        ...serveInfrared(this.#client, this.#infrared, this.#brokerEvents.changed),
        ...serveThread(this.#client, this.#thread, this.#brokerEvents.changed),
        ...serveMqtt({
          client: this.#client,
          broker: this.#mqtt,
          changed: this.#brokerEvents.changed,

          /**
           * Discovery, once it has started.
           *
           * @returns It, or undefined.
           */
          discovery: () => this.#discovery,

          /**
           * Reads what is added.
           *
           * @returns Every instance's ids, the MQTT devices among them.
           */
          taken: async () => loadTakenDevices(db),
        }),
        followLogPolicy(
          this.#client,
          logger,
          { kind: 'service', id: SERVICE_NAME },
          (isEveryStepOf, usual) => {
            followVendors(logger, usual, isEveryStepOf);
          },
        ),
        this.#client.subscribe(
          busSubjects.deviceEvent('removed'),
          deviceEventSchema,

          /**
           * Shows a removed device to discovery again.
           *
           * `core` publishes this once the rows are gone, which is the first moment the device
           * is no longer added: asked any earlier, discovery would read it still there.
           *
           * @param payload - Which device went.
           */
          (payload): void => {
            const vendorId = this.#forgotten.get(payload.deviceId);

            this.#forgotten.delete(payload.deviceId);
            void this.#releaseDiscovery(vendorId);
          },
        ),
      ];

      // Not awaited: a supervisor that is not up yet is asked again every minute, and nothing
      // here waits on the containers - an instance whose container is still being pulled simply
      // fails to connect until it runs, as it would against any device that is not up. After the
      // methods above, which the supervisor asks a container's broker username of.
      void this.#vendorContainers.reconcile();

      // Before the instances: a vendor that waits for a package is not started against it.
      await this.#packages.start(this.#watchedVendors());

      this.#discovery = this.#createDiscovery();
      // Off the house's network - a container on a bridge - only a vendor that listens on a
      // broker can hear its devices, and it still does.
      discovering = this.#discovery.start({ lan: config.HUB_DISCOVERY_ENABLED });
    });

    const instances = await loadInstances(db);

    onServing?.();

    // Started in parallel: one instance waiting on a broker that is not answering must not hold
    // up the others, and there is no ordering between them to preserve. Discovery starts beside
    // them rather than after: it reads what is added from the registry, not from the instances,
    // and a house with one unreachable device would otherwise find nothing new until that one
    // had given up.
    await Promise.all([
      ...instances.map(async (instance) =>
        this.#inTurn(instance.id, async () => this.#startInstance(instance)),
      ),
      discovering,
    ]);
  }

  /**
   * What the loader is asked for one directory of vendors.
   *
   * @param directory - The directory.
   * @param origin - Which of the two places it is.
   * @returns The options.
   */
  #bundleOptions(directory: string, origin: BundleOrigin): LoadBundlesOptions {
    return {
      directory,
      origin,
      runtimeVersion: RUNTIME_VERSION,
      logger: this.#options.logger,
      platform: this.#platform,
      modbus: this.#modbusPool,
      serial: this.#serial,
      bluetooth: this.#bluetooth,
    };
  }

  /**
   * Reads every vendor: the data directory always, and outside production the directories under
   * development, which stand in for the integrations index - the later directory winning, and an
   * installed vendor over all of them.
   *
   * @returns The vendors, and what did not load.
   */
  async #loadAll(): Promise<LoadBundlesResult> {
    const { config, logger } = this.#options;
    const none: LoadBundlesResult = { vendors: [], loaded: [], failures: [] };
    const [installed, development] = await Promise.all([
      loadBundles(this.#bundleOptions(resolveDataLayout(config).integrations, 'installed')),
      Promise.all(
        developmentBundleDirectories(config).map(async (directory) =>
          loadBundles(this.#bundleOptions(directory, 'development')),
        ),
      ),
    ]);
    const underDevelopment = development.reduce<LoadBundlesResult>(
      (merged, next) => mergeBundleResults(merged, next, logger),
      none,
    );

    return mergeBundleResults(underDevelopment, installed, logger);
  }

  /**
   * Makes a vendor's transports, stream sources and drivers available to run.
   *
   * @param vendor - The vendor.
   */
  #registerVendor(vendor: LoadedVendor): void {
    this.#vendors.set(vendor.manifest.id, vendor);

    // A vendor's own transports first: its drivers name them, and a driver is only as loadable
    // as the transport it opens.
    for (const transport of vendor.ownTransports) {
      this.#transports.register(
        withAccountLookups(transport, async (vendorId, accountId) =>
          this.#accounts.handleFor(vendorId, accountId),
        ),
      );
    }

    for (const source of vendor.streams) {
      this.#streams.set(source.id, source);
    }

    for (const driver of vendor.drivers) {
      this.#integrations.register(driver.integration);
    }
  }

  /**
   * Takes a vendor's transports, stream sources and drivers out, so another copy can go in.
   *
   * @param vendor - The vendor.
   */
  #unregisterVendor(vendor: LoadedVendor): void {
    for (const transport of vendor.ownTransports) {
      this.#transports.unregister(transport.id);
    }

    for (const source of vendor.streams) {
      this.#streams.delete(source.id);
    }

    for (const driver of vendor.drivers) {
      this.#integrations.unregister(driver.integration.id);
    }

    this.#vendors.delete(vendor.manifest.id);
  }

  /**
   * Keeps what did not load, by vendor, in place of what was kept for the same vendors.
   *
   * @param failures - The failures.
   * @param vendorIds - The vendors read again, whose old failures go; every vendor when absent.
   */
  #recordFailures(failures: readonly BundleFailure[], vendorIds?: readonly string[]): void {
    if (vendorIds === undefined) {
      this.#failures.clear();
    } else {
      for (const vendorId of vendorIds) {
        this.#failures.delete(vendorId);
      }
    }

    for (const failure of failures) {
      const vendorId = failure.vendorId ?? '';

      this.#failures.set(vendorId, [...(this.#failures.get(vendorId) ?? []), failure]);
    }
  }

  /**
   * What did not load, as the catalogue serves it: each path relative to the directory of
   * vendors it is in, which says nothing of the server's disk.
   *
   * @returns The failures.
   */
  #failureViews(): BundleFailureView[] {
    const { config } = this.#options;
    const roots = [resolveDataLayout(config).integrations, ...developmentBundleDirectories(config)];

    return [...this.#failures.values()].flat().map((failure) => {
      const relative = roots
        .map((root) => path.relative(root, failure.directory))
        .find((candidate) => !candidate.startsWith('..') && !path.isAbsolute(candidate));

      return {
        vendorId: failure.vendorId ?? null,
        path: (relative ?? path.basename(failure.directory)).split(path.sep).join('/'),
        message: failure.message.slice(0, 2048),
      };
    });
  }

  /**
   * The vendors loaded, with what each needs, as the package watch follows them.
   *
   * @returns The vendors.
   */
  #watchedVendors(): WatchedVendor[] {
    return [...this.#vendors.values()].map((vendor) => ({
      id: vendor.manifest.id,
      name: vendor.manifest.name,
      requires: vendor.manifest.requires,
    }));
  }

  /**
   * Runs one swap after the ones before it have finished.
   *
   * @param task - The swap.
   * @returns What it returns.
   */
  async #serialised<TResult>(task: () => Promise<TResult>): Promise<TResult> {
    const run = this.#swaps.then(task, task);

    this.#swaps = run.catch(() => undefined);

    return run;
  }

  /**
   * Runs one start or stop of an instance after the ones of the same instance before it have
   * finished. Two reloads at once would otherwise both stop nothing and both start, and the first
   * start's subscriptions - never unsubscribed - would answer every command a second time.
   *
   * @param id - The instance.
   * @param task - The start or stop.
   * @returns What it returns.
   */
  async #inTurn<TResult>(id: string, task: () => Promise<TResult>): Promise<TResult> {
    const run = (this.#instanceTurns.get(id) ?? Promise.resolve()).then(task, task);
    const settled = run.catch(() => undefined);

    this.#instanceTurns.set(id, settled);
    void settled.then(() => {
      if (this.#instanceTurns.get(id) === settled) {
        this.#instanceTurns.delete(id);
      }
    });

    return run;
  }

  /**
   * Makes the vendor `hub` runs match the data directory: what the packet-manager asks once it has
   * unpacked a build of a vendor, or removed one.
   *
   * The build asked for is loaded beside the copy that runs, which keeps running meanwhile; a
   * build that does not load replaces nothing, and the reply says why. One that loads is swapped
   * in: the vendor's instances, its discovery and its camera streams stop, the old copy lets go
   * of what its code opened, the new one goes in, and its instances start again in the
   * background - the reply does not wait on devices that may not answer. A vendor whose folder is
   * gone is let go of; a copy under development it stood in for comes back when `hub` restarts,
   * its code being loaded already.
   *
   * @param request - Which vendor, and the build unpacked when it is not marked current yet.
   * @returns What runs of the vendor now.
   */
  public async loadVendor(request: VendorLoadRequest): Promise<VendorLoadReply> {
    return this.#serialised(async () => this.#loadVendor(request));
  }

  /**
   * See {@link loadVendor}.
   *
   * @param request - Which vendor, and which build.
   * @returns What runs of the vendor now.
   */
  async #loadVendor(request: VendorLoadRequest): Promise<VendorLoadReply> {
    const { config, logger } = this.#options;
    const { vendorId } = request;
    const found = await loadVendor(
      this.#bundleOptions(resolveDataLayout(config).integrations, 'installed'),
      vendorId,
      request.install,
    );
    const current = this.#vendors.get(vendorId);

    if (found === null) {
      this.#recordFailures([], [vendorId]);

      if (current?.origin !== 'installed') {
        return { ...replyOf(current), failures: [], isRestartNeeded: false };
      }

      await this.#swapVendor(vendorId, null);
      logger.info({ vendorId }, 'An installed integration was let go of');

      return {
        ...replyOf(undefined),
        failures: [],
        isRestartNeeded: await this.#hasDevelopmentCopy(vendorId),
      };
    }

    if (found.vendor === null) {
      // It did not load: what ran before runs on. A build only tried is not recorded, since the
      // packet-manager takes it away; the folder as it stands is.
      for (const failure of found.failures) {
        logger.warn({ vendorId, directory: failure.directory }, failure.message);
      }

      if (request.install === undefined) {
        this.#recordFailures(found.failures, [vendorId]);
      }

      return {
        ...replyOf(current),
        failures: found.failures.map((failure) => failure.message.slice(0, 2048)),
        isRestartNeeded: false,
      };
    }

    const loaded = found.vendor;
    // From the swap until every instance runs again its entities say so, and commands to them
    // wait in core instead of failing.
    const updating = (await loadInstances(this.#options.db))
      .filter((instance) => instance.kind.startsWith(`${vendorId}/`))
      .map((instance) => instance.id);

    this.#announceUpdate(updating, 'start');

    try {
      await this.#swapVendor(vendorId, loaded);
    } catch (error: unknown) {
      this.#announceUpdate(updating, 'end');
      throw error;
    }

    this.#recordFailures(found.failures, [vendorId]);
    logger.info(
      { vendorId, version: loaded.manifest.version, build: request.install?.build },
      'An installed integration was loaded',
    );

    // Not awaited: an instance waits on its device, and the packet-manager on this reply.
    void this.#restartVendor(vendorId, 'its bundle was installed')
      .catch((error: unknown) => {
        logger.warn({ err: error, vendorId }, 'Could not start a vendor again');
      })
      .finally(() => {
        this.#announceUpdate(updating, 'end');
      });

    return {
      ...replyOf(loaded),
      failures: found.failures.map((failure) => failure.message.slice(0, 2048)),
      isRestartNeeded: false,
    };
  }

  /**
   * Says a vendor's instances start or stop being updated (`nebula.v1.event.update`).
   *
   * @param instanceIds - The instances, which are the sources core routes their commands by.
   * @param phase - Which.
   */
  #announceUpdate(instanceIds: readonly string[], phase: 'start' | 'end'): void {
    if (instanceIds.length > 0) {
      this.#client.publish(busSubjects.updateEvent(), { sources: [...instanceIds], phase });
    }
  }

  /**
   * Swaps the copy of a vendor that runs for another, or for none.
   *
   * @param vendorId - The vendor.
   * @param next - The copy to run, loaded; null to run none.
   * @returns Once the new copy is registered and discovery listens again.
   */
  async #swapVendor(vendorId: string, next: LoadedVendor | null): Promise<void> {
    const { config, db, logger } = this.#options;
    const current = this.#vendors.get(vendorId);

    // First, while the old copy's sockets are still open: discovery listens with them.
    await this.#discovery?.stop();

    if (current !== undefined) {
      const instances = (await loadInstances(db)).filter((instance) =>
        instance.kind.startsWith(`${vendorId}/`),
      );

      // One after another: they may share one connection.
      for (const instance of instances) {
        // eslint-disable-next-line no-await-in-loop -- see above
        await this.#inTurn(instance.id, async () => this.#stopInstance(instance.id));
      }

      this.#cameras.endVendor(vendorId);
      this.#pairing.forgetFlowsOf(vendorId);
      this.#unregisterVendor(current);
      await current.release().catch((error: unknown) => {
        logger.warn({ err: error, vendorId }, 'Could not release a replaced vendor');
      });
    }

    if (next !== null) {
      this.#registerVendor(next);
    }

    this.#discovery = this.#createDiscovery();
    void this.#discovery.start({ lan: config.HUB_DISCOVERY_ENABLED }).catch((error: unknown) => {
      logger.warn({ err: error }, 'Discovery did not start again');
    });
    await this.#packages.setVendors(this.#watchedVendors());
    void this.#vendorContainers.reconcile();

    // What an integration added or removed recognises the servers found differently. A port's
    // suggestions are matched when asked; the containers a vendor declares may hold ports.
    void this.#modbus.reidentify().catch((error: unknown) => {
      logger.warn({ err: error }, 'Could not ask the Modbus servers found again');
    });
    void this.#serial.refresh();
    this.#bluetooth.reidentify();
    // A blaster comes and goes with its integration's profile.
    void this.#infrared.refresh();

    // Every page showing the vendor reads it again - whoever installed, updated or removed it.
    const changed: IntegrationEvent = { vendorId };

    this.#client.publish(busSubjects.integrationEvent(), changed);
  }

  /**
   * Whether a directory under development holds a vendor.
   *
   * @param vendorId - The vendor.
   * @returns True when one does.
   */
  async #hasDevelopmentCopy(vendorId: string): Promise<boolean> {
    const found = await Promise.all(
      developmentBundleDirectories(this.#options.config).map(async (directory) => {
        const result = await findVendorFolder(directory, vendorId).catch(() => null);

        return result !== null;
      }),
    );

    return found.includes(true);
  }

  /**
   * Builds discovery over what was loaded.
   *
   * Built whether or not it listens: the add form's Test asks it which model answered, which
   * needs no multicast.
   *
   * @returns Discovery, not yet listening.
   */
  #createDiscovery(): DiscoveryService {
    const { config, db, logger } = this.#options;
    /**
     * The platform's vendor of one broker, as discovery takes the devices no other vendor does.
     *
     * @param vendorId - The platform vendor.
     * @returns Its one broker connection's discovery, when it is loaded.
     */
    const platformOf = (vendorId: string): DiscoveryVendor | undefined => {
      const vendor = this.#vendors.get(vendorId);

      return vendor === undefined ? undefined : discoveryVendorsOf(vendor)[0];
    };
    const platformMatter = platformOf(MATTER_VENDOR);
    const platformMqtt = platformOf(MQTT_VENDOR);
    const platformModbus = platformOf(MODBUS_VENDOR);
    const platformBluetooth = platformOf(BLUETOOTH_VENDOR);
    const platformInfrared = platformOf(INFRARED_VENDOR);

    return new DiscoveryService({
      vendors: [...this.#vendors.values()].flatMap(discoveryVendorsOf),
      mdns: this.#options.mdns ?? createMdnsSource({ logger }),
      transports: this.#transports,
      integrations: this.#integrations,
      logger,

      /**
       * Reads a vendor's saved settings, secrets opened.
       *
       * @param vendorId - The vendor.
       * @returns What the owner saved for its connections; empty when nothing.
       */
      vendorSettings: async (vendorId: string): Promise<JsonObject> =>
        (await loadVendorSettings(db, vendorId, this.#secretsKey))?.transportConfig ?? {},

      /**
       * Reads a vendor's accounts signed in to.
       *
       * @param vendorId - The vendor.
       * @returns The accounts.
       */
      vendorAccounts: async (vendorId: string) => this.#accounts.handlesOf(vendorId),

      /**
       * Reads a vendor's gateways running now through one connection: the instances bound to a
       * driver the connection reaches itself, not to one of its children's.
       *
       * @param vendorId - The vendor.
       * @param connectionId - The gateway connection.
       * @returns Each gateway's id and what it is reached with, secrets opened.
       */
      vendorGateways: async (vendorId: string, connectionId: string) =>
        Promise.resolve(this.#gatewaysOf(vendorId, connectionId)),
      secretsKey: this.#secretsKey,

      /**
       * Reads what is already added.
       *
       * @returns Every instance's id and address.
       */
      taken: async () => loadTakenDevices(db),
      dismissals: createDismissalStore(db),

      /**
       * Tells whoever is listening that the proposals changed.
       *
       * @param count - How many devices are proposed now.
       */
      publishChanged: (count: number): void => {
        const payload: DiscoveryEventPayload = { count };

        this.#client.publish(busSubjects.discoveryEvent('changed'), payload);
      },
      queryIntervalMs: config.HUB_DISCOVERY_QUERY_INTERVAL_MS,
      ttlMs: config.HUB_DISCOVERY_TTL_MS,
      probeIntervalMs: config.HUB_DISCOVERY_QUERY_INTERVAL_MS,
      ...(platformMatter === undefined
        ? {}
        : {
            matter: {
              /**
               * Lists the fabric's devices not removed from the house.
               *
               * @returns Them.
               */
              devices: () => this.#matter.devices(),

              /**
               * Follows the nodes coming and going.
               *
               * @param listener - Called when they change.
               * @returns What stops following.
               */
              onChange: (listener: () => void) => this.#matter.onNodes(listener),
              vendor: platformMatter,
            },
          }),
      ...(platformMqtt === undefined
        ? {}
        : {
            mqtt: {
              /**
               * Lists the devices the broker hears, not removed from the house.
               *
               * @returns Them.
               */
              devices: () => this.#mqtt.devices(),

              /**
               * Follows the devices coming, going and changing.
               *
               * @param listener - Called when they change.
               * @returns What stops following.
               */
              onChange: (listener: () => void) => this.#mqtt.onDevices(listener),
              vendor: platformMqtt,
            },
          }),
      ...(platformModbus === undefined
        ? {}
        : {
            modbus: {
              /**
               * Lists the devices the owner added whose template is there.
               *
               * @returns Them.
               */
              devices: () => this.#modbus.devices(),

              /**
               * Follows the devices being added, saved and removed.
               *
               * @param listener - Called when they change.
               * @returns What stops following.
               */
              onChange: (listener: () => void) => this.#modbus.onDevices(listener),
              vendor: platformModbus,
            },
          }),
      ...(platformBluetooth === undefined
        ? {}
        : {
            bluetooth: {
              /**
               * Lists the addresses the owner is adding.
               *
               * @returns Them, each as the driver it is added as.
               */
              devices: () => this.#bluetooth.sightings(),

              /**
               * Follows the addresses being added.
               *
               * @param listener - Called when they change.
               * @returns What stops following.
               */
              onChange: (listener: () => void) => this.#bluetooth.onDevices(listener),
              vendor: platformBluetooth,
            },
          }),
      ...(platformInfrared === undefined
        ? {}
        : {
            infrared: {
              /**
               * Lists the remotes the owner made, each with its buttons.
               *
               * @returns Them.
               */
              devices: () => this.#infrared.devices(),

              /**
               * Follows the remotes being saved and removed.
               *
               * @param listener - Called when they change.
               * @returns What stops following.
               */
              onChange: (listener: () => void) => this.#infrared.onDevices(listener),
              vendor: platformInfrared,
            },
          }),
    });
  }

  /**
   * Every vendor loaded, the platform's own among them.
   *
   * @returns Them, read when asked.
   */
  #vendorList(): readonly LoadedVendor[] {
    return [...this.#vendors.values()];
  }

  /**
   * Tells discovery that what is added changed, without letting its failure reach the caller.
   *
   * @returns A promise that settles once discovery has read it again, or failed to.
   */
  async #refreshDiscovery(): Promise<void> {
    try {
      await this.#discovery?.refresh();
    } catch (error: unknown) {
      this.#options.logger.warn({ err: error }, 'Discovery could not read what is added');
    }
  }

  /**
   * Tells discovery that a device was removed, without letting its failure reach the caller.
   *
   * @param vendorId - The vendor it was of, when known.
   * @returns A promise that settles once discovery has read it again and asked the network.
   */
  async #releaseDiscovery(vendorId: string | undefined): Promise<void> {
    try {
      await this.#discovery?.release(vendorId);
    } catch (error: unknown) {
      this.#options.logger.warn({ err: error }, 'Discovery could not read what is added');
    }
  }

  /**
   * Tells the Brokers pages what the brokers announce of themselves: how they stand, the devices
   * they hear, the nodes, the clients. What only the owner changes is told by the methods that
   * change it.
   */
  #followBrokers(): void {
    const changed = this.#brokerEvents.changed;

    this.#mqtt.onState(() => {
      changed({ broker: 'mqtt', part: 'status' });
    });
    this.#mqtt.onDevices(() => {
      changed({ broker: 'mqtt', part: 'devices' });
      changed({ broker: 'mqtt', part: 'status' });
    });
    this.#mqtt.onClients(() => {
      changed({ broker: 'mqtt', part: 'clients' });
      changed({ broker: 'mqtt', part: 'status' });
    });
    this.#matter.onNodes(() => {
      changed({ broker: 'matter', part: 'nodes' });
      changed({ broker: 'matter', part: 'network' });
      changed({ broker: 'matter', part: 'status' });
    });
    this.#bluetooth.onDevices(() => {
      changed({ broker: 'bluetooth', part: 'found' });
      changed({ broker: 'bluetooth', part: 'devices' });
    });
    this.#bluetooth.onAdapterOff(() => {
      changed({ broker: 'bluetooth', part: 'status' });
      changed({ broker: 'bluetooth', part: 'scanners' });
    });
    this.#infrared.onDevices(() => {
      changed({ broker: 'infrared', part: 'remotes' });
      changed({ broker: 'infrared', part: 'status' });
    });
    this.#modbus.onDevices(() => {
      changed({ broker: 'modbus', part: 'devices' });
      changed({ broker: 'modbus', part: 'found' });
      changed({ broker: 'modbus', part: 'status' });
    });
  }

  /**
   * Stops everything.
   *
   * @returns A promise that settles once every subscription is dropped and every connection is
   * closed.
   */
  public async stop(): Promise<void> {
    this.#packages.stop();
    this.#cameras.stop();
    this.#images.stop();
    this.#vendorContainers.stop();
    await this.#discovery?.stop();
    this.#discovery = undefined;
    await this.#stopListening([...new Set([...this.#listening.keys(), ...this.#importing.keys()])]);

    for (const running of this.#running.values()) {
      for (const subscription of running.subscriptions) {
        subscription.unsubscribe();
      }
    }

    for (const subscription of this.#management) {
      subscription.unsubscribe();
    }

    this.#management = [];
    this.#running.clear();
    await this.#pool.closeAll();
    // Bounded: on a first start matter.js is still downloading the vendors' certificates, and waits
    // for them; what comes after - the MQTT broker's store - must close whatever it does.
    await Promise.race([
      this.#matter.stop(),
      delay(MATTER_STOP_TIMEOUT_MS, undefined, { ref: false }),
    ]);
    await this.#mqtt.stop();
    this.#modbus.stop();
    this.#modbusPool.closeAll();
    await this.#serial.stop();
    await this.#bluetooth.stop();
    this.#infrared.stop();
    await this.#thread.stop();
    this.#brokerEvents.stop();

    // Whatever the vendors' own code holds - a UDP port - is let go of with them.
    await Promise.all([...this.#vendors.values()].map(async (vendor) => vendor.release()));
    await this.#client.drain();
  }

  /**
   * Sends one of the ops a device plays a broker's role with - a Bluetooth proxy's, an IR
   * blaster's - over its instance's connection, as a command would go.
   *
   * @param deviceId - The device.
   * @param op - The op.
   * @param args - Its arguments.
   * @param within - How long it may take, in milliseconds, or a signal that ends it.
   * @returns What the device answered.
   * @throws {ConflictError} When the device is not running.
   */
  async #sendRole(
    deviceId: string,
    op: string,
    args: JsonObject,
    within: number | AbortSignal,
  ): Promise<unknown> {
    const running = this.#running.get(deviceId);
    const deviceKey = running?.book.claims()[0]?.deviceKey;

    if (running === undefined || deviceKey === undefined) {
      throw new ConflictError(`${deviceId} is not running`, { details: { deviceId } });
    }

    return running.session.send(
      { deviceKey, op, args },
      typeof within === 'number' ? AbortSignal.timeout(within) : within,
    );
  }

  /**
   * Starts some instances again, one after another, so they are identified anew.
   *
   * @param ids - The instances.
   * @param why - What changed, for the log.
   * @returns Once they started again; a failure is logged.
   */
  async #reloadAll(ids: readonly string[], why: string): Promise<void> {
    for (const id of ids) {
      try {
        // One after another: they share the one connection.
        // eslint-disable-next-line no-await-in-loop -- see above
        await this.reloadInstance(id);
      } catch (error: unknown) {
        this.#options.logger.warn(
          { err: error, instanceId: id, why },
          'Could not start a device again',
        );
      }
    }
  }

  /**
   * Starts again the instances of Modbus devices that were saved, or whose template was, so they
   * read the template as it is now.
   *
   * @param deviceKeys - The devices.
   * @returns Once they started again; a failure is logged.
   */
  async #reloadModbus(deviceKeys: readonly string[]): Promise<void> {
    try {
      const taken = await loadTakenDevices(this.#options.db);

      for (const deviceKey of deviceKeys) {
        const added = taken.modbus.get(deviceKey);

        if (added !== undefined) {
          // One after another: they share the one connection.
          // eslint-disable-next-line no-await-in-loop -- see above
          await this.reloadInstance(added.instanceId);
        }
      }
    } catch (error: unknown) {
      this.#options.logger.warn({ err: error }, 'Could not start the saved Modbus devices again');
    }
  }

  /**
   * Re-reads one instance from the registry and makes what is running match it.
   *
   * What the API asks for after it has written a row: the instance is stopped if it was running
   * and started again from the row as it now stands - so a changed address takes effect, an
   * instance switched off goes quiet, and one switched on comes up - without the service being
   * restarted. The answer is where it ended up, read back from the row the start recorded it in.
   *
   * @param id - Which instance.
   * @returns Its state and last error, as the interface will show them.
   * @throws {NotFoundError} When no row has that id. Whatever was running under it is stopped
   * first: a row that is gone is an instance that should not be.
   */
  public async reloadInstance(id: string): Promise<ReloadReply> {
    return this.#inTurn(id, async () => {
      const instance = await loadInstance(this.#options.db, id);

      await this.#stopInstance(id);

      if (instance === undefined) {
        await this.#refreshDiscovery();

        throw new NotFoundError('No integration has that id', { details: { id } });
      }

      await this.#startInstance(instance);
      await this.#refreshDiscovery();

      return readStatus(this.#options.db, id);
    });
  }

  /**
   * Starts every instance of a vendor again and has its listener look now: an account of it
   * signed in or out, or a package it needs started or stopped, so its devices can connect, or
   * cannot any more.
   *
   * @param vendorId - The vendor.
   * @param why - What changed, for the log.
   * @returns Once they are started again; a failure is in each instance's own status.
   */
  async #restartVendor(vendorId: string, why: string): Promise<void> {
    const instances = (await loadInstances(this.#options.db)).filter((instance) =>
      instance.kind.startsWith(`${vendorId}/`),
    );

    for (const instance of instances) {
      try {
        // One after another: they may share one connection.
        // eslint-disable-next-line no-await-in-loop -- see above
        await this.reloadInstance(instance.id);
      } catch (error: unknown) {
        vendorLoggerOf(this.#options.logger, vendorId).warn(
          { err: error, instanceId: instance.id, why },
          'Could not start an instance again',
        );
      }
    }

    this.#discovery?.rescan(vendorId);
  }

  /**
   * Stops one instance and drops it, without reading the registry.
   *
   * What the API asks for just before `core` deletes the instance's rows: nothing is re-read,
   * because there will be nothing to read, and nothing is started. The row is still there at
   * this point, so the stop records `stopped` on it as usual; if the owner's delete then fails
   * halfway, the row says exactly what is true, and a second delete asks this again to no
   * effect. Asked for an instance that is not running - or was never loaded - it says so and
   * does nothing, so the API's retry costs nothing.
   *
   * @param id - Which instance.
   * @returns Whether there was anything running to stop.
   */
  public async forgetInstance(id: string): Promise<ForgetReply> {
    const wasRunning = this.#running.has(id) || this.#listening.has(id);
    const kind = this.#running.get(id)?.instance.kind;

    if (kind !== undefined) {
      const [vendorId = ''] = kind.split('/');

      this.#forgotten.set(id, vendorId);
    }

    const instance = this.#running.get(id)?.instance ?? (await loadInstance(this.#options.db, id));
    const externalId = await loadExternalId(this.#options.db, id);

    // In turn: a reload under way would otherwise start it again once this stopped it.
    await this.#inTurn(id, async () => this.#stopInstance(id));

    if (instance !== undefined && externalId !== null) {
      // Nothing is behind a device that goes: what was heard of its children would add them back.
      this.#discovery?.forgetChildrenOf(instance.kind.split('/')[0] ?? '', externalId);
    }

    if (instance?.transport === MATTER_TRANSPORT || instance?.transport === MQTT_HOUSE_TRANSPORT) {
      const deviceKey = await loadExternalId(this.#options.db, id);

      if (deviceKey !== null && instance.transport === MATTER_TRANSPORT) {
        await this.#matter.release(deviceKey);
      } else if (deviceKey !== null) {
        this.#mqtt.release(deviceKey);
      }
    }

    if (instance?.transport === MODBUS_TRANSPORT || instance?.transport === INFRARED_TRANSPORT) {
      const deviceKey = await loadExternalId(this.#options.db, id);

      // Its row goes, or discovery would add the device straight back.
      if (deviceKey !== null && instance.transport === MODBUS_TRANSPORT) {
        await this.#modbus.release(deviceKey);
      } else if (deviceKey !== null) {
        await this.#infrared.release(deviceKey);
      }
    }

    // Its port goes free: the database frees it with the instance's row, the broker's copy here.
    await this.#serial.releaseInstance(id);
    // A proxy's row goes with the instance's; the broker's copy here.
    this.#bluetooth.releaseInstance(id);
    // A blaster's remotes let go of it with the instance's row; the broker's copy here.
    this.#infrared.releaseInstance(id);

    // Not refreshed here: the rows are still there until `core` deletes them, and the device
    // would be offered again only to be taken away. `core` says when they are gone, and
    // discovery is told then.
    return { wasRunning };
  }

  /**
   * Stops one instance, if it is running.
   *
   * The instance's own subscriptions are dropped and its hold on the connection released; the
   * connection itself closes only if nobody else holds it, and if somebody does, that somebody's
   * subscription set is applied whole so the transport stops carrying what the stopped instance
   * asked for. Nothing is drained: the per-instance client shares the bus connection with
   * everything else in the service.
   *
   * @param id - Which instance.
   * @returns A promise that settles once the instance is gone and the row says `stopped`.
   */
  async #stopInstance(id: string): Promise<void> {
    await this.#stopListening([id]);
    this.#setUps.drop(id);

    const logger = this.#running.get(id)?.logger ?? this.#options.logger;

    if (!(await this.#dropRunning(id))) {
      return;
    }

    await this.#recordStatus(id, 'stopped');
    // A blaster stopped: its remotes' buttons cannot be sent.
    void this.#infrared.refresh();
    logger.info('Integration instance stopped');
  }

  /**
   * Takes one instance out of what runs: its subscriptions dropped, its hold on the connection and
   * its port let go, and whoever still shares the connection given its own subscription set.
   *
   * @param id - Which instance.
   * @returns Whether it was running.
   */
  async #dropRunning(id: string): Promise<boolean> {
    const running = this.#running.get(id);

    if (running === undefined) {
      return false;
    }

    for (const subscription of running.subscriptions) {
      subscription.unsubscribe();
    }

    this.#running.delete(id);
    await this.#pool.release(id);
    // Its code closes its port with the connection; a port it left open is closed here.
    await this.#serial.stopped(id);

    const sharing = [...this.#running.values()].find(
      (other) => other.session.key === running.session.key,
    );

    if (sharing !== undefined) {
      await this.#applySubscriptions(sharing.instance.id);
    }

    return true;
  }

  /**
   * Starts one instance, or records why it could not start.
   *
   * @param stored - What the owner configured, as read from the registry.
   * @returns A promise that settles once it is running or recorded as failed.
   */
  async #startInstance(stored: IntegrationInstance): Promise<void> {
    const { db } = this.#options;
    const vendorId = vendorOfTransport(stored.kind);
    // Every line about the device says which one it is, and whose.
    const logger = vendorLoggerOf(this.#options.logger, vendorId).child({ instanceId: stored.id });

    try {
      if (!stored.isEnabled) {
        await this.#recordStatus(stored.id, 'disabled');

        return;
      }

      await this.#recordStatus(stored.id, 'starting');

      // Opened here, inside the catch: a key that no longer opens this instance's secrets fails
      // this instance with a message naming the key, and nothing else.
      const instance = await this.#withVendorSettings(openInstance(stored, this.#secretsKey));
      const integration = this.#integrations.require(instance.kind);
      const serial = serialDeviceConfigSchema.safeParse(instance.transportConfig['serial']);

      // A device on a serial port holds it before its code opens it; one held by another stays
      // with it, and the device's code is refused it (the page shows the two as a conflict).
      if (serial.success) {
        await this.#serial.claim(instance.id, serial.data);
      }

      const connection = await this.#pool.acquire(
        instance.transport,
        instance.transportConfig,
        instance.id,
        vendorId,
      );

      const book = new DeviceBook();
      const client = new BusClient({
        transport: this.#options.bus.transport,
        source: instance.id,
        logger,
        requestTimeoutMs: this.#options.config.HUB_COMMAND_TIMEOUT_MS,
      });
      const subscriptions = startInstanceServices({
        instanceId: instance.id,
        options: instance.options,
        integration,
        book,
        client,
        session: connection,
        logger,
        commandTimeoutMs: commandTimeoutOf(
          instance.transport,
          this.#options.config.HUB_COMMAND_TIMEOUT_MS,
        ),
      });

      this.#running.set(instance.id, {
        instance,
        integration,
        book,
        session: connection,
        client,
        logger,
        subscriptions,
      });

      // A Modbus device or a remote is identified again on every start, never bound from the kept
      // claim: the claim holds its template or its buttons, which the owner may have changed since.
      if (instance.transport === MODBUS_TRANSPORT || instance.transport === INFRARED_TRANSPORT) {
        await this.#recordStatus(instance.id, 'identifying');
        this.#listen(this.#running.get(instance.id), await loadExternalId(db, instance.id));

        return;
      }

      // The device it identified last time, bound again from the claim that was kept for it.
      // After the instance is in `#running`, because applying the subscriptions reads it there.
      const restored = await loadBinding(db, instance.id, integration, instance.options);

      if (restored.status === 'bound') {
        book.bind(restored.binding);
        await this.#applySubscriptions(instance.id);
        await this.#recordStatus(instance.id, 'running');
        // A blaster runs: its remotes' buttons can be sent.
        void this.#infrared.refresh();
        logger.info(
          { kind: instance.kind, externalId: restored.externalId },
          'Integration instance started',
        );

        return;
      }

      if (restored.status === 'unrestorable') {
        logger.warn(
          { externalId: restored.externalId, reason: restored.reason },
          'The device could not be bound from its row and will be identified again',
        );
      } else if (restored.status === 'adopted') {
        logger.info(
          { externalId: restored.externalId },
          'Listening for the device it was adopted as',
        );
      } else if (restored.status === 'missing') {
        logger.warn(
          { instanceId: instance.id },
          'No device row for this instance: it was not created through the API',
        );
      }

      await this.#recordStatus(instance.id, 'identifying');
      this.#listen(
        this.#running.get(instance.id),
        restored.status === 'unrestorable' || restored.status === 'adopted'
          ? restored.externalId
          : null,
      );
    } catch (error: unknown) {
      // Recorded rather than thrown. An owner who mistyped a broker address should see that one
      // instance red in the interface, not a service that will not come up.
      const message = failureReason(error);

      // Taken out whole when it failed after it was running, or its subscriptions would go on
      // sending commands to a connection it no longer holds. Never thrown from: a database that
      // is down must not stop the hub starting its other instances.
      try {
        if (!(await this.#dropRunning(stored.id))) {
          await this.#pool.release(stored.id);
        }

        await this.#recordStatus(stored.id, 'failed', message);
      } catch (cleanup: unknown) {
        logger.error(
          { err: cleanup, instanceId: stored.id },
          'Could not record that an instance failed',
        );
      }

      // A blaster that failed cannot send, whatever its row said before the hub started.
      void this.#infrared.refresh();
      logger.error({ kind: stored.kind }, message);
    }
  }

  /**
   * Removes a device added by hand that turned out to be hardware already in the house: the
   * instance stops, then `core` releases its rows, as a removal by the owner does, and the
   * `removed` event says why, so the owner is told which device it already is.
   *
   * @param id - The instance.
   * @param duplicate - What `core` said: the device it already is.
   */
  async #removeDuplicate(id: string, duplicate: DuplicateDeviceDetails): Promise<void> {
    const { logger } = this.#options;

    logger.warn(
      { instanceId: id, duplicateOf: duplicate.duplicateOf.id },
      'The device is already in the house as another: removing this one',
    );

    try {
      await this.forgetInstance(id);
      await this.#client.request(
        busSubjects.service(CORE_SERVICE, CORE_UNREGISTER_METHOD),
        { integrationId: id, reason: 'duplicate', duplicateOf: duplicate.duplicateOf },
        unregisterDeviceReplySchema,
      );
    } catch (error: unknown) {
      logger.error(
        { err: error, instanceId: id },
        'Could not remove a device that is already in the house',
      );
    }
  }

  /**
   * Starts listening for an instance's device, detached from whoever started the instance.
   *
   * @param running - The instance, as it is running.
   * @param expectedExternalId - What the row says the device is, when it was identified before.
   */
  #listen(running: RunningInstance | undefined, expectedExternalId: string | null): void {
    if (running === undefined) {
      return;
    }

    const id = running.instance.id;
    const abort = new AbortController();
    const done = this.#identify(running, expectedExternalId, abort.signal)
      .catch((error: unknown) => {
        // Only a failure to record a failure gets here - the database is down - and nobody else
        // waits on this promise to be told.
        running.logger.error({ err: error }, 'Could not record why the device was not identified');
      })
      .finally(() => {
        if (this.#listening.get(id)?.abort === abort) {
          this.#listening.delete(id);
        }
      });

    this.#listening.set(id, { abort, done });
  }

  /**
   * Ends the search for some instances' devices, and waits until each has ended.
   *
   * Waited for, not just signalled: a reply from `core` landing after the instance was stopped
   * would bind a device to an instance that is gone, and a reload must not overlap the search
   * it replaces.
   *
   * @param ids - Which instances.
   * @returns A promise that settles once none of them is listening.
   */
  async #stopListening(ids: readonly string[]): Promise<void> {
    await Promise.all(
      ids.map(async (id): Promise<void> => {
        const listening = this.#listening.get(id);

        // An import of the device's past only stops: it asks `core` nothing once it is told to.
        this.#importing.get(id)?.abort();
        this.#importing.delete(id);

        if (listening !== undefined) {
          listening.abort.abort();
          await listening.done;
        }
      }),
    );
  }

  /**
   * Whether an instance is reached through a `service` connection of its vendor.
   *
   * @param instance - The instance.
   * @returns True for a service's device.
   */
  #isService(instance: IntegrationInstance): boolean {
    const [vendorId = ''] = instance.kind.split('/');

    return (
      this.#vendors
        .get(vendorId)
        ?.connections.some(
          (connection) =>
            connection.file.id === instance.connectionId && connection.file.kind === 'service',
        ) ?? false
    );
  }

  /**
   * A vendor's gateways running now through one connection: the instances bound to a driver the
   * connection reaches itself, not to one of its children's.
   *
   * @param vendorId - The vendor.
   * @param connectionId - The gateway connection.
   * @returns Each gateway's id and what it is reached with, secrets opened.
   */
  #gatewaysOf(vendorId: string, connectionId: string): GatewayHandle[] {
    const connection = this.#vendors
      .get(vendorId)
      ?.connections.find((each) => each.file.id === connectionId);
    const own = new Set(connection?.plan?.drivers.map((driver) => driver.id) ?? []);

    return [...this.#running.values()]
      .filter(
        ({ instance }) =>
          instance.connectionId === connectionId &&
          instance.kind.startsWith(`${vendorId}/`) &&
          own.has(instance.kind.slice(vendorId.length + 1)),
      )
      .flatMap(({ instance, book }) =>
        book.bindings().map((binding) => ({
          externalId: binding.claim.externalId,
          driverId: instance.kind.slice(vendorId.length + 1),
          name: instance.name,
          config: instance.transportConfig,
        })),
      );
  }

  /**
   * Claims a declarative driver's device through its connection (plan §5.14): with what it was
   * recognised by moments before it was added; else with its connection's probe at the address it
   * was added with; else, for a connection with no probe to ask and nothing listening - a module
   * recognised it - with the id it was added with, as recognised then.
   *
   * @param instance - The instance, not bound yet.
   * @param signal - Ends the probe.
   * @returns The claim, or undefined when nothing answered for it yet.
   */
  async #claimThroughConnection(
    instance: IdentifiableInstance,
    signal: AbortSignal,
  ): Promise<Claim | undefined> {
    const discovery = this.#discovery;

    if (discovery === undefined) {
      return undefined;
    }

    const [vendorId = ''] = instance.integration.id.split('/');
    const expected = instance.expectedExternalId;
    const kept = expected === null ? undefined : discovery.claimOf(vendorId, expected);

    if (kept !== undefined) {
      return kept;
    }

    const connection = this.#vendors
      .get(vendorId)
      ?.connections.find((each) => each.file.id === instance.connectionId);
    const { file } = connection ?? {};
    // A part is reached at its device's address, which answers as the device: only the children's
    // listeners say which part it is, and what they say is waited for.
    const [, driverId = ''] = instance.integration.id.split('/');
    const children = connection?.children;
    const isChild =
      children !== undefined &&
      children.plan.drivers.some((driver) => driver.id === driverId) &&
      connection?.plan?.drivers.some((driver) => driver.id === driverId) !== true;
    const rules =
      !isChild &&
      (file?.kind === 'device' || file?.kind === 'gateway') &&
      file.identify !== undefined &&
      !('module' in file.identify)
        ? file.identify
        : undefined;

    if (rules?.probe !== undefined && file !== undefined) {
      const found = await discovery.probeAt(
        vendorId,
        rules.probe,
        instance.transportConfig,
        signal,
      );
      const read = found === undefined ? undefined : discovery.recognise(vendorId, file.id, found);
      const externalId = read?.identity.externalId ?? null;

      return found === undefined || read === undefined || externalId === null
        ? undefined
        : {
            deviceKey: found.deviceKey,
            externalId,
            descriptor: found.payload,
            identity: claimIdentityOf(read.identity, read.association?.model ?? null),
          };
    }

    // A connection that listens for this device hears it again - a gateway's children by the
    // children's listeners, the gateway itself by its own - and the sighting then carries what
    // its templates read: wait for it rather than bind with nothing to read.
    const sources = isChild ? children.sources : (connection?.sources ?? []);
    const listens = sources.length > 0;

    if (expected === null || listens) {
      return undefined;
    }

    const host = instance.transportConfig['host'];

    return {
      deviceKey: typeof host === 'string' ? host : expected,
      externalId: expected,
      descriptor: {},
    };
  }

  /**
   * Listens until the device is identified, then binds it and reports the instance running.
   *
   * Never rejects: the search logs its own failures, and whatever else goes wrong is recorded
   * against the instance the way a failed start is.
   *
   * @param running - The instance, as it is running.
   * @param expectedExternalId - What the row says the device is, when it was identified before.
   * @param signal - Ends the search.
   * @returns A promise that settles once the search has ended, one way or the other.
   */
  async #identify(
    running: RunningInstance,
    expectedExternalId: string | null,
    signal: AbortSignal,
  ): Promise<void> {
    const { db, logger } = this.#options;
    const id = running.instance.id;

    try {
      const found: Identified | undefined = await this.#identification.identify(
        {
          instanceId: id,
          integration: running.integration,
          options: running.instance.options,
          transportId: running.instance.transport,
          transportConfig: running.instance.transportConfig,
          expectedExternalId,
          isService: this.#isService(running.instance),
          connectionId: running.instance.connectionId,
        },
        signal,

        /**
         * Writes why the device is not identified yet next to the state, where the interface
         * shows it, and says so to whoever is showing it.
         *
         * @param reason - Why, in an owner's words.
         */
        (reason: string): void => {
          if (signal.aborted) {
            return;
          }

          void recordListening(db, id, reason)
            .then(async () => this.#announceUpdated(id))
            .catch((error: unknown) => {
              logger.warn({ err: error, instanceId: id }, 'Could not record why it is listening');
            });
        },
      );

      // Stopped, or replaced by a reload while the search was out: whatever was found belongs
      // to an instance that is no longer this one.
      if (found === undefined || signal.aborted || this.#running.get(id) !== running) {
        return;
      }

      running.book.bind(found.binding);
      await this.#applySubscriptions(id);
      await recordStatus(db, id, 'running');
      // A blaster runs, or a remote is in the house: the Infrared broker reads them again.
      void this.#infrared.refresh();
      await this.#announceUpdated(id);
      await this.#refreshDiscovery();
      logger.info(
        {
          instanceId: id,
          kind: running.instance.kind,
          externalId: found.externalId,
          entities: found.entityIds.length,
        },
        'Integration instance started',
      );

      // Entities `core` has just created - a device added, typed in or adopted - have no history
      // yet: the one time their past is asked for. Not awaited, so a stop or a reload is never
      // held up by a vendor's download; `#stopListening` ends it.
      if (found.createdEntityIds.length > 0 && running.integration.history !== undefined) {
        this.#startImport(running, found.binding, new Set(found.createdEntityIds));
      }
    } catch (error: unknown) {
      const duplicate = duplicateOf(error);

      if (duplicate !== undefined) {
        // Not awaited: stopping the instance waits for this search, which ends by returning.
        void this.#removeDuplicate(id, duplicate);

        return;
      }

      const message = failureReason(error);

      await recordStatus(db, id, 'failed', message);
      // A blaster that failed cannot send, whatever its row said before the hub started.
      void this.#infrared.refresh();
      await this.#announceUpdated(id);
      logger.error({ instanceId: id, kind: running.instance.kind }, message);
    }
  }

  /**
   * Imports the past readings of a device's new entities, in the background. Never rejects: a
   * past that could not be read leaves the device as it is, with its history starting now.
   *
   * @param running - The instance, as it is running.
   * @param binding - The device it identified.
   * @param entityIds - The entities `core` has just created.
   */
  #startImport(
    running: RunningInstance,
    binding: DeviceBinding,
    entityIds: ReadonlySet<EntityId>,
  ): void {
    const { logger } = this.#options;
    const instanceId = running.instance.id;
    const abort = new AbortController();

    this.#importing.get(instanceId)?.abort();
    this.#importing.set(instanceId, abort);

    void importHistory({
      instanceId,
      integration: running.integration,
      context: running.book.contextFor(binding, running.instance.options),
      entityIds,
      connection: running.session,
      client: running.client,
      logger,
      signal: abort.signal,
    })
      .then((outcome) => {
        if (outcome !== undefined) {
          logger.info({ instanceId, ...outcome }, "Imported the device's past readings");
        }
      })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) {
          logger.warn({ err: error, instanceId }, "Could not import the device's past readings");
        }
      })
      .finally(() => {
        if (this.#importing.get(instanceId) === abort) {
          this.#importing.delete(instanceId);
        }
      });
  }

  /**
   * Writes where an instance stands, and tells whoever shows the device: a page that read it as
   * failed or starting would otherwise say so until it was opened again.
   *
   * @param id - The instance.
   * @param state - Where it stands.
   * @param lastError - Why it failed, for `failed`.
   */
  async #recordStatus(id: string, state: IntegrationState, lastError?: string): Promise<void> {
    await recordStatus(this.#options.db, id, state, lastError);
    await this.#announceUpdated(id);
  }

  /**
   * Tells whoever shows the device that something on its row changed without anyone editing it:
   * its state, why it is still listening, its firmware.
   *
   * Never rejects: a list that is not told is a list that is read again on the next change, and
   * the change itself is already written.
   *
   * @param instanceId - The instance, which is the device's id.
   * @returns A promise that settles once the event is published, or could not be.
   */
  async #announceUpdated(instanceId: string): Promise<void> {
    try {
      const name = (await loadDeviceName(this.#options.db, instanceId)) ?? instanceId;
      const payload: DeviceEventPayload = {
        deviceId: instanceId,
        source: instanceId,
        name,
        entityIds: [],
      };

      this.#client.publish(busSubjects.deviceEvent('updated'), payload);
    } catch (error: unknown) {
      this.#options.logger.debug({ err: error, instanceId }, 'Could not announce a device change');
    }
  }

  /**
   * Puts the vendor's shared settings under an instance's own.
   *
   * The kind names the vendor; the vendor's `settings.json` says whether anything is required of
   * the owner; the row, if any, holds what they answered. An instance of a vendor that asks for
   * a key nobody has given cannot connect, and says so as its failure rather than as a
   * transport error about a missing header three layers down.
   *
   * @param instance - As read from the registry and opened.
   * @returns The instance with the vendor's values beneath its own.
   * @throws {Error} When the vendor is not loaded, or needs setting up first.
   */
  async #withVendorSettings(instance: IntegrationInstance): Promise<IntegrationInstance> {
    const [vendorId = ''] = instance.kind.split('/');
    const vendor = this.#vendors.get(vendorId);

    if (vendor === undefined) {
      throw new Error(
        `No loaded integration bundle is by the vendor ${vendorId}, so ${instance.kind} has no driver`,
      );
    }

    const waits = this.#packages.problemsOf(vendorId);

    if (waits.length > 0) {
      throw new Error(waits.join('; '));
    }

    const saved = await loadVendorSettings(this.#options.db, vendorId, this.#secretsKey);

    return withVendorSettings(instance, vendor.manifest.name, vendor.settings, saved);
  }

  /**
   * Tells a connection everything the instances on it now need carried.
   *
   * Recomputed from scratch and applied whole, rather than added to. A connection is shared, so
   * the transport has no way to know which of its standing requests belonged to which instance -
   * and asking it to work that out is how a stopped instance ends up either still being polled or
   * taking somebody else's subscription down with it.
   *
   * @param instanceId - The instance whose connection changed.
   * @returns A promise that settles once the transport has applied the set.
   */
  async #applySubscriptions(instanceId: string): Promise<void> {
    const changed = this.#running.get(instanceId);

    if (changed === undefined) {
      return;
    }

    const sharing = [...this.#running.values()].filter(
      (running) => running.session.key === changed.session.key,
    );

    await changed.session.apply(
      planSubscriptions(
        sharing.map((running) =>
          running.integration.subscriptions(running.book.claims(), running.instance.options),
        ),
      ),
    );
  }

  /**
   * Says every entity reached over a connection that dropped is unreachable until it reports.
   *
   * @param key - The connection.
   */
  #connectionDropped(key: string): void {
    for (const running of this.#running.values()) {
      if (running.session.key !== key) {
        continue;
      }

      const reports = running.book.withAvailability(false);

      if (reports.length > 0) {
        publishReports(running.client, reports);
      }
    }
  }

  /**
   * Offers one inbound message to every instance sharing the connection it arrived on.
   *
   * @param message - What arrived.
   */
  #ingest(message: TransportInbound): void {
    for (const running of this.#running.values()) {
      if (running.session.key !== message.sessionKey) {
        continue;
      }

      // One instance's integration failing on a message must not keep it from the others.
      try {
        this.#ingestOne(running, message);
      } catch (error: unknown) {
        running.logger.warn(
          { err: error, deviceKey: message.deviceKey },
          'An integration could not read a message from its device; dropped',
        );
      }
    }
  }

  /**
   * Offers one inbound message to one instance.
   *
   * @param running - The instance.
   * @param message - What arrived.
   * @throws {Error} Whatever the integration's code throws reading it.
   */
  #ingestOne(running: RunningInstance, message: TransportInbound): void {
    const reports = this.#images.take(
      running.book.ingest(running.integration, running.instance.options, message),
      (report) => {
        publishReports(running.client, [report]);
      },
    );

    if (reports.length > 0) {
      publishReports(running.client, reports);
    }

    if (running.logger.isLevelEnabled('debug')) {
      running.logger.debug(
        { deviceKey: message.deviceKey, entities: reports.map((report) => report.entityId) },
        reports.length > 0 ? 'The device said how it is' : 'The device said nothing new',
      );
    }

    const info = running.book.infoOf(running.integration, running.instance.options, message);

    if (info?.firmware !== undefined) {
      void this.#reportInfo(running.instance.id, info.firmware);
    }

    if (info?.setUp !== undefined) {
      const instanceId = running.instance.id;

      this.#setUps.follow(instanceId, info.setUp.claim, info.setUp.isNew, (claim) => {
        void this.#describeAgain(instanceId, claim);
      });
    }
  }

  /**
   * Describes a device again from what it says it is now: `core` keeps the entities still
   * described, removes the others and adds the new ones, and the instance starts again bound to
   * the new claim.
   *
   * @param instanceId - The instance, which is the device's id.
   * @param claim - The claim to describe it from.
   * @returns A promise that settles once done, or said why not.
   */
  async #describeAgain(instanceId: string, claim: Claim): Promise<void> {
    const running = this.#running.get(instanceId);
    const { logger } = this.#options;

    if (running === undefined) {
      return;
    }

    try {
      const { descriptor, registrations } = describeDevice(
        instanceId,
        running.integration,
        claim,
        running.instance.options,
      );

      if (registrations.length === 0) {
        logger.warn(
          { instanceId },
          'A device set up differently describes no entity: left as it was',
        );

        return;
      }

      await this.#client.request(
        busSubjects.service(CORE_SERVICE, CORE_REGISTER_METHOD),
        {
          integrationId: instanceId,
          externalId: descriptor.externalId,
          ...(descriptor.model === undefined ? {} : { model: descriptor.model }),
          config: configOf(claim),
          entities: registrations,
          replacesEntities: true,
        },
        registerDeviceReplySchema,
      );
      logger.info({ instanceId }, 'A device was set up differently: described it again');
      await this.reloadInstance(instanceId);
    } catch (error: unknown) {
      logger.warn({ err: error, instanceId }, 'Could not describe a device set up differently');
    }
  }

  /**
   * Tells `core` which firmware a running device reports now, which `core` writes down - and
   * announces - only when it differs from the row.
   *
   * @param instanceId - The instance, which is the device's id.
   * @param info - What the device says.
   * @returns A promise that settles once `core` answered, or did not.
   */
  async #reportInfo(instanceId: string, info: DeviceInfo): Promise<void> {
    const request: DeviceInfoRequest = {
      integrationId: instanceId,
      ...(info.swVersion === undefined ? {} : { swVersion: info.swVersion.slice(0, 64) }),
      ...(info.hwVersion === undefined ? {} : { hwVersion: info.hwVersion.slice(0, 64) }),
    };

    try {
      await this.#client.request(
        busSubjects.service(CORE_SERVICE, CORE_DEVICE_INFO_METHOD),
        request,
        deviceInfoReplySchema,
      );
    } catch (error: unknown) {
      this.#options.logger.debug({ err: error, instanceId }, 'Could not report a device firmware');
    }
  }
}
