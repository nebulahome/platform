/**
 * Adding devices against a real database (ROOT PLAN_INTEGRATIONS_V2.md §5.8): "Add it anyway",
 * whose id the API makes from the name, and adopting a device recognised in the wizard - added
 * with what the hub keeps of it, as the driver of the model picked, and as a second way into a
 * device already in the house, whose readings are linked once `core` registers it.
 *
 * Needs the development stack: `pnpm infra:up` and `pnpm db:migrate`. Every row is removed
 * afterwards.
 */
import { randomUUID } from 'node:crypto';

import { eq, inArray, like } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parseEntityId, type JsonObject } from '@nebulahome/contracts';
import { createDatabase, openSecrets, schema, secretsKeyFrom } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { onAdded } from '@/services/described-devices.js';
import type { DevicesContext } from '@/services/devices.js';
import {
  bearer,
  buildTestServer,
  CATALOGUE,
  reloaded,
  stopHub,
  TYPED_ACCESS_CODE,
  TYPED_PRINTER,
} from '@/testing/hub-harness.js';
import { eraseIntegrationDevices, integrationDevice } from '@/testing/integration-devices.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

/** The key the test server seals with. */
const SECRETS_KEY = secretsKeyFrom('11'.repeat(32));

/** A name unique to the run, so two runs never see each other's devices. */
const run = randomUUID().slice(0, 8);

/** The device already in the house the typed printer is a second way into. */
const holder = `bambu-lab-holder-${run}`;

/** The reading both ways have. */
const holderPower = `sensor.${holder.replaceAll('-', '_')}_power`;

let database: ReturnType<typeof createDatabase>;
let server: FastifyInstance;

beforeAll(async () => {
  database = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_api',
    applicationName: 'api-add-test',
  });

  // Left by a run that did not finish: the typed printer's hardware would be in the house.
  await eraseIntegrationDevices(
    database.db,
    (
      await database.db
        .select({ slug: schema.registry.devices.slug })
        .from(schema.registry.devices)
        .where(eq(schema.registry.devices.externalId, TYPED_PRINTER.externalId ?? ''))
    ).flatMap((row) => (row.slug === null ? [] : [row.slug])),
  );

  const [row] = await database.db
    .insert(schema.registry.devices)
    .values(
      integrationDevice({
        slug: holder,
        kind: 'bambu-lab/printer',
        model: 'X1C',
        transport: 'mqtt',
        connectionId: 'cloud',
        state: 'running',
        externalId: `holder-${run}`,
      }),
    )
    .returning({ id: schema.registry.devices.id });

  await database.db.insert(schema.registry.entities).values({
    entityId: holderPower,
    deviceId: row?.id ?? '',
    key: 'power',
    source: 'adapter',
    name: 'Power',
  });

  server = await buildTestServer(true, database.db);
});

afterAll(async () => {
  stopHub();
  await server.close();

  const added = await database.db
    .select({ slug: schema.registry.devices.slug })
    .from(schema.registry.devices)
    .where(like(schema.registry.devices.slug, `%${run}%`));

  await eraseIntegrationDevices(database.db, [
    ...added.flatMap((row) => (row.slug === null ? [] : [row.slug])),
    holder,
  ]);
  await database.close();
});

describe('adding a device anyway', () => {
  it('makes its id from its name, the next free one when taken, with no hardware id', async () => {
    reloaded.length = 0;

    const authorization = await bearer('device:write');
    const body = {
      vendorId: 'bambu-lab',
      connectionId: 'lan',
      model: 'P1S',
      name: `Garage ${run}`,
      values: { url: 'mqtts://192.168.1.90:8883', password: '12345678' },
    };
    const first = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization },
      payload: body,
    });
    const second = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization },
      payload: body,
    });
    const [row] = await database.db
      .select({
        externalId: schema.registry.devices.externalId,
        connectionId: schema.registry.devices.connectionId,
        transportConfig: schema.registry.devices.transportConfig,
      })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, `bambu-lab-garage-${run}`));

    expect([first.statusCode, second.statusCode]).toEqual([201, 201]);
    expect(first.json()).toMatchObject({
      id: `bambu-lab-garage-${run}`,
      kind: 'bambu-lab/printer',
      model: 'P1S',
      connectionId: 'lan',
      // No hardware id: the hub takes whatever answers, and it identifies until then.
      externalId: null,
    });
    expect(second.json()).toMatchObject({ id: `bambu-lab-garage-${run}-2` });
    expect(reloaded).toEqual([`bambu-lab-garage-${run}`, `bambu-lab-garage-${run}-2`]);
    expect([row?.externalId, row?.connectionId]).toEqual([null, 'lan']);
    expect(openSecrets(row?.transportConfig as JsonObject, SECRETS_KEY)).toEqual({
      username: 'bblp',
      shouldVerifyCertificate: false,
      url: 'mqtts://192.168.1.90:8883',
      password: '12345678',
    });
  });
});

describe('adopting a device recognised in the wizard', () => {
  it('adds what the hub keeps, as the driver of the model picked, a second way into another', async () => {
    // The vendor ranks the local network above the cloud the holder is reached through.
    const [bambu] = CATALOGUE.vendors;

    Object.assign(bambu ?? {}, { twinsPrefer: ['lan', 'cloud'] });

    const response = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${TYPED_PRINTER.id}/adopt`,
      headers: { authorization: await bearer('device:write') },
      payload: { name: `Typed ${run}`, model: 'X1C', asTwinOf: holder },
    });
    const slug = `bambu-lab-typed-${run}`;
    const [row] = await database.db
      .select({
        id: schema.registry.devices.id,
        kind: schema.registry.devices.kind,
        externalId: schema.registry.devices.externalId,
        linkedTo: schema.registry.devices.linkedTo,
        transportConfig: schema.registry.devices.transportConfig,
      })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, slug));
    const [held] = await database.db
      .select({
        id: schema.registry.devices.id,
        preferredTransport: schema.registry.devices.preferredTransport,
      })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, holder));

    // One way into a linked device reads as the device: the holder.
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ id: holder });
    expect(row).toMatchObject({
      // Never the hub's guess (`bambu-lab/ghost`): the driver that lists X1C.
      kind: 'bambu-lab/printer',
      externalId: TYPED_PRINTER.externalId,
      linkedTo: held?.id,
    });
    // The new way's connection ranks higher: it is read first.
    expect(held?.preferredTransport).toBe(slug);
    Object.assign(bambu ?? {}, { twinsPrefer: [] });
    // As the hub kept it - the module's own `region` too - the access code still sealed.
    expect(openSecrets(row?.transportConfig as JsonObject, SECRETS_KEY)).toEqual({
      username: 'bblp',
      shouldVerifyCertificate: false,
      url: 'mqtts://192.168.1.80:8883',
      password: TYPED_ACCESS_CODE,
      region: 'eu',
    });

    // `core` registers it, and says so: its reading is linked to the holder's.
    const power = `sensor.${slug.replaceAll('-', '_')}_power`;

    await database.db.insert(schema.registry.entities).values({
      entityId: power,
      deviceId: row?.id ?? '',
      key: 'power',
      source: 'adapter',
      name: 'Power',
    });

    const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });

    await onAdded(
      {
        contextFor: (traceId): DevicesContext => ({
          db: database.db,
          bus: undefined,
          secretsKey: SECRETS_KEY,
          logger,
          timeoutMs: 1000,
          traceId,
          icons: { has: (): boolean => true },
        }),
        audit: { record: async (): Promise<void> => Promise.resolve() },
      },
      { deviceId: slug, source: slug, name: `Typed ${run}`, entityIds: [parseEntityId(power)] },
    );

    const linked = await database.db
      .select({ id: schema.registry.entities.id, linkedTo: schema.registry.entities.linkedTo })
      .from(schema.registry.entities)
      .where(inArray(schema.registry.entities.entityId, [power, holderPower]));
    const ids = linked.map((entity) => entity.id);

    // One leads, the other reads through it.
    expect(linked.filter((entity) => entity.linkedTo !== null)).toHaveLength(1);
    expect(ids).toContain(linked.find((entity) => entity.linkedTo !== null)?.linkedTo);
  });
});
