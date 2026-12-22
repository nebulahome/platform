/**
 * The candidates the hub has - devices heard on the network, recognised in the wizard, listed by
 * an account or a gateway, handed over by a broker - and adopting one (ROOT
 * PLAN_INTEGRATIONS_V2.md §5.8).
 *
 * The hub holds the list; `api` reads it and adds what the owner adopts, through the same
 * `addDevice` "Add it anyway" uses. What the owner decides comes from the body; what the device
 * said - its connection, its driver, its address - comes from the hub, read again at the moment of
 * adopting, so a client can neither adopt a device as another kind nor point it elsewhere.
 *
 * One thing is added beyond a device added anyway: the id the device reported, written as the one
 * identification must find. An adopted Shelly at an address that changed hands in the meantime
 * is then refused by the hub rather than silently taken over.
 */
import {
  busSubjects,
  discoveredConfigReplySchema,
  discoveredReplySchema,
  discoverReplySchema,
  discoveryAdoptSchema,
  discoveryDismissReplySchema,
  duplicateOf,
  HUB_DISCOVER_METHOD,
  HUB_DISCOVERED_CONFIG_METHOD,
  HUB_DISCOVERED_METHOD,
  HUB_DISCOVERY_DISMISS_METHOD,
  HUB_SERVICE,
  NotFoundError,
  ValidationError,
  type ConnectionView,
  type DeviceView,
  type DiscoveredDevice,
  type DiscoverReply,
  type DiscoveryAdopt,
  type DiscoveryAdoptManyReply,
  type DiscoveryDismissRequest,
  type IntegrationKind,
  type IntegrationVendor,
  type JsonObject,
} from '@nebulahome/contracts';

import { addDevice, checkedForStorage, type DevicesContext } from './devices.js';
import {
  busOf,
  connectionOf,
  deviceSetupOf,
  driverOfModel,
  forStorage,
  validateSetup,
  vendorOf,
  withCatalogueOnce,
  type IntegrationsContext,
  type SetupValues,
  levelOfSilence,
} from './integrations.js';

/** The driver and connection a candidate is adopted through, and the model it is added as. */
export type Adoption = {
  readonly driver: IntegrationKind;
  readonly connection: ConnectionView;
  readonly model: string;
};

/** A candidate adopted: the new device's id, driver and model, and the device as it now stands. */
export type Adopted = {
  readonly deviceId: string;
  readonly kind: string;
  readonly model: string;

  /** For a second way in, the device it joined: one way into a linked device reads as it. */
  readonly device: DeviceView;
};

/**
 * Decides the model a device is adopted as.
 *
 * @param candidate - What discovery heard.
 * @param picked - What the owner picked, if anything.
 * @returns The model.
 * @throws {ValidationError} When the pick is not one the device could be, or the device named a
 * family and nothing was picked from it.
 */
function modelOf(candidate: DiscoveredDevice, picked: string | undefined): string {
  const choices = candidate.modelChoices;
  const model =
    picked ?? candidate.model ?? (choices.length === 1 ? (choices[0] ?? undefined) : undefined);

  if (model === undefined || !choices.includes(model)) {
    throw new ValidationError('Pick which of the models the device is', {
      details: {
        issues: [{ path: 'model', message: `Must be one of ${choices.join(', ')}` }],
        choices,
      },
    });
  }

  return model;
}

/**
 * Decides what a candidate is adopted as: its connection, its model, and the driver of that
 * model. A candidate recognised without a model names a driver only as a guess (the connection's
 * first), so the model picked decides it then; one recognised with a model keeps its driver.
 *
 * @param vendor - The candidate's vendor.
 * @param candidate - What was recognised.
 * @param picked - The model the owner picked, if any.
 * @returns The driver, the connection and the model.
 * @throws {ValidationError} When the model cannot be decided, or the candidate's connection does
 * not reach its driver.
 * @throws {NotFoundError} When the vendor no longer has the candidate's connection or driver.
 */
export function adoptionOf(
  vendor: IntegrationVendor,
  candidate: DiscoveredDevice,
  picked: string | undefined,
): Adoption {
  const model = modelOf(candidate, picked);
  const connection = vendor.connections.find((each) => each.id === candidate.connectionId);
  const driver =
    connection === undefined
      ? undefined
      : candidate.model === null
        ? driverOfModel(vendor, connection, model)
        : vendor.drivers.find((each) => each.id === candidate.kind);

  if (connection === undefined || driver === undefined) {
    throw new NotFoundError('The integration no longer has what the device was found through', {
      details: { connectionId: candidate.connectionId, kind: candidate.kind },
    });
  }

  return { driver, connection: connectionOf(vendor, driver, connection.id), model };
}

/**
 * Whether the hub keeps what a candidate is added with: one recognised in the wizard, whose
 * typed values it holds, or one the platform adds, whose vendor's judge or account gave it more
 * than it lists. Such a candidate is added with exactly that, never with what a client sends.
 *
 * @param candidate - The candidate.
 * @returns True when the hub keeps it.
 */
function isHeldByHub(candidate: DiscoveredDevice): boolean {
  return candidate.adoption === 'automatic' || candidate.origin === 'typed';
}

/**
 * Splits what the hub listed of a found device: the connection's own keys, which are checked as
 * fields, and the rest - a part's `part`, a printer's serial - the hub's, kept as listed.
 *
 * @param listed - The candidate's listed configuration.
 * @param transport - The connection's constants and fields.
 * @param transport.constants - What it sets beside the fields.
 * @param transport.fields - What it asks.
 * @returns Both halves.
 */
export function splitListed(
  listed: JsonObject,
  transport: { readonly constants: JsonObject; readonly fields: readonly { key: string }[] },
): { readonly asked: JsonObject; readonly kept: JsonObject } {
  const own = new Set([
    ...transport.fields.map((field) => field.key),
    ...Object.keys(transport.constants),
  ]);
  const entries = Object.entries(listed);

  return {
    asked: Object.fromEntries(entries.filter(([key]) => own.has(key))),
    kept: Object.fromEntries(entries.filter(([key]) => !own.has(key))),
  };
}

/**
 * Reads what the hub keeps of a candidate beyond what it lists, its secrets sealed.
 *
 * @param context - The request's collaborators.
 * @param candidate - The candidate.
 * @returns The values.
 * @throws {DeviceUnavailableError} When the bus is not reachable or the hub did not answer.
 */
async function heldOn(context: DevicesContext, candidate: DiscoveredDevice): Promise<JsonObject> {
  const reply = await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_CONFIG_METHOD),
    { id: candidate.id },
    discoveredConfigReplySchema,
    { traceId: context.traceId },
  );

  return reply.transportConfig;
}

/**
 * Adopts one candidate the hub still has.
 *
 * What the hub keeps of a candidate is stored as the hub sealed it, trusted as the hub's own:
 * the connection's constants and a module's values are not fields a client could send, so only
 * the options are checked. A device heard on the network is added with what it listed and what
 * the owner filled in, both checked.
 *
 * @param context - The request's collaborators, the catalogue asked once.
 * @param candidate - The candidate.
 * @param body - What the owner decided.
 * @returns The new device's id, driver and model, and the device as it now stands.
 */
async function adoptCandidate(
  context: DevicesContext,
  candidate: DiscoveredDevice,
  body: DiscoveryAdopt,
): Promise<Adopted> {
  const vendor = await vendorOf(context, candidate.vendorId);
  const { driver, connection, model } = adoptionOf(vendor, candidate, body.model);
  let stored: SetupValues;

  if (isHeldByHub(candidate)) {
    if (Object.keys(body.transportConfig).length > 0) {
      throw new ValidationError('The hub keeps what this device is reached with', {
        details: { issues: [{ path: 'transportConfig', message: 'Not taken for this device' }] },
      });
    }

    const setup = deviceSetupOf(connection, driver);
    const { options } = validateSetup(
      { transport: { constants: {}, fields: [] }, options: setup.options },
      { transportConfig: {}, options: body.options },
      'complete',
    );

    stored = forStorage(
      setup,
      {
        transportConfig: { ...candidate.transportConfig, ...(await heldOn(context, candidate)) },
        options,
      },
      context.secretsKey,
    );
  } else {
    // The candidate's last: what the device announced it is reached at is not the body's to
    // change, and the body fills only what discovery could not - a token, a password. What the
    // hub listed beyond the connection's fields - a part's `part`, a printer's serial - is the
    // hub's, not a client's: it is kept as listed, and the fields are checked.
    const { asked, kept } = splitListed(
      candidate.transportConfig,
      deviceSetupOf(connection, driver).transport,
    );
    const checked = checkedForStorage(
      context,
      connection,
      driver,
      { transportConfig: { ...body.transportConfig, ...asked }, options: body.options },
      'transportConfig',
    );

    stored = { ...checked, transportConfig: { ...kept, ...checked.transportConfig } };
  }

  const added = await addDevice(context, {
    vendor,
    driver,
    connection,
    model,
    details: body,
    stored,
    expectedExternalId: candidate.externalId,
    asTwinOf: body.asTwinOf,
  });

  return { ...added, kind: driver.id, model };
}

/**
 * Reads what the hub proposes, candidates typed in the wizard among them.
 *
 * @param context - The request's collaborators.
 * @returns Every candidate not yet added.
 * @throws {DeviceUnavailableError} When the bus is not reachable or the hub did not answer.
 */
async function discoveredOn(context: IntegrationsContext): Promise<DiscoveredDevice[]> {
  const reply = await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_METHOD),
    {},
    discoveredReplySchema,
    { traceId: context.traceId },
  );

  return reply.items;
}

/**
 * Lists what the hub proposes, or nothing when it is not there to ask.
 *
 * A page that shows the proposals is a page that shows everything else too; a hub that is
 * restarting must not turn it into an error.
 *
 * A candidate recognised in the wizard (`isListed: false`) is not listed: it is the wizard's to
 * adopt, by its id, and the Found list and the platform's own adding never see it.
 *
 * @param context - The request's collaborators.
 * @returns Every device heard and not yet added; none when the hub did not answer.
 */
export async function listDiscovered(context: IntegrationsContext): Promise<DiscoveredDevice[]> {
  if (context.bus === undefined) {
    return [];
  }

  try {
    return (await discoveredOn(context)).filter((candidate) => candidate.isListed);
  } catch (error: unknown) {
    context.logger[levelOfSilence(error)](
      { err: error },
      'The hub did not answer for what it discovered',
    );

    return [];
  }
}

/**
 * Asks the hub to look for one vendor's devices now.
 *
 * Answered once the hub has asked the network, not once the network has answered: devices arrive
 * over the next seconds, each one a `discovery` event on the live channel, which is where a page
 * waiting for them hears of them.
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @returns The vendor being looked for and for how long; nothing when the vendor cannot be found
 * on the network, or the hub's discovery is off.
 * @throws {DeviceUnavailableError} When the bus is not reachable or the hub did not answer.
 */
export async function requestScan(
  context: IntegrationsContext,
  vendorId: string,
): Promise<DiscoverReply> {
  return busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_DISCOVER_METHOD),
    { vendorId },
    discoverReplySchema,
    { traceId: context.traceId },
  );
}

/**
 * Adopts one candidate: heard on the network, recognised in the wizard, or listed by an account.
 *
 * @param caller - The request's collaborators.
 * @param candidateId - Which, as the hub listed it.
 * @param body - What the owner decided.
 * @returns The new device's id, driver and model, the device as it now stands - for a second way
 * in, the device it joined - and the candidate it was adopted from.
 * @throws {NotFoundError} When the hub no longer proposes that device.
 * @throws {ConflictError} When the vendor still needs setting up, or the hardware is in the house.
 * @throws {ValidationError} When the model cannot be decided, or what the driver asks is missing.
 * @throws {DeviceUnavailableError} When the hub cannot be asked.
 */
export async function adoptDiscovered(
  caller: DevicesContext,
  candidateId: string,
  body: DiscoveryAdopt,
): Promise<Adopted & { readonly candidate: DiscoveredDevice }> {
  const context = withCatalogueOnce(caller);
  const candidate = (await discoveredOn(context)).find((each) => each.id === candidateId);

  if (candidate === undefined) {
    throw new NotFoundError('The hub does not propose that device, or no longer does', {
      details: { candidateId },
    });
  }

  return { ...(await adoptCandidate(context, candidate, body)), candidate };
}

/**
 * What one vendor found on the network and the house does not have, set aside or not.
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @returns Its found devices the owner adds, oldest first; none when the hub is away.
 */
export async function foundOf(
  context: IntegrationsContext,
  vendorId: string,
): Promise<DiscoveredDevice[]> {
  // Listed ones only (`listDiscovered`): a candidate typed in the wizard is not found.
  return (await listDiscovered(context)).filter(
    (candidate) => candidate.vendorId === vendorId && candidate.adoption === 'owner',
  );
}

/**
 * Sets found devices aside, or brings them back.
 *
 * @param context - The request's collaborators.
 * @param request - Which, and which way.
 * @returns How many the hub still had.
 * @throws {DeviceUnavailableError} When the hub cannot be asked.
 */
export async function dismissDiscovered(
  context: IntegrationsContext,
  request: DiscoveryDismissRequest,
): Promise<number> {
  const reply = await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_DISCOVERY_DISMISS_METHOD),
    request,
    discoveryDismissReplySchema,
    { traceId: context.traceId },
  );

  return reply.changed;
}

/**
 * The name a found device is adopted under in one step: its model, which is what the owner
 * recognises before naming it.
 *
 * @param candidate - The device found.
 * @returns The name.
 */
export function adoptedNameOf(candidate: DiscoveredDevice): string {
  const name = candidate.model ?? candidate.name?.trim() ?? '';

  return (name === '' ? candidate.driverId : name).slice(0, 128);
}

/**
 * Adopts several found devices at once, each named after its model, in no room: the owner names
 * them and puts them in rooms on the Devices page.
 *
 * @param caller - The request's collaborators.
 * @param ids - The found devices.
 * @returns What became of each.
 * @throws {DeviceUnavailableError} When the hub cannot be asked.
 */
export async function adoptMany(
  caller: DevicesContext,
  ids: readonly string[],
): Promise<DiscoveryAdoptManyReply['items']> {
  // One catalogue for every device added, rather than two questions to the hub for each.
  const context = withCatalogueOnce(caller);
  const candidates = await discoveredOn(context);
  const results: DiscoveryAdoptManyReply['items'] = [];

  for (const id of ids) {
    const candidate = candidates.find((each) => each.id === id);

    if (candidate === undefined) {
      results.push({ id, deviceId: null, name: null, error: 'It is no longer found' });
      continue;
    }

    const name = adoptedNameOf(candidate);

    try {
      // eslint-disable-next-line no-await-in-loop -- one at a time, each taking an id the next cannot
      const { device } = await adoptCandidate(
        context,
        candidate,
        discoveryAdoptSchema.parse({ name }),
      );

      results.push({ id, deviceId: device.id, name: device.name, error: null });
    } catch (error: unknown) {
      const duplicate = duplicateOf(error);

      // Already in the house - found again while it was added: nothing to add, and nothing wrong.
      if (duplicate !== undefined) {
        context.logger.info(
          { candidateId: id, deviceId: duplicate.duplicateOf.id },
          'A found device is already in the house',
        );
        results.push({
          id,
          deviceId: duplicate.duplicateOf.id,
          name: duplicate.duplicateOf.name,
          error: null,
        });
        continue;
      }

      results.push({
        id,
        deviceId: null,
        name,
        error: (error instanceof Error ? error.message : String(error)).slice(0, 2048),
      });
    }
  }

  return results;
}
