/**
 * How a reading is shown, against a real database: the owner's unit and decimals are kept, read
 * back, cleared, and refused where they mean nothing.
 *
 * A field left out of the update's columns answers 200 and keeps nothing, so every write here
 * sends one field alone and reads the entity again.
 *
 * Needs the development stack: `pnpm infra:up` and
 * `pnpm db:migrate`. Every row is scoped to an id unique to the run and removed afterwards.
 */
import { randomUUID } from 'node:crypto';

import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { entityViewSchema, type EntityView } from '@nebulahome/contracts';
import { createDatabase, schema } from '@nebulahome/db';

import { bearer, buildTestServer, stopHub } from '@/testing/hub-harness.js';
import { eraseIntegrationDevices, integrationDevice } from '@/testing/integration-devices.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

const instanceId = `api-display-test-${randomUUID().slice(0, 8)}`;
const prefix = instanceId.replaceAll('-', '_');
const powerId = `sensor.${prefix}_power`;
const temperatureId = `sensor.${prefix}_temperature`;
const relayId = `switch.${prefix}_relay`;
const aliasId = `alias.${prefix}`;

let database: ReturnType<typeof createDatabase>;
let server: FastifyInstance;

/**
 * Changes an entity as an administrator, and reads it back.
 *
 * @param entityId - The entity.
 * @param payload - What to change.
 * @returns The status, the answer as text, and the entity as a fresh read has it.
 */
async function change(
  entityId: string,
  payload: Record<string, unknown>,
): Promise<{ status: number; answer: string; read: EntityView }> {
  const headers = { authorization: await bearer('entity:read', 'entity:write') };
  const url = `/api/v1/entities/${entityId}`;
  const patched = await server.inject({ method: 'PATCH', url, headers, payload });
  const read = await server.inject({ method: 'GET', url, headers });

  return {
    status: patched.statusCode,
    answer: patched.body,
    read: entityViewSchema.parse(read.json()),
  };
}

beforeAll(async () => {
  database = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_api',
    applicationName: 'api-display',
  });

  const [device] = await database.db
    .insert(schema.registry.devices)
    .values(
      integrationDevice({
        slug: instanceId,
        kind: 'bambu-lab/printer',
        model: 'X1C',
        transport: 'mqtt',
        name: 'Meter',
        icon: 'relay',
      }),
    )
    .returning({ id: schema.registry.devices.id });
  const common = { deviceId: device?.id ?? '', source: 'adapter' };
  const rows = await database.db
    .insert(schema.registry.entities)
    .values([
      {
        ...common,
        entityId: powerId,
        key: 'power',
        name: 'Power',
        unitOfMeasurement: 'W',
        deviceClass: 'power',
      },
      {
        ...common,
        entityId: temperatureId,
        key: 'temperature',
        name: 'Temperature',
        unitOfMeasurement: '°C',
        deviceClass: 'temperature',
        config: { display: { decimals: 3 } },
      },
      { ...common, entityId: relayId, key: 'relay', name: 'Relay' },
      {
        entityId: aliasId,
        source: 'derived',
        name: 'Alias',
        unitOfMeasurement: 'kW',
        deviceClass: 'power',
      },
    ])
    .returning({ id: schema.registry.entities.id, entityId: schema.registry.entities.entityId });

  await database.db.insert(schema.registry.entityCapabilities).values(
    rows.map((row) => ({
      entityId: row.id,
      capability: row.entityId === relayId ? 'on_off' : 'sensor_numeric',
      params: {},
    })),
  );

  server = await buildTestServer(true, database.db);
});

afterAll(async () => {
  stopHub();
  await server.close();

  await database.db
    .delete(schema.registry.entities)
    .where(inArray(schema.registry.entities.entityId, [aliasId]));
  await eraseIntegrationDevices(database.db, [instanceId]);
  await database.close();
});

describe('how the owner reads a numeric sensor', () => {
  it('keeps the unit sent alone, then the decimals sent alone', async () => {
    const unit = await change(powerId, { displayUnit: 'kW' });

    expect(unit.status).toBe(200);
    expect(unit.read).toMatchObject({ displayUnit: 'kW', displayDecimals: null });

    const decimals = await change(powerId, { displayDecimals: 0 });

    expect(decimals.status).toBe(200);
    expect(decimals.read).toMatchObject({ displayUnit: 'kW', displayDecimals: 0 });

    // What is stored is what the device reports: only its writing changes.
    expect(decimals.read.unitOfMeasurement).toBe('W');
  });

  it('goes back to the usual ones on null', async () => {
    const { status, read } = await change(powerId, { displayUnit: null, displayDecimals: null });

    expect(status).toBe(200);
    expect(read).toMatchObject({ displayUnit: null, displayDecimals: null });
  });

  it('refuses a unit of another scale, and one where there is no choice', async () => {
    for (const [entityId, displayUnit] of [
      [powerId, 'kWh'],
      [powerId, 'GW'],
      [temperatureId, '°F'],
    ] as const) {
      const { status, answer, read } = await change(entityId, { displayUnit });

      expect(status).toBe(400);
      expect(answer).toContain('displayUnit');
      expect(read.displayUnit).toBeNull();
    }
  });

  it('takes the decimals of a temperature, whose unit is the house’s', async () => {
    const { status, read } = await change(temperatureId, { displayDecimals: 2 });

    expect(status).toBe(200);
    expect(read.displayDecimals).toBe(2);
  });

  it('serves how the integration has it shown beside the owner’s choice', async () => {
    const { read } = await change(temperatureId, { displayDecimals: null });

    expect(read).toMatchObject({ declaredDisplay: { decimals: 3 }, displayDecimals: null });
    expect((await change(powerId, { displayUnit: null })).read.declaredDisplay).toBeNull();
  });

  it('refuses both on an entity that reads no number', async () => {
    expect((await change(relayId, { displayUnit: 'kW' })).status).toBe(400);
    expect((await change(relayId, { displayDecimals: 1 })).status).toBe(400);
    expect((await change(relayId, { displayDecimals: null })).status).toBe(200);
  });

  it('takes the unit of an alias, and leaves its decimals to the alias', async () => {
    expect((await change(aliasId, { displayUnit: 'W' })).read.displayUnit).toBe('W');
    expect((await change(aliasId, { displayDecimals: 1 })).status).toBe(400);
  });

  it('is refused by the database past six decimals', async () => {
    await expect(
      database.db
        .update(schema.registry.entities)
        .set({ displayDecimals: 7 })
        .where(eq(schema.registry.entities.entityId, powerId)),
    ).rejects.toThrow();
  });
});
