/**
 * The real server around a stub database and a hub that answers on a bus in memory.
 *
 * The database is a stub that rejects everything - or, when asked, one with nothing in it -
 * which is exactly right for what the route tests assert: a configuration is checked against
 * the bundle before a row is touched, and the catalogue comes from the hub. What the hub is given and what comes back from it is the whole of the interest.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import { resolveDataLayout } from '@nebulahome/config';
import {
  applySceneRequestSchema,
  commandNameOf,
  houseChecks,
  missingOf,
  ownersOf,
  parseEntityId,
  referencesOfScene,
  sceneMemberKey,
  sceneMembersSchema,
  targetHouseFromRows,
  cancelAutomationTestRequestSchema,
  CORE_APPLY_SCENE_METHOD,
  CORE_CANCEL_AUTOMATION_TEST_METHOD,
  CORE_REMOVE_AUTOMATION_METHOD,
  CORE_SYNC_AUTOMATION_METHOD,
  CORE_SYNC_HOUSE_METHOD,
  calendarIcsRefreshRequestSchema,
  calendarIcsTestRequestSchema,
  CORE_CALENDAR_ICS_REFRESH_METHOD,
  CORE_CALENDAR_ICS_TEST_METHOD,
  CORE_SYNC_CALENDARS_METHOD,
  syncCalendarsRequestSchema,
  type CalendarIcsRefreshReply,
  type CalendarIcsTestReply,
  type CalendarIcsTestRequest,
  type SyncCalendarsReply,
  CORE_TEST_AUTOMATION_BLOCK_METHOD,
  CORE_TRIGGER_AUTOMATION_METHOD,
  CORE_WEBHOOK_CALL_METHOD,
  removeAutomationRequestSchema,
  syncAutomationRequestSchema,
  syncHouseRequestSchema,
  webhookCallRequestSchema,
  testAutomationBlockRequestSchema,
  triggerAutomationRequestSchema,
  type ApplySceneReply,
  type ApplySceneRequest,
  type AutomationTestReply,
  type CancelAutomationTestReply,
  type RemoveAutomationReply,
  type SyncAutomationReply,
  type SyncHouseReply,
  type TestAutomationBlockRequest,
  type TriggerAutomationReply,
  type WebhookCallReply,
  type WebhookCallRequest,
  accountSignOutRequestSchema,
  HUB_ACCOUNT_SIGN_OUT_METHOD,
  HUB_PAIRING_ANSWER_METHOD,
  HUB_PAIRING_BEGIN_METHOD,
  HUB_PAIRING_CANCEL_METHOD,
  HUB_PAIRING_POLL_METHOD,
  pairingAnswerRequestSchema,
  pairingBeginRequestSchema,
  pairingFlowRequestSchema,
  type JsonObject,
  type PairingStep,
  BACKUP_METHODS,
  BACKUP_SERVICE,
  backupBrowseRequestSchema,
  backupDeleteArchiveRequestSchema,
  backupEmptyRequestSchema,
  backupIngestUploadRequestSchema,
  backupInspectRequestSchema,
  backupKeepArchiveRequestSchema,
  backupLocationRequestSchema,
  backupArchiveRequestSchema,
  backupReleaseDownloadRequestSchema,
  backupRestoreBusRequestSchema,
  backupRunRequestSchema,
  backupScanRequestSchema,
  type BackupArchive,
  BUS_PATTERNS,
  busSubjects,
  HUB_MATTER_COMMISSION_METHOD,
  HUB_MATTER_NETWORK_METHOD,
  HUB_MATTER_NODES_METHOD,
  HUB_MATTER_REMOVE_METHOD,
  HUB_MATTER_RESTORE_METHOD,
  HUB_MATTER_STATUS_METHOD,
  HUB_MQTT_CLIENT_ADD_METHOD,
  HUB_MQTT_CLIENT_REMOVE_METHOD,
  HUB_MQTT_CLIENTS_METHOD,
  HUB_MQTT_DEVICES_METHOD,
  HUB_MQTT_MAPPING_REMOVE_METHOD,
  HUB_MQTT_MAPPING_SAVE_METHOD,
  HUB_MODBUS_DEVICE_REMOVE_METHOD,
  HUB_MODBUS_DEVICE_SAVE_METHOD,
  HUB_MODBUS_DEVICES_METHOD,
  HUB_MODBUS_SETTINGS_METHOD,
  HUB_MODBUS_STATUS_METHOD,
  HUB_MODBUS_TEST_WRITE_METHOD,
  HUB_MQTT_MAPPINGS_METHOD,
  HUB_MQTT_RESTORE_METHOD,
  HUB_MQTT_SETTINGS_METHOD,
  HUB_MQTT_STATUS_METHOD,
  HUB_MQTT_TOPICS_METHOD,
  mqttClientAddRequestSchema,
  mqttClientRemoveRequestSchema,
  modbusDeviceInputSchema,
  modbusSettingsSchema,
  mqttMappingInputSchema,
  mqttMappingRemoveRequestSchema,
  mqttRestoreRequestSchema,
  mqttSettingsSchema,
  mqttTopicsRequestSchema,
  type ModbusDevice,
  type ModbusStatus,
  type MqttDevice,
  type MqttStatus,
  matterCommissionRequestSchema,
  matterNetworkRequestSchema,
  matterNodesRequestSchema,
  matterRemoveRequestSchema,
  matterRestoreRequestSchema,
  matterStatusRequestSchema,
  type MatterCommissioning,
  type MatterNetwork,
  type MatterNode,
  type MatterStatus,
  capabilityCommandRequestSchema,
  catalogueRequestSchema,
  CORE_REMOVE_ALIAS_METHOD,
  CORE_SERVICE,
  CORE_SYNC_ALIAS_METHOD,
  CORE_SYNC_ENTITY_METHOD,
  CORE_SYSTEM_MONITOR_METHOD,
  CORE_UNREGISTER_METHOD,
  ConflictError,
  containerControlRequestSchema,
  containerRemoveRequestSchema,
  discoveredConfigRequestSchema,
  discoveredDeviceSchema,
  discoveredRequestSchema,
  discoverRequestSchema,
  entityImageRequestSchema,
  forgetRequestSchema,
  parseCommandSubject,
  removeAliasRequestSchema,
  syncAliasRequestSchema,
  syncEntityRequestSchema,
  HUB_CATALOGUE_METHOD,
  HUB_DISCOVER_METHOD,
  HUB_DISCOVERED_CONFIG_METHOD,
  HUB_DISCOVERED_METHOD,
  HUB_VENDOR_UI_METHOD,
  HUB_ENTITY_IMAGE_METHOD,
  HUB_FORGET_METHOD,
  HUB_RELOAD_METHOD,
  HUB_SERVICE,
  ingressRequestSchema,
  managedRequestSchema,
  NotFoundError,
  ValidationError,
  SUPERVISOR_METHODS,
  SUPERVISOR_SERVICE,
  supervisorEmptyRequestSchema,
  reloadRequestSchema,
  vendorUiRequestSchema,
  systemMonitorRequestSchema,
  unregisterDeviceRequestSchema,
  type CapabilityCommandRequest,
  type CatalogueReply,
  type ConnectionView,
  type CommandAck,
  type ContainerListReply,
  type ContainerSummary,
  type IngressReply,
  type ManagedReply,
  type DiscoveredConfigReply,
  type DiscoveredDevice,
  type DiscoveredReply,
  type DiscoverReply,
  type DiscoverRequest,
  type EntityImageReply,
  type ForgetReply,
  type ForgetRequest,
  type IntegrationSetup,
  type ReloadReply,
  type ReloadRequest,
  type RemoveAliasReply,
  type RemoveAliasRequest,
  type SyncAliasReply,
  type SyncAliasRequest,
  type SyncEntityReply,
  type SyncEntityRequest,
  type SystemMonitorSnapshot,
  type UnregisterDeviceReply,
  type UnregisterDeviceRequest,
  type VendorUiReply,
  type BackupStatus,
  type SceneEntityOutcome,
} from '@nebulahome/contracts';
import { readTargetHouseRows, schema, sealSecret, secretsKeyFrom } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { Authenticator } from '../auth/authenticator.js';
import { ChallengeStore } from '../auth/challenges.js';
import { ReauthStore } from '../auth/reauth.js';
import { signAccessToken } from '../auth/tokens.js';
import { apiEnvSchema } from '../config.js';
import type { ApiContext } from '../context.js';
import { IdempotencyStore } from '../http/idempotency.js';
import { buildServer } from '../server.js';
import { AuditLog } from '../services/audit.js';
import { EventFanout } from '../services/events.js';
import type { FirewallGate } from '../services/firewall-gate.js';
import { LogPolicyKeeper } from '../services/log-policy.js';
import { MaintenanceMonitor } from '../services/maintenance.js';
import { createSsoContext } from '../services/sso/runtime.js';
import { WsRegistry } from '../services/ws-registry.js';

import { serveBrokersFake } from './brokers-fake.js';
import { testGeoip } from './geoip.js';
import { testIcons } from './icons.js';
import { testMapTiles } from './map-tiles.js';
import { servePacketManagerFake } from './packet-manager-fake.js';

/** An environment good enough to build a server from. */
export const ENVIRONMENT = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'fatal',
  NEBULA_VERSION: '0.0.0-dev',
  DATABASE_URL: 'postgres://nebula:nebula@localhost:5432/nebula',
  NATS_URL: 'nats://localhost:4222',
  API_JWT_SECRET: 'a-test-signing-key-of-at-least-32-chars',
  API_TOTP_ENCRYPTION_KEY: '00'.repeat(32),
  NEBULA_SECRETS_KEY: '11'.repeat(32),
};

/** The printer driver's declaration: an address and an access code, a fixed username. */
export const PRINTER_SETUP = {
  transport: {
    constants: { username: 'bblp', shouldVerifyCertificate: false },
    fields: [
      {
        key: 'url',
        type: 'text',
        label: 'Printer address',
        isRequired: true,
        maxLength: 512,
      },
      {
        key: 'password',
        type: 'secret',
        label: 'Access code',
        isRequired: true,
        minLength: 8,
        maxLength: 8,
      },
    ],
  },
  options: { constants: {}, fields: [] },
} satisfies IntegrationSetup;

/**
 * A way in to a vendor's devices, as the hub lists it.
 *
 * @param fields - What differs: its id, what it asks, the drivers it reaches.
 * @returns The connection.
 */
function connection(
  fields: Partial<ConnectionView> & Pick<ConnectionView, 'transports' | 'driverIds'>,
): ConnectionView {
  return {
    id: 'lan',
    kind: 'device',
    name: null,
    isAddable: true,
    account: null,
    broker: null,
    fields: [],
    constants: {},
    childDriverIds: [],
    adoption: 'owner',
    ...fields,
  };
}

/** The printer's local way in: what {@link PRINTER_SETUP} asks of its transport. */
const PRINTER_LAN = connection({
  constants: PRINTER_SETUP.transport.constants,
  fields: PRINTER_SETUP.transport.fields,
  transports: ['mqtt'],
  driverIds: ['printer'],
});

/** What the fake hub says it has loaded: a local vendor, and a cloud one that wants a key. */
export const CATALOGUE: CatalogueReply = {
  failures: [],
  vendors: [
    {
      id: 'bambu-lab',
      version: '1.0.0',
      origin: 'development',
      install: null,
      hasCode: false,
      name: 'Bambu Lab',
      logoPadding: 0,
      internetRequired: false,
      transports: ['mqtt'],
      wires: ['mqtt'],
      discoverySources: [],
      twins: [],
      twinsPrefer: [],
      pairing: null,
      listener: null,
      passedOver: [],
      requires: { packages: {}, services: [] },
      packageProblems: [],
      account: null,
      containers: [],
      settings: { constants: {}, fields: [] },
      connections: [PRINTER_LAN],
      cards: [],
      ui: null,
      drivers: [
        {
          id: 'bambu-lab/printer',
          vendorId: 'bambu-lab',
          driverId: 'printer',
          name: 'Printer',
          transport: 'mqtt',
          models: ['X1C', 'P1S'],
          defaultIcon: 'printer',
          options: PRINTER_SETUP.options,
        },
      ],
    },
    {
      id: 'acme',
      version: '2.0.0',
      origin: 'development',
      install: null,
      hasCode: false,
      name: 'ACME',
      logoPadding: 0,
      internetRequired: true,
      transports: ['mqtt'],
      wires: ['mqtt'],
      discoverySources: [],
      twins: [],
      twinsPrefer: [],
      pairing: null,
      listener: null,
      passedOver: [],
      requires: { packages: {}, services: [] },
      packageProblems: [],
      account: null,
      containers: [],
      settings: {
        constants: {},
        fields: [
          { key: 'apiKey', type: 'secret', label: 'API key', isRequired: true, maxLength: 512 },
        ],
      },
      connections: [PRINTER_LAN],
      cards: [],
      ui: null,
      drivers: [
        {
          id: 'acme/printer',
          vendorId: 'acme',
          driverId: 'printer',
          name: 'Printer',
          transport: 'mqtt',
          models: [],
          options: PRINTER_SETUP.options,
        },
      ],
    },
    {
      id: 'cloudy',
      version: '1.0.0',
      origin: 'development',
      install: null,
      hasCode: true,
      name: 'Cloudy',
      logoPadding: 0,
      internetRequired: true,
      transports: ['cloudy/cloud'],
      wires: ['http'],
      discoverySources: ['module'],
      twins: [],
      twinsPrefer: [],
      pairing: null,
      listener: null,
      passedOver: [],
      requires: { packages: {}, services: [] },
      packageProblems: [],
      account: {
        name: 'Cloudy account',
        fields: {
          constants: {},
          fields: [
            { key: 'email', type: 'text', label: 'Email', isRequired: true, maxLength: 256 },
            {
              key: 'password',
              type: 'secret',
              label: 'Password',
              isRequired: true,
              maxLength: 256,
            },
          ],
        },
        identity: 'email',
      },
      containers: [],
      settings: { constants: {}, fields: [] },
      connections: [
        connection({
          id: 'cloud',
          kind: 'cloud',
          account: 'required',
          transports: ['cloudy/cloud'],
          driverIds: ['robot'],
          adoption: 'automatic',
        }),
        connection({
          id: 'matter',
          kind: 'broker',
          broker: 'matter',
          transports: ['matter'],
          driverIds: ['matter'],
          adoption: 'automatic',
        }),
      ],
      cards: [],
      ui: null,
      drivers: [
        {
          id: 'cloudy/robot',
          vendorId: 'cloudy',
          driverId: 'robot',
          name: 'Robot',
          transport: 'cloudy/cloud',
          models: [],
          options: { constants: {}, fields: [] },
        },
        {
          id: 'cloudy/matter',
          vendorId: 'cloudy',
          driverId: 'matter',
          name: 'Matter device',
          transport: 'matter',
          models: [],
          options: { constants: {}, fields: [] },
        },
      ],
    },
    {
      id: 'relay',
      version: '1.0.0',
      origin: 'development',
      install: null,
      hasCode: false,
      name: 'Relay',
      logoPadding: 0,
      internetRequired: false,
      transports: ['mqtt'],
      wires: ['mqtt'],
      discoverySources: [],
      twins: [],
      twinsPrefer: [],
      pairing: null,
      listener: null,
      passedOver: [],
      requires: { packages: { mqtt: '^1.0.0' }, services: [] },
      packageProblems: ['Relay needs the MQTT package, which is not running'],
      account: null,
      containers: [],
      settings: { constants: {}, fields: [] },
      connections: [
        connection({ transports: ['mqtt'], driverIds: ['switch'] }),
        connection({
          id: 'serial',
          kind: 'broker',
          broker: 'serial',
          transports: ['relay/line'],
          driverIds: ['meter'],
        }),
      ],
      cards: [],
      ui: null,
      drivers: [
        {
          id: 'relay/switch',
          vendorId: 'relay',
          driverId: 'switch',
          name: 'Switch',
          transport: 'mqtt',
          models: [],
          options: { constants: {}, fields: [] },
        },
        {
          // A `serial` driver: its devices are added on a port of the Serial broker.
          id: 'relay/meter',
          vendorId: 'relay',
          driverId: 'meter',
          name: 'Meter',
          transport: 'relay/line',
          models: [],
          serial: { baudRate: 2400, dataBits: 8, parity: 'none', stopBits: 1, flowControl: 'none' },
          options: { constants: {}, fields: [] },
        },
      ],
    },
  ],
};

/**
 * A database with nothing in it.
 *
 * Every query builder chain resolves to no rows, and every write to nothing. For the routes
 * whose interest is what they do when the owner has saved nothing yet - a vendor without its
 * key, a catalogue with no instances - rather than what they refuse to do before touching a row.
 *
 * @returns Something the service layer can call as a database.
 */
export function emptyDatabase(): ApiContext['db'] {
  const chain: unknown = new Proxy(() => chain, {
    /**
     * Answers every property with the chain, and `then` with a resolver of nothing.
     *
     * @param target - Ignored.
     * @param key - The property asked for.
     * @returns The chain, or a `then` that resolves to no rows.
     */
    get: (target, key): unknown =>
      key === 'then'
        ? (resolve: (rows: never[]) => void): void => {
            resolve([]);
          }
        : (): unknown => chain,

    /**
     * Answers every call with the chain.
     *
     * @returns The chain.
     */
    apply: (): unknown => chain,
  });

  return chain as ApiContext['db'];
}

/**
 * A database whose queries answer in turn: the first awaited query with the first set of rows,
 * the second with the second, and every one after with none.
 *
 * @param answers - The rows of each query, in order.
 * @returns Something the service layer can call as a database.
 */
export function databaseAnswering(...answers: readonly (readonly unknown[])[]): ApiContext['db'] {
  let asked = 0;
  const chain: unknown = new Proxy(() => chain, {
    /**
     * Answers every property with the chain, and `then` with the next set of rows.
     *
     * @param target - Ignored.
     * @param key - The property asked for.
     * @returns The chain, or a `then` that resolves to the rows.
     */
    get: (target, key): unknown =>
      key === 'then'
        ? (resolve: (rows: readonly unknown[]) => void): void => {
            const rows = answers[asked] ?? [];

            asked += 1;
            resolve(rows);
          }
        : (): unknown => chain,

    /**
     * Answers every call with the chain.
     *
     * @returns The chain.
     */
    apply: (): unknown => chain,
  });

  return chain as ApiContext['db'];
}

/** The picture the fake hub holds, for `image.hall_map`. */
export const HALL_MAP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>';

/** What the fake `core` answers the system monitor with. */
export const SYSTEM_SNAPSHOT: SystemMonitorSnapshot = {
  host: {
    hostname: 'nebula',
    platform: 'linux',
    osName: 'Linux 6.8.0',
    arch: 'x64',
    uptimeSeconds: 3600,
    cpuModel: 'Intel(R) N100',
    cpuCount: 4,
  },
  sampleIntervalMs: 10_000,
  samples: [
    {
      at: new Date('2026-09-23T12:00:00.000Z'),
      cpuPercent: 12.5,
      memoryUsedBytes: 4_000_000_000,
      memoryTotalBytes: 16_000_000_000,
      receiveRate: 1200,
      transmitRate: 300,
    },
  ],
  network: { interface: 'eth0', receivedBytes: 10_000_000, transmittedBytes: 2_000_000 },
  disk: {
    totalBytes: 500_000_000_000,
    freeBytes: 300_000_000_000,
    usedBytes: 200_000_000_000,
    otherBytes: 198_000_000_000,
    categories: [
      {
        id: 'core',
        kind: 'core',
        bytes: 2_000_000_000,
        parts: [
          { id: 'database', bytes: 1_900_000_000 },
          { id: 'cache/maps', bytes: 100_000_000 },
        ],
      },
    ],
    measuredAt: new Date('2026-09-23T11:58:00.000Z'),
  },
};

/** A printer the fake hub heard announce itself, identified and matched to its driver. */
export const DISCOVERED_PRINTER: DiscoveredDevice = discoveredDeviceSchema.parse({
  id: '0123456789abcdef',
  connectionId: 'lan',
  vendorId: 'bambu-lab',
  driverId: 'printer',
  kind: 'bambu-lab/printer',
  source: 'mdns',
  address: '192.168.1.70',
  externalId: '01P00A000000001',
  name: 'Workshop',
  model: 'X1C',
  modelChoices: ['X1C'],
  modelCode: 'BL-P001',
  swVersion: '01.08.00.00',
  transportConfig: { url: 'mqtts://192.168.1.70:8883' },
  firstSeenAt: '2026-09-23T10:00:00.000Z',
  lastSeenAt: '2026-09-23T10:05:00.000Z',
});

/** A device of the vendor that still needs setting up, heard all the same. */
export const DISCOVERED_ACME: DiscoveredDevice = discoveredDeviceSchema.parse({
  ...DISCOVERED_PRINTER,
  id: 'fedcba9876543210',
  vendorId: 'acme',
  kind: 'acme/printer',
  model: 'Printer',
  modelChoices: ['Printer'],
});

/**
 * A printer recognised in the wizard at a typed address, by a code no driver claims: no model,
 * a driver that is only the hub's guess - one the vendor does not even have - and never listed.
 */
export const TYPED_PRINTER: DiscoveredDevice = discoveredDeviceSchema.parse({
  ...DISCOVERED_PRINTER,
  id: 'abcdef0123456789',
  driverId: 'ghost',
  kind: 'bambu-lab/ghost',
  source: null,
  origin: 'typed',
  isListed: false,
  address: '192.168.1.80',
  externalId: '01P00A000000009',
  name: null,
  model: null,
  modelChoices: ['X1C', 'P1S'],
  modelCode: 'BL-P999',
  transportConfig: { url: 'mqtts://192.168.1.80:8883' },
});

/** The access code typed for {@link TYPED_PRINTER}, which the fake hub keeps sealed. */
export const TYPED_ACCESS_CODE = '87654321';

/** What the fake hub keeps of each candidate beyond what it lists, by id. */
const DISCOVERED_CONFIGS: Readonly<Record<string, Record<string, unknown>>> = {
  [TYPED_PRINTER.id]: {
    username: 'bblp',
    shouldVerifyCertificate: false,
    url: 'mqtts://192.168.1.80:8883',
    password: sealSecret(TYPED_ACCESS_CODE, secretsKeyFrom(ENVIRONMENT.NEBULA_SECRETS_KEY)),
    // What the vendor's module handed over: no field of the connection.
    region: 'eu',
  },
};

/** Where the fake hub says each vendor's card files are; none unless a test puts one. */
export const vendorUis = new Map<string, NonNullable<VendorUiReply>>();

/** What the fake hub was asked to reload, in order. */
export const reloaded: string[] = [];

/** What the fake hub was asked about accounts and their pairing flows, in order. */
export const accountRequests: { method: string; payload: unknown }[] = [];

/** The flow the fake hub's sign-in begins. */
export const PAIRING_FLOW_ID = '8f0e2c1a-3b4d-4e5f-8a9b-0c1d2e3f4a5b';

/** The flow the fake hub's check of a changed connection begins: it asks the access code. */
export const EDIT_FLOW_ID = '9a1f3d2b-4c5e-4f60-9b1c-2d3e4f5a6b7c';

/** What the fake hub says it filled from an account when an edit ends `updated`; set by a test. */
export const editFilled: { values: JsonObject } = { values: {} };

/** The devices whose changed connection the fake hub was asked to check, by flow. */
const editedBy = new Map<string, string>();

/** Which vendors the hub was asked to look for, in order. */
export const scanned: string[] = [];

/** What the fake hub was asked to forget, in order. */
export const forgotten: string[] = [];

/** What the fake `core` was asked to release, in order. */
export const unregistered: string[] = [];

/** What the fake `core` was asked to take in, by alias entity id, in order. */
export const aliasesSynced: string[] = [];

/** What the fake `core` was asked to read the enabled flag of again, by entity id, in order. */
export const entitiesSynced: string[] = [];

/** What the fake `core` was asked to remove, by alias entity id, in order. */
export const aliasesRemoved: string[] = [];

/** What the fake `core` was asked about automations, in order: `sync:<id>`, `remove:<id>`. */
export const automationsSynced: string[] = [];

/** What the fake `core` was asked to run, in order. */
export const automationsTriggered: { automationId: string; userId: string | undefined }[] = [];

/** What the fake `core` was asked to apply, in order. */
export const scenesApplied: ApplySceneRequest[] = [];

/** The blocks the fake `core` was asked to test, in order. */
export const blocksTested: TestAutomationBlockRequest[] = [];

/** The tests the fake `core` was asked to stop, in order. */
export const testsCancelled: string[] = [];

/** The webhook calls the fake `core` was handed, in order. */
export const webhookCalls: WebhookCallRequest[] = [];

/** How many times the fake `core` was asked to read the house again. */
export const houseSyncs: { count: number } = { count: 0 };

/** How many times the fake `core` was asked to read the calendars again. */
export const calendarSyncs: { count: number } = { count: 0 };

/** The sources the fake `core` was asked to test, in order. */
export const icsTests: CalendarIcsTestRequest[] = [];

/** Every command the fake `core` accepted, in order. */
export const commanded: { entityId: string; capability: string; command: string }[] = [];

/** What the fake `core` throws instead of releasing, when a test wants it to refuse. */
export let coreRefuses: Error | null = null;

/**
 * Makes the fake `core` refuse the next releases and alias removals, or stop refusing.
 *
 * @param error - What it should throw, or null to release as usual.
 */
export function makeCoreRefuse(error: Error | null): void {
  coreRefuses = error;
}

/** What stops the fake hub the last {@link buildTestServer} started. */
let stopCurrentHub: () => void = (): void => {
  // Nothing served yet.
};

/** What the fake backup service was asked to start, in order. */
export const backupRequests: { method: string; payload: unknown }[] = [];

/** One archive, as the fake backup service lists it. */
export const BACKUP_ARCHIVE: BackupArchive = {
  locationId: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01',
  name: 'nebulahome-20261221T030000Z-aaaaaaaa.nhbk',
  madeAt: new Date('2026-12-21T03:00:00Z'),
  bytes: 7,
  sections: ['configuration'],
  keyId: 'ab'.repeat(16),
  platformVersion: '0.0.0-dev',
  restorable: 'ok',
  isKept: false,
  origin: { kind: 'elsewhere' },
  copies: [],
};

/** How the fake backup service behaves: whether a run holds the lock. */
export const backupFake = { isBusy: false };

/** The maintenance state of the last server built, to put it into a restore. */
export let lastMaintenance: MaintenanceMonitor | null = null;

/** The firewall door of the last server built, to hand it a reading of rules. */
export let lastFirewallGate: FirewallGate | null = null;

/** What the fake backup service answers for its state. */
export const BACKUP_STATUS: BackupStatus = {
  isEnabled: true,
  schedule: { mode: 'quietest', time: '03:45', timezone: 'Europe/Rome', nextRunAt: null },
  quietTime: {
    state: 'ready',
    time: '03:45',
    quietFrom: '01:15',
    quietTo: '05:30',
    daysOfData: 14,
    daysNeeded: 3,
    profile: [],
    reason: null,
  },
  estimates: null,
  lastBackup: null,
  active: null,
  key: { keyId: 'ab'.repeat(16), source: 'file', createdAt: new Date('2026-09-27T00:00:00Z') },
  capabilities: { canMount: true, mountProblem: null, nfsProblem: null },
  problems: [],
  maintenance: {
    state: 'normal',
    runId: null,
    phase: null,
    percent: null,
    outcome: null,
    message: null,
    tokensInvalidBefore: null,
  },
  canRestore: true,
};

/** Stops the fake hub the last server was built around. */
export function stopHub(): void {
  stopCurrentHub();
}

/**
 * One container, as the fake supervisor lists it.
 *
 * @param name - Its name.
 * @param fields - What differs from a plain running container.
 * @returns The container.
 */
function container(name: string, fields: Partial<ContainerSummary> = {}): ContainerSummary {
  return {
    id: name.padEnd(64, '0').replaceAll(/[^0-9a-f]/g, 'a'),
    name,
    displayName: name,
    deviceId: `container-${name}`,
    image: `example/${name}:1.0.0`,
    version: '1.0.0',
    state: 'running',
    status: 'Up 2 hours',
    health: null,
    createdAt: new Date('2026-09-20T10:00:00Z'),
    startedAt: new Date('2026-09-27T08:00:00Z'),
    isSelf: false,
    isSystem: false,
    managedBy: null,
    compose: null,
    registryUrl: `https://hub.docker.com/r/example/${name}`,
    cpuPercent: 1.5,
    memoryUsedBytes: 64_000_000,
    memoryLimitBytes: 8_000_000_000,
    update: {
      installedVersion: '1.0.0',
      latestVersion: '1.0.0',
      isAvailable: false,
      checkedAt: null,
      error: null,
      isInstalling: false,
      progress: null,
    },
    refusal: null,
    ...fields,
  };
}

/** What the fake supervisor lists: the platform's own, one an integration runs, one plain. */
export const CONTAINERS: ContainerListReply = {
  docker: {
    isAvailable: true,
    version: '28.1.1',
    apiVersion: '1.47',
    reason: null,
    platformNetwork: 'bridge',
    composeVersion: '2.39.1',
  },
  containers: [
    container('nebulahome', { isSelf: true, isSystem: true, deviceId: null, refusal: 'self' }),
    container('nebulahome-zigbee2mqtt', {
      managedBy: {
        ownerKind: 'vendor',
        vendorId: 'zigbee2mqtt',
        dependencyId: 'zigbee2mqtt',
        isReleased: false,
      },
      refusal: 'managed',
    }),
    container('adguard'),
  ],
  installs: [],
  composeOperations: [],
};

/** What the fake hub's Matter broker was asked, as `method payload`. */
export const matterRequests: string[] = [];

/** The fake hub's one Matter node: a lamp not added to the house. */
export const MATTER_LAMP: MatterNode = {
  nodeId: '7',
  isAvailable: true,
  commissionedAt: null,
  offlineSince: null,
  devices: [
    {
      identity: {
        nodeId: '7',
        endpoint: null,
        vendorId: 4107,
        productId: 7,
        vendorName: 'Signify',
        productName: 'Hue color lamp',
        productLabel: null,
        nodeLabel: 'Kitchen',
        serialNumber: null,
        uniqueId: null,
        hardwareVersion: null,
        hardwareVersionString: null,
        softwareVersion: 123,
        softwareVersionString: '1.2.3',
        macAddresses: [],
        deviceTypes: [22, 269],
        clusters: [6, 8, 768],
        isBridge: false,
        isBridged: false,
      },
      mappedClusters: [6, 8, 768],
      unmappedClusters: [],
      deviceId: null,
      kind: null,
      claimedBy: [],
      isRemoved: true,
    },
  ],
};

/** What the fake hub's MQTT broker was asked, as `method payload`. */
export const mqttRequests: string[] = [];

/** The fake hub's one device its MQTT broker hears: a plug not added to the house. */
export const MQTT_PLUG: MqttDevice = {
  identity: {
    deviceKey: 'C82B96',
    source: 'announced',
    name: 'Desk lamp',
    manufacturer: 'Itead',
    model: 'Sonoff S26',
    modelId: null,
    swVersion: '14.2.0',
    hwVersion: null,
    serialNumber: null,
    identifiers: ['C82B96'],
    macAddresses: [],
    viaDevice: null,
    originName: 'Tasmota',
    originSwVersion: '14.2.0',
    components: ['switch'],
  },
  entityCount: 1,
  deviceId: null,
  kind: null,
  claimedBy: [],
  isRemoved: false,
};

/** Where the fake hub's MQTT broker stands. */
const MQTT_STATUS: MqttStatus = {
  state: 'running',
  error: null,
  port: 1883,
  startedAt: new Date('2026-10-21T08:00:00Z'),
  settings: { allowAnonymous: false, isDiscoveryEnabled: true, discoveryPrefix: 'homeassistant' },
  clientsOnline: 2,
  messagesPerSecond: 0.4,
  discovery: { announced: 1, mapped: 0, devices: 1, skipped: [] },
};

/** What the fake hub's Modbus broker was asked, as `method payload`. */
export const modbusRequests: string[] = [];

/** The fake hub's one Modbus device: a relay board not yet added to the house. */
export const MODBUS_RELAY: ModbusDevice = {
  id: '0b4f2c1e-6a3d-4f7e-9c2a-1d5e8b7a6c40',
  name: 'Garage relays',
  host: '192.168.1.60',
  port: 502,
  unitId: 1,
  framing: 'tcp',
  template: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f',
  pollSeconds: null,
  templateName: 'Waveshare relay 8ch',
  vendorId: null,
  everySeconds: 5,
  state: 'online',
  lastReadAt: new Date('2026-10-26T14:31:07Z'),
  lastError: null,
  deviceId: null,
};

/** Where the fake hub's Modbus broker stands. */
const MODBUS_STATUS: ModbusStatus = {
  state: 'running',
  error: null,
  startedAt: new Date('2026-10-26T08:00:00Z'),
  settings: { isSearchEnabled: false, ranges: [], intervalMinutes: 120 },
  search: { isRunning: false, lastRun: null, nextAt: null },
  devices: { total: 1, online: 1 },
  gateways: 1,
  requestsPerMinute: 12,
  averageMs: 41,
};

/** Where the fake supervisor says each container's page is: none unless a test puts one. */
export const ingressTargets = new Map<string, NonNullable<IngressReply['target']>>();

/** The containers the fake supervisor was asked to control, as `name:action`. */
export const controlled: string[] = [];

/** The containers the fake supervisor was asked to remove, as `name:removeVolumes`. */
export const removed: string[] = [];

/**
 * Builds the real server around a stub database and a hub on an in-memory bus.
 *
 * @param isBusUp - Whether the server gets a bus at all.
 * @param database - The database to build around; by default one that rejects every query.
 * @param environment - Settings over the test environment's: a data directory of its own.
 * @returns The server, ready to inject into.
 */
export async function buildTestServer(
  isBusUp: boolean,
  database?: ApiContext['db'],
  environment: Readonly<Record<string, string>> = {},
): Promise<FastifyInstance> {
  const config = apiEnvSchema.parse({ ...ENVIRONMENT, ...environment });
  const layout = resolveDataLayout(config);
  const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });
  const secret = new TextEncoder().encode(config.API_JWT_SECRET);
  const transport = new FakeTransport();

  const hub = new BusClient({ transport, source: 'hub', logger, requestTimeoutMs: 500 });
  const core = new BusClient({ transport, source: 'core', logger, requestTimeoutMs: 500 });
  const backup = new BusClient({ transport, source: 'backup', logger, requestTimeoutMs: 500 });
  const supervisor = new BusClient({
    transport,
    source: 'supervisor',
    logger,
    requestTimeoutMs: 500,
  });

  controlled.length = 0;
  removed.length = 0;

  backupRequests.length = 0;
  backupFake.isBusy = false;

  const subscriptions = [
    ...serveBrokersFake(hub),
    ...servePacketManagerFake(
      new BusClient({ transport, source: 'packet-manager', logger, requestTimeoutMs: 500 }),
      new BusClient({ transport, source: 'mqtt', logger, requestTimeoutMs: 500 }),
    ),
    supervisor.serve(
      busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.list),
      supervisorEmptyRequestSchema,
      (): ContainerListReply => CONTAINERS,
    ),
    supervisor.serve(
      busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.control),
      containerControlRequestSchema,
      (request): ContainerSummary => {
        const found =
          CONTAINERS.containers.find((each) => each.name === request.name) ??
          container(request.name);

        if (found.refusal !== null) {
          throw new ConflictError(`${request.name} is not controlled from here`, {
            details: { name: request.name, reason: found.refusal },
          });
        }

        controlled.push(`${request.name}:${request.action}`);

        return { ...found, state: 'exited' };
      },
    ),
    supervisor.serve(
      busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.remove),
      containerRemoveRequestSchema,
      (request): { ok: true } => {
        const found = CONTAINERS.containers.find((each) => each.name === request.name);

        if (found !== undefined && found.refusal !== null) {
          throw new ConflictError(`${request.name} is not removed from here`, {
            details: { name: request.name, reason: found.refusal },
          });
        }

        removed.push(`${request.name}:${String(request.removeVolumes)}`);

        return { ok: true };
      },
    ),
    supervisor.serve(
      busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.managed),
      managedRequestSchema,
      (): ManagedReply => ({ containers: [] }),
    ),
    supervisor.serve(
      busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.ingress),
      ingressRequestSchema,
      (request): IngressReply => ({ target: ingressTargets.get(request.name) ?? null }),
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.status),
      backupEmptyRequestSchema,
      (): BackupStatus => BACKUP_STATUS,
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.run),
      backupRunRequestSchema,
      (request: unknown): { runId: string } => {
        backupRequests.push({ method: 'run', payload: request });

        return { runId: '11111111-1111-4111-8111-111111111111' };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.locationArchives),
      backupLocationRequestSchema,
      (request: unknown) => {
        backupRequests.push({ method: 'location_archives', payload: request });

        return { items: [BACKUP_ARCHIVE], scannedAt: null, problem: null, isDisconnected: false };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.scanLocation),
      backupScanRequestSchema,
      (request: unknown) => {
        backupRequests.push({ method: 'scan_location', payload: request });

        return { items: [], scannedAt: new Date(), problem: null, isDisconnected: false };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.prepareDownload),
      backupArchiveRequestSchema,
      (request: { archiveName: string }) => {
        const token = randomBytes(32).toString('base64url');
        const folder = path.join(layout.transfersOut, token);

        backupRequests.push({ method: 'prepare_download', payload: request });
        mkdirSync(folder, { recursive: true });
        writeFileSync(path.join(folder, request.archiveName), 'ARCHIVE');

        return { token, fileName: request.archiveName, bytes: 7 };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.releaseDownload),
      backupReleaseDownloadRequestSchema,
      (request: unknown) => {
        backupRequests.push({ method: 'release_download', payload: request });

        return { ok: true as const };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.ingestUpload),
      backupIngestUploadRequestSchema,
      (request: { tempName: string; fileName: string }) => {
        const file = path.join(layout.transfersIn, request.tempName);

        // What arrived, as the backup service would read it.
        backupRequests.push({
          method: 'ingest_upload',
          payload: { ...request, text: existsSync(file) ? readFileSync(file, 'utf8') : null },
        });

        if (request.fileName === 'already-here.nhbk') {
          throw new ConflictError('That backup is already in this location', {
            details: { reason: 'exists' },
          });
        }

        if (request.fileName === 'not-a-backup.nhbk') {
          throw new ValidationError('That is not a NebulaHome backup', {
            details: { reason: 'not-a-backup' },
          });
        }

        return { ...BACKUP_ARCHIVE, name: request.fileName, isKept: true };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.deleteArchive),
      backupDeleteArchiveRequestSchema,
      (request: unknown) => {
        backupRequests.push({ method: 'delete_archive', payload: request });

        if (backupFake.isBusy) {
          throw new ConflictError('A backup is running', { details: { reason: 'busy' } });
        }

        return { freedBytes: 7 };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.keepArchive),
      backupKeepArchiveRequestSchema,
      (request: { isKept: boolean }) => {
        backupRequests.push({ method: 'keep_archive', payload: request });

        return { ...BACKUP_ARCHIVE, isKept: request.isKept };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.inspect),
      backupInspectRequestSchema,
      (request: unknown) => {
        const { madeAt, sections, platformVersion } = BACKUP_ARCHIVE;

        backupRequests.push({ method: 'inspect', payload: request });

        return {
          madeAt,
          sections,
          platformVersion,
          keyId: 'cd'.repeat(16),
          restorable: 'needs-key' as const,
        };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.restore),
      backupRestoreBusRequestSchema,
      (request: unknown): { runId: string } => {
        backupRequests.push({ method: 'restore', payload: request });

        return { runId: '22222222-2222-4222-8222-222222222222' };
      },
    ),
    backup.serve(
      busSubjects.service(BACKUP_SERVICE, BACKUP_METHODS.browse),
      backupBrowseRequestSchema,
      (request: { path?: string | undefined }) => {
        backupRequests.push({ method: 'browse', payload: request });

        return {
          path: request.path ?? '/',
          parent: request.path === undefined ? null : '/',
          directories: ['usb'],
          isTruncated: false,
          isWritable: true,
        };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_ENTITY_IMAGE_METHOD),
      entityImageRequestSchema,
      (request): EntityImageReply => {
        if (request.entityId !== 'image.hall_map') {
          throw new NotFoundError('Nothing has been drawn for that entity yet');
        }

        return {
          contentType: 'image/svg+xml',
          revision: 'a1b2c3d4',
          data: Buffer.from(HALL_MAP_SVG).toString('base64'),
        };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_FORGET_METHOD),
      forgetRequestSchema,
      (request: ForgetRequest): ForgetReply => {
        forgotten.push(request.integrationId);

        return { wasRunning: true };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_UNREGISTER_METHOD),
      unregisterDeviceRequestSchema,
      (request: UnregisterDeviceRequest): UnregisterDeviceReply => {
        if (coreRefuses !== null) {
          throw coreRefuses;
        }

        unregistered.push(request.integrationId);

        return { deviceId: null, entityIds: [] };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_ENTITY_METHOD),
      syncEntityRequestSchema,
      (request: SyncEntityRequest): SyncEntityReply => {
        entitiesSynced.push(request.entityId);

        return { isLoaded: true };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_ALIAS_METHOD),
      syncAliasRequestSchema,
      (request: SyncAliasRequest): SyncAliasReply => {
        aliasesSynced.push(request.entityId);

        return { isLoaded: true };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_REMOVE_ALIAS_METHOD),
      removeAliasRequestSchema,
      (request: RemoveAliasRequest): RemoveAliasReply => {
        if (coreRefuses !== null) {
          throw coreRefuses;
        }

        aliasesRemoved.push(request.entityId);

        return { entityId: request.entityId };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_AUTOMATION_METHOD),
      syncAutomationRequestSchema,
      (request): SyncAutomationReply => {
        automationsSynced.push(`sync:${request.automationId}`);

        return { isLoaded: true, problems: [] };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_REMOVE_AUTOMATION_METHOD),
      removeAutomationRequestSchema,
      (request): RemoveAutomationReply => {
        automationsSynced.push(`remove:${request.automationId}`);

        return { automationId: request.automationId };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_TRIGGER_AUTOMATION_METHOD),
      triggerAutomationRequestSchema,
      (request): TriggerAutomationReply => {
        automationsTriggered.push({ automationId: request.automationId, userId: request.userId });

        return { runId: '0190f5a1-0000-7000-8000-000000000001', outcome: 'started' };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_TEST_AUTOMATION_BLOCK_METHOD),
      testAutomationBlockRequestSchema,
      (request): AutomationTestReply => {
        blocksTested.push(request);

        switch (request.target.kind) {
          case 'action': {
            return { kind: 'action', result: 'ok', durationMs: 5, steps: [] };
          }
          case 'condition': {
            return { kind: 'condition', value: true, steps: [] };
          }
          case 'trigger': {
            return { kind: 'trigger', matches: null, nextAt: null, detail: 'Fires at its moment' };
          }
        }
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_WEBHOOK_CALL_METHOD),
      webhookCallRequestSchema,
      (request): WebhookCallReply => {
        webhookCalls.push(request);

        return { status: 200, outcome: 'started', runId: '0190f5a1-0000-7000-8000-000000000002' };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_CANCEL_AUTOMATION_TEST_METHOD),
      cancelAutomationTestRequestSchema,
      (request): CancelAutomationTestReply => {
        testsCancelled.push(request.testId);

        return { wasRunning: false };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_HOUSE_METHOD),
      syncHouseRequestSchema,
      (): SyncHouseReply => {
        houseSyncs.count += 1;

        return { timeZone: 'UTC', hasPosition: false };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_CALENDARS_METHOD),
      syncCalendarsRequestSchema,
      (): SyncCalendarsReply => {
        calendarSyncs.count += 1;

        return { calendarCount: 0 };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_CALENDAR_ICS_TEST_METHOD),
      calendarIcsTestRequestSchema,

      // An address with `not-a-calendar` in it is a web page; anything else holds three events.
      (request): CalendarIcsTestReply => {
        icsTests.push(request);

        return 'url' in request && request.url.includes('not-a-calendar')
          ? { kind: 'error', code: 'not_calendar', detail: 'text/html' }
          : {
              kind: 'ok',
              eventCount: 3,
              rangeFrom: '2026-01-07',
              rangeTo: '2026-12-30',
              next: null,
              matchedModels: 0,
              calendarName: 'Raccolta',
              allPast: false,
            };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_CALENDAR_ICS_REFRESH_METHOD),
      calendarIcsRefreshRequestSchema,
      (): CalendarIcsRefreshReply => ({
        lastAttemptAt: new Date('2026-11-22T10:00:00Z'),
        lastSuccessAt: new Date('2026-11-22T10:00:00Z'),
        etag: null,
        lastModified: null,
        error: null,
        eventCount: 3,
        rangeFrom: '2026-01-07',
        rangeTo: '2026-12-30',
        matchedModels: 0,
      }),
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_APPLY_SCENE_METHOD),
      applySceneRequestSchema,

      // Applies as `core` would: each entity follows its closest member, those the caller may not
      // control are sent nothing, and the rest is recorded in `commanded` as the command subject
      // would have.
      async (request): Promise<ApplySceneReply> => {
        scenesApplied.push(request);

        const { scene, mayControl } = request;
        const [row] =
          database === undefined || !('id' in scene)
            ? []
            : await database
                .select({ members: schema.registry.scenes.members })
                .from(schema.registry.scenes)
                .where(eq(schema.registry.scenes.id, scene.id));
        const members =
          'id' in scene ? sceneMembersSchema.parse(row?.members ?? []) : scene.members;
        const house = targetHouseFromRows(
          database === undefined
            ? { entities: [], areas: [], tagKeys: [] }
            : await readTargetHouseRows(database),
        );
        const missing = missingOf(referencesOfScene(members), houseChecks(house));

        if (missing.entities.length > 0) {
          throw new ConflictError(
            `The scene names things that do not exist: ${missing.entities.join(', ')}`,
          );
        }

        const allowed = new Set<string>(mayControl);
        const sent: ApplySceneReply['sent'] = [];
        const entities = [...ownersOf(members, house)].map(
          ([entityId, member]): SceneEntityOutcome => {
            const outcome = { entityId, member: sceneMemberKey(member.target) };

            if (!allowed.has(entityId)) {
              return { ...outcome, result: 'failed', error: 'You may not control this entity' };
            }

            for (const { capability, params } of member.commands) {
              sent.push({ entityId: parseEntityId(entityId), capability, command: params });
              commanded.push({ entityId, capability, command: commandNameOf(params) });
            }

            return { ...outcome, result: 'ok' };
          },
        );
        const failed = entities.filter((entity) => entity.result === 'failed').length;

        return {
          runId: 'id' in scene ? randomUUID() : null,
          time: new Date(),
          outcome: {
            result: failed === 0 ? 'applied' : failed === entities.length ? 'failed' : 'partial',
            durationMs: 1,
            entities,
          },
          sent,
        };
      },
    ),
    core.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYSTEM_MONITOR_METHOD),
      systemMonitorRequestSchema,
      (): SystemMonitorSnapshot => SYSTEM_SNAPSHOT,
    ),
    core.serve(
      BUS_PATTERNS.allCommands,
      capabilityCommandRequestSchema,
      (request: CapabilityCommandRequest, message): CommandAck => {
        const target = parseCommandSubject(message.subject);

        if (target === null) {
          throw new Error(`Not a command subject: ${message.subject}`);
        }

        commanded.push({
          entityId: target.entityId,
          capability: target.capability,
          command: typeof request.command['command'] === 'string' ? request.command['command'] : '',
        });

        return {
          entityId: target.entityId,
          capability: target.capability,
          acceptedAt: new Date(),
        };
      },
    ),
    // A sign-in flow: begun, it asks for the code the cloud emailed; polled, it waits on a page
    // with no address; answered, it is connected. A device typed through a connection is
    // recognised at once as the typed printer; a changed connection asks the access code first,
    // and answered, it is the same hardware.
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_PAIRING_BEGIN_METHOD),
      pairingBeginRequestSchema,
      (request): PairingStep => {
        accountRequests.push({ method: HUB_PAIRING_BEGIN_METHOD, payload: request });

        if (request.target.owner === 'connection') {
          return {
            kind: 'connected',
            result: { type: 'candidates', candidates: [TYPED_PRINTER] },
          };
        }

        if (request.target.owner === 'edit') {
          editedBy.set(EDIT_FLOW_ID, request.target.deviceId);

          return {
            kind: 'ask',
            flowId: EDIT_FLOW_ID,
            message: 'The printer asks for its access code',
            fields: [...PRINTER_SETUP.transport.fields].filter((field) => field.key === 'password'),
          };
        }

        return {
          kind: 'ask',
          flowId: PAIRING_FLOW_ID,
          message: 'Cloudy emailed a code',
          fields: [{ key: 'code', type: 'text', label: 'Code', isRequired: true, maxLength: 16 }],
        };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_PAIRING_POLL_METHOD),
      pairingFlowRequestSchema,
      (request): PairingStep => {
        accountRequests.push({ method: HUB_PAIRING_POLL_METHOD, payload: request });

        return {
          kind: 'link',
          flowId: request.flowId,
          message: 'Approve in the Cloudy app',
          pollMs: 2000,
        };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_PAIRING_ANSWER_METHOD),
      pairingAnswerRequestSchema,
      (request): PairingStep => {
        accountRequests.push({ method: HUB_PAIRING_ANSWER_METHOD, payload: request });

        const edited = editedBy.get(request.flowId);

        if (edited !== undefined) {
          return {
            kind: 'connected',
            result: { type: 'updated', deviceId: edited, values: editFilled.values },
          };
        }

        return {
          kind: 'connected',
          result: {
            type: 'account',
            account: {
              vendorId: 'cloudy',
              id: 'uid-42',
              label: 'owner@example.com',
              status: 'connected',
              lastError: null,
              connectedAt: new Date('2026-12-03T10:00:00Z'),
              updatedAt: new Date('2026-12-03T10:00:00Z'),
            },
          },
        };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_PAIRING_CANCEL_METHOD),
      pairingFlowRequestSchema,
      (request): { wasWaiting: boolean } => {
        accountRequests.push({ method: HUB_PAIRING_CANCEL_METHOD, payload: request });

        return { wasWaiting: true };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_ACCOUNT_SIGN_OUT_METHOD),
      accountSignOutRequestSchema,
      (request): { wasSignedIn: boolean } => {
        accountRequests.push({ method: HUB_ACCOUNT_SIGN_OUT_METHOD, payload: request });

        return { wasSignedIn: true };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_RELOAD_METHOD),
      reloadRequestSchema,
      (request: ReloadRequest): ReloadReply => {
        reloaded.push(request.integrationId);

        return { state: 'identifying', lastError: null };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_CATALOGUE_METHOD),
      catalogueRequestSchema,
      (): CatalogueReply => CATALOGUE,
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_METHOD),
      discoveredRequestSchema,
      (): DiscoveredReply => ({ items: [DISCOVERED_PRINTER, DISCOVERED_ACME, TYPED_PRINTER] }),
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_CONFIG_METHOD),
      discoveredConfigRequestSchema,
      (request): DiscoveredConfigReply => ({
        transportConfig: (DISCOVERED_CONFIGS[request.id] ??
          {}) as DiscoveredConfigReply['transportConfig'],
      }),
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_VENDOR_UI_METHOD),
      vendorUiRequestSchema,
      (request): VendorUiReply => vendorUis.get(request.vendorId) ?? null,
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_DISCOVER_METHOD),
      discoverRequestSchema,
      (request: DiscoverRequest): DiscoverReply => {
        scanned.push(request.vendorId);

        return { vendors: [request.vendorId], lookingForMs: 24_000 };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MATTER_STATUS_METHOD),
      matterStatusRequestSchema,
      (): MatterStatus => ({
        state: 'running',
        error: null,
        fabricId: 'abc',
        isLanReachable: true,
        nodes: { total: 1, online: 1 },
        commissioning: null,
        startedAt: null,
        controllerVersion: 'matter.js 0.17',
        port: 5540,
        fabricCreatedAt: null,
      }),
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MATTER_NODES_METHOD),
      matterNodesRequestSchema,
      () => ({ items: [MATTER_LAMP] }),
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MATTER_NETWORK_METHOD),
      matterNetworkRequestSchema,
      (): MatterNetwork => ({
        collectedAt: new Date('2026-10-23T12:00:00Z'),
        nodes: [
          {
            id: '7',
            kind: 'matter',
            network: 'thread',
            nodeId: '7',
            role: 'end_device',
            isAvailable: true,
            isBridge: false,
            networkName: 'Casa',
            channel: 15,
            ssid: null,
            bssid: null,
            extAddress: '0011223344556677',
          },
        ],
        links: [],
      }),
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MATTER_COMMISSION_METHOD),
      matterCommissionRequestSchema,
      (request): MatterCommissioning => {
        matterRequests.push(`commission ${request.code} ${request.mode}`);

        return {
          id: 'job-1',
          state: 'running',
          startedAt: new Date('2026-10-18T10:00:00Z'),
          finishedAt: null,
          nodeId: null,
          error: null,
          steps: [],
          deviceId: null,
        };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MATTER_REMOVE_METHOD),
      matterRemoveRequestSchema,
      (request) => {
        matterRequests.push(`remove ${request.nodeId}`);

        return { isRemoved: true };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MATTER_RESTORE_METHOD),
      matterRestoreRequestSchema,
      (request) => {
        matterRequests.push(`restore ${request.nodeId}:${String(request.endpoint)}`);

        return { isRestored: true };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MQTT_STATUS_METHOD),
      z.unknown(),
      () => MQTT_STATUS,
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MODBUS_STATUS_METHOD),
      z.unknown(),
      () => MODBUS_STATUS,
    ),
    hub.serve(busSubjects.service(HUB_SERVICE, HUB_MODBUS_DEVICES_METHOD), z.unknown(), () => ({
      items: [MODBUS_RELAY],
    })),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MODBUS_DEVICE_SAVE_METHOD),
      modbusDeviceInputSchema,
      (device) => {
        modbusRequests.push(`save ${device.name}`);

        return { ...MODBUS_RELAY, ...device, id: device.id ?? MODBUS_RELAY.id };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MODBUS_DEVICE_REMOVE_METHOD),
      z.object({ id: z.string() }),
      (request) => {
        modbusRequests.push(`remove ${request.id}`);

        return { isRemoved: true };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MODBUS_SETTINGS_METHOD),
      modbusSettingsSchema,
      (settings) => {
        modbusRequests.push(`settings ${JSON.stringify(settings)}`);

        return { ...MODBUS_STATUS, settings };
      },
    ),
    hub.serve(busSubjects.service(HUB_SERVICE, HUB_MODBUS_TEST_WRITE_METHOD), z.unknown(), () => {
      modbusRequests.push('test_write');

      return { request: '05 00 00 FF 00', response: '05 00 00 FF 00', error: null, ms: 10 };
    }),
    hub.serve(busSubjects.service(HUB_SERVICE, HUB_MQTT_DEVICES_METHOD), z.unknown(), () => ({
      items: [MQTT_PLUG],
    })),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MQTT_RESTORE_METHOD),
      mqttRestoreRequestSchema,
      (request) => {
        mqttRequests.push(`restore ${request.deviceKey}`);

        return { isRestored: true };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MQTT_SETTINGS_METHOD),
      mqttSettingsSchema,
      (settings) => {
        mqttRequests.push(`settings ${JSON.stringify(settings)}`);

        return { ...MQTT_STATUS, settings };
      },
    ),
    hub.serve(busSubjects.service(HUB_SERVICE, HUB_MQTT_CLIENTS_METHOD), z.unknown(), () => ({
      items: [
        {
          username: 'nebula-hub',
          kind: 'hub',
          label: 'The hub',
          publish: ['#'],
          subscribe: ['#'],
          createdAt: new Date('2026-10-21T08:00:00Z'),
          sessions: [],
        },
      ],
      anonymous: [],
    })),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MQTT_CLIENT_ADD_METHOD),
      mqttClientAddRequestSchema,
      (request) => {
        mqttRequests.push(`add ${request.username}`);

        return { username: request.username, password: 'once-only' };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MQTT_CLIENT_REMOVE_METHOD),
      mqttClientRemoveRequestSchema,
      (request) => {
        mqttRequests.push(`remove ${request.username}`);

        return { isRemoved: true };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MQTT_TOPICS_METHOD),
      mqttTopicsRequestSchema,
      (request) => ({
        items: [
          {
            topic: `${request.prefix}state`,
            payload: 'ON',
            size: 2,
            isRetained: true,
            updatedAt: new Date('2026-10-21T08:00:00Z'),
            count: 3,
          },
        ],
        total: 1,
      }),
    ),
    hub.serve(busSubjects.service(HUB_SERVICE, HUB_MQTT_MAPPINGS_METHOD), z.unknown(), () => ({
      items: [],
    })),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MQTT_MAPPING_SAVE_METHOD),
      mqttMappingInputSchema,
      (mapping) => {
        mqttRequests.push(`save ${mapping.name}`);

        return { ...mapping, id: mapping.id ?? 'garden-1' };
      },
    ),
    hub.serve(
      busSubjects.service(HUB_SERVICE, HUB_MQTT_MAPPING_REMOVE_METHOD),
      mqttMappingRemoveRequestSchema,
      (request) => {
        mqttRequests.push(`unmap ${request.id}`);

        return { isRemoved: request.id === 'garden-1' };
      },
    ),
  ];

  /** Unsubscribes the fake hub's subjects. */
  stopCurrentHub = (): void => {
    for (const subscription of subscriptions) {
      subscription.unsubscribe();
    }
  };

  const db =
    database ??
    ({
      /**
       * Stands in for a database that is not there.
       *
       * @returns Never; it always rejects.
       */
      execute: (): Promise<never> => Promise.reject(new Error('no database in this test')),
    } as unknown as ApiContext['db']);

  const authenticator = new Authenticator({ db, secret });
  const maintenance = new MaintenanceMonitor({ authenticator, logger });

  lastMaintenance = maintenance;

  const bus = isBusUp
    ? new BusClient({ transport, source: 'api', logger, requestTimeoutMs: 500 })
    : undefined;
  const reauth = new ReauthStore();
  const audit = new AuditLog(db, logger);
  const wsRegistry = new WsRegistry();
  const secretsKey = secretsKeyFrom(config.NEBULA_SECRETS_KEY);
  /**
   * The wall clock.
   *
   * @returns The current moment.
   */
  const now = (): Date => new Date();
  const sso = createSsoContext({
    db,
    bus,
    config,
    logger,
    authenticator,
    reauth,
    wsRegistry,
    audit,
    secretsKey,
    now,
  });

  const context: ApiContext = {
    logPolicy: new LogPolicyKeeper({ db, bus: undefined, logger }),
    config,
    db,
    bus,
    logger,
    authenticator,
    maintenance,
    challenges: new ChallengeStore(),
    reauth,
    idempotency: new IdempotencyStore(),
    audit,
    events: new EventFanout(logger),
    wsRegistry,
    icons: await testIcons(),
    mapTiles: testMapTiles(),
    ...testGeoip(db, logger),
    jwtSecret: secret,
    totpKey: Buffer.from(config.API_TOTP_ENCRYPTION_KEY, 'hex'),
    secretsKey,
    sso,
    now,
  };

  lastFirewallGate = context.firewallGate;

  return buildServer(context);
}

/**
 * Mints an access token this server will accept.
 *
 * @param permissions - What it should carry, each everywhere.
 * @returns The bearer header value.
 */
export async function bearer(...permissions: string[]): Promise<string> {
  return scopedBearer(...permissions.map((key) => ({ key, scope: '*' })));
}

/**
 * Mints an access token whose grants may be narrowed to an area, an entity or a tag.
 *
 * @param grants - What it should carry, each with its scope.
 * @returns The bearer header value.
 */
export async function scopedBearer(
  ...grants: { readonly key: string; readonly scope: string }[]
): Promise<string> {
  return bearerFor('00000000-0000-4000-8000-000000000001', ...grants);
}

/**
 * Mints an access token for one particular user, for a test whose writes record who made them
 * against a real `auth.users` row.
 *
 * @param userId - Whose token it is.
 * @param grants - What it should carry, each with its scope.
 * @returns The bearer header value.
 */
export async function bearerFor(
  userId: string,
  ...grants: { readonly key: string; readonly scope: string }[]
): Promise<string> {
  const token = await signAccessToken(
    {
      userId,
      sessionId: '00000000-0000-4000-8000-000000000002',
      username: 'tester',
      role: 'owner',
      permissions: grants.map((grant) => ({ ...grant, effect: 'allow' })),
    },
    new TextEncoder().encode(ENVIRONMENT.API_JWT_SECRET),
  );

  return `Bearer ${token}`;
}
