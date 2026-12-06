/**
 * The device an instance identified, read back so it can bind it again.
 *
 * A binding lives in memory - the book - and the book is rebuilt on every start. What a binding
 * needs to be rebuilt is the claim - how the transport addresses the device and what it was
 * recognised from - and that is what identification writes into `registry.devices.config`,
 * under one key, for exactly this read. An instance whose row has no claim yet listens for its
 * device instead.
 *
 * The entity identifiers are read from the device's entities, by key and index: an entity id is
 * composed once, when the entity is created, and a renamed key keeps it, so composing them again
 * would bind a renamed entity to an id it does not have.
 */
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { entityIdSchema, jsonValueSchema, type JsonObject } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import { EntityIds, type Claim, type Integration } from '@nebulahome/package-runtime';

import { bindingOf, type DeviceBinding } from '../domain/devices.js';

/** A claim as it is written, which is a claim whose descriptor is JSON. */
const persistedClaimSchema = z
  .object({
    deviceKey: z.string().min(1),
    externalId: z.string().min(1),
    descriptor: jsonValueSchema,

    // Who a declarative driver's device said it is: what describing it again reads.
    identity: z.record(z.string(), z.string()).optional(),
  })
  .transform(({ identity, ...claim }) => (identity === undefined ? claim : { ...claim, identity }));

/** The device's `config`, as far as the hub reads it: the claim, under one key. */
const configSchema = z.object({ claim: persistedClaimSchema });

/**
 * What a claim becomes in the device's `config`.
 *
 * @param claim - The claim identification holds.
 * @returns The config to complete the device with.
 * @throws {z.ZodError} When the descriptor is not JSON. It always is for the integrations the
 * hub ships - a scan payload is JSON by construction - and a bundle whose descriptor is not
 * could not be restored, which is worth failing its identification over.
 */
export function configOf(claim: Claim): JsonObject {
  return { claim: persistedClaimSchema.parse(claim) };
}

/** What reading an instance's device row produced. */
export type RestoredBinding =
  /** Identified before, and the claim still describes it: bind and run. */
  | { readonly status: 'bound'; readonly binding: DeviceBinding; readonly externalId: string }

  /** The row is there, but nothing has been heard from the device yet: listen for it. */
  | { readonly status: 'unidentified' }

  /** Identified before, but nothing usable was kept: listen for it, and expect this one. */
  | { readonly status: 'unrestorable'; readonly externalId: string; readonly reason: string }

  /**
   * Adopted from discovery: the row names the device it reported and holds no claim yet. Listen
   * for it, and expect that one - the ordinary first start of an adopted device.
   */
  | { readonly status: 'adopted'; readonly externalId: string }

  /** No device row at all: the instance was not created through the API. */
  | { readonly status: 'missing' };

/**
 * Reads the device an instance owns and, when it can, turns the row back into a binding.
 *
 * @param db - The database.
 * @param instanceId - Which instance, which is the device's id.
 * @param integration - The integration that owns the instance, which describes the claim.
 * @param options - The instance's options, handed to `describe` as identification handed them.
 * @returns The binding, or why there is none yet.
 */
export async function loadBinding(
  db: Database,
  instanceId: string,
  integration: Integration,
  options: JsonObject,
): Promise<RestoredBinding> {
  const [row] = await db
    .select({
      id: schema.registry.devices.id,
      externalId: schema.registry.devices.externalId,
      config: schema.registry.devices.config,
    })
    .from(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, instanceId))
    .limit(1);

  if (row === undefined) {
    return { status: 'missing' };
  }

  if (row.externalId === null) {
    return { status: 'unidentified' };
  }

  const config = configSchema.safeParse(row.config);

  if (!config.success) {
    const isEmpty =
      typeof row.config === 'object' && row.config !== null && Object.keys(row.config).length === 0;

    return isEmpty
      ? { status: 'adopted', externalId: row.externalId }
      : { status: 'unrestorable', externalId: row.externalId, reason: 'No claim was kept' };
  }

  const { claim } = config.data;
  const { entities } = schema.registry;
  const rows = await db
    .select({ entityId: entities.entityId, key: entities.key, index: entities.index })
    .from(entities)
    .where(eq(entities.deviceId, row.id));

  const stored = new EntityIds(
    rows.flatMap(({ entityId, key, index }) =>
      key === null
        ? []
        : [
            [
              { key, ...(index === null ? {} : { index }) },
              entityIdSchema.parse(entityId),
            ] as const,
          ],
    ),
  );

  // Only the entities the driver still describes are bound: one it no longer does is `core`'s to
  // remove when the device is identified again.
  const places = integration.describe(claim, options).entities;

  return {
    status: 'bound',
    binding: bindingOf(
      claim,
      places,
      places.map(({ key, index }) => stored.get(key, index)),
    ),
    externalId: row.externalId,
  };
}

/**
 * Reads what an instance's device is called, for an event naming it.
 *
 * @param db - The database.
 * @param instanceId - Which instance, which is the device's id.
 * @returns Its name, or undefined when it has no row.
 */
export async function loadDeviceName(
  db: Database,
  instanceId: string,
): Promise<string | undefined> {
  const [row] = await db
    .select({ name: schema.registry.devices.name })
    .from(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, instanceId))
    .limit(1);

  return row?.name;
}

/**
 * Reads the external id an instance's device was added or identified with.
 *
 * @param db - A connected database handle.
 * @param instanceId - The instance.
 * @returns The id, or null when the device has none yet or there is no row.
 */
export async function loadExternalId(db: Database, instanceId: string): Promise<string | null> {
  const [row] = await db
    .select({ externalId: schema.registry.devices.externalId })
    .from(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, instanceId))
    .limit(1);

  return row?.externalId ?? null;
}

/** A device as changing its connection reads it (ROOT PLAN_INTEGRATIONS_V2.md D13). */
export type EditedDevice = {
  /** Its public id: the slug. */
  readonly deviceId: string;

  /** Its driver, `vendor/driver`. */
  readonly kind: string;

  /** The connection it was added through; null for one added before connections were kept. */
  readonly connectionId: string | null;
  readonly externalId: string | null;
  readonly name: string;
};

/**
 * Reads the device whose connection the owner is changing.
 *
 * @param db - A connected database handle.
 * @param deviceId - Its slug.
 * @returns It, or undefined when no integration device has that id.
 */
export async function loadEditedDevice(
  db: Database,
  deviceId: string,
): Promise<EditedDevice | undefined> {
  const [row] = await db
    .select({
      kind: schema.registry.devices.kind,
      connectionId: schema.registry.devices.connectionId,
      externalId: schema.registry.devices.externalId,
      name: schema.registry.devices.name,
    })
    .from(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, deviceId))
    .limit(1);

  return row?.kind == null ? undefined : { deviceId, ...row, kind: row.kind };
}
