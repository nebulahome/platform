/**
 * Devices: one thing under one id, read and written as its two halves.
 *
 * The **connection half** is the integration instance - a driver bound to a transport, pointed
 * at an address - which `hub` runs and reports on. The **identity half** is the registry row:
 * what the owner called the device, its icon, and what the hardware said about itself once
 * `hub` heard from it. Both halves are one `registry.devices` row, under the device's slug
 * (ROOT PLAN_INTEGRATIONS_V2.md §5.10); only a change to the connection half is worth telling
 * the hub about.
 *
 * The shape of a configuration is the bundle's to declare and this service's to enforce. It is
 * fetched from the hub - the catalogue, one bus request - and applied twice: to what a client
 * sends, before anything is written, and to what is stored, before anything is served. In
 * between, the bundle's constants are added and the values it declared secret are sealed, so
 * that the row is complete and readable except for the one field nobody should read.
 *
 * The hub is told after every write to the connection half. It re-reads the row and matches it,
 * and its answer - where the instance ended up - is what the interface shows. A hub that does
 * not answer does not fail the write: the row is saved and the instance will start with the
 * hub, and the view says so by carrying the state the row has.
 *
 * One device has no connection half: the machine the platform runs on, which `core` writes for
 * itself at startup (`apps/core/src/persistence/system-entities.ts`). It is listed with the rest
 * under the id its entities carry as their source, `system`, with a fixed connection half so a
 * page reads it like any other; only its identity half can change, and it cannot be removed.
 */
import { isDeepStrictEqual } from 'node:util';

import { and, asc, eq, inArray, isNotNull, isNull, max, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  busSubjects,
  CONTAINER_DEVICE_PREFIX,
  containerDeviceId,
  CORE_LINK_SOURCES_METHOD,
  CORE_SERVICE,
  CORE_UNREGISTER_METHOD,
  deviceViewSchema,
  ConflictError,
  linkSourcesReplySchema,
  parseEntityId,
  type DeviceWay,
  forgetReplySchema,
  HUB_FORGET_METHOD,
  HUB_SERVICE,
  BLUETOOTH_TRANSPORT,
  INFRARED_TRANSPORT,
  MATTER_TRANSPORT,
  MODBUS_TRANSPORT,
  MQTT_HOUSE_TRANSPORT,
  NotFoundError,
  PACKAGE_DEVICE_PREFIX,
  packageDeviceId,
  serialDeviceConfigSchema,
  SYSTEM_DEVICE_ID,
  suggestDeviceId,
  unregisterDeviceReplySchema,
  ValidationError,
  type DeviceCreate,
  type DeviceUpdate,
  type ConnectionView,
  type DeviceView,
  type IntegrationKind,
  type IntegrationVendor,
  type JsonObject,
} from '@nebulahome/contracts';
import { deviceWithIdentity, isUniqueViolation, lockDeviceIdentity, schema } from '@nebulahome/db';

import { checkRoom } from './areas.js';
import { checkIcon, type IconLookup } from './icon-lookup.js';
import {
  asObject,
  busOf,
  HUB_CALL_TIMEOUT_MS,
  catalogueIfUp,
  checkModel,
  driverIdOf,
  driverOfModel,
  connectionOf,
  deviceSetupOf,
  forStorage,
  integrationDeviceColumns,
  isIntegrationDevice,
  kindOf,
  reloadOnHub,
  requireVendorSetup,
  servedConfig,
  validateSetup,
  vendorIdOf,
  vendorOf,
  withCatalogueOnce,
  type IntegrationsContext,
  type SetupValues,
} from './integrations.js';
import { rankedWay, suggestedLinksOf, syncLinksOnCore } from './links.js';
import { assertTagsExist, replaceDeviceTags, tagIdsOfDeviceRows, tagIdsOfDevices } from './tags.js';

/** What the device paths need. */
export type DevicesContext = IntegrationsContext & {
  /** The icon catalogue, to check what a device is given. */
  readonly icons: IconLookup;
};

/** The two halves as they join, before the catalogue names the driver. */
export type DeviceRow = {
  readonly id: string;
  readonly kind: string;
  readonly kindVersion: string;

  /** The catalogue model: the one the owner picked when adding the device, or recognised. */
  readonly pickedModel: string | null;

  /** Which of its vendor's connections reaches it. */
  readonly connectionId: string;
  readonly transport: string;
  readonly transportConfig: unknown;
  readonly options: unknown;
  readonly isEnabled: boolean;
  readonly state: string;
  readonly lastError: string | null;
  readonly lastStartedAt: Date | null;

  /** Null for an instance whose identity row is missing: written by hand, before there was one. */
  readonly name: string | null;
  readonly icon: string | null;
  readonly externalId: string | null;
  readonly manufacturer: string | null;

  /** The model the hardware reported, when it has. */
  readonly model: string | null;
  readonly swVersion: string | null;
  readonly hwVersion: string | null;
  readonly areaId: string | null;
  readonly areaKey: string | null;
  readonly areaName: string | null;
  readonly lastUpdatedAt: Date | null;

  /** The identity row; null for an instance without one. */
  readonly rowId: string | null;

  /** The device this one is one more way into, by its identity row. */
  readonly linkedTo: string | null;
  readonly preferredTransport: string | null;
  readonly mac: string | null;
  readonly serialNumber: string | null;
  readonly createdAt: Date | null;

  /** The `externalId` of the device this one is part of, as its integration said. */
  readonly parentExternalId: string | null;
};

/**
 * One way into a linked device, for its view.
 *
 * @param row - The way's row.
 * @param preferred - The instance read through first.
 * @returns The way.
 */
function wayOf(row: DeviceRow, preferred: string): DeviceWay {
  const config = asObject(row.transportConfig);
  const host = config['host'] ?? config['address'];

  return {
    deviceId: row.id,
    kind: row.kind,
    vendorId: vendorIdOf(row.kind),
    transport: row.transport,
    driverName: driverIdOf(row.kind),
    state: row.state as DeviceWay['state'],
    // What `core` says of each way is added on a single read; a list goes by the instance.
    isAvailable: row.state === 'running',
    isPreferred: row.id === preferred,
    externalId: row.externalId,
    address: typeof host === 'string' ? host : null,
    nodeId: row.transport === MATTER_TRANSPORT ? (row.externalId?.split(':')[0] ?? null) : null,
    swVersion: row.swVersion,
    lastUpdatedAt: row.lastUpdatedAt,
    createdAt: row.createdAt ?? new Date(0),
  };
}

/**
 * One device as the interface sees it.
 *
 * @param row - The two halves, joined.
 * @param catalogue - What the hub has loaded, for the driver's name; may be empty.
 * @param entityIds - The addresses of its entities.
 * @param tagIds - The tags on it.
 * @param others - The other ways into it, when it is reached more than one way.
 * @returns The view.
 */
export function toDeviceView(
  row: DeviceRow,
  catalogue: readonly IntegrationVendor[],
  entityIds: readonly string[],
  tagIds: readonly string[] = [],
  others: readonly DeviceRow[] = [],
): DeviceView {
  const preferred = row.preferredTransport ?? row.id;
  const driver = catalogue.flatMap((vendor) => vendor.drivers).find((each) => each.id === row.kind);
  // The series goes by the label the owner picked, which is the driver's own; what the hardware
  // reported may be a code the driver does not list.
  const series =
    [row.pickedModel, row.model]
      .flatMap((model) => (model === null ? [] : [driver?.modelSeries?.[model]]))
      .find((each) => each !== undefined) ?? null;

  return deviceViewSchema.parse({
    id: row.id,
    name: row.name ?? row.id,
    icon: row.icon,
    kind: row.kind,
    kindVersion: row.kindVersion,
    vendorId: vendorIdOf(row.kind),
    driverId: driverIdOf(row.kind),
    driverName: driver?.name ?? driverIdOf(row.kind),
    model: row.pickedModel,
    reportedModel: row.model,
    series,
    connectionId: row.connectionId,
    transport: row.transport,
    transportConfig: servedConfig(row.transportConfig),
    options: servedConfig(row.options),
    isEnabled: row.isEnabled,
    state: row.state,
    lastError: row.lastError,
    lastStartedAt: row.lastStartedAt,
    lastUpdatedAt: row.lastUpdatedAt,
    externalId: row.externalId,
    manufacturer: row.manufacturer,
    swVersion: row.swVersion,
    hwVersion: row.hwVersion,
    areaId: row.areaId,
    areaKey: row.areaKey,
    areaName: row.areaName,
    entityIds,
    tagIds,
    mac: row.mac,
    serialNumber: row.serialNumber,
    createdAt: row.createdAt,
    linked:
      others.length === 0
        ? null
        : { ways: [row, ...others].map((way) => wayOf(way, preferred)), preferred },
  });
}

/** A device's two halves as they join, before the last time one of its entities reported. */
type JoinedRow = Omit<DeviceRow, 'lastUpdatedAt'>;

/**
 * Every device an integration reaches, both halves joined.
 *
 * @param context - The request's collaborators.
 * @returns The rows, by name.
 */
async function joinedRows(context: DevicesContext): Promise<JoinedRow[]> {
  const { devices, areas } = schema.registry;

  return context.db
    .select({
      ...integrationDeviceColumns,
      pickedModel: devices.model,
      transportConfig: devices.transportConfig,
      options: devices.options,
      isEnabled: devices.isEnabled,
      state: devices.state,
      lastError: devices.lastError,
      lastStartedAt: devices.lastStartedAt,
      name: devices.name,
      icon: devices.icon,
      externalId: devices.externalId,
      manufacturer: devices.manufacturer,
      model: devices.reportedModel,
      swVersion: devices.swVersion,
      hwVersion: devices.hwVersion,
      areaId: devices.areaId,
      areaKey: areas.key,
      areaName: areas.name,
      rowId: devices.id,
      linkedTo: devices.linkedTo,
      preferredTransport: devices.preferredTransport,
      mac: devices.mac,
      serialNumber: devices.serialNumber,
      createdAt: devices.createdAt,
      parentExternalId: devices.parentExternalId,
    })
    .from(devices)
    .leftJoin(areas, eq(areas.id, devices.areaId))
    .where(isIntegrationDevice)
    .orderBy(asc(devices.name), asc(devices.slug));
}

/**
 * The last time one of each of some devices' entities reported.
 *
 * @param context - The request's collaborators.
 * @param ids - Which devices.
 * @returns Each device's last report; a device none of whose entities has reported is absent.
 */
async function lastUpdatedOf(
  context: DevicesContext,
  ids: readonly string[],
): Promise<Map<string | null, Date | null>> {
  const { devices, entities, entityStates } = schema.registry;

  if (ids.length === 0) {
    return new Map();
  }

  const updated = await context.db
    .select({
      integrationId: devices.slug,
      // An aggregate is not a column: without the column's mapping the driver hands back
      // Postgres' own text for the timestamp, which is not a Date and not ISO 8601 either.
      lastUpdatedAt: sql<Date | null>`max(${entityStates.lastUpdated})`.mapWith(
        entityStates.lastUpdated,
      ),
    })
    .from(entities)
    .innerJoin(entityStates, eq(entityStates.entityId, entities.id))
    .innerJoin(devices, eq(devices.id, entities.deviceId))
    // The integration's own entities, not the aliases put on its devices.
    .where(and(inArray(devices.slug, [...ids]), eq(entities.source, 'adapter')))
    .groupBy(devices.slug);

  return new Map(updated.map((row) => [row.integrationId, row.lastUpdatedAt]));
}

/**
 * Every device an integration reaches, both halves joined, with the last time one of its
 * entities reported.
 *
 * @param context - The request's collaborators.
 * @returns The rows, by name.
 */
async function deviceRows(context: DevicesContext): Promise<DeviceRow[]> {
  const rows = await joinedRows(context);
  const updatedBy = await lastUpdatedOf(
    context,
    rows.map((row) => row.id),
  );

  return rows.map((row) => ({ ...row, lastUpdatedAt: updatedBy.get(row.id) ?? null }));
}

/**
 * The entities of some devices, by device.
 *
 * @param context - The request's collaborators.
 * @param ids - Which devices.
 * @returns Each device's entity addresses.
 */
async function entityIdsOf(
  context: DevicesContext,
  ids: readonly string[],
): Promise<Map<string, string[]>> {
  const byDevice = new Map<string, string[]>();

  if (ids.length === 0) {
    return byDevice;
  }

  const { devices, entities } = schema.registry;
  const rows = await context.db
    .select({ integrationId: devices.slug, entityId: entities.entityId })
    .from(entities)
    .innerJoin(devices, eq(devices.id, entities.deviceId))
    .where(
      and(
        inArray(devices.slug, [...ids]),
        or(
          // An entity linked to another is that one's address too, not an entity of its own.
          and(eq(entities.source, 'adapter'), isNull(entities.linkedTo)),
          // An alias put on a device is one of its entities too, though no integration owns it.
          eq(entities.source, 'derived'),
        ),
      ),
    )
    .orderBy(asc(entities.entityId));

  for (const row of rows) {
    if (row.integrationId !== null) {
      byDevice.set(row.integrationId, [...(byDevice.get(row.integrationId) ?? []), row.entityId]);
    }
  }

  return byDevice;
}

/**
 * The rows of the devices the platform keeps for itself - the system device, one per container
 * of the host, the virtual ones - and those a package keeps (PACKAGES.md 6).
 *
 * @param context - The request's collaborators.
 * @returns The rows, in no order; none before `core` has written them.
 */
async function platformRows(context: DevicesContext) {
  const { devices, areas } = schema.registry;
  const { packages } = schema.system;

  return context.db
    .select({
      rowId: devices.id,
      source: devices.source,
      packageId: devices.packageId,
      packageName: sql<string | null>`${packages.manifest} ->> 'name'`,
      name: devices.name,
      icon: devices.icon,
      externalId: devices.externalId,
      manufacturer: devices.manufacturer,
      model: devices.model,
      reportedModel: devices.reportedModel,
      swVersion: devices.swVersion,
      hwVersion: devices.hwVersion,
      areaId: devices.areaId,
      areaKey: areas.key,
      areaName: areas.name,
    })
    .from(devices)
    .leftJoin(areas, eq(areas.id, devices.areaId))
    .leftJoin(packages, eq(packages.id, devices.packageId))
    .where(
      or(
        inArray(devices.source, ['system', 'container', 'virtual']),
        and(eq(devices.source, 'adapter'), isNotNull(devices.packageId)),
      ),
    );
}

/** A device the platform or a package keeps, as its row reads. */
type PlatformRow = Awaited<ReturnType<typeof platformRows>>[number];

/**
 * The devices the platform or a package keeps, given their fixed connection half, with their
 * entities, tags and last report read for all of them at once.
 *
 * `running` because the view's state is the instance's, and there is no instance to be
 * anything else; whether the machine, the container or the package is being heard from is what
 * `lastUpdatedAt` and the entities' own availability say, the same as for any device.
 *
 * @param context - The request's collaborators.
 * @param rows - Their rows.
 * @returns The views, the system device first, then the packages', then the virtual ones, then
 * the containers'.
 */
async function platformDeviceViews(
  context: DevicesContext,
  rows: readonly PlatformRow[],
): Promise<DeviceView[]> {
  const { entities, entityStates } = schema.registry;
  const rowIds = rows.map((row) => row.rowId);

  if (rowIds.length === 0) {
    return [];
  }

  const [entityRows, updated, tagIds] = await Promise.all([
    context.db
      .select({ deviceId: entities.deviceId, entityId: entities.entityId })
      .from(entities)
      .where(inArray(entities.deviceId, rowIds))
      .orderBy(asc(entities.entityId)),
    context.db
      .select({ deviceId: entities.deviceId, lastUpdatedAt: max(entityStates.lastUpdated) })
      .from(entities)
      .innerJoin(entityStates, eq(entityStates.entityId, entities.id))
      .where(inArray(entities.deviceId, rowIds))
      .groupBy(entities.deviceId),
    tagIdsOfDeviceRows(context.db, rowIds),
  ]);
  const entityIds = new Map<string, string[]>();

  for (const entity of entityRows) {
    if (entity.deviceId !== null) {
      entityIds.set(entity.deviceId, [...(entityIds.get(entity.deviceId) ?? []), entity.entityId]);
    }
  }

  const updatedBy = new Map(updated.map((row) => [row.deviceId, row.lastUpdatedAt]));
  const views = rows.map((row) =>
    deviceViewSchema.parse({
      ...platformHalfOf(row),
      name: row.name,
      icon: row.icon,
      model: row.model,
      reportedModel: row.reportedModel,
      connectionId: null,
      transportConfig: {},
      options: {},
      isEnabled: true,
      state: 'running',
      lastError: null,
      lastStartedAt: null,
      lastUpdatedAt: updatedBy.get(row.rowId) ?? null,
      externalId: row.externalId,
      manufacturer: row.manufacturer,
      swVersion: row.swVersion,
      hwVersion: row.hwVersion,
      areaId: row.areaId,
      areaKey: row.areaKey,
      areaName: row.areaName,
      entityIds: entityIds.get(row.rowId) ?? [],
      tagIds: tagIds.get(row.rowId) ?? [],
    }),
  );
  const order: Readonly<Record<string, number>> = {
    system: 0,
    package: 1,
    virtual: 2,
    container: 3,
  };

  return views.sort((left, right) =>
    left.origin === right.origin
      ? left.name.localeCompare(right.name)
      : (order[left.origin] ?? 4) - (order[right.origin] ?? 4),
  );
}

/**
 * The fixed half of a device the platform or a package keeps: who it is, and how it is reached.
 *
 * @param row - Its row.
 * @param row.rowId - Its row id, a virtual device's id.
 * @param row.source - `system`, `container`, `virtual`, or `adapter` for a package's.
 * @param row.packageId - The package, for a package's.
 * @param row.packageName - The package's name.
 * @param row.externalId - The container's name, or the package's own id for it.
 * @param row.name - Its name, when it has no external id.
 * @param row.swVersion - The version it reports.
 * @returns The fields.
 */
function platformHalfOf(row: {
  readonly rowId: string;
  readonly source: string;
  readonly packageId: string | null;
  readonly packageName: string | null;
  readonly externalId: string | null;
  readonly name: string;
  readonly swVersion: string | null;
}): Pick<
  DeviceView,
  'id' | 'origin' | 'kind' | 'kindVersion' | 'vendorId' | 'driverId' | 'driverName' | 'transport'
> {
  const kindVersion = row.swVersion ?? '0.0.0';

  if (row.source === 'system') {
    return {
      id: SYSTEM_DEVICE_ID,
      origin: 'system',
      kind: 'nebula/system',
      kindVersion,
      vendorId: 'nebula',
      driverId: 'system',
      driverName: 'System',
      transport: 'system',
    };
  }

  if (row.source === 'virtual') {
    return {
      id: row.rowId,
      origin: 'virtual',
      kind: 'nebula/virtual',
      kindVersion,
      vendorId: 'nebula',
      driverId: 'virtual',
      driverName: 'Virtual device',
      transport: 'virtual',
    };
  }

  if (row.source === 'container' || row.packageId === null) {
    return {
      id: containerDeviceId(row.externalId ?? row.name),
      origin: 'container',
      kind: 'nebula/container',
      kindVersion,
      vendorId: 'nebula',
      driverId: 'container',
      driverName: 'Container',
      transport: 'docker',
    };
  }

  return {
    id: packageDeviceId(row.packageId, row.externalId ?? row.name),
    origin: 'package',
    kind: `${row.packageId}/device`,
    kindVersion,
    vendorId: row.packageId,
    driverId: 'device',
    driverName: row.packageName ?? row.packageId,
    transport: 'package',
  };
}

/**
 * A device row's id as the devices list has it: an integration's instance id, `system`, a
 * container's or a package's device id, or a virtual device's row id.
 *
 * @param row - The row.
 * @param row.rowId - Its row id.
 * @param row.source - Where it comes from.
 * @param row.integrationId - The instance that reaches it, for an integration's.
 * @param row.packageId - The package that keeps it.
 * @param row.externalId - Its own id at its source.
 * @param row.name - Its name.
 * @returns The id.
 */
export function deviceViewIdOf(row: {
  readonly rowId: string;
  readonly source: string;
  readonly integrationId: string | null;
  readonly packageId: string | null;
  readonly externalId: string | null;
  readonly name: string;
}): string {
  return row.integrationId ?? platformHalfOf({ ...row, packageName: null, swVersion: null }).id;
}

/** Where a device stands among the parts of one piece of hardware. */
export type DeviceFamily = {
  readonly parentId: string | null;
  readonly childIds: readonly string[];
};

/**
 * Which device each listed one is part of, and the parts of each.
 *
 * The parent is the device of the same vendor whose `externalId` a part names, as the house lists
 * it: one way into a linked device stands for the device it is linked to. One level: a part whose
 * parent is itself a part is listed on its own, and a device never parents itself.
 *
 * @param rows - The devices, by name: the parts of each come in that order.
 * @returns Each listed device's parent and parts, by id; absent for one with neither.
 */
export function familiesOf(rows: readonly JoinedRow[]): Map<string, DeviceFamily> {
  const byRow = new Map(rows.flatMap((row) => (row.rowId === null ? [] : [[row.rowId, row]])));
  /**
   * The device the house lists a row as: the one it is linked to, for one way into another.
   *
   * @param row - The row.
   * @returns The listed device's id.
   */
  const listedAs = (row: JoinedRow): string =>
    row.linkedTo === null ? row.id : (byRow.get(row.linkedTo)?.id ?? row.id);
  const byIdentity = new Map(
    rows.flatMap((row) =>
      row.externalId === null
        ? []
        : [[`${vendorIdOf(row.kind)}\n${row.externalId}`, listedAs(row)]],
    ),
  );
  const named = new Map<string, string>();

  for (const row of rows) {
    const parent =
      row.linkedTo === null && row.parentExternalId !== null
        ? byIdentity.get(`${vendorIdOf(row.kind)}\n${row.parentExternalId}`)
        : undefined;

    if (parent !== undefined && parent !== row.id) {
      named.set(row.id, parent);
    }
  }

  const families = new Map<string, { parentId: string | null; childIds: string[] }>();
  /**
   * A device's family, made the first time it is asked for.
   *
   * @param id - The device.
   * @returns Its family, to fill in.
   */
  const familyOf = (id: string) => {
    const family = families.get(id) ?? { parentId: null, childIds: [] };

    families.set(id, family);

    return family;
  };

  for (const [child, parent] of named) {
    if (!named.has(parent)) {
      familyOf(child).parentId = parent;
      familyOf(parent).childIds.push(child);
    }
  }

  return families;
}

/**
 * Lists every device, with where each stands and what it exposes.
 *
 * @param context - The request's collaborators.
 * @returns The system device first, then the rest by name, then the packages' devices, then the
 * host's containers.
 */
export async function listDevices(context: DevicesContext): Promise<DeviceView[]> {
  // The platform's own devices are read beside the rest, not after them: they need none of it.
  const [rows, catalogue, platform] = await Promise.all([
    deviceRows(context),
    catalogueIfUp(context),
    platformRows(context).then(async (found) => platformDeviceViews(context, found)),
  ]);
  const ids = rows.map((row) => row.id);
  const [entityIds, tagIds] = await Promise.all([
    entityIdsOf(context, ids),
    tagIdsOfDevices(context.db, ids),
  ]);
  const others = waysByRow(rows);
  const families = familiesOf(rows);

  return [
    ...platform.filter((device) => device.origin === 'system'),
    ...rows
      .filter((row) => row.linkedTo === null)
      .map((row) =>
        listedView(row, waysInto(others, row), { catalogue, entityIds, tagIds, families }),
      ),
    ...platform.filter((device) => device.origin === 'package'),
    ...platform.filter((device) => device.origin === 'virtual'),
    ...platform.filter((device) => device.origin === 'container'),
  ];
}

/**
 * The other ways into each device reached more than one way: one more way into another device is
 * listed as that device, and only as it.
 *
 * @param rows - Every device an integration reaches, by name.
 * @returns The ways into each, by the identity row they are linked to, in the order of the rows.
 */
function waysByRow<TRow extends JoinedRow>(rows: readonly TRow[]): Map<string, TRow[]> {
  const others = new Map<string, TRow[]>();

  for (const row of rows) {
    if (row.linkedTo !== null) {
      others.set(row.linkedTo, [...(others.get(row.linkedTo) ?? []), row]);
    }
  }

  return others;
}

/**
 * The other ways into one device.
 *
 * @param others - The ways into each device, from {@link waysByRow}.
 * @param row - The device.
 * @returns Its other ways in; none for a device reached one way.
 */
function waysInto<TRow extends JoinedRow>(
  others: ReadonlyMap<string, TRow[]>,
  row: JoinedRow,
): TRow[] {
  return row.rowId === null ? [] : (others.get(row.rowId) ?? []);
}

/**
 * One device an integration reaches, as the list shows it.
 *
 * @param row - Its row.
 * @param ways - The other ways into it.
 * @param read - What was read for it.
 * @param read.catalogue - What the hub has loaded, for the driver's name; may be empty.
 * @param read.entityIds - The entities of it and of each way into it, by device.
 * @param read.tagIds - Its tags, by device.
 * @param read.families - Where each device stands among the parts of one piece of hardware.
 * @returns The view.
 */
function listedView(
  row: DeviceRow,
  ways: readonly DeviceRow[],
  read: {
    readonly catalogue: readonly IntegrationVendor[];
    readonly entityIds: ReadonlyMap<string, readonly string[]>;
    readonly tagIds: ReadonlyMap<string, readonly string[]>;
    readonly families: ReadonlyMap<string, DeviceFamily>;
  },
): DeviceView {
  const family = read.families.get(row.id);

  return {
    ...toDeviceView(
      row,
      read.catalogue,
      [row, ...ways].flatMap((way) => read.entityIds.get(way.id) ?? []).sort(),
      read.tagIds.get(row.id) ?? [],
      ways,
    ),
    parentId: family?.parentId ?? null,
    childIds: [...(family?.childIds ?? [])],
  };
}

/**
 * The device {@link listDevices} lists first under an id, or with a way into it under that id,
 * without reading every other device's entities, tags and last report.
 *
 * Every integration's rows are still read, though none of their entities: which device another
 * is part of goes by the vendor and the hardware's id across all of them ({@link familiesOf}).
 *
 * @param context - The request's collaborators.
 * @param id - Which one.
 * @returns The device, or undefined when none has that id.
 */
async function findDevice(context: DevicesContext, id: string): Promise<DeviceView | undefined> {
  const [rows, platformFound] = await Promise.all([joinedRows(context), platformRows(context)]);
  const named = platformFound.filter((row) => platformHalfOf(row).id === id);
  // In the list's order: the system device before every other, the rest after the integrations'.
  const [platform] = named.length === 0 ? [] : await platformDeviceViews(context, named);

  if (platform?.origin === 'system') {
    return platform;
  }

  const others = waysByRow(rows);
  const listed = rows.find(
    (row) =>
      row.linkedTo === null &&
      (row.id === id || waysInto(others, row).some((way) => way.id === id)),
  );

  if (listed === undefined) {
    return platform;
  }

  const ways = waysInto(others, listed);
  const ids = [listed, ...ways].map((row) => row.id);
  const [updatedBy, catalogue, entityIds, tagIds] = await Promise.all([
    lastUpdatedOf(context, ids),
    catalogueIfUp(context),
    entityIdsOf(context, ids),
    tagIdsOfDevices(context.db, [listed.id]),
  ]);

  /**
   * A row with its last report.
   *
   * @param row - The row.
   * @returns The row the view is made from.
   */
  const reported = (row: JoinedRow): DeviceRow => ({
    ...row,
    lastUpdatedAt: updatedBy.get(row.id) ?? null,
  });

  return listedView(reported(listed), ways.map(reported), {
    catalogue,
    entityIds,
    tagIds,
    families: familiesOf(rows),
  });
}

/**
 * Reads one device, or says it is not there. One way into a linked device reads as the device.
 *
 * @param context - The request's collaborators.
 * @param id - Which one.
 * @returns The device, with what `core` says of each way into it and the readings it suggests
 * linking when it is linked.
 * @throws {NotFoundError} When no device has that id.
 */
export async function readDevice(context: DevicesContext, id: string): Promise<DeviceView> {
  const found = await findDevice(context, id);

  if (found === undefined) {
    throw new NotFoundError('No device has that id', { details: { id } });
  }

  return found.linked === null ? found : withLinkedDetail(context, found);
}

/**
 * Adds to a linked device whether each way in answers now, as `core` reads its sources, and the
 * pairs of its readings that read alike and are not linked.
 *
 * @param context - The request's collaborators.
 * @param device - The device.
 * @returns The device with both.
 */
async function withLinkedDetail(context: DevicesContext, device: DeviceView): Promise<DeviceView> {
  const linked = device.linked;

  if (linked === null) {
    return device;
  }

  const [identity] = await context.db
    .select({ rowId: schema.registry.devices.id })
    .from(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, device.id));
  const suggested =
    identity === undefined ? [] : await suggestedLinksOf(context.db, identity.rowId);
  const answering = new Map<string, boolean>();

  if (context.bus !== undefined) {
    for (const entityId of device.entityIds) {
      // eslint-disable-next-line no-await-in-loop -- stops at the first entity that says enough
      const reply = await context.bus
        .request(
          busSubjects.service(CORE_SERVICE, CORE_LINK_SOURCES_METHOD),
          { entityId },
          linkSourcesReplySchema,
          { traceId: context.traceId, timeoutMs: context.timeoutMs },
        )
        .catch(() => undefined);

      for (const item of reply?.items ?? []) {
        answering.set(
          item.source,
          (answering.get(item.source) ?? false) || item.state?.isAvailable === true,
        );
      }

      if (answering.size >= linked.ways.length) {
        break;
      }
    }
  }

  return {
    ...device,
    linked: {
      ...linked,
      ways: linked.ways.map((way) => ({
        ...way,
        isAvailable: answering.get(way.deviceId) ?? way.isAvailable,
      })),
    },
    suggestedLinks: suggested.map(([a, b]) => ({
      entityIds: [parseEntityId(a), parseEntityId(b)],
    })),
  };
}

/**
 * The icon a device starts with: what the owner picked, else the driver's default.
 *
 * What the owner picked must exist - they picked it from the catalogue a moment ago, so a
 * miss is a bug or a stale page, and worth a refusal naming the field. The driver's default
 * is somebody else's word, and an unknown one is worth a warning and no icon, not a device
 * that cannot be added.
 *
 * @param context - The request's collaborators.
 * @param picked - What the owner sent, if anything.
 * @param driver - The driver, whose manifest may name a default.
 * @returns The icon id, or null for none.
 * @throws {ValidationError} When the owner's pick is not in the catalogue.
 */
function iconFor(
  context: DevicesContext,
  picked: string | null | undefined,
  driver: IntegrationKind,
): string | null {
  if (picked !== undefined && picked !== null) {
    checkIcon(context.icons, picked);

    return picked;
  }

  if (picked === null || driver.defaultIcon === undefined) {
    return null;
  }

  if (!context.icons.has(driver.defaultIcon)) {
    context.logger.warn(
      { kind: driver.id, icon: driver.defaultIcon },
      'The driver names a default icon the catalogue does not have; the device gets none',
    );

    return null;
  }

  return driver.defaultIcon;
}

/** A device about to be added: its driver, its connection and what its row holds, decided. */
export type NewDevice = {
  readonly vendor: IntegrationVendor;
  readonly driver: IntegrationKind;
  readonly connection: ConnectionView;
  readonly model: string;

  /** What the owner decided: its name, icon, room and tags. */
  readonly details: Pick<DeviceCreate, 'name' | 'icon' | 'areaId' | 'tagIds'>;

  /** The two documents to store: constants added, secrets sealed. */
  readonly stored: SetupValues;

  /** The id the device reported, which identification must then find; null to take what answers. */
  readonly expectedExternalId: string | null;

  /** The device it is a second way into, by id (D12); absent for a device of its own. */
  readonly asTwinOf?: string | undefined;
};

/**
 * What a client sent for a new device, as its row holds it: checked against the connection and
 * the driver, constants added, secrets sealed. A `serial` driver's port and line ride beside the
 * connection's own fields.
 *
 * @param context - The request's collaborators.
 * @param connection - The connection it is reached through.
 * @param driver - Its driver.
 * @param sent - What the client sent.
 * @param group - What the client called the transport values: `values` or `transportConfig`.
 * @returns The two documents to store.
 * @throws {ValidationError} When the values are not what the connection and the driver ask.
 */
export function checkedForStorage(
  context: IntegrationsContext,
  connection: ConnectionView,
  driver: IntegrationKind,
  sent: SetupValues,
  group: string,
): SetupValues {
  const setup = deviceSetupOf(connection, driver);
  const { rest, serial } = splitSerial(driver, sent.transportConfig, group);
  const values = validateSetup(
    setup,
    { transportConfig: rest, options: sent.options },
    'complete',
    group,
  );

  return withSerial(forStorage(setup, values, context.secretsKey), serial);
}

/**
 * The device a new way into a device is linked to: the one the house shows for it.
 *
 * @param context - The request's collaborators.
 * @param vendor - The new device's vendor: only its own devices are ways into one.
 * @param id - The device named, by its id.
 * @returns Its row, or the row of the device it is itself a way into.
 * @throws {ValidationError} When no device of the vendor has that id.
 */
async function twinHolderOf(
  context: DevicesContext,
  vendor: IntegrationVendor,
  id: string,
): Promise<string> {
  const { devices } = schema.registry;
  const [way] = await context.db
    .select({ rowId: devices.id, kind: integrationDeviceColumns.kind, linkedTo: devices.linkedTo })
    .from(devices)
    .where(and(eq(devices.slug, id), isIntegrationDevice))
    .limit(1);

  if (way === undefined || vendorIdOf(way.kind) !== vendor.id) {
    throw new ValidationError('No device of this integration has that id', {
      details: { issues: [{ path: 'asTwinOf', message: 'Not a device of this integration' }] },
    });
  }

  return way.linkedTo ?? way.rowId;
}

/**
 * Adds a device - "Add it anyway", a candidate adopted - and asks the hub to start it.
 *
 * Its id is made from its name (D3): the vendor and the name, `-2`, `-3` when taken.
 *
 * @param context - The request's collaborators.
 * @param device - The device, decided.
 * @returns Its id, and the device as it now stands - for a second way in, the device it is one
 * more way into.
 * @throws {ConflictError} When the vendor still needs setting up, the hardware is already in the
 * house, or another device took the id at the same moment.
 * @throws {ValidationError} When the model is not one the driver offers, the icon is not in the
 * catalogue, or the device to add a way into is not one of the vendor's.
 */
export async function addDevice(
  context: DevicesContext,
  device: NewDevice,
): Promise<{ readonly deviceId: string; readonly device: DeviceView }> {
  const { vendor, driver, connection, details } = device;
  const model = checkModel(vendor, driver.id, device.model);
  const icon = iconFor(context, details.icon, driver);

  if (details.areaId !== undefined) {
    await checkRoom(context.db, details.areaId);
  }

  // A broker's device is reached through the house's fabric, broker, Modbus client, Bluetooth or
  // an infrared blaster, not the vendor's account or setup.
  if (!BROKER_TRANSPORTS.has(driver.transport)) {
    await requireVendorSetup(context, vendor, connection);
  }

  const holder =
    device.asTwinOf === undefined ? null : await twinHolderOf(context, vendor, device.asTwinOf);
  const taken = await context.db
    .select({ id: integrationDeviceColumns.id })
    .from(schema.registry.devices)
    .where(isIntegrationDevice);
  const slug = suggestDeviceId(
    vendor.id,
    details.name,
    taken.map((row) => row.id),
  );

  // The device and its tags, or neither.
  await context.db
    .transaction(async (tx) => {
      const expected = device.expectedExternalId;

      // Found with its id known: hardware already in the house is refused before it is added. One
      // added anyway is checked by `core` once identified, under the same lock.
      if (expected !== null) {
        await lockDeviceIdentity(tx, vendor.id, expected);

        const duplicate = await deviceWithIdentity(tx, vendor.id, expected);

        if (duplicate !== undefined) {
          throw new ConflictError('That hardware is already in the house as another device', {
            details: { reason: 'duplicate', duplicateOf: duplicate },
          });
        }
      }

      // `model` is the one picked or recognised; what the hardware reports, once it has, goes in
      // `reportedModel`, and the view shows whichever it has.
      const [identity] = await tx
        .insert(schema.registry.devices)
        .values({
          slug,
          kind: driver.id,
          kindVersion: vendor.version,
          model,
          connectionId: connection.id,
          transport: driver.transport,
          transportConfig: device.stored.transportConfig,
          options: device.stored.options,
          // Null for a device added anyway; for one adopted, the id it reported, which the hub
          // then insists on hearing from rather than taking whatever answers at the address.
          externalId: expected,
          name: details.name,
          icon,
          areaId: details.areaId ?? null,
          manufacturer: vendor.name,
          config: {},
          // A second way in: its entities are linked to the holder's once `core` registered them
          // (`described-devices.ts`).
          ...(holder === null ? {} : { linkedTo: holder, linkedAt: new Date() }),
        })
        .returning({ id: schema.registry.devices.id, slug: schema.registry.devices.slug });

      if (identity !== undefined && details.tagIds.length > 0) {
        await assertTagsExist(tx, details.tagIds);
        await replaceDeviceTags(tx, identity.id, details.tagIds);
      }

      if (identity?.slug !== null && identity?.slug !== undefined && holder !== null) {
        await preferRankedWay(
          tx,
          holder,
          { slug: identity.slug, connectionId: connection.id },
          vendor,
        );
      }
    })
    .catch((error: unknown) => {
      // Two adds racing for one id: both read it free, the slug's index let one through.
      if (isUniqueViolation(error)) {
        throw new ConflictError('Another device took that id at the same moment: try again', {
          cause: error,
          details: { id: slug },
        });
      }

      throw error;
    });

  await reloadOnHub(context, slug);

  return { deviceId: slug, device: await readDevice(context, slug) };
}

/**
 * Makes a way that joins a linked device the one read first when its vendor ranks its connection
 * above the way preferred now (`twinsPrefer`), as linking two devices by hand does.
 *
 * @param tx - The transaction the way is added in.
 * @param holder - The linked device's holder row.
 * @param joining - The way added: its row and its connection.
 * @param joining.slug - Its slug, which names it as the preferred way.
 * @param joining.connectionId - Its connection.
 * @param vendor - The vendor, for its ranking.
 */
async function preferRankedWay(
  tx: Parameters<Parameters<DevicesContext['db']['transaction']>[0]>[0],
  holder: string,
  joining: { readonly slug: string; readonly connectionId: string },
  vendor: Pick<IntegrationVendor, 'twinsPrefer'>,
): Promise<void> {
  const { devices } = schema.registry;
  // A way is named by its slug in `preferred_transport`, as the link engine and `core` read it.
  const way = { slug: devices.slug, connectionId: devices.connectionId };
  const [held] = await tx
    .select({ ...way, preferred: devices.preferredTransport })
    .from(devices)
    .where(eq(devices.id, holder));
  const [current] =
    held?.preferred === null || held?.preferred === undefined
      ? [held]
      : await tx.select(way).from(devices).where(eq(devices.slug, held.preferred));

  if (current?.slug === null || current?.slug === undefined) {
    return;
  }

  const best = rankedWay({ ...current, slug: current.slug }, joining, vendor.twinsPrefer);

  if (best.slug !== current.slug) {
    await tx
      .update(devices)
      .set({ preferredTransport: best.slug, updatedAt: new Date() })
      .where(eq(devices.id, holder));
  }
}

/**
 * Adds a device by hand: "Add it anyway", for one that did not answer when recognised. It has no
 * hardware id and stays `identifying` until it answers.
 *
 * @param caller - The request's collaborators.
 * @param body - What the wizard collected.
 * @returns The device as it now stands, its state as the hub reported it.
 * @throws {NotFoundError} When the vendor or the connection is not loaded.
 * @throws {ConflictError} When the vendor still needs setting up.
 * @throws {ValidationError} When the model is not one of the connection's, the icon is not in the
 * catalogue, or the values are not what the connection and the driver ask.
 */
export async function createDevice(
  caller: DevicesContext,
  body: DeviceCreate,
): Promise<DeviceView> {
  const context = withCatalogueOnce(caller);
  const vendor = await vendorOf(context, body.vendorId);
  const connection = vendor.connections.find((each) => each.id === body.connectionId);

  if (connection === undefined) {
    throw new NotFoundError('The integration has no such connection', {
      details: { vendorId: body.vendorId, connectionId: body.connectionId },
    });
  }

  const driver = driverOfModel(vendor, connection, body.model);
  const added = await addDevice(context, {
    vendor,
    driver,
    connection,
    model: body.model,
    details: body,
    stored: checkedForStorage(
      context,
      connection,
      driver,
      { transportConfig: body.values, options: body.options },
      'values',
    ),
    expectedExternalId: null,
  });

  return added.device;
}

/** What the connection half holds that a change is merged over. */
type StoredRow = {
  readonly kind: string;
  readonly connectionId: string;
  readonly transportConfig: unknown;
  readonly options: unknown;
};

/**
 * A change merged over what the row holds, as the row stores it.
 *
 * Merged rather than replaced. The caller was served a configuration with its secrets withheld,
 * so a whole-document write would send back what it was given and delete the password on the
 * way through. A secret sent again is sealed afresh; one left out keeps its marker. Options come
 * from a client and are checked here; transport values were checked when their pairing began.
 *
 * @param context - The request's collaborators.
 * @param found - The driver the row's kind names, and its vendor.
 * @param found.vendor - The vendor.
 * @param found.driver - The driver.
 * @param current - The row's documents, and the connection it is reached through.
 * @param change - What changes.
 * @param change.transportConfig - Transport values, checked and sealed already.
 * @param change.options - Options, as the client sent them.
 * @returns The two documents to store.
 * @throws {ValidationError} When the options are not what the driver asks.
 */
function mergedForStorage(
  context: DevicesContext,
  { vendor, driver }: { readonly vendor: IntegrationVendor; readonly driver: IntegrationKind },
  current: StoredRow,
  change: { readonly transportConfig?: JsonObject; readonly options?: JsonObject },
): SetupValues {
  const setup = deviceSetupOf(connectionOf(vendor, driver, current.connectionId), driver);
  const { options } = validateSetup(
    setup,
    { transportConfig: {}, options: change.options ?? {} },
    'partial',
  );

  return forStorage(
    setup,
    {
      transportConfig: { ...asObject(current.transportConfig), ...change.transportConfig },
      options: { ...asObject(current.options), ...options },
    },
    context.secretsKey,
  );
}

/**
 * Saves a device's changed connection once the same hardware answered at it (D13): the hub
 * checks, this writes - the values the owner typed, and what they answered along the way - and
 * the hub starts the device again with them. The devices that are part of it and reached at its
 * address are the same hardware, and follow it.
 *
 * @param caller - The request's collaborators.
 * @param id - Which device.
 * @param change - What the pairing was sent and answered, checked and sealed.
 * @returns The device as it now stands.
 * @throws {NotFoundError} When no integration device has that id, or its kind is not loaded.
 */
export async function saveEditedConnection(
  caller: DevicesContext,
  id: string,
  change: JsonObject,
): Promise<DeviceView> {
  const context = withCatalogueOnce(caller);
  const [current] = await context.db
    .select({
      rowId: schema.registry.devices.id,
      kind: integrationDeviceColumns.kind,
      connectionId: integrationDeviceColumns.connectionId,
      externalId: schema.registry.devices.externalId,
      transportConfig: schema.registry.devices.transportConfig,
      options: schema.registry.devices.options,
    })
    .from(schema.registry.devices)
    .where(and(eq(schema.registry.devices.slug, id), isIntegrationDevice))
    .limit(1);

  if (current === undefined) {
    throw new NotFoundError('No integration device has that id', { details: { id } });
  }

  const found = await kindOf(context, current.kind);
  const fields = new Set(
    connectionOf(found.vendor, found.driver, current.connectionId).fields.map((field) => field.key),
  );
  // An answer that is no field of the connection - a code the device showed - is not kept.
  const kept = Object.fromEntries(Object.entries(change).filter(([key]) => fields.has(key)));
  const stored = mergedForStorage(context, found, current, { transportConfig: kept });

  const moved = await context.db.transaction(async (tx) => {
    await tx
      .update(schema.registry.devices)
      .set({ transportConfig: stored.transportConfig, updatedAt: new Date() })
      .where(eq(schema.registry.devices.id, current.rowId));

    const parts = await partsAtAddressOf(tx, current);

    for (const part of parts) {
      // eslint-disable-next-line no-await-in-loop -- a handful of rows, in one transaction
      await tx
        .update(schema.registry.devices)
        .set({
          transportConfig: {
            ...asObject(part.transportConfig),
            ...Object.fromEntries(
              Object.keys(kept).flatMap((key) => {
                const value = stored.transportConfig[key];

                return value === undefined ? [] : [[key, value]];
              }),
            ),
          },
          updatedAt: new Date(),
        })
        .where(eq(schema.registry.devices.id, part.rowId));
    }

    return parts;
  });

  await reloadOnHub(context, id);

  for (const part of moved) {
    // eslint-disable-next-line no-await-in-loop -- they share the device's one connection
    await reloadOnHub(context, part.slug);
  }

  return readDevice(context, id);
}

/**
 * The devices that are part of one and reached at its address, through the same connection: an
 * inverter's outputs, a relay's channels. A child with an address of its own is not among them.
 *
 * @param db - The database, or the transaction it is read in.
 * @param parent - The device, as it was before the change.
 * @param parent.kind - Its driver, which names the vendor.
 * @param parent.connectionId - Its connection.
 * @param parent.externalId - What its parts name as their parent.
 * @param parent.transportConfig - How it was reached.
 * @returns Their rows.
 */
async function partsAtAddressOf(
  db: Pick<DevicesContext['db'], 'select'>,
  parent: {
    readonly kind: string;
    readonly connectionId: string;
    readonly externalId: string | null;
    readonly transportConfig: unknown;
  },
): Promise<{ readonly rowId: string; readonly slug: string; readonly transportConfig: unknown }[]> {
  const { devices } = schema.registry;
  /**
   * Where a device is reached: its host, or the address it is spoken to at.
   *
   * @param config - Its transport values.
   * @returns The address, when it has one.
   */
  const addressIn = (config: unknown): unknown =>
    asObject(config)['host'] ?? asObject(config)['url'];
  const address = addressIn(parent.transportConfig);

  if (parent.externalId === null || typeof address !== 'string') {
    return [];
  }

  const children = await db
    .select({
      rowId: devices.id,
      slug: integrationDeviceColumns.id,
      kind: integrationDeviceColumns.kind,
      transportConfig: devices.transportConfig,
    })
    .from(devices)
    .where(
      and(
        eq(devices.parentExternalId, parent.externalId),
        eq(devices.connectionId, parent.connectionId),
        isIntegrationDevice,
      ),
    );

  return children.filter(
    (child) =>
      vendorIdOf(child.kind) === vendorIdOf(parent.kind) &&
      addressIn(child.transportConfig) === address,
  );
}

/** The transports of the platform's brokers: their devices need no vendor account or setup. */
const BROKER_TRANSPORTS: ReadonlySet<string> = new Set([
  MATTER_TRANSPORT,
  MQTT_HOUSE_TRANSPORT,
  MODBUS_TRANSPORT,
  BLUETOOTH_TRANSPORT,
  INFRARED_TRANSPORT,
]);

/**
 * Takes a `serial` driver's port and line off the transport configuration the form sent: the
 * driver's own fields do not declare it, and the hub reads it to give the device its port.
 *
 * @param driver - The driver; one without a `serial` line keeps `serial` as an unknown field.
 * @param transportConfig - What the form sent.
 * @param group - What the form called it, for the path of an issue.
 * @returns The rest, for the driver's own fields, and the port and line, checked.
 * @throws {ValidationError} When the port or line is not one.
 */
function splitSerial(
  driver: IntegrationKind,
  transportConfig: JsonObject,
  group: string,
): { readonly rest: JsonObject; readonly serial: JsonObject | undefined } {
  if (driver.serial === undefined) {
    return { rest: transportConfig, serial: undefined };
  }

  const { serial, ...rest } = transportConfig;
  const parsed = serialDeviceConfigSchema.safeParse(serial);

  if (!parsed.success) {
    throw new ValidationError('The device needs a serial port and how it is spoken', {
      details: {
        issues: parsed.error.issues.map((issue) => ({
          path: [group, 'serial', ...issue.path.map(String)].join('.'),
          message: issue.message,
        })),
      },
    });
  }

  return { rest, serial: parsed.data };
}

/**
 * Puts a `serial` driver's port and line back beside the driver's own fields.
 *
 * @param stored - The documents to store.
 * @param serial - The port and line, when there are.
 * @returns The documents, the transport configuration carrying them.
 */
function withSerial(stored: SetupValues, serial: JsonObject | undefined): SetupValues {
  return serial === undefined
    ? stored
    : { ...stored, transportConfig: { ...stored.transportConfig, serial } };
}

/**
 * Changes a device: its name and icon on the identity half, its options, model and switch on the
 * connection half - and asks the hub to match the connection half when that changed. Its address
 * and credentials are changed through a pairing, which checks the same hardware answers first
 * (`saveEditedConnection`).
 *
 * `state`, `lastError` and `lastStartedAt` belong to the hub and are never written here.
 *
 * @param caller - The request's collaborators.
 * @param id - Which device.
 * @param body - The fields to change.
 * @returns The device as it now stands.
 * @throws {NotFoundError} When no device has that id, or its kind is no longer loaded.
 * @throws {ValidationError} When the change is not what the driver asks, the model is not one
 * it offers, or the icon is not in the catalogue.
 */
export async function updateDevice(
  caller: DevicesContext,
  id: string,
  body: DeviceUpdate,
): Promise<DeviceView> {
  const context = withCatalogueOnce(caller);

  if (
    id === SYSTEM_DEVICE_ID ||
    id.startsWith(CONTAINER_DEVICE_PREFIX) ||
    id.startsWith(PACKAGE_DEVICE_PREFIX) ||
    (await virtualRowOf(context, id)) !== undefined
  ) {
    return updatePlatformDevice(context, id, body);
  }

  const [current] = await context.db
    .select({
      rowId: schema.registry.devices.id,
      kind: integrationDeviceColumns.kind,
      connectionId: integrationDeviceColumns.connectionId,
      model: schema.registry.devices.model,
      isEnabled: schema.registry.devices.isEnabled,
      transportConfig: schema.registry.devices.transportConfig,
      options: schema.registry.devices.options,
    })
    .from(schema.registry.devices)
    .where(eq(schema.registry.devices.slug, id))
    .limit(1);

  if (current === undefined) {
    throw new NotFoundError('No device has that id', { details: { id } });
  }

  if (body.icon !== undefined && body.icon !== null) {
    checkIcon(context.icons, body.icon);
  }

  if (body.areaId !== undefined && body.areaId !== null) {
    await checkRoom(context.db, body.areaId);
  }

  const needsBundle = body.options !== undefined || body.model !== undefined;
  const found = needsBundle ? await kindOf(context, current.kind) : undefined;
  const model =
    body.model === undefined || found === undefined
      ? undefined
      : checkModel(found.vendor, found.driver.id, body.model);
  const stored =
    body.options !== undefined && found !== undefined
      ? mergedForStorage(context, found, current, { options: body.options })
      : undefined;

  // After every check: it writes at once, and a change refused after it would be half made.
  if (body.preferredTransport !== undefined) {
    await preferWay(context, id, body.preferredTransport);
  }

  // The form sends the options back with every save, a rename included. What decides whether
  // the hub is asked to start the instance again is whether any of it differs from the row.
  const isChangingConnection =
    (body.isEnabled !== undefined && body.isEnabled !== current.isEnabled) ||
    (model !== undefined && model !== current.model) ||
    (stored !== undefined && !isDeepStrictEqual(stored.options, current.options));

  await context.db.transaction(async (tx) => {
    if (body.name !== undefined || body.icon !== undefined || body.areaId !== undefined) {
      await tx
        .update(schema.registry.devices)
        .set({
          ...(body.name === undefined ? {} : { name: body.name }),
          ...(body.icon === undefined ? {} : { icon: body.icon }),
          ...(body.areaId === undefined ? {} : { areaId: body.areaId }),
          updatedAt: new Date(),
        })
        .where(eq(schema.registry.devices.id, current.rowId));
    }

    if (body.tagIds !== undefined) {
      await assertTagsExist(tx, body.tagIds);
      await replaceDeviceTags(tx, current.rowId, body.tagIds);
    }

    if (isChangingConnection) {
      await tx
        .update(schema.registry.devices)
        .set({
          ...(body.isEnabled === undefined ? {} : { isEnabled: body.isEnabled }),
          ...(model === undefined ? {} : { model }),
          ...(stored === undefined ? {} : { options: stored.options }),
          updatedAt: new Date(),
        })
        .where(eq(schema.registry.devices.id, current.rowId));
    }
  });

  // A rename is nobody's business but the registry's; the hub is told only when what it runs
  // has changed.
  if (isChangingConnection) {
    await reloadOnHub(context, id);
  }

  return readDevice(context, id);
}

/**
 * Makes one way into a linked device the one its entities are read through first.
 *
 * @param context - The request's collaborators.
 * @param id - The device, by any way into it.
 * @param way - The instance to read through first.
 * @throws {ValidationError} When the device is reached one way, or not that way.
 */
async function preferWay(context: DevicesContext, id: string, way: string): Promise<void> {
  const device = await readDevice(context, id);
  const ways = device.linked?.ways.map((each) => each.deviceId) ?? [];

  if (!ways.includes(way)) {
    throw new ValidationError('The device is not reached that way', { details: { id, way } });
  }

  const { devices, entities } = schema.registry;
  const [holder] = await context.db
    .select({ rowId: devices.id })
    .from(devices)
    .where(eq(devices.slug, device.id));

  if (holder === undefined) {
    return;
  }

  await context.db
    .update(devices)
    .set({ preferredTransport: way, updatedAt: new Date() })
    .where(eq(devices.id, holder.rowId));

  // Every entity of every way in reads its order again.
  const rows = await context.db
    .select({ rowId: entities.id })
    .from(entities)
    .innerJoin(devices, eq(devices.id, entities.deviceId))
    .where(and(inArray(devices.slug, ways), eq(entities.source, 'adapter')));

  await syncLinksOnCore(
    context,
    rows.map((row) => row.rowId),
  );
}

/** The fields of a change that belong to a connection, which the system device does not have. */
const CONNECTION_FIELDS = ['isEnabled', 'model', 'options'] as const;

/**
 * Changes a device the platform keeps for itself - the system device, a container's, a virtual
 * one - its name, its icon, its room, its tags.
 *
 * The rest of a change is refused rather than ignored. There is no instance to switch off or
 * reconfigure, and a form that sent a transport configuration for it and was told "saved" would
 * be told something untrue.
 *
 * @param context - The request's collaborators.
 * @param id - `system`, or a container's device id.
 * @param body - The fields to change.
 * @returns The device as it now stands.
 * @throws {ValidationError} When the change touches a connection field.
 * @throws {NotFoundError} When `core` has not written the device.
 */
async function updatePlatformDevice(
  context: DevicesContext,
  id: string,
  body: DeviceUpdate,
): Promise<DeviceView> {
  const refused = CONNECTION_FIELDS.filter((field) => body[field] !== undefined);

  if (refused.length > 0) {
    throw new ValidationError(
      id === SYSTEM_DEVICE_ID
        ? 'The system device has no connection to change'
        : id.startsWith(PACKAGE_DEVICE_PREFIX)
          ? 'A package keeps its devices itself; there is no connection to change'
          : id.startsWith(CONTAINER_DEVICE_PREFIX)
            ? 'A container is reached through Docker; there is no connection to change'
            : 'A virtual device has no connection to change',
      { details: { fields: refused } },
    );
  }

  const device = await readDevice(context, id);

  if (body.icon !== undefined && body.icon !== null) {
    checkIcon(context.icons, body.icon);
  }

  if (body.areaId !== undefined && body.areaId !== null) {
    await checkRoom(context.db, body.areaId);
  }

  await context.db.transaction(async (tx) => {
    const [identity] = await tx
      .select({ id: schema.registry.devices.id })
      .from(schema.registry.devices)
      .where(
        device.origin === 'system'
          ? eq(schema.registry.devices.source, 'system')
          : device.origin === 'virtual'
            ? eq(schema.registry.devices.id, device.id)
            : device.origin === 'package'
              ? and(
                  eq(schema.registry.devices.source, 'adapter'),
                  eq(schema.registry.devices.packageId, device.vendorId),
                  eq(schema.registry.devices.externalId, device.externalId ?? ''),
                )
              : and(
                  eq(schema.registry.devices.source, 'container'),
                  eq(schema.registry.devices.externalId, device.externalId ?? ''),
                ),
      )
      .limit(1);

    if (identity === undefined) {
      throw new NotFoundError('No device has that id', { details: { id } });
    }

    if (body.name !== undefined || body.icon !== undefined || body.areaId !== undefined) {
      await tx
        .update(schema.registry.devices)
        .set({
          ...(body.name === undefined ? {} : { name: body.name }),
          ...(body.icon === undefined ? {} : { icon: body.icon }),
          ...(body.areaId === undefined ? {} : { areaId: body.areaId }),
          updatedAt: new Date(),
        })
        .where(eq(schema.registry.devices.id, identity.id));
    }

    if (body.tagIds !== undefined) {
      await assertTagsExist(tx, body.tagIds);
      await replaceDeviceTags(tx, identity.id, body.tagIds);
    }
  });

  return readDevice(context, id);
}

/**
 * Refuses to remove a device while a derived entity reads one of its entities.
 *
 * The same refusal, in the same words, that `core` gives when it is asked to release the rows;
 * `core` remains the authority, and this is only the check made early enough to leave the
 * device running.
 *
 * @param context - The request's collaborators.
 * @param ids - Which devices: every one is checked before any goes.
 * @throws {ConflictError} Naming the entities an alias still reads.
 */
export async function assertNotReadByAliases(
  context: DevicesContext,
  ids: readonly string[],
): Promise<void> {
  const read = await context.db
    .selectDistinct({
      entityId: schema.registry.entities.entityId,
      integrationId: schema.registry.devices.slug,
    })
    .from(schema.registry.aliasReads)
    .innerJoin(
      schema.registry.entities,
      eq(schema.registry.entities.entityId, schema.registry.aliasReads.entityId),
    )
    .innerJoin(
      schema.registry.devices,
      eq(schema.registry.devices.id, schema.registry.entities.deviceId),
    )
    .where(
      and(
        inArray(schema.registry.devices.slug, [...ids]),
        eq(schema.registry.entities.source, 'adapter'),
      ),
    )
    .orderBy(asc(schema.registry.entities.entityId));
  const [first] = read;

  if (first !== undefined) {
    throw new ConflictError('Aliases still read this device', {
      details: {
        integrationId: first.integrationId,
        entityIds: read.map((row) => row.entityId),
      },
    });
  }
}

/** What a removal took with it, for the audit trail. */
export type RemovedDevice = {
  readonly name: string;
  readonly kind: string;
  readonly entityIds: readonly string[];

  /** Its parts, which went with it, first. */
  readonly children?: readonly { readonly id: string; readonly name: string }[];
};

/**
 * The other ways into a device, for one removed whole.
 *
 * @param device - The device the house shows.
 * @returns The instances linked to it, without its own.
 */
function otherWaysOf(device: DeviceView): string[] {
  return device.linked === null
    ? []
    : device.linked.ways.map((way) => way.deviceId).filter((each) => each !== device.id);
}

/**
 * Removes a device: the hub stops the instance, then `core` releases the rows.
 *
 * In that order, and both required. The hub first, so that nothing is still reporting into
 * rows that are about to go - an instance left running against a deleted device would be
 * refused by `core` every few seconds, forever. `core` rather than a delete here, because the
 * entities restrict the instance's deletion and the directory `core` routes by must forget
 * them in the same step (see `apps/core/src/services/registration.ts`).
 *
 * What a failure halfway leaves behind is honest: the hub having stopped the instance is
 * recorded on the row as `stopped`, the row is still there, and a second removal asks the hub
 * again at no cost and `core` again for real. A removal after a successful one finds no row
 * and says so.
 *
 * @param context - The request's collaborators.
 * @param id - Which device.
 * @returns What went, for the audit trail.
 * @throws {NotFoundError} When no device has that id.
 * @throws {DeviceUnavailableError} When the bus is away, or the hub or `core` does not answer;
 * nothing has been deleted.
 * @throws {ConflictError} When a derived entity still reads one of the device's entities, as
 * `core` says, the rows stay; and for the system device, which is the platform's own.
 */
export async function deleteDevice(context: DevicesContext, id: string): Promise<RemovedDevice> {
  if (id === SYSTEM_DEVICE_ID) {
    // Before anything is asked of anyone: `core` would write it back at its next start anyway,
    // and in between the machine's readings would have nowhere to go.
    throw new ConflictError('The system device belongs to the platform and cannot be removed', {
      details: { id },
    });
  }

  if (id.startsWith(PACKAGE_DEVICE_PREFIX)) {
    // The package lists its devices whenever it starts, and would list this one again.
    throw new ConflictError('A package keeps its own devices: it removes them itself', {
      details: { id },
    });
  }

  if (id.startsWith(CONTAINER_DEVICE_PREFIX)) {
    // The device is the container's for as long as the container exists; the supervisor would
    // hand it back at once.
    throw new ConflictError('A container device goes when the container is removed from Docker', {
      details: { id },
    });
  }

  const virtual = await virtualRowOf(context, id);

  if (virtual !== undefined) {
    return deleteVirtualDevice(context, virtual);
  }

  const device = await readDevice(context, id);
  const isWhole = device.id === id;

  // The device the house shows goes with every way into it, and with its parts, each with its
  // own ways in, before it; one way in goes alone.
  const children =
    isWhole && device.childIds.length > 0
      ? (await listDevices(context)).filter((one) => device.childIds.includes(one.id))
      : [];
  const order = [
    ...children.flatMap((child) => [...otherWaysOf(child), child.id]),
    ...(isWhole ? otherWaysOf(device) : []),
    id,
  ];

  // Asked here as well as in `core`, and before the hub: `core` refusing after the hub had let
  // go would leave the device stopped by a removal that did not happen.
  await assertNotReadByAliases(context, order);

  const entityIds: string[] = [];

  if (children.length > 0) {
    // Let go first, so nothing lists its children again while they are removed one by one.
    await forgetOnHub(context, id);
  }

  // Not one transaction: a part that fails to go leaves its parent, and the removal is asked again.
  for (const each of order) {
    // eslint-disable-next-line no-await-in-loop -- one way at a time, the device last
    entityIds.push(...(await releaseOne(context, each)));
  }

  return {
    name: device.name,
    kind: device.kind,
    entityIds,
    children: children.map((child) => ({ id: child.id, name: child.name })),
  };
}

/**
 * A virtual device's row, when the id is one.
 *
 * @param context - The request's collaborators.
 * @param id - A device id.
 * @returns Its row, or nothing when the id is not a virtual device's.
 */
async function virtualRowOf(
  context: DevicesContext,
  id: string,
): Promise<
  { readonly id: string; readonly name: string; readonly externalId: string | null } | undefined
> {
  if (!z.uuid().safeParse(id).success) {
    return undefined;
  }

  const { devices } = schema.registry;
  const [row] = await context.db
    .select({ id: devices.id, name: devices.name, externalId: devices.externalId })
    .from(devices)
    .where(and(eq(devices.id, id), eq(devices.source, 'virtual')));

  return row;
}

/**
 * Removes a virtual device that holds no alias any more; the shared "Aliases" one stays.
 *
 * @param context - The request's collaborators.
 * @param row - Its row.
 * @param row.id - Its id.
 * @param row.name - Its name.
 * @param row.externalId - `aliases` for the shared one.
 * @returns What went, for the audit trail: nothing but the device.
 * @throws {ConflictError} For the shared device, or one that still holds aliases.
 */
async function deleteVirtualDevice(
  context: DevicesContext,
  row: { readonly id: string; readonly name: string; readonly externalId: string | null },
): Promise<RemovedDevice> {
  const { devices, entities } = schema.registry;

  if (row.externalId === 'aliases') {
    throw new ConflictError('The shared Aliases device belongs to the platform', {
      details: { id: row.id },
    });
  }

  const held = await context.db
    .select({ entityId: entities.entityId })
    .from(entities)
    .where(eq(entities.deviceId, row.id))
    .orderBy(asc(entities.entityId));

  if (held.length > 0) {
    throw new ConflictError('Move or delete the aliases on this device first', {
      details: { id: row.id, entityIds: held.map((each) => each.entityId) },
    });
  }

  await context.db.delete(devices).where(eq(devices.id, row.id));

  return { name: row.name, kind: 'nebula/virtual', entityIds: [] };
}

/**
 * Removes one way into a device: the hub lets go, then `core` releases the rows.
 *
 * @param context - The request's collaborators.
 * @param id - The instance.
 * @returns The entities released.
 */
async function releaseOne(context: DevicesContext, id: string): Promise<string[]> {
  await forgetOnHub(context, id);

  const released = await busOf(context).request(
    busSubjects.service(CORE_SERVICE, CORE_UNREGISTER_METHOD),
    { integrationId: id },
    unregisterDeviceReplySchema,
    { traceId: context.traceId, timeoutMs: context.timeoutMs },
  );

  return released.entityIds;
}

/**
 * Has the hub stop a device and let go of it.
 *
 * @param context - The request's collaborators.
 * @param id - The device.
 */
async function forgetOnHub(context: DevicesContext, id: string): Promise<void> {
  await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_FORGET_METHOD),
    { integrationId: id },
    forgetReplySchema,
    { traceId: context.traceId, timeoutMs: HUB_CALL_TIMEOUT_MS },
  );
}
