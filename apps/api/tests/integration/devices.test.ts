/**
 * The device paths against a real database.
 *
 * The route tests stand the database in with a proxy that answers nothing, which is right for
 * what they check and blind to two things only a row can show. What the driver hands back for
 * `lastUpdatedAt`: an aggregate over `entity_states` is not a column, and comes back as
 * Postgres' own text unless the query says otherwise. And what a save changes: the form sends
 * its options back with a rename, and only a difference from the row may cost the hub a restart;
 * a changed connection is saved once the hub found the same hardware answering at it.
 *
 * Needs the development stack: `pnpm infra:up` and
 * `pnpm db:migrate`. Every row is scoped to an id unique to the run and removed afterwards.
 */
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';

import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConflictError, deviceViewSchema, type JsonObject } from '@nebulahome/contracts';
import {
  createDatabase,
  openSecrets,
  schema,
  sealSecret,
  secretsKeyFrom,
  type Database,
} from '@nebulahome/db';
import { createLogger, type PlatformLogger } from '@nebulahome/logging';

import { listDevices, type DevicesContext } from '@/services/devices.js';
import {
  bearer,
  accountRequests,
  buildTestServer,
  DISCOVERED_PRINTER,
  EDIT_FLOW_ID,
  editFilled,
  forgotten,
  makeCoreRefuse,
  reloaded,
  stopHub,
  unregistered,
} from '@/testing/hub-harness.js';
import {
  eraseIntegrationDevices,
  integrationDevice,
  keyOf,
} from '@/testing/integration-devices.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

/** The key the test server seals with; the row is sealed with the same one. */
const SECRETS_KEY = secretsKeyFrom('11'.repeat(32));

/** The instance id, unique to the run so two runs never see each other's device. */
const instanceId = `api-devices-test-${randomUUID().slice(0, 8)}`;

/** The entity that reports. */
const powerEntityId = `sensor.${instanceId.replaceAll('-', '_')}_power`;

/** When the entity last reported, to the millisecond, so the read can be compared exactly. */
const lastUpdated = new Date('2026-09-17T15:06:40.500Z');

let database: ReturnType<typeof createDatabase>;

/** What `api` works with, as the role it has in a house; `database`, the superuser, does the rest. */
let asService: ReturnType<typeof createDatabase>;
let context: DevicesContext;
let server: FastifyInstance;

/**
 * A logger that writes nowhere.
 *
 * @returns A logger bound to a discarding stream.
 */
function silent(): PlatformLogger {
  return createLogger(
    { service: 'api-devices', version: '0.0.0', level: 'fatal' },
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
 * Writes a device the fake hub's catalogue knows, and one entity that has reported.
 *
 * @param db - A connected database handle.
 */
async function insertDevice(db: Database): Promise<void> {
  const [device] = await db
    .insert(schema.registry.devices)
    .values(
      integrationDevice({
        slug: instanceId,
        kind: 'bambu-lab/printer',
        model: 'X1C',
        transport: 'mqtt',
        transportConfig: {
          url: 'mqtts://192.168.1.60:8883',
          username: 'bblp',
          shouldVerifyCertificate: false,
          password: sealSecret('12345678', SECRETS_KEY),
        },
        state: 'running',
        externalId: '01P00A000000001',
        name: 'Workshop printer',
        icon: 'printer',
        manufacturer: 'Bambu Lab',
        reportedModel: 'X1C',
      }),
    )
    .returning({ id: schema.registry.devices.id });

  if (device === undefined) {
    throw new Error('Could not insert the device');
  }

  const [entity] = await db
    .insert(schema.registry.entities)
    .values({
      entityId: powerEntityId,
      deviceId: device.id,
      key: 'power',
      source: 'adapter',
      name: 'Power',
    })
    .returning({ id: schema.registry.entities.id });

  if (entity === undefined) {
    throw new Error('Could not insert the entity');
  }

  await db.insert(schema.registry.entityStates).values({
    entityId: entity.id,
    state: { sensor_numeric: { value: 12.5 } },
    isAvailable: true,
    lastChanged: lastUpdated,
    lastUpdated,
    source: instanceId,
  });
}

/**
 * Changes the device through the real route.
 *
 * @param payload - The body.
 * @returns The status and the device as it now stands.
 */
async function patch(payload: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
  const response = await server.inject({
    method: 'PATCH',
    url: `/api/v1/devices/${instanceId}`,
    headers: { authorization: await bearer('device:write') },
    payload,
  });

  return { status: response.statusCode, body: response.json() };
}

beforeAll(async () => {
  database = createDatabase({ connectionString: DATABASE_URL, applicationName: 'api-dev-test' });
  asService = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_api',
    applicationName: 'api-dev-test',
  });
  await insertDevice(database.db);

  // No bus: the hub is away, so the driver's name falls back to its id, which is not what is
  // under test here. The catalogue knows the one icon the device carries.
  context = {
    db: asService.db,
    bus: undefined,
    secretsKey: SECRETS_KEY,
    logger: silent(),
    timeoutMs: 1000,
    traceId: 'api-devices-test',
    icons: { has: (id: string): boolean => id === 'printer' },
  };

  server = await buildTestServer(true, asService.db);
});

afterAll(async () => {
  stopHub();
  await server.close();

  await eraseIntegrationDevices(database.db, [instanceId]);
  await asService.close();
  await database.close();
});

describe('the system device', () => {
  /** The system device's row, and whether this run wrote it (and so must remove it). */
  let system: { rowId: string; name: string; isOurs: boolean };

  /** A system entity this run writes under it, removed afterwards. */
  const systemEntityId = `sensor.${instanceId.replaceAll('-', '_')}_system`;

  beforeAll(async () => {
    const { devices, entities } = schema.registry;

    // `core` writes the device at startup; a database no `core` has run against yet gets one
    // here, and only that one is removed afterwards.
    const [existing] = await database.db
      .select({ id: devices.id, name: devices.name })
      .from(devices)
      .where(eq(devices.source, 'system'));
    const [written] =
      existing === undefined
        ? await database.db
            .insert(devices)
            .values({ source: 'system', name: 'System', model: 'Test OS · x64' })
            .returning({ id: devices.id, name: devices.name })
        : [existing];

    if (written === undefined) {
      throw new Error('Could not find or write the system device');
    }

    system = { rowId: written.id, name: written.name, isOurs: existing === undefined };

    await database.db.insert(entities).values({
      entityId: systemEntityId,
      deviceId: system.rowId,
      source: 'system',
      name: 'Test reading',
    });
  });

  afterAll(async () => {
    const { devices, entities } = schema.registry;

    await database.db.delete(entities).where(eq(entities.entityId, systemEntityId));
    await database.db
      .update(devices)
      .set({ name: system.name })
      .where(eq(devices.id, system.rowId));

    if (system.isOurs) {
      await database.db.delete(devices).where(eq(devices.id, system.rowId));
    }
  });

  it('is listed first, under the id its entities carry, with a connection nobody runs', async () => {
    const [first] = await listDevices(context);

    expect(first).toMatchObject({
      id: 'system',
      origin: 'system',
      kind: 'nebula/system',
      transport: 'system',
      state: 'running',
      isEnabled: true,
    });
    expect(first?.entityIds).toContain(systemEntityId);
    expect(deviceViewSchema.safeParse(first).success).toBe(true);
  });

  it('can be renamed through the route like any device', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/devices/system',
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'Rack server' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: 'system', name: 'Rack server' });
  });
});

describe("a package's device", () => {
  /** The package this run installs, and its device. */
  const packageId = `test-${randomUUID().slice(0, 8)}`;
  const externalId = 'broker';
  const entityId = `sensor.${packageId.replaceAll('-', '_')}_clients`;

  beforeAll(async () => {
    const { devices, entities } = schema.registry;

    await database.db.insert(schema.system.packages).values({
      id: packageId,
      version: '1.0.0',
      runtime: 'node',
      state: 'running',
      source: 'local',
      manifest: { id: packageId, name: 'Test broker' },
    });

    const [device] = await database.db
      .insert(devices)
      .values({ source: 'adapter', packageId, externalId, name: 'Broker' })
      .returning({ id: devices.id });

    await database.db.insert(entities).values({
      entityId,
      deviceId: device?.id ?? null,
      key: keyOf(entityId),
      source: 'adapter',
      packageId,
      name: 'Clients',
    });
  });

  afterAll(async () => {
    const { devices, entities } = schema.registry;

    await database.db.delete(entities).where(eq(entities.packageId, packageId));
    await database.db.delete(devices).where(eq(devices.packageId, packageId));
    await database.db
      .delete(schema.system.packages)
      .where(eq(schema.system.packages.id, packageId));
  });

  it('is listed under its package, with a connection nobody runs', async () => {
    const found = (await listDevices(context)).find((device) => device.vendorId === packageId);

    expect(found).toMatchObject({
      id: `package-${packageId}-broker`,
      origin: 'package',
      kind: `${packageId}/device`,
      driverName: 'Test broker',
      transport: 'package',
      entityIds: [entityId],
    });
    expect(deviceViewSchema.safeParse(found).success).toBe(true);
  });

  it('can be renamed, and is not removed by hand', async () => {
    const id = `package-${packageId}-broker`;
    const renamed = await server.inject({
      method: 'PATCH',
      url: `/api/v1/devices/${id}`,
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'The broker' },
    });
    const removed = await server.inject({
      method: 'DELETE',
      url: `/api/v1/devices/${id}`,
      headers: { authorization: await bearer('device:delete') },
    });

    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ id, name: 'The broker' });
    expect(removed.statusCode).toBe(409);
  });
});

describe('listing devices from the database', () => {
  it('reads the last report as a date the contract accepts, beside both halves', async () => {
    const device = (await listDevices(context)).find((one) => one.id === instanceId);

    expect(device).toBeDefined();
    expect(device?.lastUpdatedAt).toBeInstanceOf(Date);
    expect(device?.lastUpdatedAt?.toISOString()).toBe(lastUpdated.toISOString());
    expect(device?.model).toBe('X1C');
    expect(device?.entityIds).toEqual([powerEntityId]);
    expect(deviceViewSchema.safeParse(device).success).toBe(true);
  });
});

describe('changing a device through the route', () => {
  it('renames without a restart when the connection half comes back unchanged', async () => {
    reloaded.length = 0;

    // What the form sends: everything it holds.
    const { status, body } = await patch({
      name: 'Studio printer',
      icon: 'printer',
      isEnabled: true,
      model: 'X1C',
      options: {},
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({ name: 'Studio printer', state: 'running' });
    expect(reloaded).toEqual([]);
  });

  it('saves a changed address once the same printer answered there, with the code it asked', async () => {
    reloaded.length = 0;

    const authorization = await bearer('device:write');
    const begun = await server.inject({
      method: 'POST',
      url: `/api/v1/devices/${instanceId}/connection/pairing`,
      headers: { authorization },
      payload: { values: { url: 'mqtts://192.168.1.61:8883' } },
    });
    // The hub is sent the device's own values beneath what changed: its kept code among them.
    const sent = accountRequests.at(-1)?.payload as { values: Record<string, unknown> };

    expect(begun.statusCode).toBe(200);
    expect(begun.json()).toMatchObject({ kind: 'ask', flowId: EDIT_FLOW_ID });
    expect(openSecrets(sent.values as JsonObject, SECRETS_KEY)).toMatchObject({
      url: 'mqtts://192.168.1.61:8883',
      password: '12345678',
    });
    expect(reloaded).toEqual([]);

    const answered = await server.inject({
      method: 'POST',
      url: `/api/v1/pairing/${EDIT_FLOW_ID}/answer`,
      headers: { authorization },
      payload: { answers: { password: '87654321' } },
    });
    const [row] = await database.db
      .select({ transportConfig: schema.registry.devices.transportConfig })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, instanceId));
    const stored = row?.transportConfig as JsonObject;

    expect(answered.statusCode).toBe(200);
    expect(answered.json()).toMatchObject({
      kind: 'connected',
      result: { type: 'updated', deviceId: instanceId },
    });
    expect(stored['password']).toMatchObject({ $sealed: expect.any(String) as unknown });
    expect(openSecrets(stored, SECRETS_KEY)).toEqual({
      url: 'mqtts://192.168.1.61:8883',
      username: 'bblp',
      shouldVerifyCertificate: false,
      password: '87654321',
    });
    expect(reloaded).toEqual([instanceId]);

    const audited = await database.db
      .select({ details: schema.system.auditLog.details })
      .from(schema.system.auditLog)
      .where(
        and(
          eq(schema.system.auditLog.action, 'device.update'),
          eq(schema.system.auditLog.resourceId, instanceId),
        ),
      );

    expect(audited.map((entry) => entry.details)).toContainEqual({
      via: 'pairing',
      changed: ['url', 'password'],
    });
  });

  it('saves what the hub filled from an account, and never hands it to the browser', async () => {
    const authorization = await bearer('device:write');

    editFilled.values = { password: sealSecret('11112222', SECRETS_KEY) };

    try {
      await server.inject({
        method: 'POST',
        url: `/api/v1/devices/${instanceId}/connection/pairing`,
        headers: { authorization },
        payload: { values: { url: 'mqtts://192.168.1.61:8883' } },
      });
      const answered = await server.inject({
        method: 'POST',
        url: `/api/v1/pairing/${EDIT_FLOW_ID}/answer`,
        headers: { authorization },
        payload: { answers: { password: '87654321' } },
      });
      const [row] = await database.db
        .select({ transportConfig: schema.registry.devices.transportConfig })
        .from(schema.registry.devices)
        .where(eq(schema.registry.devices.slug, instanceId));

      expect(answered.json()).toMatchObject({ result: { type: 'updated', values: {} } });
      expect(openSecrets(row?.transportConfig as JsonObject, SECRETS_KEY)).toMatchObject({
        password: '11112222',
      });
    } finally {
      editFilled.values = {};
    }
  });

  it('asks again when the device is switched off, and for nothing else', async () => {
    reloaded.length = 0;

    const { status, body } = await patch({ isEnabled: false });

    expect(status).toBe(200);
    expect(reloaded).toEqual([instanceId]);
    expect(body).toMatchObject({ isEnabled: false });
  });
});

describe('removing a device through the route', () => {
  /**
   * Removes the device as somebody who may.
   *
   * @returns The status and the body, if any.
   */
  async function remove(): Promise<{ status: number; body: unknown }> {
    const response = await server.inject({
      method: 'DELETE',
      url: `/api/v1/devices/${instanceId}`,
      headers: { authorization: await bearer('device:delete') },
    });

    return {
      status: response.statusCode,
      body: response.statusCode === 204 ? undefined : response.json(),
    };
  }

  it('cannot remove anything while the bus is away, and says which dependency is missing', async () => {
    // Nothing can be stopped and nothing released without the bus, so nothing is touched: a
    // delete that removed the rows and left the instance running would be worse than one that
    // waits.
    const offline = await buildTestServer(false, database.db);

    try {
      const response = await offline.inject({
        method: 'DELETE',
        url: `/api/v1/devices/${instanceId}`,
        headers: { authorization: await bearer('device:delete') },
      });

      expect(response.statusCode).toBe(503);
      expect(JSON.stringify(response.json())).toContain('bus');
    } finally {
      await offline.close();
    }
  });

  it('refuses before the hub is asked while an alias reads one of its entities', async () => {
    // Refused by `core` alone, the device would already be stopped by the time the refusal
    // came back: the hub is asked first. The API asks the same question before either.
    const aliasEntityId = `alias.${instanceId.replaceAll('-', '_')}_watts`;
    const [aliasEntity] = await database.db
      .insert(schema.registry.entities)
      .values({ entityId: aliasEntityId, source: 'derived', name: 'Watts' })
      .returning({ id: schema.registry.entities.id });
    const [alias] = await database.db
      .insert(schema.registry.aliases)
      .values({
        entityId: aliasEntity?.id ?? '',
        behavesAs: 'sensor',
        parts: { value: { from: 'entity', entity: powerEntityId } },
      })
      .returning({ id: schema.registry.aliases.id });

    await database.db
      .insert(schema.registry.aliasReads)
      .values({ aliasId: alias?.id ?? '', entityId: powerEntityId });

    forgotten.length = 0;
    unregistered.length = 0;

    try {
      const { status, body } = await remove();

      expect(status).toBe(409);
      expect(JSON.stringify(body)).toContain(powerEntityId);
      expect([forgotten, unregistered]).toEqual([[], []]);
    } finally {
      await database.db
        .delete(schema.registry.entities)
        .where(eq(schema.registry.entities.entityId, aliasEntityId));
    }
  });

  it('keeps the rows when core refuses, and says why', async () => {
    // An alias made between the API's check and `core`'s: `core` refuses, the API passes the
    // refusal on as a conflict, and nothing has changed but the hub having stopped the
    // instance - which the row records, and a retry after the alias is edited undoes.
    forgotten.length = 0;
    unregistered.length = 0;
    makeCoreRefuse(new ConflictError('Derived entities still read this device'));

    try {
      const { status, body } = await remove();

      expect(status).toBe(409);
      expect(JSON.stringify(body)).toContain('Derived entities');
      expect(forgotten).toEqual([instanceId]);
      expect(unregistered).toEqual([]);

      const rows = await database.db
        .select({ id: schema.registry.devices.id })
        .from(schema.registry.devices)
        .where(eq(schema.registry.devices.slug, instanceId));

      expect(rows).toHaveLength(1);
    } finally {
      makeCoreRefuse(null);
    }
  });

  it('stops the instance on the hub before core releases the rows, and records who asked', async () => {
    forgotten.length = 0;
    unregistered.length = 0;

    const { status } = await remove();

    expect(status).toBe(204);
    expect([forgotten, unregistered]).toEqual([[instanceId], [instanceId]]);

    const entries = await database.db
      .select({ details: schema.system.auditLog.details })
      .from(schema.system.auditLog)
      .where(
        and(
          eq(schema.system.auditLog.resourceId, instanceId),
          eq(schema.system.auditLog.action, 'device.delete'),
        ),
      );

    expect(entries).toHaveLength(1);
    expect(entries[0]?.details).toMatchObject({ kind: 'bambu-lab/printer' });
  });
});

describe('a device part of another', () => {
  const inverter = `${instanceId}-inv`;
  const eps = `${instanceId}-eps`;
  const epsPower = `sensor.${eps.replaceAll('-', '_')}_power`;
  const readerId = `alias.${eps.replaceAll('-', '_')}_reader`;

  /**
   * Asks the API what removing the inverter would do.
   *
   * @returns The status and the answer.
   */
  async function preview(): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices/removal-preview',
      headers: { authorization: await bearer('device:read') },
      payload: { deviceIds: [inverter] },
    });

    return { status: response.statusCode, body: response.json() };
  }

  beforeAll(async () => {
    /** What both share. */
    const printer = {
      kind: 'bambu-lab/printer',
      model: 'X1C',
      transport: 'mqtt',
      transportConfig: { url: 'mqtts://192.168.1.61:8883' },
      state: 'running',
    };
    const [, child] = await database.db
      .insert(schema.registry.devices)
      .values([
        integrationDevice({
          ...printer,
          slug: inverter,
          externalId: 'H450',
          name: 'Inverter garage',
        }),
        integrationDevice({
          ...printer,
          slug: eps,
          externalId: 'H450:eps',
          parentExternalId: 'H450',
          name: 'X1-Hybrid G4 EPS',
        }),
      ])
      .returning({ id: schema.registry.devices.id });

    await database.db.insert(schema.registry.entities).values({
      entityId: epsPower,
      deviceId: child?.id ?? '',
      key: 'power',
      source: 'adapter',
      name: 'EPS power',
    });
  });

  afterAll(async () => {
    await database.db
      .delete(schema.registry.entities)
      .where(inArray(schema.registry.entities.entityId, [epsPower, readerId]));
    await eraseIntegrationDevices(database.db, [inverter, eps]);
  });

  it('lists the part under the device it names, by id', async () => {
    const all = await listDevices(context);

    expect(all.find((device) => device.id === inverter)).toMatchObject({
      parentId: null,
      childIds: [eps],
    });
    expect(all.find((device) => device.id === eps)).toMatchObject({
      parentId: inverter,
      childIds: [],
    });
  });

  it('takes the parts at its address with it when its connection changes, and no other child', async () => {
    const far = `${instanceId}-far`;

    await database.db.insert(schema.registry.devices).values(
      integrationDevice({
        kind: 'bambu-lab/printer',
        model: 'X1C',
        transport: 'mqtt',
        state: 'running',
        slug: far,
        externalId: 'H450:far',
        parentExternalId: 'H450',
        transportConfig: { url: 'mqtts://192.168.1.99:8883' },
        name: 'Elsewhere',
      }),
    );
    await database.db
      .update(schema.registry.devices)
      .set({ transportConfig: { url: 'mqtts://192.168.1.61:8883', part: 'eps' } })
      .where(eq(schema.registry.devices.slug, eps));
    reloaded.length = 0;

    try {
      const authorization = await bearer('device:write');

      await server.inject({
        method: 'POST',
        url: `/api/v1/devices/${inverter}/connection/pairing`,
        headers: { authorization },
        payload: { values: { url: 'mqtts://192.168.1.62:8883', password: '12345678' } },
      });
      await server.inject({
        method: 'POST',
        url: `/api/v1/pairing/${EDIT_FLOW_ID}/answer`,
        headers: { authorization },
        payload: { answers: { password: '87654321' } },
      });

      const rows = await database.db
        .select({
          slug: schema.registry.devices.slug,
          transportConfig: schema.registry.devices.transportConfig,
        })
        .from(schema.registry.devices)
        .where(inArray(schema.registry.devices.slug, [eps, far]));
      const configOf = (slug: string): JsonObject =>
        rows.find((row) => row.slug === slug)?.transportConfig as JsonObject;

      expect(configOf(eps)['password']).toMatchObject({ $sealed: expect.any(String) as unknown });
      expect(openSecrets(configOf(eps), SECRETS_KEY)).toEqual({
        url: 'mqtts://192.168.1.62:8883',
        part: 'eps',
        password: '87654321',
      });
      expect(configOf(far)).toEqual({ url: 'mqtts://192.168.1.99:8883' });
      expect(reloaded).toEqual([inverter, eps]);
    } finally {
      await eraseIntegrationDevices(database.db, [far]);
    }
  });

  it('says a removal takes the parts, and what blocks it', async () => {
    const [readerEntity] = await database.db
      .insert(schema.registry.entities)
      .values({ entityId: readerId, source: 'derived', name: 'House battery' })
      .returning({ id: schema.registry.entities.id });
    const [reader] = await database.db
      .insert(schema.registry.aliases)
      .values({
        entityId: readerEntity?.id ?? '',
        behavesAs: 'sensor',
        parts: { value: { from: 'entity', entity: epsPower } },
      })
      .returning({ id: schema.registry.aliases.id });

    await database.db
      .insert(schema.registry.aliasReads)
      .values({ aliasId: reader?.id ?? '', entityId: epsPower });

    try {
      const { status, body } = await preview();

      expect(status).toBe(200);
      expect(body['devices']).toEqual([
        { id: inverter, name: 'Inverter garage', model: 'X1C', entities: 0, parentId: null },
        { id: eps, name: 'X1-Hybrid G4 EPS', model: 'X1C', entities: 1, parentId: inverter },
      ]);
      expect(body['blockedBy']).toEqual({
        aliases: [
          {
            id: reader?.id,
            name: 'House battery',
            reads: [{ entityId: epsPower, name: 'EPS power', deviceName: 'X1-Hybrid G4 EPS' }],
          },
        ],
      });

      // The alias reads the part: removing the parent is refused before the hub is asked.
      forgotten.length = 0;

      const refused = await server.inject({
        method: 'DELETE',
        url: `/api/v1/devices/${inverter}`,
        headers: { authorization: await bearer('device:delete') },
      });

      expect(refused.statusCode).toBe(409);
      expect(forgotten).toEqual([]);
    } finally {
      await database.db
        .delete(schema.registry.entities)
        .where(eq(schema.registry.entities.entityId, readerId));
    }
  });

  it('removes the parts first, then the parent, and records them', async () => {
    forgotten.length = 0;
    unregistered.length = 0;

    const response = await server.inject({
      method: 'DELETE',
      url: `/api/v1/devices/${inverter}`,
      headers: { authorization: await bearer('device:delete') },
    });

    expect(response.statusCode).toBe(204);
    expect(unregistered).toEqual([eps, inverter]);
    // The parent stops first: running, it would have its parts found and added back.
    expect(forgotten).toEqual([inverter, eps, inverter]);

    const [entry] = await database.db
      .select({ details: schema.system.auditLog.details })
      .from(schema.system.auditLog)
      .where(
        and(
          eq(schema.system.auditLog.resourceId, inverter),
          eq(schema.system.auditLog.action, 'device.delete'),
        ),
      );

    expect(entry?.details).toMatchObject({ children: [eps] });
  });

  it('refuses a found device that is hardware already in the house, naming it', async () => {
    // The fake hub proposes the printer this file added first, by the same serial.
    const response = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${DISCOVERED_PRINTER.id}/adopt`,
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'Workshop again', transportConfig: { password: '12345678' } },
    });

    expect(response.statusCode).toBe(409);
    expect(JSON.stringify(response.json())).toContain(instanceId);
  });
});
