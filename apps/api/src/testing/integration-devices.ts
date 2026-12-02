/**
 * Integration devices written by hand, for the tests that need one in the database without a hub
 * to add it: one `registry.devices` row with a slug (ROOT PLAN_INTEGRATIONS_V2.md §5.10).
 */
import { inArray } from 'drizzle-orm';

import { schema, type Database } from '@nebulahome/db';

/** The row to insert: a slug and a driver at least; the rest has the defaults `api` writes. */
type DeviceInsert = typeof schema.registry.devices.$inferInsert;

/**
 * An integration device's row, with what the database requires of one filled in.
 *
 * @param fields - The device: its slug, its driver and whatever else the test cares about.
 * @returns The values to insert.
 */
export function integrationDevice(
  fields: Omit<DeviceInsert, 'slug' | 'kind' | 'name'> & {
    readonly slug: string;
    readonly kind: string;
    readonly name?: string;
  },
): DeviceInsert {
  const transport = fields.transport ?? 'http';

  return {
    kindVersion: '1.0.0',
    ...fields,
    name: fields.name ?? fields.slug,
    transport,
    // As `api` writes it until connections land (F2/F4): the transport's name.
    connectionId: fields.connectionId ?? transport.slice(transport.indexOf('/') + 1),
  };
}

/**
 * The key an entity written by hand is given: its object id, which is unique on its device.
 *
 * @param entityId - `<domain>.<object_id>`.
 * @returns The object id.
 */
export function keyOf(entityId: string): string {
  return entityId.slice(entityId.indexOf('.') + 1);
}

/**
 * Removes integration devices the way `core` does: their entities, then the rows, which a trigger
 * refuses to delete while they have entities.
 *
 * @param db - The database.
 * @param slugs - Which devices.
 */
export async function eraseIntegrationDevices(
  db: Database,
  slugs: readonly string[],
): Promise<void> {
  const { devices, entities } = schema.registry;
  const rows = await db
    .select({ id: devices.id })
    .from(devices)
    .where(inArray(devices.slug, [...slugs]));
  const ids = rows.map((row) => row.id);

  if (ids.length === 0) {
    return;
  }

  await db.delete(entities).where(inArray(entities.deviceId, ids));
  await db.delete(devices).where(inArray(devices.id, ids));
}
