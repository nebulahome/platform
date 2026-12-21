/**
 * Installing integrations: the Community Hub searched for them, a vendor's bundle installed,
 * updated or reinstalled, and an integration removed with everything that came in through it.
 *
 * The packet-manager is the store: it searches the Hub, downloads and checks the release, and has
 * `hub` load the build. This service relays what it answers, and does what only `api` can before
 * a bundle goes: an integration is removed whole - its devices, the accounts signed in to, its
 * settings - and only then its bundle, so nothing is left in the registry that names a vendor no
 * longer there. A derived entity that reads one of its devices stops the removal before anything
 * is taken, as it stops removing that one device.
 */
import { and, asc, eq, inArray, like } from 'drizzle-orm';

import type { BusClient } from '@nebulahome/bus';
import {
  ConflictError,
  hubDetailSchema,
  integrationInstallReplySchema,
  integrationRemoveReplySchema,
  integrationSearchReplySchema,
  NotFoundError,
  PACKET_MANAGER_METHODS,
  PACKET_MANAGER_SERVICE,
  type HubDetail,
  type HubItemKind,
  type IntegrationInstallReply,
  type IntegrationRemoved,
  type IntegrationSearchReply,
  type HubSearchRequest,
} from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';

import { listAccountViews, signOutAccount } from './accounts.js';
import { askService } from './ask-service.js';
import { deleteDevice, type DevicesContext } from './devices.js';
import {
  catalogueIfUp,
  integrationDeviceColumns,
  listCatalogue,
  type IntegrationsContext,
} from './integrations.js';
import { assertIntegrationTrusted } from './trust.js';

/** How long a search may take: the packet-manager asks the Hub, and maybe reads the index again. */
const SEARCH_TIMEOUT_MS = 30_000;

/** How long the Hub has to say more of one item. */
const DETAIL_TIMEOUT_MS = 20_000;

/** How long an install may take: a download, then `hub` loading the build. */
const INSTALL_TIMEOUT_MS = 900_000;

/** How long removing it may take: `hub` lets go of the vendor, and its containers are stopped. */
const REMOVE_TIMEOUT_MS = 180_000;

/**
 * Asks the packet-manager.
 *
 * @param context - The request's collaborators.
 * @param method - The method.
 * @param payload - What it is asked.
 * @param reply - The reply's schema.
 * @param timeoutMs - How long it may take.
 * @returns Its reply.
 */
async function ask<TReply>(
  context: IntegrationsContext,
  method: (typeof PACKET_MANAGER_METHODS)[keyof typeof PACKET_MANAGER_METHODS],
  payload: unknown,
  reply: Parameters<BusClient['request']>[2] & { parse: (value: unknown) => TReply },
  timeoutMs: number,
): Promise<TReply> {
  return askService(
    context,
    PACKET_MANAGER_SERVICE,
    method,
    payload,
    reply,
    timeoutMs,
  ) as Promise<TReply>;
}

/**
 * Searches the Hub's integrations, and the local integrations folder's.
 *
 * @param context - The request's collaborators.
 * @param request - What to look for, and from which page on.
 * @returns What was found, and why the Hub could not be asked, when it could not.
 */
export async function searchIntegrations(
  context: IntegrationsContext,
  request: HubSearchRequest,
): Promise<IntegrationSearchReply> {
  return ask(
    context,
    PACKET_MANAGER_METHODS.integrationSearch,
    request,
    integrationSearchReplySchema,
    SEARCH_TIMEOUT_MS,
  );
}

/**
 * What the Hub says of one package or integration beyond its search row.
 *
 * @param context - The request's collaborators.
 * @param kind - Which the Hub lists.
 * @param id - The item.
 * @returns What it says.
 * @throws {NotFoundError} When the Hub does not list it.
 */
export async function readHubDetail(
  context: IntegrationsContext,
  kind: HubItemKind,
  id: string,
): Promise<HubDetail> {
  return ask(
    context,
    PACKET_MANAGER_METHODS.hubDetail,
    { kind, id },
    hubDetailSchema,
    DETAIL_TIMEOUT_MS,
  );
}

/**
 * Installs, updates or reinstalls an integration's bundle, once the owner trusts its publisher
 * when the release asks it (`trust.ts`).
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @param version - A release; the newest that fits when not said.
 * @param requestedBy - Who asked.
 * @param trustPublisher - Whether the owner said they trust the publisher.
 * @returns What was done, and the build `hub` runs.
 * @throws {ConflictError} When no release fits, the owner's trust is needed and not given
 *   (`trust-required`), or the build did not load.
 */
export async function installIntegration(
  context: IntegrationsContext,
  vendorId: string,
  version: string | undefined,
  requestedBy: string | undefined,
  trustPublisher = false,
): Promise<IntegrationInstallReply> {
  await assertIntegrationTrusted(context, vendorId, version, trustPublisher);

  return ask(
    context,
    PACKET_MANAGER_METHODS.integrationInstall,
    {
      vendorId,
      ...(version === undefined ? {} : { version }),
      ...(requestedBy === undefined ? {} : { requestedBy }),
    },
    integrationInstallReplySchema,
    INSTALL_TIMEOUT_MS,
  );
}

/**
 * Removes an integration the platform installed, and everything that came in through it: its
 * devices, the accounts signed in to, its settings - then its bundle, and the containers it ran.
 *
 * Asked again after a removal that was cut short, it does what was left to do: the bundle may be
 * gone while the accounts and the settings are still there.
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @param isDataRemoved - Whether what its containers kept goes too.
 * @returns How many devices and accounts went with it.
 * @throws {ConflictError} For a vendor under development, which the platform did not install,
 *   and while a derived entity reads one of its devices; nothing is removed then.
 * @throws {NotFoundError} When the platform did not install it.
 */
export async function removeIntegration(
  context: DevicesContext,
  vendorId: string,
  isDataRemoved = false,
): Promise<IntegrationRemoved> {
  const vendor = (await catalogueIfUp(context)).find((each) => each.id === vendorId);

  if (vendor?.origin === 'development') {
    throw new ConflictError(
      `${vendor.name} is a copy under development, not installed: it cannot be removed`,
      { details: { vendorId, reason: 'built-in' } },
    );
  }

  const devices = await context.db
    .select({
      id: integrationDeviceColumns.id,
      rowId: schema.registry.devices.id,
      linkedTo: schema.registry.devices.linkedTo,
    })
    .from(schema.registry.devices)
    .where(like(schema.registry.devices.kind, `${vendorId}/%`));
  const deviceIds = devices.map((device) => device.id);
  const rowIds = new Set(devices.map((device) => device.rowId));
  // A way into a device removed here goes with that device: asked again, it would not be found.
  const holderIds = devices
    .filter((device) => device.linkedTo === null || !rowIds.has(device.linkedTo))
    .map((device) => device.id);

  await assertNotReadByAliases(context, vendorId, deviceIds);

  for (const id of holderIds) {
    try {
      // One after another: each asks `hub` and `core`, and a failure stops the rest.
      // eslint-disable-next-line no-await-in-loop -- see above
      await deleteDevice(context, id);
    } catch (error: unknown) {
      // A part already went with its parent, removed earlier in this loop.
      if (!(error instanceof NotFoundError)) {
        throw error;
      }
    }
  }

  const accounts = await listAccountViews(context.db, vendorId);

  for (const account of accounts) {
    try {
      // eslint-disable-next-line no-await-in-loop -- one session at a time, best effort
      await signOutAccount(context, vendorId, account.id);
    } catch (error: unknown) {
      context.logger.warn(
        { err: error, vendorId, accountId: account.id },
        'An account was not signed out at its cloud; its row is deleted anyway',
      );
    }
  }

  let isRestartNeeded = false;
  let missing: NotFoundError | null = null;

  try {
    const removed = await ask(
      context,
      PACKET_MANAGER_METHODS.integrationRemove,
      { vendorId, isDataRemoved },
      integrationRemoveReplySchema,
      REMOVE_TIMEOUT_MS,
    );

    ({ isRestartNeeded } = removed);
  } catch (error: unknown) {
    // Asked of a hub that must answer now: a copy under development, which it could not name
    // before, is not what is left of a removal.
    if (
      !(error instanceof NotFoundError) ||
      (await listCatalogue(context)).some((each) => each.id === vendorId)
    ) {
      throw error;
    }

    missing = error;
  }

  // Once the packet-manager has let it go: a removal it refused keeps the owner's accounts and
  // settings for the integration still installed.
  const deletedAccounts = await context.db
    .delete(schema.registry.integrationAccounts)
    .where(eq(schema.registry.integrationAccounts.vendorId, vendorId))
    .returning({ id: schema.registry.integrationAccounts.id });
  const deletedSettings = await context.db
    .delete(schema.registry.integrationVendors)
    .where(eq(schema.registry.integrationVendors.id, vendorId))
    .returning({ id: schema.registry.integrationVendors.id });

  // Nothing of it anywhere: it never was here.
  if (
    missing !== null &&
    deviceIds.length + deletedAccounts.length + deletedSettings.length === 0
  ) {
    throw missing;
  }

  return { devices: deviceIds.length, accounts: accounts.length, isRestartNeeded };
}

/**
 * Refuses to remove an integration while a derived entity reads one of its devices' entities: the
 * same refusal removing one of those devices gives, made before anything is taken.
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @param deviceIds - Its devices.
 * @throws {ConflictError} Naming the entities an alias still reads.
 */
async function assertNotReadByAliases(
  context: DevicesContext,
  vendorId: string,
  deviceIds: readonly string[],
): Promise<void> {
  if (deviceIds.length === 0) {
    return;
  }

  const read = await context.db
    .selectDistinct({ entityId: schema.registry.entities.entityId })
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
        inArray(schema.registry.devices.slug, [...deviceIds]),
        eq(schema.registry.entities.source, 'adapter'),
      ),
    )
    .orderBy(asc(schema.registry.entities.entityId));

  if (read.length > 0) {
    throw new ConflictError("Aliases still read this integration's devices", {
      details: { vendorId, entityIds: read.map((row) => row.entityId) },
    });
  }
}
