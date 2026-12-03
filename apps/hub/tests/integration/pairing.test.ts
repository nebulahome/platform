/**
 * Adding one device of every kind of connection but a broker's, through the bus, the way the
 * wizard's API asks it (ROOT PLAN_INTEGRATIONS_V2.md §5.7, F3): `pairing_begin` on the fixture
 * vendor's connections (`tests/fixtures/vendors/acme`).
 *
 * - `local` (device): a relay served by this process answers the connection's probe;
 * - `mesh` (gateway): its identify module recognises the bridge at any address;
 * - `weather` (service): nothing to recognise, the one driver's one model;
 * - `remote` (cloud): signing in to the account is the pairing, and the cloud's listener then
 *   lists the account's plug, which discovery adds by itself.
 *
 * Requires the development stack (`pnpm infra:up`, `pnpm db:migrate`).
 */
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BusClient, connectBus, ulid, type BusConnection } from '@nebulahome/bus';
import {
  busSubjects,
  discoveredConfigReplySchema,
  discoveredReplySchema,
  HUB_DISCOVERED_CONFIG_METHOD,
  HUB_DISCOVERED_METHOD,
  HUB_PAIRING_BEGIN_METHOD,
  HUB_SERVICE,
  pairingStepSchema,
  type DiscoveredDevice,
  type JsonObject,
  type PairingOwner,
  type PairingStep,
} from '@nebulahome/contracts';
import { createDatabase, schema, type Database } from '@nebulahome/db';
import { createLogger, type PlatformLogger } from '@nebulahome/logging';

import { hubEnvSchema } from '@/config.js';
import { HubService } from '@/service.js';
import { httpTransport } from '@/transports/http.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';
const NATS_URL = 'nats://localhost:4222';

/** The vendor the test runs against (`tests/fixtures/vendors/acme`), read as a development copy. */
const FIXTURE_VENDOR_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/vendors',
);

/** A data directory with nothing installed in it. */
const EMPTY_DATA_DIR = path.join(tmpdir(), 'nebula-hub-test-data-that-is-not-there');

/** The id the fake relay answers with, unique to this run. */
const DEVICE_ID = `20${ulid().toLowerCase().slice(-8)}`;

/** The account signed in to, unique to this run. */
const EMAIL = `owner-${ulid().toLowerCase().slice(-8)}@example.com`;

let database: { db: Database; close: () => Promise<void> };
let bus: BusConnection;
let logger: PlatformLogger;
let server: Server;
let port = 0;

/**
 * A logger that keeps its output out of the test report.
 *
 * @returns The logger.
 */
function silent(): PlatformLogger {
  return createLogger(
    { service: 'hub-pairing-integration', version: '0.0.0', level: 'fatal' },
    new Writable({
      /**
       * Discards a chunk.
       *
       * @param chunk - Ignored.
       * @param encoding - Ignored.
       * @param done - Called to accept the write.
       */
      write(chunk, encoding, done): void {
        done();
      },
    }),
  );
}

/**
 * The candidates a flow ended in.
 *
 * @param step - The last step.
 * @returns Its candidates.
 * @throws {Error} When it did not end in candidates.
 */
function candidatesOf(step: PairingStep): DiscoveredDevice[] {
  if (step.kind !== 'connected' || step.result.type !== 'candidates') {
    throw new Error(`Expected candidates, got ${JSON.stringify(step)}`);
  }

  return step.result.candidates;
}

beforeAll(async () => {
  logger = silent();
  database = createDatabase({ connectionString: DATABASE_URL, applicationName: 'hub-test' });
  bus = await connectBus({
    url: NATS_URL,
    name: 'hub-pairing-integration',
    logger,
    signal: AbortSignal.timeout(20_000),
  });

  server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          seq: 1,
          error: 0,
          data: { switch: 'on', fwVersion: '3.7.0', deviceid: DEVICE_ID },
        }),
      );
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();

  port = typeof address === 'object' && address !== null ? address.port : 0;
});

afterAll(async () => {
  await database.db
    .delete(schema.registry.integrationAccounts)
    .where(
      and(
        eq(schema.registry.integrationAccounts.vendorId, 'acme'),
        eq(schema.registry.integrationAccounts.id, `acme-${EMAIL}`),
      ),
    );
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  await bus.close();
  await database.close();
});

describe('adding a device through each kind of connection', () => {
  it('ends every flow in candidates, a cloud in its account and the devices on it', async () => {
    const own = await connectBus({
      url: NATS_URL,
      name: 'hub-under-test',
      logger,
      signal: AbortSignal.timeout(20_000),
    });
    const service = new HubService({
      config: hubEnvSchema.parse({
        DATABASE_URL,
        NATS_URL,
        HUB_DEV_BUNDLE_DIR: FIXTURE_VENDOR_DIR,
        NEBULA_DATA_DIR: EMPTY_DATA_DIR,
        HUB_MQTT_PORT: '0',
        NEBULA_SECRETS_KEY: 'ab'.repeat(32),
      }),
      db: database.db,
      bus: own,
      logger,
      transports: [httpTransport],
    });
    const asker = new BusClient({ transport: bus.transport, source: 'api', logger });

    /**
     * Begins a flow on one of acme's connections.
     *
     * @param connectionId - The connection.
     * @param values - What the owner typed.
     * @returns The first step.
     */
    const begin = async (connectionId: string, values: JsonObject): Promise<PairingStep> => {
      const target: PairingOwner = { owner: 'connection', vendorId: 'acme', connectionId };

      return asker.request(
        busSubjects.service(HUB_SERVICE, HUB_PAIRING_BEGIN_METHOD),
        { target, values },
        pairingStepSchema,
        { timeoutMs: 30_000 },
      );
    };

    await service.start();

    try {
      const [relay] = candidatesOf(await begin('local', { host: `127.0.0.1:${String(port)}` }));

      expect(relay).toMatchObject({
        kind: 'acme/plug',
        connectionId: 'local',
        origin: 'typed',
        isListed: false,
        externalId: DEVICE_ID,
        swVersion: '3.7.0',
        modelChoices: ['Plug S', 'Plug M'],
      });

      // What it is added with is read at adoption, as for a device heard.
      const { transportConfig } = await asker.request(
        busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_CONFIG_METHOD),
        { id: relay?.id ?? '' },
        discoveredConfigReplySchema,
      );

      expect(transportConfig).toEqual({ host: `127.0.0.1:${String(port)}` });

      const [bridge] = candidatesOf(await begin('mesh', { host: '192.0.2.7' }));

      expect(bridge).toMatchObject({
        kind: 'acme/plug',
        connectionId: 'mesh',
        origin: 'typed',
        externalId: 'mesh-192.0.2.7',
        name: 'Acme mesh',
      });

      const [forecast] = candidatesOf(await begin('weather', { latitude: 45.07, longitude: 7.68 }));

      expect(forecast).toMatchObject({
        kind: 'acme/forecast',
        connectionId: 'weather',
        model: 'Forecast',
        transportConfig: { latitude: 45.07, longitude: 7.68 },
      });

      const signedIn = await begin('remote', { email: EMAIL, password: 'hunter2' });

      expect(signedIn).toMatchObject({
        kind: 'connected',
        result: { type: 'account', account: { vendorId: 'acme', id: `acme-${EMAIL}` } },
      });

      // The account's listener looks now, and its plug is added by itself.
      const deadline = Date.now() + 20_000;
      let onAccount: DiscoveredDevice | undefined;

      while (onAccount === undefined && Date.now() < deadline) {
        const { items } = await asker.request(
          busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_METHOD),
          {},
          discoveredReplySchema,
        );

        onAccount = items.find((item) => item.externalId === `cloud-acme-${EMAIL}`);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }

      expect(onAccount).toMatchObject({
        kind: 'acme/plug',
        connectionId: 'remote',
        origin: 'account',
        adoption: 'automatic',
        isListed: true,
      });
    } finally {
      await service.stop();
      await own.close();
    }
  }, 60_000);
});
