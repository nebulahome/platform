/**
 * Completing a device an instance has identified.
 *
 * The API creates a device - the instance that reaches it and the registry row that names it;
 * `hub` hears from the hardware; `core` writes what it heard down. That split exists because
 * `core` is the single writer of the registry **and** holds the directory it routes commands
 * against, loaded once at startup. A row written behind its back would be invisible until the
 * next restart, so a command for a device identified a minute ago would come back as "not
 * registered" - which looks like a broken device rather than a stale cache.
 *
 * Writing the rows and updating the directory therefore happen in the same call, in that order:
 * the database first, because a directory entry for a row that failed to write would route
 * commands at nothing.
 *
 * **Completion is idempotent, and it completes.** The name and the icon are the owner's, set
 * when the device was added, and are not touched; the serial, the claim and the entities are
 * written, and what the hardware reports about itself fills in only what the owner left blank.
 * Hearing the same device again - after a restart that could not bind it from its row - updates
 * what is there rather than adding a second copy of the same relay.
 *
 * An entity's name and icon follow the same rule one step later: the bundle's words are written
 * when the entity first appears, and from then on they belong to whoever renamed it or picked
 * its icon in the interface. Hearing the device again fills in an icon the row still lacks and
 * changes nothing else the owner could have set.
 *
 * **Releasing is the same call in reverse.** When the owner removes a device, the API asks here
 * rather than deleting the rows itself, for the reason completion is here: the entities go in
 * the same step as the directory that routes to them, the registry that snapshots them and
 * the buffered states that would otherwise be written against rows that no longer exist. One
 * transaction takes the entities and the device row together - a trigger refuses to delete an
 * integration device that still has entities, so they cannot go separately anyway.
 *
 * **An entity is found by its key and index**, or by a key it had before (`renamedFrom`), never
 * by the id `hub` composed: an entity id is composed once, when the entity is created, and kept
 * for as long as the entity lives (ROOT PLAN_INTEGRATIONS_V2.md §5.5).
 */
import { and, eq, inArray, sql } from 'drizzle-orm';

import type { BusClient, BusSubscription } from '@nebulahome/bus';
import {
  busSubjects,
  ConflictError,
  CORE_DEVICE_INFO_METHOD,
  CORE_REGISTER_METHOD,
  CORE_SERVICE,
  CORE_UNREGISTER_METHOD,
  deviceInfoRequestSchema,
  NotFoundError,
  parseEntityId,
  registerDeviceRequestSchema,
  unregisterDeviceRequestSchema,
  type CapabilityName,
  type DeviceInfoReply,
  type DuplicateDeviceDetails,
  type DeviceInfoRequest,
  type EntityId,
  type JsonObject,
  type RegisterDeviceReply,
  type RegisterDeviceRequest,
  type UnregisterDeviceReply,
  type UnregisterDeviceRequest,
} from '@nebulahome/contracts';
import { deviceWithIdentity, lockDeviceIdentity, schema, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { isLinked, linkFieldsOf, type EntityDirectory } from '../domain/entity-directory.js';
import type { EntityRegistry } from '../domain/entity-registry.js';
import { readByAliases } from '../persistence/alias-readers.js';
import type { BatchWriter } from '../persistence/batch-writer.js';
import type { EntityStateRow } from '../persistence/history-writer.js';

/** What the registration service needs. */
export type RegistrationOptions = {
  /** The bus client to serve on and announce through. */
  readonly client: BusClient;

  readonly db: Database;

  /** The live directory, updated in the same call that writes the rows. */
  readonly directory: EntityDirectory;

  /** The live states, which forget a released entity in the same call that deletes its rows. */
  readonly registry: EntityRegistry;

  /** The state rows waiting to be written; those of a released entity are dropped with it. */
  readonly stateCache: BatchWriter<EntityStateRow>;

  readonly logger: PlatformLogger;

  /**
   * Brings the links in line after a released device took linked entities with it: what read
   * through one of them is its own again, and what one read through has a source fewer.
   * Optional: without it a release leaves the links as they were until the next restart.
   */
  readonly onLinksChanged?: () => Promise<void>;
};

/** One entity as it was written. */
type WrittenEntity = {
  readonly rowId: string;
  readonly entityId: EntityId;
  readonly isEnabled: boolean;
  readonly capabilities: Map<CapabilityName, JsonObject>;
};

/**
 * Reads the capabilities an entity declared into the shape the directory holds.
 *
 * @param declared - What the request carried.
 * @returns The same thing, keyed by capability name.
 */
function toCapabilityMap(declared: Record<string, JsonObject>): Map<CapabilityName, JsonObject> {
  return new Map(
    Object.entries(declared).map(([capability, params]) => [capability as CapabilityName, params]),
  );
}

/** An entity a device described again added or removed, by its address and its name then. */
type NamedEntity = { readonly rowId: string; readonly entityId: EntityId; readonly name: string };

/** A transaction, as `db.transaction` hands it over. */
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Refuses a device that is hardware already in the house: another device of the same vendor has
 * its `externalId`. The vendor and the id are locked for the rest of the transaction first, so
 * two of them identified at once cannot both pass; the API takes the same lock when it adds a
 * device found with its id already known.
 *
 * @param tx - The transaction the device is written in.
 * @param request - What `hub` heard.
 * @returns The instance's vendor, or nothing when no instance has that id.
 * @throws {ConflictError} With {@link DuplicateDeviceDetails}, naming the device it already is.
 */
async function assertNotInHouse(
  tx: Transaction,
  request: RegisterDeviceRequest,
): Promise<string | undefined> {
  const { devices } = schema.registry;
  const [instance] = await tx
    .select({ kind: devices.kind })
    .from(devices)
    .where(eq(devices.slug, request.integrationId));
  const vendor = instance?.kind?.split('/')[0];

  if (vendor === undefined) {
    return undefined;
  }

  await lockDeviceIdentity(tx, vendor, request.externalId);

  const taken = await deviceWithIdentity(tx, vendor, request.externalId, request.integrationId);

  if (taken !== undefined) {
    const details: DuplicateDeviceDetails = {
      reason: 'duplicate',
      duplicateOf: { id: taken.id, name: taken.name },
    };

    throw new ConflictError('That hardware is already in the house as another device', {
      details,
    });
  }

  return vendor;
}

/**
 * The room of the device this one is part of, as SQL: the room of the device the house shows
 * for it, when the parent is one way into a linked device.
 *
 * @param vendor - The vendor both belong to.
 * @param parentExternalId - The parent's `externalId`.
 * @param slug - The child itself, which is never its own parent.
 * @returns A scalar subquery, null when the parent is not in the house or in no room.
 */
function parentRoomOf(vendor: string, parentExternalId: string, slug: string) {
  return sql`(
    SELECT coalesce(holder.area_id, parent.area_id)
      FROM registry.devices parent
      LEFT JOIN registry.devices holder ON holder.id = parent.linked_to
     WHERE parent.external_id = ${parentExternalId}
       AND split_part(parent.kind, '/', 1) = ${vendor}
       AND parent.slug <> ${slug}
     LIMIT 1
  )`;
}

/**
 * Where an entity sits on its device.
 *
 * @param key - Its key.
 * @param index - Its index, when the key repeats.
 * @returns One string per place.
 */
function slotOf(key: string | null | undefined, index: number | null | undefined): string {
  return `${key ?? ''}#${String(index ?? 0)}`;
}

/**
 * Completes one device and writes its entities - and, for a device described again
 * (`replacesEntities`), removes the ones it no longer has, which take their history with them.
 *
 * Four statements regardless of how many entities the device has, rather than three per entity.
 * That is not only faster: a transaction holds one connection, so per-entity statements have to
 * run one after another anyway, and a device with twenty entities would hold the transaction open
 * for sixty round trips.
 *
 * @param db - A connected database handle.
 * @param request - What `hub` heard.
 * @returns The device row, its name, its entities, those written for the first time, and -
 * described again - those added and removed.
 * @throws {NotFoundError} When no device row belongs to the instance. The API writes that row;
 * `hub` cannot, and must not, make it appear.
 * @throws {ConflictError} When a derived entity reads one the device no longer has.
 */
async function write(
  db: Database,
  request: RegisterDeviceRequest,
): Promise<{
  deviceId: string;
  name: string;
  entities: WrittenEntity[];
  added: NamedEntity[];
  removed: NamedEntity[];
  created: EntityId[];
}> {
  return db.transaction(async (tx) => {
    const { devices, entities } = schema.registry;
    const vendor = await assertNotInHouse(tx, request);
    const [found] = await tx
      .select({ id: devices.id })
      .from(devices)
      .where(eq(devices.slug, request.integrationId));

    if (found === undefined) {
      throw new NotFoundError('No device row belongs to that instance', {
        details: { integrationId: request.integrationId },
      });
    }

    const before = await tx
      .select({
        rowId: entities.id,
        entityId: entities.entityId,
        name: entities.name,
        key: entities.key,
        index: entities.index,
      })
      .from(entities)
      // Its own entities: an alias placed on the device is not one of them.
      .where(and(eq(entities.deviceId, found.id), eq(entities.source, 'adapter')));
    const bySlot = new Map(before.map((entity) => [slotOf(entity.key, entity.index), entity]));

    // The id each declared entity has: the one it was created with, found by its key or a key it
    // had before, or the one `hub` composed for a new entity.
    const declared = request.entities.map((entity) => {
      const kept = [entity.key, ...(entity.renamedFrom ?? [])]
        .map((key) => bySlot.get(slotOf(key, entity.index)))
        .find((row) => row !== undefined);

      return kept === undefined ? entity : { ...entity, entityId: parseEntityId(kept.entityId) };
    });
    const had = new Set(before.map((entity) => entity.entityId));
    const fresh = declared.filter((entity) => !had.has(entity.entityId));

    if (fresh.length > 0) {
      // A new entity whose id another device's entity has: two slugs that reduce to the same
      // text. Refused by name, rather than the upsert moving that entity onto this device.
      const taken = await tx
        .select({ entityId: entities.entityId })
        .from(entities)
        .where(
          inArray(
            entities.entityId,
            fresh.map((entity) => entity.entityId),
          ),
        );

      if (taken.length > 0) {
        throw new ConflictError('Another device has an entity with that id', {
          details: {
            integrationId: request.integrationId,
            entityIds: taken.map((row) => row.entityId),
          },
        });
      }
    }

    const parentExternalId = request.parentExternalId ?? null;
    // Only on the first registration: a part heard again after a restart, or put in no room by
    // the owner since, keeps the room it has.
    const takesParentRoom =
      before.length === 0 && vendor !== undefined && parentExternalId !== null;

    // What the hardware reports fills in only what the owner left blank. A printer that says
    // nothing about its model must not null the `X1C` the owner picked; a relay that reports
    // one refines it.
    const [device] = await tx
      .update(devices)
      .set({
        externalId: request.externalId,
        manufacturer: sql`coalesce(${request.manufacturer ?? null}, ${devices.manufacturer})`,
        reportedModel: sql`coalesce(${request.model ?? null}, ${devices.reportedModel})`,
        swVersion: sql`coalesce(${request.swVersion ?? null}, ${devices.swVersion})`,
        hwVersion: sql`coalesce(${request.hwVersion ?? null}, ${devices.hwVersion})`,
        mac: sql`coalesce(${request.mac ?? null}, ${devices.mac})`,
        serialNumber: sql`coalesce(${request.serialNumber ?? null}, ${devices.serialNumber})`,
        // The integration's word each time: a part it no longer names a parent for is on its own.
        parentExternalId,
        ...(takesParentRoom
          ? {
              areaId: sql`coalesce(${devices.areaId}, ${parentRoomOf(vendor, parentExternalId, request.integrationId)})`,
            }
          : {}),
        config: request.config,
        updatedAt: new Date(),
      })
      .where(eq(devices.id, found.id))
      .returning({ id: devices.id, name: devices.name });

    if (device === undefined) {
      throw new NotFoundError('No device row belongs to that instance', {
        details: { integrationId: request.integrationId },
      });
    }

    const deviceId = device.id;

    const written = await tx
      .insert(schema.registry.entities)
      .values(
        declared.map((entity) => ({
          entityId: entity.entityId,
          deviceId,
          key: entity.key ?? null,
          index: entity.index ?? null,
          source: 'adapter',
          name: entity.name,
          icon: entity.icon ?? null,
          unitOfMeasurement: entity.unitOfMeasurement ?? null,
          deviceClass: entity.deviceClass ?? null,
          stateClass: entity.stateClass ?? null,
          displayPrecision: entity.displayPrecision ?? null,
          config: {
            ...(entity.link === undefined ? {} : { link: entity.link }),
            ...(entity.display === undefined ? {} : { display: entity.display }),
          },
          // A new row only: the update below never touches it, so the owner's choice stays.
          isEnabled: entity.isEnabledByDefault ?? true,
        })),
      )
      .onConflictDoUpdate({
        target: schema.registry.entities.entityId,
        set: {
          // The owner's name stays; an icon is only ever filled in, never replaced.
          icon: sql`coalesce(${schema.registry.entities.icon}, excluded.icon)`,
          // A renamed key moves onto the entity it was; its id stays.
          key: sql`excluded.key`,
          index: sql`excluded."index"`,
          // What links it to its twin and how it is shown are the bundle's, so a newer bundle's
          // word replaces them.
          config: sql`(${schema.registry.entities.config} - 'link' - 'display') || excluded.config`,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: schema.registry.entities.id,
        entityId: schema.registry.entities.entityId,
        isEnabled: schema.registry.entities.isEnabled,
      });

    // In the order they were declared: the reply has one id per entity sent, in that order.
    const writtenBy = new Map(written.map((row) => [row.entityId, row]));
    const rows = declared.flatMap((entity) => writtenBy.get(entity.entityId) ?? []);
    const declaredBy = new Map(
      declared.map((entity) => [String(entity.entityId), entity.capabilities]),
    );

    // Replaced rather than merged: a firmware update that drops a capability must drop it here
    // too, or `core` keeps accepting commands the device can no longer perform.
    await tx.delete(schema.registry.entityCapabilities).where(
      inArray(
        schema.registry.entityCapabilities.entityId,
        rows.map((row) => row.id),
      ),
    );

    await tx.insert(schema.registry.entityCapabilities).values(
      rows.flatMap((row) =>
        Object.entries(declaredBy.get(row.entityId) ?? {}).map(([capability, params]) => ({
          entityId: row.id,
          capability,
          params,
        })),
      ),
    );

    const removed =
      request.replacesEntities === true
        ? before.filter((entity) => !declaredBy.has(entity.entityId))
        : [];

    if (removed.length > 0) {
      const reading = await readByAliases(
        tx,
        removed.map((entity) => entity.entityId),
      );

      if (reading.size > 0) {
        throw new ConflictError('Aliases read an entity the device no longer has', {
          details: {
            integrationId: request.integrationId,
            entityIds: removed
              .filter((entity) => reading.has(entity.entityId))
              .map((entity) => entity.entityId),
          },
        });
      }

      await tx.delete(entities).where(
        inArray(
          entities.id,
          removed.map((entity) => entity.rowId),
        ),
      );
    }

    return {
      deviceId,
      name: device.name,
      entities: rows.map((row): WrittenEntity => ({
        rowId: row.id,
        entityId: parseEntityId(row.entityId),
        isEnabled: row.isEnabled,
        capabilities: toCapabilityMap(declaredBy.get(row.entityId) ?? {}),
      })),
      added:
        request.replacesEntities === true
          ? fresh.map((entity) => ({
              rowId: writtenBy.get(entity.entityId)?.id ?? '',
              entityId: entity.entityId,
              name: entity.name,
            }))
          : [],
      removed: removed.map((entity) => ({
        rowId: entity.rowId,
        entityId: parseEntityId(entity.entityId),
        name: entity.name,
      })),
      created: fresh.map((entity) => entity.entityId),
    };
  });
}

/** One entity as it was released. */
type ReleasedEntity = {
  readonly rowId: string;
  readonly entityId: EntityId;
};

/**
 * Deletes a device: its entities, its identity row and its instance row, in one transaction.
 *
 * The entities go first because they restrict the instance's deletion; the instance goes last
 * and takes the identity row with it. Everything hanging off an entity - its capabilities, its
 * cached state, its tags, its place in a scene - cascades. A derived entity reading one of them
 * does not: `alias_sources` restricts on purpose, and the request is refused naming the entities
 * so the owner can edit the alias first.
 *
 * @param db - A connected database handle.
 * @param request - Which instance to release.
 * @returns The identity row, if the device had been identified, its name, and its entities.
 * @throws {NotFoundError} When no instance has that id.
 * @throws {ConflictError} When a derived entity reads one of the device's entities.
 */
async function erase(
  db: Database,
  request: UnregisterDeviceRequest,
): Promise<{ deviceId: string | null; name: string; entities: ReleasedEntity[] }> {
  return db.transaction(async (tx) => {
    const { devices, entities } = schema.registry;

    const [device] = await tx
      .select({ id: devices.id, name: devices.name })
      .from(devices)
      .where(eq(devices.slug, request.integrationId));

    if (device === undefined) {
      throw new NotFoundError('No integration has that id', {
        details: { integrationId: request.integrationId },
      });
    }

    const owned = await tx
      .select({ rowId: entities.id, entityId: entities.entityId })
      .from(entities)
      // An alias placed on the device stays: the delete moves it to the shared device.
      .where(and(eq(entities.deviceId, device.id), eq(entities.source, 'adapter')));

    const rowIds = owned.map((entity) => entity.rowId);

    if (rowIds.length > 0) {
      const reading = await readByAliases(
        tx,
        owned.map((entity) => entity.entityId),
      );

      if (reading.size > 0) {
        throw new ConflictError('Aliases still read this device', {
          details: {
            integrationId: request.integrationId,
            entityIds: owned
              .filter((entity) => reading.has(entity.entityId))
              .map((entity) => entity.entityId),
          },
        });
      }

      await tx.delete(entities).where(inArray(entities.id, rowIds));
    }

    await tx.delete(devices).where(eq(devices.id, device.id));

    return {
      deviceId: device.id,
      name: device.name,
      entities: owned.map((entity) => ({
        rowId: entity.rowId,
        entityId: parseEntityId(entity.entityId),
      })),
    };
  });
}

/**
 * Serves the subjects `hub` completes identified devices on and the API releases them on.
 *
 * @param options - The bus client, the database, the live directory and registry, the state
 * cache and the logger.
 * @returns The subscriptions, to unsubscribe on shutdown.
 */
export function startRegistrationService(options: RegistrationOptions): BusSubscription[] {
  return [serveRegister(options), serveUnregister(options), serveDeviceInfo(options)];
}

/**
 * Serves the subject `hub` reports a running device's firmware on.
 *
 * Written only when it differs, and announced only then: a hub that restarts reports every
 * device's firmware once, and a house of forty relays must not become forty events saying
 * nothing changed.
 *
 * @param options - See {@link RegistrationOptions}.
 * @returns The subscription.
 */
function serveDeviceInfo(options: RegistrationOptions): BusSubscription {
  return options.client.serve(
    busSubjects.service(CORE_SERVICE, CORE_DEVICE_INFO_METHOD),
    deviceInfoRequestSchema,

    /**
     * Writes down what changed.
     *
     * @param request - The device and what it reports.
     * @returns Whether the row changed.
     */
    async (request: DeviceInfoRequest): Promise<DeviceInfoReply> => {
      const { devices } = schema.registry;
      const swVersion = request.swVersion ?? null;
      const hwVersion = request.hwVersion ?? null;
      const [changed] = await options.db
        .update(devices)
        .set({
          swVersion: sql`coalesce(${swVersion}, ${devices.swVersion})`,
          hwVersion: sql`coalesce(${hwVersion}, ${devices.hwVersion})`,
          updatedAt: new Date(),
        })
        .where(
          sql`${devices.slug} = ${request.integrationId} AND (
            (${swVersion}::text IS NOT NULL AND ${devices.swVersion} IS DISTINCT FROM ${swVersion}::text)
            OR (${hwVersion}::text IS NOT NULL AND ${devices.hwVersion} IS DISTINCT FROM ${hwVersion}::text)
          )`,
        )
        .returning({ name: devices.name, swVersion: devices.swVersion });

      if (changed === undefined) {
        return { isChanged: false };
      }

      options.client.publish(busSubjects.deviceEvent('updated'), {
        deviceId: request.integrationId,
        source: request.integrationId,
        name: changed.name,
        entityIds: [],
      });
      options.logger.info(
        { integrationId: request.integrationId, swVersion: changed.swVersion },
        'A device reports new firmware',
      );

      return { isChanged: true };
    },
  );
}

/**
 * Serves the subject `hub` completes identified devices on.
 *
 * @param options - See {@link RegistrationOptions}.
 * @returns The subscription.
 */
function serveRegister(options: RegistrationOptions): BusSubscription {
  return options.client.serve(
    busSubjects.service(CORE_SERVICE, CORE_REGISTER_METHOD),
    registerDeviceRequestSchema,

    /**
     * Completes one device and registers everything it exposes.
     *
     * @param request - What was heard.
     * @returns What was written.
     */
    async (request: RegisterDeviceRequest): Promise<RegisterDeviceReply> => {
      const { deviceId, name, entities, added, removed, created } = await write(
        options.db,
        request,
      );
      const wasLinked = removed.some((entity) => {
        const record = options.directory.get(entity.entityId);

        return record !== undefined && isLinked(record);
      });

      for (const entity of removed) {
        options.directory.remove(entity.entityId);
        options.registry.remove(entity.entityId);
        options.registry.unalias(entity.entityId);
      }

      if (removed.length > 0) {
        const rowIds = new Set(removed.map((entity) => entity.rowId));

        options.stateCache.discard((row) => rowIds.has(row.entityId));
      }

      if (wasLinked) {
        // What read through a removed entity is its own again, or has a source fewer.
        await options.onLinksChanged?.();
      }

      for (const entity of entities) {
        options.directory.set({
          entityId: entity.entityId,
          rowId: entity.rowId,
          source: request.integrationId,
          // The row's word, which the upsert never touches: the owner may have disabled it.
          isEnabled: entity.isEnabled,
          capabilities: entity.capabilities,
          // Hearing a linked device again leaves its links as they are.
          ...linkFieldsOf(options.directory.get(entity.entityId)),
        });
      }

      const entityIds = entities.map((entity) => entity.entityId);

      /**
       * An entity as the event names it.
       *
       * @param entity - The entity.
       * @returns Its address and its name.
       */
      const named = (entity: NamedEntity) => ({ entityId: entity.entityId, name: entity.name });

      // Named by its public id - the instance id every page lists it under - and by the name
      // the owner gave it, which is the row's.
      options.client.publish(
        busSubjects.deviceEvent(request.replacesEntities === true ? 'updated' : 'added'),
        {
          deviceId: request.integrationId,
          source: request.integrationId,
          name,
          entityIds,
          ...(request.replacesEntities === true
            ? { described: { added: added.map(named), removed: removed.map(named) } }
            : {}),
        },
      );

      options.logger.info(
        {
          deviceId,
          integrationId: request.integrationId,
          entities: entityIds.length,
          ...(request.replacesEntities === true
            ? { added: added.length, removed: removed.length }
            : {}),
        },
        request.replacesEntities === true ? 'Described a device again' : 'Completed a device',
      );

      return { deviceId, entityIds, createdEntityIds: created };
    },
  );
}

/**
 * Serves the subject the API releases devices on.
 *
 * The rows go first, then what is held in memory, in that order: a directory entry for a row
 * that failed to delete would still route correctly, whereas a deleted row still in the
 * directory would route commands at nothing. The directory goes before the buffered states so
 * that a report still in flight is refused by ingest rather than re-buffered behind the drop.
 *
 * @param options - See {@link RegistrationOptions}.
 * @returns The subscription.
 */
function serveUnregister(options: RegistrationOptions): BusSubscription {
  return options.client.serve(
    busSubjects.service(CORE_SERVICE, CORE_UNREGISTER_METHOD),
    unregisterDeviceRequestSchema,

    /**
     * Releases one device and everything it exposed.
     *
     * @param request - Which instance.
     * @returns What was released.
     */
    async (request: UnregisterDeviceRequest): Promise<UnregisterDeviceReply> => {
      const { deviceId, name, entities } = await erase(options.db, request);
      const rowIds = new Set(entities.map((entity) => entity.rowId));
      const wasLinked = entities.some((entity) => {
        const record = options.directory.get(entity.entityId);

        return record !== undefined && isLinked(record);
      });

      for (const entity of entities) {
        options.directory.remove(entity.entityId);
        options.registry.remove(entity.entityId);
        options.registry.unalias(entity.entityId);
      }

      if (wasLinked) {
        // A way in went: what it was linked to has a source fewer, or none to link to at all.
        await options.onLinksChanged?.();
      }

      const dropped = options.stateCache.discard((row) => rowIds.has(row.entityId));
      const entityIds = entities.map((entity) => entity.entityId);

      options.client.publish(busSubjects.deviceEvent('removed'), {
        deviceId: request.integrationId,
        source: request.integrationId,
        name,
        entityIds,
        ...(request.reason === undefined ? {} : { reason: request.reason }),
        ...(request.duplicateOf === undefined ? {} : { duplicateOf: request.duplicateOf }),
      });

      options.logger.info(
        {
          deviceId,
          integrationId: request.integrationId,
          entities: entityIds.length,
          dropped,
          ...(request.reason === undefined ? {} : { reason: request.reason }),
        },
        'Released a device',
      );

      return { deviceId, entityIds };
    },
  );
}
