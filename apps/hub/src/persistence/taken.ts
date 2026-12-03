/**
 * Reading what is already added, for discovery not to propose it again.
 *
 * Every integration device, enabled or not, running or failed, with its external id when it has
 * been identified: an owner who added a device that is switched off today must not be offered it
 * again tomorrow. Read-only, within the grant `hub` has on the table.
 */
import { isNotNull } from 'drizzle-orm';

import type { JsonObject } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

import { takenFrom, type TakenDevices } from '../domain/taken.js';

/**
 * Reads the ids and addresses of every instance.
 *
 * @param db - A connected database handle.
 * @returns What is already added, keyed by vendor.
 */
export async function loadTakenDevices(db: Database): Promise<TakenDevices> {
  const rows = await db
    .select({
      id: schema.registry.devices.slug,
      kind: schema.registry.devices.kind,
      transport: schema.registry.devices.transport,
      transportConfig: schema.registry.devices.transportConfig,
      externalId: schema.registry.devices.externalId,
      name: schema.registry.devices.name,
      connectionId: schema.registry.devices.connectionId,
      mac: schema.registry.devices.mac,
      serialNumber: schema.registry.devices.serialNumber,
    })
    .from(schema.registry.devices)
    .where(isNotNull(schema.registry.devices.slug));

  // `devices_integration_columns` sets the kind and transport on every row with a slug, so the
  // empty answer only narrows the types.
  return takenFrom(
    rows.flatMap(({ id, kind, transport, transportConfig, ...rest }) =>
      id === null || kind === null || transport === null
        ? []
        : [{ id, kind, transport, transportConfig: transportConfig as JsonObject, ...rest }],
    ),
  );
}
