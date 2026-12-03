/**
 * The devices the hub heard announce themselves, and adopting one.
 *
 * The hub holds the list; `api` reads it and adds what the owner adopts. Adopting is adding a
 * device - the same `createDevice`, the same checks against the bundle, the same reload - with
 * the answers discovery already has filled in: the driver, the model, the address. What the owner
 * decides comes from the body; what the device said comes from the hub, read again at the moment
 * of adopting, so a client can neither adopt a device as another kind nor point it elsewhere.
 *
 * One thing is added beyond a device typed in by hand: the id the device reported, written as
 * the one identification must find. An adopted Shelly at an address that changed hands in the
 * meantime is then refused by the hub rather than silently taken over.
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
  suggestDeviceId,
  ValidationError,
  type DeviceCreate,
  type DeviceView,
  type DiscoveredDevice,
  type DiscoverReply,
  type DiscoveryAdopt,
  type DiscoveryAdoptManyReply,
  type DiscoveryDismissRequest,
  type JsonObject,
} from '@nebulahome/contracts';
import { openSecrets } from '@nebulahome/db';

import { createDevice, type DevicesContext } from './devices.js';
import { busOf, withCatalogueOnce, type IntegrationsContext } from './integrations.js';

/** What adopting a device adds, and which device identification must find. */
export type Adoption = {
  readonly create: DeviceCreate;

  /** The id the device reported, or null when it keeps its id until it is set up. */
  readonly expectedExternalId: string | null;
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
 * Composes what adopting a device adds, out of what the device said and what the owner decided.
 *
 * @param candidate - What discovery heard.
 * @param body - What the owner decided.
 * @param judged - What the vendor's judge gave the device beyond what it lists - a key it knows -
 * secrets open; empty when none spoke for it.
 * @returns The device to add, and which device identification must find.
 * @throws {ValidationError} When the model cannot be decided.
 */
export function adoptionOf(
  candidate: DiscoveredDevice,
  body: DiscoveryAdopt,
  judged: JsonObject = {},
): Adoption {
  return {
    create: {
      id: body.id,
      kind: candidate.kind,
      model: modelOf(candidate, body.model),
      name: body.name,
      ...(body.icon === undefined ? {} : { icon: body.icon }),

      // The candidate's last: what the device announced it is reached at is not the body's to
      // change, and the body fills only what discovery could not - a token, a password.
      transportConfig: { ...body.transportConfig, ...candidate.transportConfig, ...judged },
      options: body.options,
      isEnabled: true,
      ...(body.areaId === undefined ? {} : { areaId: body.areaId }),
      tagIds: body.tagIds,
    },
    expectedExternalId: candidate.externalId,
  };
}

/**
 * Reads what the hub proposes.
 *
 * @param context - The request's collaborators.
 * @returns Every device heard and not yet added.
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
 * Reads what the vendor's judge gave one found device beyond what it lists, secrets opened. Asked
 * only of a device the platform adds on its own: nothing else has a judge's answer.
 *
 * @param context - The request's collaborators.
 * @param candidate - The device found.
 * @returns The configuration; empty for a device the owner adopts.
 * @throws {DeviceUnavailableError} When the bus is not reachable or the hub did not answer.
 */
async function judgedOn(context: DevicesContext, candidate: DiscoveredDevice): Promise<JsonObject> {
  if (candidate.adoption !== 'automatic') {
    return {};
  }

  const reply = await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_CONFIG_METHOD),
    { id: candidate.id },
    discoveredConfigReplySchema,
    { traceId: context.traceId },
  );

  return openSecrets(reply.transportConfig, context.secretsKey);
}

/**
 * Lists what the hub proposes, or nothing when it is not there to ask.
 *
 * A page that shows the proposals is a page that shows everything else too; a hub that is
 * restarting must not turn it into an error.
 *
 * @param context - The request's collaborators.
 * @returns Every device heard and not yet added; none when the hub did not answer.
 */
export async function listDiscovered(context: IntegrationsContext): Promise<DiscoveredDevice[]> {
  if (context.bus === undefined) {
    return [];
  }

  try {
    return await discoveredOn(context);
  } catch (error: unknown) {
    context.logger.warn({ err: error }, 'The hub did not answer for what it discovered');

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
 * Adopts one discovered device.
 *
 * @param context - The request's collaborators.
 * @param candidateId - Which device, as the hub listed it.
 * @param body - What the owner decided.
 * @returns The device added, and the candidate it was adopted from.
 * @throws {NotFoundError} When the hub no longer proposes that device.
 * @throws {ConflictError} When the vendor still needs setting up, or a device already has the id.
 * @throws {ValidationError} When the model cannot be decided, or what the driver asks is missing.
 * @throws {DeviceUnavailableError} When the hub cannot be asked.
 */
export async function adoptDiscovered(
  context: DevicesContext,
  candidateId: string,
  body: DiscoveryAdopt,
): Promise<{ readonly device: DeviceView; readonly candidate: DiscoveredDevice }> {
  const candidate = (await discoveredOn(context)).find((each) => each.id === candidateId);

  if (candidate === undefined) {
    throw new NotFoundError('The hub does not propose that device, or no longer does', {
      details: { candidateId },
    });
  }

  const adoption = adoptionOf(candidate, body, await judgedOn(context, candidate));
  const device = await createDevice(context, adoption.create, {
    expectedExternalId: adoption.expectedExternalId,
    connectionId: candidate.connectionId,
  });

  return { device, candidate };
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
 * @param takenIds - The device ids already in use.
 * @returns What became of each.
 * @throws {DeviceUnavailableError} When the hub cannot be asked.
 */
export async function adoptMany(
  caller: DevicesContext,
  ids: readonly string[],
  takenIds: readonly string[],
): Promise<DiscoveryAdoptManyReply['items']> {
  // One catalogue for every device added, rather than two questions to the hub for each.
  const context = withCatalogueOnce(caller);
  const candidates = await discoveredOn(context);
  const taken = new Set(takenIds);
  const results: DiscoveryAdoptManyReply['items'] = [];

  for (const id of ids) {
    const candidate = candidates.find((each) => each.id === id);

    if (candidate === undefined) {
      results.push({ id, deviceId: null, name: null, error: 'It is no longer found' });
      continue;
    }

    const name = adoptedNameOf(candidate);
    const deviceId = suggestDeviceId(candidate.vendorId, name, [...taken]);

    try {
      const adoption = adoptionOf(
        candidate,
        discoveryAdoptSchema.parse({ id: deviceId, name }),
        // eslint-disable-next-line no-await-in-loop -- one at a time, like the device it is for
        await judgedOn(context, candidate),
      );
      // eslint-disable-next-line no-await-in-loop -- one at a time, each taking an id the next cannot
      const device = await createDevice(context, adoption.create, {
        expectedExternalId: adoption.expectedExternalId,
        connectionId: candidate.connectionId,
      });

      taken.add(device.id);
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
