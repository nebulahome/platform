/**
 * Integrations: the vendors the hub offers and what an owner gave each - and the pieces the
 * device paths are built from.
 *
 * The shape of a configuration is the bundle's to declare and this service's to enforce. It is
 * fetched from the hub - the catalogue, one bus request - and applied twice: to what a client
 * sends, before anything is written, and to what is stored, before anything is served. In
 * between, the bundle's constants are added and the values it declared secret are sealed, so
 * that the row is complete and readable except for the one field nobody should read. Devices
 * are written by `services/devices.ts` with exactly these pieces.
 *
 * A vendor's own settings - the API key a cloud vendor asks for once - are kept the same way in
 * a row of their own, and layered under each device twice: when a configuration is tried, and
 * by the hub, when an instance starts. Neither copies them into the device's row, so a changed
 * key changes every device at its next start.
 *
 * The hub is told after every write to a connection. It re-reads the row and matches it, and
 * its answer - where the instance ended up - is what the interface shows. A hub that does not
 * answer does not fail the write: the row is saved and the instance will start with the hub,
 * and the view says so by carrying the state the row has.
 */
import { and, eq, isNotNull, like, or, sql } from 'drizzle-orm';

import type { BusClient } from '@nebulahome/bus';
import {
  ERROR_CODES,
  isNebulaError,
  busSubjects,
  catalogueReplySchema,
  ConflictError,
  HUB_CATALOGUE_METHOD,
  HUB_RELOAD_METHOD,
  HUB_SERVICE,
  HUB_VENDOR_CHANGED_METHOD,
  integrationUpdatesReplySchema,
  integrationVendorViewSchema,
  modelChoicesOf,
  NotFoundError,
  PACKET_MANAGER_METHODS,
  PACKET_MANAGER_SERVICE,
  reloadReplySchema,
  secretKeysOf,
  setupValueSchema,
  ValidationError,
  vendorChangedReplySchema,
  type ConnectionView,
  type IntegrationKind,
  type IntegrationSetup,
  type IntegrationAccountView,
  type IntegrationUpdate,
  type IntegrationVendor,
  type IntegrationVendorConfigUpdate,
  type IntegrationVendorView,
  type JsonObject,
  type ManagedStatus,
  type SetupValueMode,
} from '@nebulahome/contracts';
import { maskSealed, schema, sealSecrets, type Database } from '@nebulahome/db';
import { looksSecret, type PlatformLogger } from '@nebulahome/logging';

import { listAccountViews, requireConnectionAccount } from './accounts.js';
import { requireBus } from './ask-service.js';
import { containerStatusesOf } from './containers.js';

/** Keeps the devices an integration reaches: the ones with a slug (plan D14). */
export const isIntegrationDevice = isNotNull(schema.registry.devices.slug);

/**
 * The columns the database keeps set on every integration device (the
 * `devices_integration_columns` CHECK), typed as set: select them only from rows
 * {@link isIntegrationDevice} keeps. `id` is the slug, the device's public id.
 */
export const integrationDeviceColumns = {
  id: sql<string>`${schema.registry.devices.slug}`,
  kind: sql<string>`${schema.registry.devices.kind}`,
  kindVersion: sql<string>`${schema.registry.devices.kindVersion}`,
  connectionId: sql<string>`${schema.registry.devices.connectionId}`,
  transport: sql<string>`${schema.registry.devices.transport}`,
};

/** The two documents a configuration is made of. */
export type SetupValues = {
  readonly transportConfig: JsonObject;
  readonly options: JsonObject;
};

/** What the write paths need. */
export type IntegrationsContext = {
  readonly db: Database;

  /** Undefined while the broker is unreachable, in which case nothing that needs the hub works. */
  readonly bus: BusClient | undefined;

  /** Seals what a client typed into a secret field. */
  readonly secretsKey: Buffer;

  readonly logger: PlatformLogger;

  /** How long to wait for the hub's catalogue and probe. */
  readonly timeoutMs: number;

  /** The request's trace id, carried onto the bus. */
  readonly traceId: string;

  /** The hub's catalogue, asked once for the whole request: see {@link withCatalogueOnce}. */
  readonly catalogue?: () => Promise<IntegrationVendor[]>;
};

/**
 * How long the hub has to stop an instance and, for a reload, start it again and say where it
 * ended up. Stopping waits for a running identification to end, which the hub cuts short.
 */
export const HUB_CALL_TIMEOUT_MS = 15_000;

/**
 * The same configuration, with anything that looks like a secret taken out.
 *
 * By name rather than by bundle, so a row written by hand - or by a transport this service has
 * never heard of - still has its password withheld. A value the bundle declared secret never
 * reaches this check: it is sealed, and served as a flag.
 *
 * Removed rather than replaced with stars: a placeholder is a value, and a form that sent it
 * back would write the placeholder into the row. What the caller gets is a configuration missing
 * its secrets, and a `PATCH` merges rather than replaces, so leaving them out preserves them.
 *
 * @param config - What the row holds.
 * @returns What is safe to serve.
 */
export function withoutSecrets(config: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(config).filter(([key]) => !looksSecret(key)));
}

/**
 * Whatever a `jsonb` column held, as an object.
 *
 * Drizzle types the column `unknown`, and rightly: the row can hold anything JSON can express,
 * including `null` and a bare number. A configuration that is not an object is a row somebody
 * wrote by hand, and treating it as empty is better than throwing on the page that would have
 * shown them the problem.
 *
 * @param value - What the column held.
 * @returns Its fields, or none.
 */
export function asObject(value: unknown): JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

/**
 * A stored configuration as the interface may see it.
 *
 * A sealed value becomes `{ "$sealed": true }` - the form learns a secret is kept and nothing
 * else - and anything plain with a secret-looking name is removed outright.
 *
 * @param value - What the column held.
 * @returns What is safe to serve.
 */
export function servedConfig(value: unknown): JsonObject {
  const served: JsonObject = {};

  for (const [key, entry] of Object.entries(maskSealed(asObject(value)))) {
    if (isMask(entry) || !looksSecret(key)) {
      served[key] = entry;
    }
  }

  return served;
}

/**
 * Whether a served value is the flag standing in for a sealed secret.
 *
 * @param value - An entry of a masked document.
 * @returns True for `{ "$sealed": true }`.
 */
function isMask(value: unknown): boolean {
  return (
    typeof value === 'object' && value !== null && '$sealed' in value && value.$sealed === true
  );
}

/**
 * The connection a device of a driver is reached through.
 *
 * @param vendor - The driver's vendor.
 * @param driver - The driver.
 * @param connectionId - The connection: a device's row, a candidate's, a request's.
 * @returns The connection.
 * @throws {ValidationError} When no connection of the vendor by that id reaches the driver.
 */
export function connectionOf(
  vendor: IntegrationVendor,
  driver: IntegrationKind,
  connectionId: string,
): ConnectionView {
  const connection = vendor.connections.find(
    (each) => each.id === connectionId && each.driverIds.includes(driver.driverId),
  );

  if (connection === undefined) {
    throw new ValidationError('No connection of the integration by that id reaches that driver', {
      details: { kind: driver.id, connectionId },
    });
  }

  return connection;
}

/**
 * The driver a model is added as through a connection: the first of the connection's drivers
 * that lists it. What a device recognised without a model, or added anyway, is added as - never
 * the driver a candidate guessed.
 *
 * @param vendor - The vendor.
 * @param connection - The connection.
 * @param model - The model picked.
 * @returns The driver.
 * @throws {ValidationError} Naming `model` and listing the connection's models, when none lists it.
 */
export function driverOfModel(
  vendor: IntegrationVendor,
  connection: ConnectionView,
  model: string,
): IntegrationKind {
  const choices = modelChoicesOf(vendor).filter((choice) =>
    connection.driverIds.includes(choice.driverId),
  );
  const driver = connection.driverIds
    .map((driverId) => vendor.drivers.find((each) => each.driverId === driverId))
    .find((each) => choices.some((choice) => choice.kind === each?.id && choice.model === model));

  if (driver === undefined) {
    throw new ValidationError('The model is not one this connection reaches', {
      details: {
        issues: [{ path: 'model', message: 'Not a model of this connection' }],
        choices: choices.map((choice) => choice.model),
      },
    });
  }

  return driver;
}

/**
 * What a device asks, as one declaration: what its connection asks as the transport group, its
 * driver's options as the options group.
 *
 * @param connection - The connection it is reached through.
 * @param driver - Its driver.
 * @returns The declaration {@link validateSetup} and {@link forStorage} read.
 */
export function deviceSetupOf(
  connection: ConnectionView,
  driver: IntegrationKind,
): IntegrationSetup {
  return {
    transport: { constants: connection.constants, fields: connection.fields },
    options: driver.options,
  };
}

/**
 * Whether a vendor's settings ask anything the owner must answer.
 *
 * @param vendor - The vendor.
 * @returns True when `settings.json` has a required field.
 */
function asksForSettings(vendor: IntegrationVendor): boolean {
  return vendor.settings.fields.some((field) => field.isRequired);
}

/**
 * Checks two documents against a declaration.
 *
 * @param setup - What the bundle asks.
 * @param values - What the client sent.
 * @param mode - Whole configuration or change.
 * @param group - What the client called the transport values, for the path of an issue.
 * @returns The values, typed and - for a whole configuration - with declared defaults filled.
 * @throws {ValidationError} With one issue per offending field, its path naming the group, so a
 * form can put the message under the right control.
 */
export function validateSetup(
  setup: IntegrationSetup,
  values: SetupValues,
  mode: SetupValueMode,
  group = 'transportConfig',
): SetupValues {
  const transport = setupValueSchema(setup.transport, mode).safeParse(values.transportConfig);
  const options = setupValueSchema(setup.options, mode).safeParse(values.options);

  if (!transport.success || !options.success) {
    const issues = [
      ...(transport.success ? [] : transport.error.issues.map((issue) => [group, issue] as const)),
      ...(options.success ? [] : options.error.issues.map((issue) => ['options', issue] as const)),
    ].map(([name, issue]) => ({
      path: [name, ...issue.path.map(String)].join('.'),
      message: issue.message,
    }));

    throw new ValidationError('The configuration is not what the bundle asks for', {
      details: { issues },
    });
  }

  return { transportConfig: transport.data, options: options.data };
}

/**
 * Turns validated values into what a row holds.
 *
 * The declaration's constants go in beside them - written by this service and refused from a
 * client, so a row is complete on its own and the bundle stays the only author of its fixed
 * values - and every value declared secret is sealed. A value already sealed is carried
 * through: a change merged over a stored row keeps the row's markers.
 *
 * @param setup - What the bundle asks.
 * @param values - As {@link validateSetup} returned them, possibly merged over a stored row.
 * @param secretsKey - The installation's key.
 * @returns The two documents to store.
 */
export function forStorage(
  setup: IntegrationSetup,
  values: SetupValues,
  secretsKey: Buffer,
): SetupValues {
  return {
    transportConfig: sealSecrets(
      { ...setup.transport.constants, ...values.transportConfig },
      secretKeysOf(setup.transport),
      secretsKey,
    ),
    options: sealSecrets(
      { ...setup.options.constants, ...values.options },
      secretKeysOf(setup.options),
      secretsKey,
    ),
  };
}

/** What the vendor's row holds, as this service reads it. */
export type VendorRow = {
  readonly transportConfig: unknown;
  readonly options: unknown;
  readonly updatedAt: Date;
};

/** What has come in through one vendor. */
export type VendorCounts = {
  readonly devices: number;
  readonly entities: number;
};

/**
 * A vendor as the interface sees it: the catalogue entry with what the owner has done about it.
 *
 * @param vendor - As the hub lists it.
 * @param saved - The vendor's row, when the owner has saved its settings.
 * @param counts - What has come in through it.
 * @param containerStatuses - Where each container it depends on stands, null for one the
 * supervisor did not answer about.
 * @param accounts - The accounts signed in to, for a vendor that has one.
 * @param update - What the integrations index offers it, for a vendor the platform installed.
 * @returns The view.
 */
export function vendorViewOf(
  vendor: IntegrationVendor,
  saved: VendorRow | undefined,
  counts: VendorCounts,
  containerStatuses: readonly (ManagedStatus | null)[] = [],
  accounts: readonly IntegrationAccountView[] = [],
  update?: IntegrationUpdate,
): IntegrationVendorView {
  return integrationVendorViewSchema.parse({
    ...vendor,
    needsSetup: saved === undefined && asksForSettings(vendor),
    isConfigured: saved !== undefined,
    transportConfig: servedConfig(saved?.transportConfig),
    options: servedConfig(saved?.options),
    configuredAt: saved?.updatedAt ?? null,
    deviceCount: counts.devices,
    entityCount: counts.entities,
    containerStatuses,
    accounts,
    // Accounts are per connection now (D29): a vendor needs one when a way in requires it.
    needsAccount:
      vendor.connections.some((connection) => connection.account === 'required') &&
      !accounts.some((account) => account.status === 'connected'),
    needsPackage: vendor.packageProblems.length > 0,
    update:
      update === undefined
        ? null
        : {
            latestVersion: update.latest?.version ?? null,
            hasUpdate: update.hasUpdate,
            hasNewBuild: update.hasNewBuild,
          },
  });
}

/**
 * Checks that a model is one the driver offers.
 *
 * The pick is what the vendor page shows for the row, so a label the bundle never made a
 * choice of - a typo, a model from another driver - is refused rather than written.
 *
 * @param vendor - The vendor, whose drivers say what may be picked.
 * @param kind - Which driver.
 * @param model - What the client picked.
 * @returns The model, as accepted.
 * @throws {ValidationError} Naming the field and listing the choices, when it is not offered.
 */
export function checkModel(vendor: IntegrationVendor, kind: string, model: string): string {
  const choices = modelChoicesOf(vendor)
    .filter((choice) => choice.kind === kind)
    .map((choice) => choice.model);

  if (!choices.includes(model)) {
    throw new ValidationError('The model is not one this driver offers', {
      details: {
        issues: [{ path: 'model', message: `Must be one of ${choices.join(', ')}` }],
        choices,
      },
    });
  }

  return model;
}

/**
 * The vendor half of a kind.
 *
 * @param kind - As `vendor/driver`.
 * @returns The vendor id.
 */
export function vendorIdOf(kind: string): string {
  return kind.split('/')[0] ?? kind;
}

/**
 * The driver half of a kind.
 *
 * @param kind - As `vendor/driver`.
 * @returns The driver id.
 */
export function driverIdOf(kind: string): string {
  return kind.split('/')[1] ?? kind;
}

/**
 * The bus, or the reason there is none.
 *
 * @param context - The request's collaborators.
 * @returns The client.
 * @throws {DeviceUnavailableError} While the broker is unreachable. Nothing below can be done
 * without the hub: it holds the bundles, and the bundles hold the shape of what is being written.
 */
export function busOf(context: IntegrationsContext): BusClient {
  return requireBus(context, { dependency: 'bus' });
}

/**
 * Asks the hub what vendors it has loaded.
 *
 * @param context - The request's collaborators.
 * @param options - How to ask.
 * @param options.waitsForHub - Whether to wait, within the usual time, for a hub that is still
 *   starting; without it the answer is that it is away, at once.
 * @returns Every vendor, with its drivers and what setting up each asks.
 * @throws {DeviceUnavailableError} When the bus is away or the hub does not answer.
 */
export async function listCatalogue(
  context: IntegrationsContext,
  options: { readonly waitsForHub?: boolean } = {},
): Promise<IntegrationVendor[]> {
  if (context.catalogue !== undefined) {
    return context.catalogue();
  }

  const reply = await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_CATALOGUE_METHOD),
    {},
    catalogueReplySchema,
    {
      traceId: context.traceId,
      timeoutMs: context.timeoutMs,
      waitsForService: options.waitsForHub === true,
    },
  );

  return reply.vendors;
}

/**
 * The context with the hub's catalogue asked for once, for every read of it that follows: adding
 * a device reads it to check the kind and again to show the device, and adopting many adds each.
 *
 * @param context - The request's collaborators.
 * @returns The same collaborators, the catalogue kept once it answered; a failure is asked again.
 */
export function withCatalogueOnce<TContext extends IntegrationsContext>(
  context: TContext,
): TContext {
  if (context.catalogue !== undefined) {
    return context;
  }

  let asked: Promise<IntegrationVendor[]> | undefined;

  return {
    ...context,

    /**
     * The catalogue, asked the first time and kept.
     *
     * @returns Every vendor.
     */
    catalogue: async (): Promise<IntegrationVendor[]> => {
      asked ??= listCatalogue(context).catch((error: unknown) => {
        asked = undefined;
        throw error;
      });

      return asked;
    },
  };
}

/** How long after this service the hub may take to be up, in seconds. */
const HUB_START_SECONDS = 60;

/**
 * How grave it is that the hub did not answer. The two start side by side and the hub, which loads
 * every integration, is ready last: at each start it is silent for a moment.
 *
 * @param error - What the request ended with.
 * @returns The level to say it at.
 */
export function levelOfSilence(error: unknown): 'info' | 'warn' {
  const isSilence = isNebulaError(error) && error.code === ERROR_CODES.DEVICE_UNAVAILABLE;

  return isSilence && process.uptime() < HUB_START_SECONDS ? 'info' : 'warn';
}

/**
 * The catalogue, or nothing when the hub is away.
 *
 * For the reads that can do without it: a list of instances is still a list without the
 * drivers' names, and a page that showed nothing because the hub was restarting would be worse
 * than one that showed the ids.
 *
 * @param context - The request's collaborators.
 * @returns Every vendor, or none.
 */
export async function catalogueIfUp(context: IntegrationsContext): Promise<IntegrationVendor[]> {
  if (context.bus === undefined) {
    return [];
  }

  try {
    return await listCatalogue(context);
  } catch (error: unknown) {
    context.logger[levelOfSilence(error)](
      { err: error },
      'The hub did not answer for its catalogue',
    );

    return [];
  }
}

/**
 * One vendor, as the hub lists it.
 *
 * @param context - The request's collaborators.
 * @param vendorId - Which vendor.
 * @returns The vendor.
 * @throws {NotFoundError} When the hub has no such vendor loaded.
 */
export async function vendorOf(
  context: IntegrationsContext,
  vendorId: string,
): Promise<IntegrationVendor> {
  const found = (await listCatalogue(context)).find((each) => each.id === vendorId);

  if (found === undefined) {
    throw new NotFoundError('No bundle is by that vendor', { details: { vendorId } });
  }

  return found;
}

/**
 * One driver and its vendor, as the hub lists them.
 *
 * @param context - The request's collaborators.
 * @param kind - The driver, as `vendor/driver`.
 * @returns Both.
 * @throws {NotFoundError} When the hub has no such driver loaded.
 */
export async function kindOf(
  context: IntegrationsContext,
  kind: string,
): Promise<{ readonly vendor: IntegrationVendor; readonly driver: IntegrationKind }> {
  for (const vendor of await listCatalogue(context)) {
    const driver = vendor.drivers.find((each) => each.id === kind);

    if (driver !== undefined) {
      return { vendor, driver };
    }
  }

  throw new NotFoundError('No bundle has that kind', { details: { kind } });
}

/**
 * Reads one vendor's row.
 *
 * @param db - The database.
 * @param vendorId - Which vendor.
 * @returns The row, or undefined when the owner has saved nothing for it.
 */
export async function vendorRowOf(db: Database, vendorId: string): Promise<VendorRow | undefined> {
  const [row] = await db
    .select({
      transportConfig: schema.registry.integrationVendors.transportConfig,
      options: schema.registry.integrationVendors.options,
      updatedAt: schema.registry.integrationVendors.updatedAt,
    })
    .from(schema.registry.integrationVendors)
    .where(eq(schema.registry.integrationVendors.id, vendorId))
    .limit(1);

  return row;
}

/**
 * Refuses to add a device of a vendor that is not ready for one: a package it needs does not
 * run, the connection requires an account and none is signed in, or nobody has set it up.
 *
 * The setup is only asked of a vendor that asks for something required: for the rest there is
 * nothing to refuse over, and the row is never read.
 *
 * @param context - The request's collaborators.
 * @param vendor - The vendor.
 * @param connection - The connection the device is added through: whether it needs an account.
 * @returns A promise that settles when the vendor is ready for a device.
 * @throws {ConflictError} `needs-package` when a package it needs does not run, naming it;
 * `needs-account`, `needs-setup` when those are missing.
 */
export async function requireVendorSetup(
  context: IntegrationsContext,
  vendor: IntegrationVendor,
  connection: ConnectionView,
): Promise<void> {
  if (vendor.packageProblems.length > 0) {
    throw new ConflictError(vendor.packageProblems.join('; '), {
      details: { vendorId: vendor.id, reason: 'needs-package', problems: vendor.packageProblems },
    });
  }

  await requireConnectionAccount(context, vendor, connection);

  if (!asksForSettings(vendor)) {
    return;
  }

  if ((await vendorRowOf(context.db, vendor.id)) === undefined) {
    throw new ConflictError(`${vendor.name} needs setting up first`, {
      details: { vendorId: vendor.id, reason: 'needs-setup' },
    });
  }
}

/**
 * What each vendor accounts for: its devices, and the entities they expose.
 *
 * Counted the same way packages are, and for the same reason: "what is this thing doing in my
 * house" is answered by how much of the house it accounts for, not by its version string.
 *
 * @param db - The database.
 * @returns The counts, by vendor id.
 */
async function vendorCounts(db: Database): Promise<Map<string, VendorCounts>> {
  const [instances, entities] = await Promise.all([
    db
      .select({ id: schema.registry.devices.id, kind: integrationDeviceColumns.kind })
      .from(schema.registry.devices)
      .where(isIntegrationDevice),
    db
      .select({
        deviceId: schema.registry.entities.deviceId,
        total: sql<number>`count(*)::int`,
      })
      .from(schema.registry.entities)
      // The integration's own entities, not the aliases put on its devices.
      .where(eq(schema.registry.entities.source, 'adapter'))
      .groupBy(schema.registry.entities.deviceId),
  ]);
  const entitiesBy = new Map(entities.map((row) => [row.deviceId, row.total]));
  const counts = new Map<string, VendorCounts>();

  for (const instance of instances) {
    const vendorId = vendorIdOf(instance.kind);
    const current = counts.get(vendorId) ?? { devices: 0, entities: 0 };

    counts.set(vendorId, {
      devices: current.devices + 1,
      entities: current.entities + (entitiesBy.get(instance.id) ?? 0),
    });
  }

  return counts;
}

/** How long the packet-manager has to say what the index offers the installed integrations. */
const AVAILABLE_TIMEOUT_MS = 5000;

/**
 * What the integrations index offers each integration the platform installed.
 *
 * @param context - The request's collaborators.
 * @returns It, by vendor; nothing while the packet-manager cannot be asked.
 */
export async function integrationUpdates(
  context: IntegrationsContext,
): Promise<Map<string, IntegrationUpdate>> {
  if (context.bus === undefined) {
    return new Map();
  }

  try {
    const reply = await context.bus.request(
      busSubjects.service(PACKET_MANAGER_SERVICE, PACKET_MANAGER_METHODS.integrationUpdates),
      {},
      integrationUpdatesReplySchema,
      { traceId: context.traceId, timeoutMs: AVAILABLE_TIMEOUT_MS },
    );

    return new Map(reply.items.map((item) => [item.id, item]));
  } catch (error: unknown) {
    context.logger.debug({ err: error }, 'No integration updates read: the packet-manager is away');

    return new Map();
  }
}

/**
 * Lists every vendor the hub has loaded, with what the owner has done about each.
 *
 * @param context - The request's collaborators.
 * @returns The vendors, in the hub's order.
 * @throws {DeviceUnavailableError} When the bus is away or the hub does not answer.
 */
export async function listVendors(context: IntegrationsContext): Promise<IntegrationVendorView[]> {
  // Every page open reads this as soon as `api` is back after a restart, a moment before the hub is,
  // and has nothing to show without it.
  const catalogue = await listCatalogue(context, { waitsForHub: true });
  const [saved, counts, updates] = await Promise.all([
    context.db
      .select({
        id: schema.registry.integrationVendors.id,
        transportConfig: schema.registry.integrationVendors.transportConfig,
        options: schema.registry.integrationVendors.options,
        updatedAt: schema.registry.integrationVendors.updatedAt,
      })
      .from(schema.registry.integrationVendors),
    vendorCounts(context.db),
    integrationUpdates(context),
  ]);
  const savedBy = new Map(saved.map((row) => [row.id, row]));
  const accounts = await listAccountViews(context.db);

  // Only the vendors that run containers are asked about, all at once: a vendor page waits on
  // the supervisor for a few seconds at most, and a list of plain vendors not at all.
  const statuses = await Promise.all(
    catalogue.map(async (vendor) =>
      containerStatusesOf(context, vendor.id, vendor.containers.length),
    ),
  );

  return catalogue.map((vendor, index) =>
    vendorViewOf(
      vendor,
      savedBy.get(vendor.id),
      counts.get(vendor.id) ?? { devices: 0, entities: 0 },
      statuses[index] ?? [],
      accounts.filter((account) => account.vendorId === vendor.id),
      vendor.origin === 'installed' ? updates.get(vendor.id) : undefined,
    ),
  );
}

/**
 * Reads one vendor, or says it is not there.
 *
 * @param context - The request's collaborators.
 * @param vendorId - Which vendor.
 * @returns The vendor.
 * @throws {NotFoundError} When the hub has no such vendor loaded.
 */
export async function readVendor(
  context: IntegrationsContext,
  vendorId: string,
): Promise<IntegrationVendorView> {
  const found = (await listVendors(context)).find((one) => one.id === vendorId);

  if (found === undefined) {
    throw new NotFoundError('No bundle is by that vendor', { details: { vendorId } });
  }

  return found;
}

/**
 * Asks the hub to match an instance to its row.
 *
 * Best effort. A hub that does not answer - stopped, restarting, mid-scan for fifteen seconds -
 * is logged and left to pick the row up when it next starts; the write it was asked about has
 * already happened and is not undone by a silence.
 *
 * @param context - The request's collaborators.
 * @param id - Which instance.
 * @returns A promise that settles once the hub has answered or been given up on.
 */
export async function reloadOnHub(context: IntegrationsContext, id: string): Promise<void> {
  if (context.bus === undefined) {
    return;
  }

  try {
    await context.bus.request(
      busSubjects.service(HUB_SERVICE, HUB_RELOAD_METHOD),
      { integrationId: id },
      reloadReplySchema,
      { traceId: context.traceId, timeoutMs: HUB_CALL_TIMEOUT_MS },
    );
  } catch (error: unknown) {
    context.logger.warn(
      { integrationId: id, err: error },
      'The hub did not apply the change; it will on its next start',
    );
  }
}

/**
 * Asks the hub to take in a vendor's saved settings: to run the containers it declares with them.
 *
 * @param context - The request's collaborators.
 * @param vendorId - Which vendor.
 * @returns A promise that settles once the hub has answered or been given up on.
 */
async function vendorChangedOnHub(context: IntegrationsContext, vendorId: string): Promise<void> {
  if (context.bus === undefined) {
    return;
  }

  try {
    await context.bus.request(
      busSubjects.service(HUB_SERVICE, HUB_VENDOR_CHANGED_METHOD),
      { vendorId },
      vendorChangedReplySchema,
      { traceId: context.traceId, timeoutMs: HUB_CALL_TIMEOUT_MS },
    );
  } catch (error: unknown) {
    context.logger.warn(
      { vendorId, err: error },
      "The vendor's containers were not handed on; they will be when the hub next starts",
    );
  }
}

/**
 * Saves a vendor's settings and has every instance of it start again with them.
 *
 * Merged over what is stored, as an instance's change is: the form was served the settings
 * with their secrets withheld, and a secret left out keeps its seal. The first save is checked
 * as a whole configuration, so a required key cannot be skipped; a later one as a change.
 *
 * @param context - The request's collaborators.
 * @param vendorId - Which vendor.
 * @param body - What the form collected.
 * @returns The vendor as it now stands.
 * @throws {NotFoundError} When the hub has no such vendor loaded.
 * @throws {ValidationError} When the settings are not what the vendor asks.
 */
export async function updateVendorConfig(
  context: IntegrationsContext,
  vendorId: string,
  body: IntegrationVendorConfigUpdate,
): Promise<IntegrationVendorView> {
  const vendor = await vendorOf(context, vendorId);
  const current = await vendorRowOf(context.db, vendorId);
  // Vendor settings are one group, `settings.json`, kept in the row's transport half.
  const setup: IntegrationSetup = {
    transport: vendor.settings,
    options: { constants: {}, fields: [] },
  };
  const change = validateSetup(
    setup,
    { transportConfig: body.transportConfig ?? {}, options: body.options ?? {} },
    current === undefined ? 'complete' : 'partial',
  );
  const stored = forStorage(
    setup,
    {
      transportConfig: { ...asObject(current?.transportConfig), ...change.transportConfig },
      options: { ...asObject(current?.options), ...change.options },
    },
    context.secretsKey,
  );

  await context.db
    .insert(schema.registry.integrationVendors)
    .values({
      id: vendorId,
      version: vendor.version,
      transportConfig: stored.transportConfig,
      options: stored.options,
    })
    .onConflictDoUpdate({
      target: schema.registry.integrationVendors.id,
      set: {
        version: vendor.version,
        transportConfig: stored.transportConfig,
        options: stored.options,
        updatedAt: new Date(),
      },
    });

  // The containers the vendor declares are made from its settings - an adapter's path - so the
  // hub hands them to the supervisor again first. Best effort: a hub or a supervisor that is away
  // does it when it next starts.
  await vendorChangedOnHub(context, vendorId);

  // Every instance of the vendor runs with the old settings until it starts again, and the
  // owner just changed them because the old ones were wrong.
  // The kind is `vendor/driver`; the vendor id's own `%`, `_` and `\` are escaped for LIKE.
  const instances = await context.db
    .select({ id: integrationDeviceColumns.id })
    .from(schema.registry.devices)
    .where(
      and(
        isIntegrationDevice,
        or(
          eq(schema.registry.devices.kind, vendorId),
          like(schema.registry.devices.kind, `${vendorId.replace(/[\\%_]/gu, '\\$&')}/%`),
        ),
      ),
    );

  await Promise.all(instances.map(async (instance) => reloadOnHub(context, instance.id)));

  return readVendor(context, vendorId);
}
