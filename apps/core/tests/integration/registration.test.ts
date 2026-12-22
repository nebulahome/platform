/**
 * `core` registering what `hub` adopted.
 *
 * The other half of adoption. `hub` finds a device and asks; this is the half that writes the
 * rows and updates the directory `core` routes commands against, in the same step - which is the
 * whole reason `hub` asks instead of writing them itself.
 *
 * Requires the development stack:
 *
 * ```
 * pnpm infra:up
 * pnpm db:migrate
 * ```
 */
import { Writable } from 'node:stream';

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BusClient, connectBus, ulid, type BusConnection } from '@nebulahome/bus';
import {
  busSubjects,
  CORE_REGISTER_METHOD,
  CORE_SERVICE,
  CORE_UNREGISTER_METHOD,
  deviceEventSchema,
  parseEntityId,
  registerDeviceReplySchema,
  unregisterDeviceReplySchema,
  type DeviceEventPayload,
} from '@nebulahome/contracts';
import { createDatabase, schema, type Database } from '@nebulahome/db';
import { createLogger, type PlatformLogger } from '@nebulahome/logging';

import { EntityDirectory } from '@/domain/entity-directory.js';
import { EntityRegistry } from '@/domain/entity-registry.js';
import type { BatchWriter } from '@/persistence/batch-writer.js';
import { createStateCacheWriter, type EntityStateRow } from '@/persistence/history-writer.js';
import { startRegistrationService } from '@/services/registration.js';

import { eraseIntegrationDevices, integrationDevice } from './support/integration-devices.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';
const NATS_URL = 'nats://localhost:4222';

const suffix = ulid().toLowerCase().slice(0, 10);
const instanceId = `reg-${suffix}`;
const relay = parseEntityId(`switch.reg_${suffix}`);

let database: { db: Database; close: () => Promise<void> };
let bus: BusConnection;
let caller: BusClient;
let directory: EntityDirectory;
let registry: EntityRegistry;
let stateCache: BatchWriter<EntityStateRow>;
let serving: { unsubscribe: () => void }[];

/**
 * A logger that writes nowhere.
 *
 * @returns A logger bound to a discarding stream.
 */
function silent(): PlatformLogger {
  return createLogger(
    { service: 'core-registration', version: '0.0.0', level: 'fatal' },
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
 * One registration request, as `hub` would send it once it has heard from the device.
 *
 * @param fields - What to add or change: the model the hardware reports, a serial.
 * @returns The request.
 */
function request(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    integrationId: instanceId,
    externalId: 'relay-one',
    manufacturer: 'Generic',
    config: { claim: { deviceKey: '192.168.1.40', externalId: 'relay-one', descriptor: {} } },
    entities: [
      {
        entityId: relay,
        key: 'relay',
        name: 'Relay',
        capabilities: { on_off: { isAssumed: true }, level: {} },
      },
    ],
    ...fields,
  };
}

/**
 * Asks `core` to complete a device.
 *
 * @param fields - What to add or change in the request.
 * @returns What `core` wrote.
 */
async function register(
  fields: Record<string, unknown> = {},
): Promise<{ deviceId: string; entityIds: string[] }> {
  return caller.request(
    busSubjects.service(CORE_SERVICE, CORE_REGISTER_METHOD),
    request(fields),
    registerDeviceReplySchema,
  );
}

beforeAll(async () => {
  const logger = silent();
  database = createDatabase({
    connectionString: DATABASE_URL,
    role: 'nebula_core',
    applicationName: 'core-reg-test',
  });
  bus = await connectBus({
    url: NATS_URL,
    name: 'core-registration',
    logger,
    signal: AbortSignal.timeout(20_000),
  });

  // As `api` writes it when the owner adds the device: named, with the model the owner picked,
  // and nothing heard from the hardware yet.
  await database.db.insert(schema.registry.devices).values(
    integrationDevice({
      slug: instanceId,
      kind: 'generic-rest-relay',
      name: 'Lab relay',
      icon: 'relay',
      manufacturer: 'Generic',
      model: 'R1',
    }),
  );

  directory = new EntityDirectory();
  registry = new EntityRegistry();

  // Never started: what matters here is what is buffered, and a flush would write it.
  stateCache = createStateCacheWriter({ db: database.db, logger, batchSize: 1000 });
  caller = new BusClient({
    transport: bus.transport,
    source: 'hub',
    logger,
    requestTimeoutMs: 5000,
  });

  serving = startRegistrationService({
    client: new BusClient({ transport: bus.transport, source: 'core', logger }),
    db: database.db,
    directory,
    registry,
    stateCache,
    logger,
  });
});

afterAll(async () => {
  for (const subscription of serving) {
    subscription.unsubscribe();
  }

  await eraseIntegrationDevices(database.db, [instanceId]);

  await bus.close();
  await database.close();
});

describe('completing a device the API created', () => {
  it('writes the serial and the entities against the row, and answers with what it wrote', async () => {
    const reply = await register();

    expect(reply.entityIds).toEqual([relay]);
    expect(reply.deviceId).toMatch(/^[0-9a-f-]{36}$/);

    const [row] = await database.db
      .select({
        externalId: schema.registry.devices.externalId,
        name: schema.registry.devices.name,
        icon: schema.registry.devices.icon,
      })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, instanceId));

    expect(row).toEqual({ externalId: 'relay-one', name: 'Lab relay', icon: 'relay' });
  });

  /**
   * Reads the device's two models.
   *
   * @returns The one the owner picked and the one the hardware reported.
   */
  const modelsOf = async () =>
    (
      await database.db
        .select({
          model: schema.registry.devices.model,
          reportedModel: schema.registry.devices.reportedModel,
        })
        .from(schema.registry.devices)
        .where(eq(schema.registry.devices.slug, instanceId))
    )[0];

  it('keeps the model the owner picked when the hardware does not report one', async () => {
    // Bambu printers say nothing about their model over the broker. `X1C` is what the owner
    // picked, and it must not become null because the descriptor had no better idea.
    expect(await modelsOf()).toEqual({ model: 'R1', reportedModel: null });
  });

  it('keeps what the hardware reports beside the model the owner picked', async () => {
    await register({ model: 'R1-PRO' });

    expect(await modelsOf()).toEqual({ model: 'R1', reportedModel: 'R1-PRO' });
  });

  it('makes the entity routable straight away, without a restart', () => {
    // The reason `hub` asks instead of writing the rows itself. `core` loads its directory once
    // at startup, so a row written behind its back would be invisible until the next one - and a
    // command for a device adopted a minute ago would come back as "not registered".
    const record = directory.get(relay);

    expect([record?.source, record?.isEnabled]).toEqual([instanceId, true]);
  });

  it('records what the entity can do, with the device limits it reported', () => {
    expect(directory.get(relay)?.capabilities.get('on_off')).toEqual({ isAssumed: true });
  });

  it('keeps how the bundle has a reading shown, and never the owner’s own choice', async () => {
    const cell = parseEntityId(`sensor.reg_${suffix}_cell`);
    const entity = {
      entityId: cell,
      key: 'cell',
      name: 'Cell',
      capabilities: { sensor_numeric: {} },
      deviceClass: 'voltage',
      unitOfMeasurement: 'V',
    };
    const relayOf = (request()['entities'] as unknown[])[0];

    /**
     * Registers the cell again and reads its row.
     *
     * @param display - How the bundle has it shown; undefined when it no longer says.
     * @returns The bundle's word and the owner's.
     */
    const registered = async (display?: Record<string, unknown>) => {
      await register({ entities: [relayOf, { ...entity, ...(display && { display }) }] });

      const [row] = await database.db
        .select({
          config: schema.registry.entities.config,
          displayUnit: schema.registry.entities.displayUnit,
          displayDecimals: schema.registry.entities.displayDecimals,
        })
        .from(schema.registry.entities)
        .where(eq(schema.registry.entities.entityId, cell));

      return row;
    };

    expect(await registered({ unit: 'V', decimals: 3 })).toEqual({
      config: { display: { unit: 'V', decimals: 3 } },
      displayUnit: null,
      displayDecimals: null,
    });

    await database.db
      .update(schema.registry.entities)
      .set({ displayUnit: 'mV', displayDecimals: 1 })
      .where(eq(schema.registry.entities.entityId, cell));

    const owned = { displayUnit: 'mV', displayDecimals: 1 };

    expect(await registered({ decimals: 2 })).toEqual({
      config: { display: { decimals: 2 } },
      ...owned,
    });
    expect(await registered()).toEqual({ config: {}, ...owned });

    // The device goes back to its relay alone, as the next tests expect it.
    await register({ replacesEntities: true });
  });

  it('owns the device by its integration, not by a package', async () => {
    const [row] = await database.db
      .select({
        packageId: schema.registry.devices.packageId,
        kind: schema.registry.devices.kind,
      })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, instanceId));

    expect(row).toEqual({ packageId: null, kind: 'generic-rest-relay' });
  });

  it('keeps what the owner sent to find the device again, as it was sent', async () => {
    // The hub's claim. Opaque here: what matters is that it comes back byte for byte, because
    // the hub binds the device again from it on its next start.
    const [row] = await database.db
      .select({ config: schema.registry.devices.config })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, instanceId));

    expect(row?.config).toEqual({
      claim: { deviceKey: '192.168.1.40', externalId: 'relay-one', descriptor: {} },
    });
  });

  it('updates rather than duplicating when the same device is completed again', async () => {
    // Identifying again has to be safe: a restart that could not bind from the row hears the
    // device a second time, and a second row would be a second copy of the same relay.
    const again = await register({ swVersion: '2.0' });

    const rows = await database.db
      .select({
        id: schema.registry.devices.id,
        name: schema.registry.devices.name,
        swVersion: schema.registry.devices.swVersion,
      })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, instanceId));

    expect(rows).toEqual([{ id: again.deviceId, name: 'Lab relay', swVersion: '2.0' }]);
  });

  it('fills in the icon a bundle gives an entity when the row has none', async () => {
    // The first completion above named no icon, so the row has none. A bundle that has since
    // learned to name one gets to fill the blank: an owner who never chose is not overruled.
    await register({
      entities: [
        {
          entityId: relay,
          key: 'relay',
          name: 'Relay',
          icon: 'relay',
          capabilities: { on_off: {} },
        },
      ],
    });

    const [row] = await database.db
      .select({ icon: schema.registry.entities.icon })
      .from(schema.registry.entities)
      .where(eq(schema.registry.entities.entityId, relay));

    expect(row).toEqual({ icon: 'relay' });
  });

  it('keeps the name and the icon the owner gave an entity when the device is completed again', async () => {
    // Renaming an entity in the interface changes `name`; picking an icon changes `icon`. Both
    // are the owner's from then on, as they are for the device, and identifying the hardware a
    // second time must not put the bundle's words back.
    await database.db
      .update(schema.registry.entities)
      .set({ name: 'Bench relay', icon: 'plug' })
      .where(eq(schema.registry.entities.entityId, relay));

    await register({
      entities: [
        {
          entityId: relay,
          key: 'relay',
          name: 'Relay',
          icon: 'relay',
          capabilities: { on_off: {} },
        },
      ],
    });

    const [row] = await database.db
      .select({ name: schema.registry.entities.name, icon: schema.registry.entities.icon })
      .from(schema.registry.entities)
      .where(eq(schema.registry.entities.entityId, relay));

    expect(row).toEqual({ name: 'Bench relay', icon: 'plug' });
  });

  it('refuses to complete a device the API never created', async () => {
    // Nothing `hub` can do makes the row appear, so the refusal is a not-found it can stop on,
    // rather than an insert that would make `hub` a second writer of the registry.
    await expect(register({ integrationId: `${instanceId}-nobody` })).rejects.toThrow(
      /no device/iu,
    );
  });

  it('tells everyone else a device arrived', async () => {
    // What `api` forwards to a browser so a list updates without being asked again.
    const seen: DeviceEventPayload[] = [];
    const watching = caller.subscribe(
      busSubjects.deviceEvent('added'),
      deviceEventSchema,
      (payload): void => {
        seen.push(payload);
      },
    );

    await register();

    for (let attempt = 0; attempt < 50 && seen.length === 0; attempt += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    watching.unsubscribe();

    // Named by the public id and the owner's name: what a browser lists the device under.
    expect(seen[0]).toMatchObject({
      deviceId: instanceId,
      source: instanceId,
      name: 'Lab relay',
      entityIds: [relay],
    });
  });

  it('described again, removes what the device no longer has and says what changed', async () => {
    const press = parseEntityId(`button.reg_${suffix}_press`);
    const seen: DeviceEventPayload[] = [];
    const watching = caller.subscribe(
      busSubjects.deviceEvent('updated'),
      deviceEventSchema,
      (payload): void => {
        seen.push(payload);
      },
    );

    try {
      await register({
        replacesEntities: true,
        entities: [{ entityId: press, key: 'press', name: 'Press', capabilities: { button: {} } }],
      });

      for (let attempt = 0; attempt < 50 && seen.length === 0; attempt += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }

      const rows = await database.db
        .select({ entityId: schema.registry.entities.entityId })
        .from(schema.registry.entities)
        .innerJoin(
          schema.registry.devices,
          eq(schema.registry.devices.id, schema.registry.entities.deviceId),
        )
        .where(eq(schema.registry.devices.slug, instanceId));

      expect(rows.map((row) => row.entityId)).toEqual([press]);
      expect(directory.get(relay)).toBeUndefined();
      // The removed one by the name the owner gave it earlier on.
      expect(seen[0]?.described).toEqual({
        added: [{ entityId: press, name: 'Press' }],
        removed: [{ entityId: relay, name: 'Bench relay' }],
      });
    } finally {
      watching.unsubscribe();
      // Back as it was, for what follows.
      await register({ replacesEntities: true });
    }

    expect(directory.get(press)).toBeUndefined();
  });

  it("creates an entity few houses want disabled, and keeps the owner's choice after", async () => {
    const firmware = parseEntityId(`sensor.reg_${suffix}_firmware`);
    const entities = [
      ...(request()['entities'] as unknown[]),
      {
        entityId: firmware,
        key: 'firmware',
        name: 'Firmware',
        capabilities: { sensor_text: {} },
        isEnabledByDefault: false,
      },
    ];
    /**
     * Reads whether the entity is enabled, from its row.
     *
     * @returns The row's flag.
     */
    const isEnabled = async (): Promise<boolean | undefined> =>
      (
        await database.db
          .select({ isEnabled: schema.registry.entities.isEnabled })
          .from(schema.registry.entities)
          .where(eq(schema.registry.entities.entityId, firmware))
      )[0]?.isEnabled;

    try {
      await register({ entities });

      expect(await isEnabled()).toBe(false);
      expect(directory.get(firmware)?.isEnabled).toBe(false);

      // The owner turns it on; the next time the device is heard, it stays on.
      await database.db
        .update(schema.registry.entities)
        .set({ isEnabled: true })
        .where(eq(schema.registry.entities.entityId, firmware));
      await register({ entities });

      expect(await isEnabled()).toBe(true);
    } finally {
      await register({ replacesEntities: true });
    }
  });
});

describe('finding an entity again by its key', () => {
  const vendor = `regk${suffix}`;
  const slug = `regk-${suffix}`;
  const other = `regl-${suffix}`;
  const power = parseEntityId(`sensor.regk_${suffix}_power`);
  const energy = parseEntityId(`sensor.regk_${suffix}_energy`);
  const watts = parseEntityId(`sensor.regk_${suffix}_watts`);

  /**
   * Registers one of this block's devices with some entities, each a reading.
   *
   * @param entities - Each entity's id, key and the keys it had before.
   * @param integrationId - Which device; the first unless said.
   * @returns What `core` wrote.
   */
  const registerReadings = (
    entities: { entityId: string; key: string; renamedFrom?: string[] }[],
    integrationId = slug,
  ) =>
    register({
      integrationId,
      externalId: integrationId,
      entities: entities.map((entity) => ({
        ...entity,
        name: entity.key,
        capabilities: { sensor_numeric: {} },
      })),
    });

  /**
   * Reads an entity's row.
   *
   * @param entityId - Which.
   * @returns Its row id and key, or undefined when there is no such entity.
   */
  const entityRow = async (entityId: string) =>
    (
      await database.db
        .select({ id: schema.registry.entities.id, key: schema.registry.entities.key })
        .from(schema.registry.entities)
        .where(eq(schema.registry.entities.entityId, entityId))
    )[0];

  beforeAll(async () => {
    await database.db
      .insert(schema.registry.devices)
      .values([slug, other].map((id) => integrationDevice({ slug: id, kind: `${vendor}/meter` })));
  });

  afterAll(async () => {
    await eraseIntegrationDevices(database.db, [slug, other]);
  });

  it('answers with one id per entity sent, in the order sent', async () => {
    const first = await registerReadings([
      { entityId: energy, key: 'energy' },
      { entityId: power, key: 'power' },
    ]);
    const again = await registerReadings([
      { entityId: power, key: 'power' },
      { entityId: energy, key: 'energy' },
    ]);

    expect([first.entityIds, again.entityIds]).toEqual([
      [energy, power],
      [power, energy],
    ]);
  });

  it('keeps the id an entity was created with when its key is heard under another id', async () => {
    // `hub` composes an id from the device's name; renamed since, it composes another. The key is
    // what says it is the same entity, and the id it has is what automations name.
    const before = await entityRow(power);
    const reply = await registerReadings([
      { entityId: watts, key: 'power' },
      { entityId: energy, key: 'energy' },
    ]);

    expect(reply.entityIds).toEqual([power, energy]);
    expect(await entityRow(power)).toEqual(before);
    expect(await entityRow(watts)).toBeUndefined();
  });

  it('moves a renamed key onto the entity it was, keeping its id', async () => {
    const before = await entityRow(power);
    const reply = await registerReadings([
      { entityId: watts, key: 'watts', renamedFrom: ['power'] },
      { entityId: energy, key: 'energy' },
    ]);

    expect(reply.entityIds).toEqual([power, energy]);
    expect(await entityRow(power)).toEqual({ id: before?.id, key: 'watts' });
    expect(await entityRow(watts)).toBeUndefined();
  });

  it('refuses a new entity whose id another device has, rather than taking it over', async () => {
    // Two slugs that reduce to the same text compose the same id: the entity stays where it is.
    const before = await entityRow(energy);

    await expect(
      registerReadings([{ entityId: energy, key: 'energy' }], other),
    ).rejects.toMatchObject({ details: { integrationId: other, entityIds: [energy] } });
    expect(await entityRow(energy)).toEqual(before);
  });
});

/**
 * Asks `core` to release the device.
 *
 * @param integrationId - Which instance; the one this file made unless said otherwise.
 * @returns What `core` released.
 */
async function unregister(
  integrationId: string = instanceId,
): Promise<{ deviceId: string | null; entityIds: string[] }> {
  return caller.request(
    busSubjects.service(CORE_SERVICE, CORE_UNREGISTER_METHOD),
    { integrationId },
    unregisterDeviceReplySchema,
  );
}

describe('releasing a device the owner is removing', () => {
  it('refuses while an alias reads one of its entities', async () => {
    // An alias that quietly lost what it reads would work out to nonsense. The owner is told
    // which entities, and edits the alias first.
    const [derivedRow] = await database.db
      .insert(schema.registry.entities)
      .values({ entityId: `alias.reg_${suffix}`, source: 'derived', name: 'Relay mirror' })
      .returning({ id: schema.registry.entities.id });
    const [aliasRow] = await database.db
      .insert(schema.registry.aliases)
      .values({
        entityId: derivedRow?.id ?? '',
        behavesAs: 'switch',
        parts: { on: { from: 'entity', entity: relay } },
      })
      .returning({ id: schema.registry.aliases.id });

    await database.db
      .insert(schema.registry.aliasReads)
      .values({ aliasId: aliasRow?.id ?? '', entityId: relay });

    try {
      await expect(unregister()).rejects.toThrow(/aliases/iu);

      const kept = await database.db
        .select({ id: schema.registry.devices.id })
        .from(schema.registry.devices)
        .where(eq(schema.registry.devices.slug, instanceId));

      expect(kept).toHaveLength(1);
    } finally {
      await database.db
        .delete(schema.registry.entities)
        .where(eq(schema.registry.entities.id, derivedRow?.id ?? ''));
    }
  });

  it('releases the rows, the directory, the registry and the buffered states, and tells everyone', async () => {
    const [relayRow] = await database.db
      .select({ id: schema.registry.entities.id })
      .from(schema.registry.entities)
      .where(eq(schema.registry.entities.entityId, relay));
    const rowId = relayRow?.id ?? '';

    await database.db
      .insert(schema.registry.entityStates)
      .values({
        entityId: rowId,
        state: {},
        attributes: {},
        isAvailable: true,
        lastChanged: new Date(),
        lastUpdated: new Date(),
        source: instanceId,
      })
      .onConflictDoNothing();
    registry.seed({
      entityId: relay,
      state: {},
      attributes: {},
      isAvailable: true,
      lastChanged: new Date(),
      lastUpdated: new Date(),
      source: instanceId,
    });
    stateCache.add({
      entityId: rowId,
      state: {},
      attributes: {},
      isAvailable: true,
      lastChanged: new Date(),
      lastUpdated: new Date(),
      source: instanceId,
      contextId: null,
      contextType: null,
    });

    const seen: DeviceEventPayload[] = [];
    const watching = caller.subscribe(
      busSubjects.deviceEvent('removed'),
      deviceEventSchema,
      (payload): void => {
        seen.push(payload);
      },
    );

    const reply = await unregister();

    for (let attempt = 0; attempt < 50 && seen.length === 0; attempt += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    watching.unsubscribe();

    expect(reply.entityIds).toEqual([relay]);
    expect(reply.deviceId).toMatch(/^[0-9a-f-]{36}$/);

    const [devices, entities] = await Promise.all([
      database.db
        .select({ id: schema.registry.devices.id })
        .from(schema.registry.devices)
        .where(eq(schema.registry.devices.slug, instanceId)),
      database.db
        .select({ id: schema.registry.entities.id })
        .from(schema.registry.entities)
        .where(eq(schema.registry.entities.entityId, relay)),
    ]);

    expect([devices, entities]).toEqual([[], []]);
    expect(directory.get(relay)).toBeUndefined();
    expect(registry.get(relay)).toBeUndefined();
    expect(stateCache.pending).toBe(0);
    expect(seen[0]).toMatchObject({
      deviceId: instanceId,
      source: instanceId,
      name: 'Lab relay',
      entityIds: [relay],
    });
  });

  it('says when there is nothing to release', async () => {
    await expect(unregister()).rejects.toThrow(/no integration/iu);
  });
});

describe('a device that is part of another', () => {
  const vendor = `dpv${suffix}`;
  const ids = {
    parent: `dpp-${suffix}`,
    child: `dpc-${suffix}`,
    copy: `dpd-${suffix}`,
    raceA: `dpa-${suffix}`,
    raceB: `dpb-${suffix}`,
  };
  const entityOf = (id: string) => parseEntityId(`switch.${id.replaceAll('-', '_')}`);
  let roomId = '';
  // Whether this suite made the area, and so removes it: a house set up already is used as it is.
  let isOwnArea = false;

  /**
   * Registers one of this block's instances.
   *
   * @param id - The instance.
   * @param fields - What to add or change in the request.
   * @returns What `core` wrote.
   */
  const registerAs = (id: string, fields: Record<string, unknown> = {}) =>
    register({
      integrationId: id,
      entities: [
        { entityId: entityOf(id), key: 'part', name: 'Part', capabilities: { on_off: {} } },
      ],
      ...fields,
    });

  /**
   * Reads one of this block's device rows.
   *
   * @param id - The instance.
   * @returns The fields these tests look at.
   */
  const rowOf = async (id: string) => {
    const [row] = await database.db
      .select({
        externalId: schema.registry.devices.externalId,
        parentExternalId: schema.registry.devices.parentExternalId,
        areaId: schema.registry.devices.areaId,
      })
      .from(schema.registry.devices)
      .where(eq(schema.registry.devices.slug, id));

    return row;
  };

  beforeAll(async () => {
    // A house has one house area: the one already set up, else one made here.
    const [house] = await database.db
      .select({ id: schema.registry.areas.id })
      .from(schema.registry.areas)
      .where(eq(schema.registry.areas.kind, 'house'));
    const [room] =
      house === undefined
        ? await database.db
            .insert(schema.registry.areas)
            .values({ key: `dp_${suffix}`, name: 'Garage', kind: 'house' })
            .returning({ id: schema.registry.areas.id })
        : [house];

    isOwnArea = house === undefined;
    roomId = room?.id ?? '';

    await database.db.insert(schema.registry.devices).values(
      Object.values(ids).map((id) =>
        integrationDevice({
          slug: id,
          kind: `${vendor}/${id === ids.child ? 'eps' : 'inverter'}`,
          transport: 'modbus',
          name: id === ids.parent ? 'Inverter garage' : id,
          externalId: id === ids.parent ? 'H450' : null,
          areaId: id === ids.parent ? roomId : null,
        }),
      ),
    );
  });

  afterAll(async () => {
    await eraseIntegrationDevices(database.db, Object.values(ids));
    if (isOwnArea) {
      await database.db.delete(schema.registry.areas).where(eq(schema.registry.areas.id, roomId));
    }
  });

  it("names its parent and takes the parent's room when it has none", async () => {
    await registerAs(ids.child, { externalId: 'H450:eps', parentExternalId: 'H450' });

    expect(await rowOf(ids.child)).toEqual({
      externalId: 'H450:eps',
      parentExternalId: 'H450',
      areaId: roomId,
    });
  });

  it('takes the room only the first time, and forgets a parent no longer named', async () => {
    await database.db
      .update(schema.registry.devices)
      .set({ areaId: null })
      .where(eq(schema.registry.devices.slug, ids.child));

    await registerAs(ids.child, { externalId: 'H450:eps', parentExternalId: 'H450' });
    expect((await rowOf(ids.child))?.areaId).toBeNull();

    await registerAs(ids.child, { externalId: 'H450:eps' });
    expect((await rowOf(ids.child))?.parentExternalId).toBeNull();
  });

  it('refuses hardware already in the house, naming the device it is', async () => {
    await expect(registerAs(ids.copy, { externalId: 'H450' })).rejects.toMatchObject({
      details: {
        reason: 'duplicate',
        duplicateOf: { id: ids.parent, name: 'Inverter garage' },
      },
    });
    expect((await rowOf(ids.copy))?.externalId).toBeNull();
  });

  it('lets the same device be heard again', async () => {
    await expect(registerAs(ids.parent, { externalId: 'H450' })).resolves.toMatchObject({
      entityIds: [entityOf(ids.parent)],
    });
  });

  it('lets only one of two devices identified at once as the same hardware in', async () => {
    const results = await Promise.allSettled([
      registerAs(ids.raceA, { externalId: 'H999' }),
      registerAs(ids.raceB, { externalId: 'H999' }),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('says why a device went when nobody removed it', async () => {
    const events: DeviceEventPayload[] = [];
    const listening = caller.subscribe(
      busSubjects.deviceEvent('removed'),
      deviceEventSchema,
      (event) => {
        events.push(event);
      },
    );

    await caller.request(
      busSubjects.service(CORE_SERVICE, CORE_UNREGISTER_METHOD),
      {
        integrationId: ids.copy,
        reason: 'duplicate',
        duplicateOf: { id: ids.parent, name: 'Inverter garage' },
      },
      unregisterDeviceReplySchema,
    );

    for (let attempt = 0; attempt < 50 && events.length === 0; attempt += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    listening.unsubscribe();

    expect(events.find((event) => event.deviceId === ids.copy)).toMatchObject({
      reason: 'duplicate',
      duplicateOf: { id: ids.parent, name: 'Inverter garage' },
    });
  });
});
