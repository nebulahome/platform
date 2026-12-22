/**
 * Every call the library section makes, one function per endpoint.
 *
 * As in `settings/api.ts`, each names the contract schema its answer must satisfy rather than
 * declaring a response type here. A type written in this file could agree with the server today
 * and stop agreeing after a deployment, and nothing would say so.
 */
import { z } from 'zod';

import {
  activityEntrySchema,
  type aliasCreateSchema,
  aliasDeleteResultSchema,
  aliasDetailSchema,
  aliasFileSchema,
  aliasListItemSchema,
  aliasActionRunSchema,
  aliasSetupChangeSchema,
  type aliasTestRequestSchema,
  aliasValueSetSchema,
  aliasViewSchema,
  aliasVirtualDeviceSchema,
  areaViewSchema,
  automationHouseSchema,
  automationRunSchema,
  automationTestReplySchema,
  automationViewSchema,
  deviceRemovalSchema,
  deviceViewSchema,
  discoveredReplySchema,
  discoverReplySchema,
  entityCommandResponseSchema,
  entityViewSchema,
  iconsResponseSchema,
  iconViewSchema,
  integrationVendorViewSchema,
  sceneOutcomeSchema,
  sceneRunSchema,
  sceneUsersSchema,
  sceneViewSchema,
  stateHistoryPointSchema,
  tagViewSchema,
  telemetryPointSchema,
  tileCacheStatusSchema,
  tilePrefetchResultSchema,
  webhookCallSchema,
  webhookViewSchema,
  type ActivityEntry,
  type AliasDetail,
  type AliasFile,
  type AliasListItem,
  type AliasActionRun,
  type AliasSetupChange,
  type AliasUpdate,
  type AliasValueSet,
  type AliasView,
  type AliasVirtualDevice,
  type AreaCreate,
  type AreaUpdate,
  type AreaView,
  type AutomationCreate,
  type AutomationHouse,
  type AutomationRun,
  type AutomationTestReply,
  type AutomationTestRequest,
  type AutomationUpdate,
  type AutomationView,
  type CapabilityName,
  type DeviceCreate,
  type DeviceUpdate,
  type DeviceRemoval,
  type DeviceView,
  type DiscoveredDevice,
  type DiscoverReply,
  type DiscoveryAdopt,
  type EntityCommandResponse,
  type EntityUpdate,
  type EntityView,
  type IconCreate,
  type IconUpdate,
  type IconView,
  type IntegrationVendorConfigUpdate,
  type IntegrationVendorView,
  type JsonObject,
  type SceneCreate,
  type SceneOutcome,
  type SceneRun,
  type SceneTryRequest,
  type SceneUpdate,
  type SceneUsers,
  type SceneView,
  type StateHistoryPoint,
  type TagCreate,
  type TagUpdate,
  type TagView,
  type Target,
  type TelemetryPoint,
  type TelemetryResolution,
  type TileCacheStatus,
  type TilePrefetchResult,
  type WebhookCall,
  type WebhookView,
  IDEMPOTENCY_KEY_HEADER,
  MAX_PAGE_LIMIT,
  pageSchema,
  accountSignOutReplySchema,
  pairingStepSchema,
  triggerAutomationReplySchema,
  type PairingStep,
  type TriggerAutomationReply,
} from '@nebulahome/contracts';

import { apiRequest, collectionSchema } from '@/lib/api-client';

/**
 * Lists every automation, with the document each one stores.
 *
 * @param signal - Cancels the request.
 * @returns Every automation, alphabetically.
 */
export async function fetchAutomations(signal?: AbortSignal): Promise<AutomationView[]> {
  const { items } = await apiRequest('/automations', collectionSchema(automationViewSchema), {
    signal,
  });

  return items;
}

/**
 * Reads one automation, with its latest run.
 *
 * @param automationId - Which.
 * @param signal - Cancels the request.
 * @returns The automation.
 */
export async function fetchAutomation(
  automationId: string,
  signal?: AbortSignal,
): Promise<AutomationView> {
  return apiRequest(`/automations/${automationId}`, automationViewSchema, {
    signal,
  });
}

/**
 * Reads one page of an automation's runs, newest first, each with its trace.
 *
 * @param automationId - Which.
 * @param limit - How many.
 * @param signal - Cancels the request.
 * @param cursor - Where the page starts: the last page's `nextCursor`; the newest when not given.
 * @returns The page.
 */
export async function fetchAutomationRuns(
  automationId: string,
  limit: number,
  signal?: AbortSignal,
  cursor?: string,
): Promise<{ readonly items: AutomationRun[]; readonly nextCursor?: string | undefined }> {
  const after = cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`;

  return apiRequest(
    `/automations/${automationId}/runs?limit=${String(limit)}${after}`,
    pageSchema(automationRunSchema),
    { signal },
  );
}

/**
 * Lists every automation's webhooks, with their calls of the last day and their last call.
 *
 * @param signal - Cancels the request.
 * @returns The webhooks.
 */
export async function fetchWebhooks(signal?: AbortSignal): Promise<WebhookView[]> {
  const { items } = await apiRequest('/webhooks', z.object({ items: z.array(webhookViewSchema) }), {
    signal,
  });

  return items;
}

/**
 * Reads one page of the calls webhook addresses received, newest first.
 *
 * @param query - The filter, as the query string: `since=24h&where=any`.
 * @param signal - Cancels the request.
 * @returns The page.
 */
export async function fetchWebhookCalls(
  query: string,
  signal?: AbortSignal,
): Promise<{ readonly items: WebhookCall[]; readonly nextCursor?: string | undefined }> {
  return apiRequest(`/webhooks/calls?${query}`, pageSchema(webhookCallSchema), {
    signal,
  });
}

/**
 * Runs an automation now: the saved version, through its mode and its checks.
 *
 * @param automationId - Which.
 * @returns The run's id, and whether it started.
 */
export async function triggerAutomation(automationId: string): Promise<TriggerAutomationReply> {
  return apiRequest(`/automations/${automationId}/trigger`, triggerAutomationReplySchema, {
    method: 'POST',
  });
}

/**
 * Reads what the automation editor needs of the house: its time zone and where it stands.
 *
 * @param signal - Cancels the request.
 * @returns The zone and the position, null when the house has none.
 */
export async function fetchAutomationHouse(signal?: AbortSignal): Promise<AutomationHouse> {
  return apiRequest('/automations/house', automationHouseSchema, {
    signal,
  });
}

/**
 * Tries one block of the automation being edited, as the editor holds it: an action runs now,
 * a condition is checked now, a trigger says whether it holds or when it next fires.
 *
 * @param request - The block and the test's id.
 * @returns What the test found.
 */
export async function testAutomationBlock(
  request: AutomationTestRequest,
): Promise<AutomationTestReply> {
  return apiRequest('/automations/test', automationTestReplySchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Stops a test still going.
 *
 * @param testId - Which.
 * @returns Whether there was one to stop.
 */
export async function cancelAutomationTest(testId: string): Promise<boolean> {
  const reply = await apiRequest(
    `/automations/test/${testId}/cancel`,
    z.object({ wasRunning: z.boolean() }),
    { method: 'POST' },
  );

  return reply.wasRunning;
}

/**
 * Creates an automation.
 *
 * @param request - What to create.
 * @returns The automation as it now stands.
 */
export async function createAutomation(request: AutomationCreate): Promise<AutomationView> {
  return apiRequest('/automations', automationViewSchema, { method: 'POST', body: request });
}

/**
 * Changes an automation.
 *
 * Turning one on and rewriting it are the same call, because they are the same row.
 *
 * @param automationId - Which one.
 * @param request - The fields to change.
 * @returns The automation as it now stands.
 */
export async function updateAutomation(
  automationId: string,
  request: AutomationUpdate,
): Promise<AutomationView> {
  return apiRequest(`/automations/${automationId}`, automationViewSchema, {
    method: 'PATCH',
    body: request,
  });
}

/**
 * Deletes an automation.
 *
 * @param automationId - Which one.
 * @returns The automation as it was.
 */
export async function deleteAutomation(automationId: string): Promise<AutomationView> {
  return apiRequest(`/automations/${automationId}`, automationViewSchema, { method: 'DELETE' });
}

/**
 * Lists every scene, with what it sets.
 *
 * @param signal - Cancels the request.
 * @returns Every scene.
 */
export async function fetchScenes(signal?: AbortSignal): Promise<SceneView[]> {
  const { items } = await apiRequest('/scenes', collectionSchema(sceneViewSchema), {
    signal,
  });

  return items;
}

/**
 * Reads one scene.
 *
 * @param sceneId - Which.
 * @param signal - Cancels the request.
 * @returns The scene.
 */
export async function fetchScene(sceneId: string, signal?: AbortSignal): Promise<SceneView> {
  return apiRequest(`/scenes/${sceneId}`, sceneViewSchema, { signal });
}

/**
 * Creates a scene.
 *
 * @param request - What to create.
 * @returns The scene as it now stands.
 */
export async function createScene(request: SceneCreate): Promise<SceneView> {
  return apiRequest('/scenes', sceneViewSchema, { method: 'POST', body: request });
}

/**
 * Changes a scene.
 *
 * Sending `members` replaces the whole set: the server does not merge by entity.
 *
 * @param sceneId - Which one.
 * @param request - The fields to change.
 * @returns The scene as it now stands.
 */
export async function updateScene(sceneId: string, request: SceneUpdate): Promise<SceneView> {
  return apiRequest(`/scenes/${sceneId}`, sceneViewSchema, {
    method: 'PATCH',
    body: request,
  });
}

/**
 * Deletes a scene.
 *
 * @param sceneId - Which one.
 * @returns The scene as it was.
 */
export async function deleteScene(sceneId: string): Promise<SceneView> {
  return apiRequest(`/scenes/${sceneId}`, sceneViewSchema, { method: 'DELETE' });
}

/**
 * Applies a scene as it is saved.
 *
 * @param sceneId - Which one.
 * @returns How it went, entity by entity.
 */
export async function applyScene(sceneId: string): Promise<SceneRun> {
  return apiRequest(`/scenes/${sceneId}/apply`, sceneRunSchema, { method: 'POST' });
}

/**
 * Reads one page of the times a scene was applied, newest first.
 *
 * @param sceneId - Which.
 * @param limit - How many.
 * @param signal - Cancels the request.
 * @param cursor - Where the page starts: the last page's `nextCursor`; the newest when not given.
 * @returns The page.
 */
export async function fetchSceneRuns(
  sceneId: string,
  limit: number,
  signal?: AbortSignal,
  cursor?: string,
): Promise<{ readonly items: SceneRun[]; readonly nextCursor?: string | undefined }> {
  const after = cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`;

  return apiRequest(
    `/scenes/${sceneId}/runs?limit=${String(limit)}${after}`,
    pageSchema(sceneRunSchema),
    { signal },
  );
}

/**
 * Reads what applies a scene, of what the person may read.
 *
 * @param sceneId - Which.
 * @param signal - Cancels the request.
 * @returns The automations and the aliases, by name.
 */
export async function fetchSceneUsers(sceneId: string, signal?: AbortSignal): Promise<SceneUsers> {
  return apiRequest(`/scenes/${sceneId}/users`, sceneUsersSchema, { signal });
}

/**
 * Sends some members of a scene to the house, saved or not, and keeps nothing of it.
 *
 * @param request - Every member as it stands, and the keys of those to send.
 * @returns How it went, entity by entity.
 */
export async function tryScene(request: SceneTryRequest): Promise<SceneOutcome> {
  return apiRequest('/scenes/try', sceneOutcomeSchema, { method: 'POST', body: request });
}

/**
 * Lists every device: where each stands, what it is called, what it exposes.
 *
 * @param signal - Cancels the request.
 * @returns Every device.
 */
export async function fetchDevices(signal?: AbortSignal): Promise<DeviceView[]> {
  const { items } = await apiRequest('/devices', collectionSchema(deviceViewSchema), {
    signal,
  });

  return items;
}

/**
 * Reads one device: for one reached two ways, whether each way answers now and the readings it
 * suggests linking.
 *
 * @param deviceId - The device, by its id or the id of a way into it.
 * @param signal - Cancels the request.
 * @returns The device.
 */
export async function fetchDevice(deviceId: string, signal?: AbortSignal): Promise<DeviceView> {
  return apiRequest(`/devices/${encodeURIComponent(deviceId)}`, deviceViewSchema, {
    signal,
  });
}

/**
 * Adds a device by hand - "Add it anyway" - through one of its vendor's connections, as the
 * connection's driver of the model picked. The server makes its id from its name.
 *
 * @param request - The vendor and connection, the model, the name, the icon and what the form
 * collected.
 * @returns The device as it now stands, its state as the hub reported it.
 */
export async function createDevice(request: DeviceCreate): Promise<DeviceView> {
  return apiRequest('/devices', deviceViewSchema, { method: 'POST', body: request });
}

/**
 * Starts changing a device's connection: the hub checks the same hardware answers at the new
 * values, and the server saves them when it does. A pairing flow, carried on by its id.
 *
 * @param deviceId - The device.
 * @param values - What changed; a blank keeps what the device has.
 * @returns The first step: connected and saved, a question, something to do elsewhere, or why
 * it failed.
 */
export async function beginConnectionEdit(
  deviceId: string,
  values: JsonObject,
): Promise<PairingStep> {
  return apiRequest(`/devices/${deviceId}/connection/pairing`, pairingStepSchema, {
    method: 'POST',
    body: { values },
  });
}

/**
 * Starts recognising a device through one of its vendor's connections: the hub reaches what was
 * typed and asks it what it is. A pairing flow, carried on by its id.
 *
 * @param vendorId - The vendor.
 * @param connectionId - The connection.
 * @param values - The connection's fields, as typed.
 * @param fromAccount - The fields taken from a signed-in account instead, field key to account id.
 * @param account - The account the device is reached with, for a connection that has one.
 * @returns The first step: recognised, a question, something to do elsewhere, or why it failed.
 */
export async function beginConnectionPairing(
  vendorId: string,
  connectionId: string,
  values: JsonObject,
  fromAccount: Readonly<Record<string, string>> = {},
  account: string | null = null,
): Promise<PairingStep> {
  return apiRequest(
    `/integrations/vendors/${vendorId}/connections/${connectionId}/pairing`,
    pairingStepSchema,
    {
      method: 'POST',
      body: { values, fromAccount, ...(account === null ? {} : { account }) },
    },
  );
}

/**
 * Changes a device: its name, icon, room, tags and options. Its connection is changed through
 * {@link beginConnectionEdit}.
 *
 * `options` is merged by the server rather than replacing what is there, which is what lets a
 * form that was served them without their secrets save without deleting them.
 *
 * @param deviceId - Which one.
 * @param request - The fields to change.
 * @returns The device as it now stands.
 */
export async function updateDevice(deviceId: string, request: DeviceUpdate): Promise<DeviceView> {
  return apiRequest(`/devices/${deviceId}`, deviceViewSchema, { method: 'PATCH', body: request });
}

/**
 * Removes a device: the hub stops listening for it and its entities go with it.
 *
 * @param deviceId - Which one.
 * @returns A promise that settles once it is gone.
 */
export async function deleteDevice(deviceId: string): Promise<void> {
  await apiRequest(`/devices/${deviceId}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Asks what removing some devices would do: the devices that go - their parts too - what stops
 * working until pointed elsewhere, and the aliases that block it. Nothing is removed.
 *
 * @param deviceIds - The devices.
 * @param signal - Cancels the request.
 * @returns What the removal would do.
 */
export async function previewDeviceRemoval(
  deviceIds: readonly string[],
  signal?: AbortSignal,
): Promise<DeviceRemoval> {
  return apiRequest('/devices/removal-preview', deviceRemovalSchema, {
    method: 'POST',
    body: { deviceIds },
    signal,
  });
}

/**
 * Lists the devices the hub found on the network and nobody has added yet: the ones for the owner
 * to adopt. A device its vendor adds on its own is left out - it is being added, not proposed -
 * and so is one recognised in the add wizard, which is the wizard's to adopt.
 *
 * @param signal - Cancels the request.
 * @returns Every device found for the owner to adopt, oldest first; none when the hub is away.
 */
export async function fetchDiscovered(signal?: AbortSignal): Promise<DiscoveredDevice[]> {
  const { items } = await apiRequest('/discovery', discoveredReplySchema, {
    signal,
  });

  return items.filter((item) => item.adoption === 'owner' && item.isListed);
}

/**
 * Asks the hub to look for one vendor's devices on the network now, rather than at its next pass.
 *
 * @param vendorId - The vendor.
 * @returns The vendor being looked for, and for how long; nothing when the hub is not looking.
 * What is found arrives over those seconds, each device a `discovery` event on the live channel.
 */
export async function scanNetwork(vendorId: string): Promise<DiscoverReply> {
  return apiRequest('/discovery/scan', discoverReplySchema, {
    method: 'POST',
    body: { vendorId },
  });
}

/**
 * Adds a device the hub found, with what it found filled in.
 *
 * @param candidateId - Which device, as the list named it.
 * @param request - What the owner decided: the name, the icon, the room, the tags, and whatever
 * the driver asks that discovery could not fill.
 * @returns The device as it now stands.
 */
export async function adoptDiscovered(
  candidateId: string,
  request: DiscoveryAdopt,
): Promise<DeviceView> {
  return apiRequest(`/discovery/${candidateId}/adopt`, deviceViewSchema, {
    method: 'POST',
    body: request,
  });
}

/** What a page of the icon catalogue is asked for. */
export type IconsRequest = {
  /** What was typed; blank for the catalogue in its own order. */
  readonly q?: string;

  /** The ids a page shows, in one request. */
  readonly ids?: readonly string[];

  /** How many at most. */
  readonly limit?: number;
};

/**
 * Reads a page of the icon catalogue: a search, or the icons some rows show.
 *
 * @param request - What to ask for.
 * @param signal - Cancels the request.
 * @returns The icons, closest match first, or in the order the ids were asked.
 */
export async function fetchIcons(request: IconsRequest, signal?: AbortSignal): Promise<IconView[]> {
  const query = new URLSearchParams();

  if (request.ids !== undefined && request.ids.length > 0) {
    query.set('ids', request.ids.join(','));
  } else if (request.q !== undefined && request.q !== '') {
    query.set('q', request.q);
  }

  if (request.limit !== undefined) {
    query.set('limit', String(request.limit));
  }

  const suffix = query.size === 0 ? '' : `?${query.toString()}`;
  const { items } = await apiRequest(`/icons${suffix}`, iconsResponseSchema, {
    signal,
  });

  return items;
}

/**
 * Adds a custom icon from an uploaded drawing.
 *
 * @param request - The id, the name, the keywords, the file and the frame it was fitted in.
 * @returns The icon as the catalogue now serves it.
 */
export async function createIcon(request: IconCreate): Promise<IconView> {
  return apiRequest('/icons', iconViewSchema, { method: 'POST', body: request });
}

/**
 * Changes an icon: a built-in one's drawing or keywords, a custom one's anything.
 *
 * @param iconId - Which icon.
 * @param request - What to change.
 * @returns The icon as the catalogue now serves it.
 */
export async function updateIcon(iconId: string, request: IconUpdate): Promise<IconView> {
  return apiRequest(`/icons/${iconId}`, iconViewSchema, { method: 'PATCH', body: request });
}

/**
 * Removes a custom icon, or puts a built-in icon's original drawing back.
 *
 * @param iconId - Which icon.
 * @returns A promise that settles once it is gone.
 */
export async function deleteIcon(iconId: string): Promise<void> {
  await apiRequest(`/icons/${iconId}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Changes what an entity is called, what it is drawn as, or the tags on it.
 *
 * @param entityId - Which one, by its address.
 * @param request - The fields to change.
 * @returns The entity as it now stands.
 */
export async function updateEntity(entityId: string, request: EntityUpdate): Promise<EntityView> {
  return apiRequest(`/entities/${encodeURIComponent(entityId)}`, entityViewSchema, {
    method: 'PATCH',
    body: request,
  });
}

/**
 * Reads one entity, with its state as last recorded.
 *
 * @param entityId - Which one, by its address.
 * @param signal - Cancels the request.
 * @returns The entity.
 */
export async function fetchEntity(entityId: string, signal?: AbortSignal): Promise<EntityView> {
  return apiRequest(`/entities/${encodeURIComponent(entityId)}`, entityViewSchema, {
    signal,
  });
}

/**
 * Makes a key no other command will carry.
 *
 * From `getRandomValues` rather than `randomUUID`: the second exists only in a secure context,
 * and a house reached at `http://192.168.1.20` is not one - the button would fail exactly where
 * the interface is used most.
 *
 * @returns 32 hexadecimal characters.
 */
function newIdempotencyKey(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Commands one capability of one entity.
 *
 * Every call carries an idempotency key of its own, so a retry of this request - a proxy that
 * resends, a reply that was lost - is recognised by the server as the same press rather than a
 * second one. Two presses of the same button are two calls, and two commands.
 *
 * @param entityId - Which entity, by its address.
 * @param capability - Which of its capabilities.
 * @param command - The command and its arguments, e.g. `{ command: 'set_level', level: 40 }`.
 * @returns The acknowledgement: the adapter took it, not that the device has done it.
 */
export async function commandEntity(
  entityId: string,
  capability: CapabilityName,
  command: JsonObject,
): Promise<EntityCommandResponse> {
  return apiRequest(
    `/entities/${encodeURIComponent(entityId)}/capabilities/${capability}/commands`,
    entityCommandResponseSchema,
    {
      method: 'POST',
      body: { command },
      headers: { [IDEMPOTENCY_KEY_HEADER]: newIdempotencyKey() },
    },
  );
}

/** A window of history to read. */
export type HistoryWindow = {
  /** The entity to read. */
  readonly entityId: string;

  /** The inclusive start. */
  readonly from: Date;

  /** The exclusive end. */
  readonly to: Date;
};

/** How many pages of history one read follows at most: a chart has no use for more. */
const HISTORY_PAGE_CAP = 4;

/**
 * Follows a paginated history endpoint, newest first, up to {@link HISTORY_PAGE_CAP} pages.
 *
 * @param path - The endpoint below `/api/v1`.
 * @param query - Its query, without the cursor.
 * @param item - What one entry looks like.
 * @param signal - Cancels the reads.
 * @returns What the pages held, oldest first.
 */
async function readHistoryPages<TItem extends z.ZodType>(
  path: string,
  query: URLSearchParams,
  item: TItem,
  signal: AbortSignal | undefined,
): Promise<z.output<TItem>[]> {
  const items: z.output<TItem>[] = [];
  let cursor: string | undefined;
  let pages = 0;

  do {
    const page = new URLSearchParams(query);

    page.set('limit', String(MAX_PAGE_LIMIT));

    if (cursor !== undefined) {
      page.set('cursor', cursor);
    }

    // Sequential by nature: each page's cursor is only known once the page before it has come.
    // eslint-disable-next-line no-await-in-loop -- see above
    const answer = await apiRequest(`${path}?${page.toString()}`, pageSchema(item), {
      signal,
    });

    items.push(...answer.items);
    cursor = answer.nextCursor;
    pages += 1;
  } while (cursor !== undefined && pages < HISTORY_PAGE_CAP);

  return items.reverse();
}

/**
 * Reads the recorded changes of an entity's state over a window.
 *
 * @param window - Which entity, and when.
 * @param signal - Cancels the reads.
 * @returns The changes, oldest first.
 */
export async function fetchStateHistory(
  window: HistoryWindow,
  signal?: AbortSignal,
): Promise<StateHistoryPoint[]> {
  const query = new URLSearchParams({
    entityId: window.entityId,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
  });

  return readHistoryPages('/history/state', query, stateHistoryPointSchema, signal);
}

/** One page of a device's activity, and where the next begins. */
export type ActivityPage = {
  readonly items: ActivityEntry[];

  /** Pass back to read the next, older page; absent on the last. */
  readonly nextCursor: string | undefined;
};

/** How many changes one page of a device's activity holds. */
export const ACTIVITY_PAGE_SIZE = 40;

/**
 * Reads one page of what changed on a device, newest first.
 *
 * @param deviceId - The device.
 * @param cursor - Where the previous page ended; absent for the newest.
 * @param signal - Cancels the read.
 * @returns The page.
 */
export async function fetchDeviceActivity(
  deviceId: string,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<ActivityPage> {
  const query = new URLSearchParams({ limit: String(ACTIVITY_PAGE_SIZE) });

  if (cursor !== undefined) {
    query.set('cursor', cursor);
  }

  const page = await apiRequest(
    `/devices/${encodeURIComponent(deviceId)}/activity?${query.toString()}`,
    pageSchema(activityEntrySchema),
    { signal },
  );

  return { items: page.items, nextCursor: page.nextCursor };
}

/**
 * Reads the latest changes of a target, newest first: what a dashboard's activity card lists.
 *
 * @param target - What to follow: one entity, several entities, an area (including floors and the
 *   house), or a tag, with optional domain and exclusions.
 * @param limit - How many changes.
 * @param signal - Cancels the request.
 * @returns The changes.
 */
export async function fetchActivity(
  target: Target,
  limit: number,
  signal?: AbortSignal,
): Promise<ActivityPage['items']> {
  const query = new URLSearchParams({ limit: String(limit), kind: target.kind });

  switch (target.kind) {
    case 'entity':
      query.set('entityId', target.entityId);
      break;
    case 'entities':
      query.set('entityIds', target.entityIds.join(','));
      if (target.domain !== undefined) {
        query.set('domain', target.domain);
      }
      break;
    case 'area':
      query.set('areaKey', target.areaKey);
      if (target.domain !== undefined) {
        query.set('domain', target.domain);
      }
      if (target.exclude.length > 0) {
        query.set('exclude', target.exclude.join(','));
      }
      break;
    case 'tag':
      query.set('tagKey', target.tagKey);
      if (target.domain !== undefined) {
        query.set('domain', target.domain);
      }
      if (target.exclude.length > 0) {
        query.set('exclude', target.exclude.join(','));
      }
      break;
  }

  const page = await apiRequest(`/activity?${query.toString()}`, pageSchema(activityEntrySchema), {
    signal,
  });

  return page.items;
}

/**
 * Reads an entity's numeric readings over a window, at a resolution.
 *
 * @param window - Which entity, and when.
 * @param resolution - Every reading, or buckets of a minute, an hour or a day.
 * @param signal - Cancels the reads.
 * @returns The readings or buckets, oldest first.
 */
export async function fetchTelemetry(
  window: HistoryWindow,
  resolution: TelemetryResolution,
  signal?: AbortSignal,
): Promise<TelemetryPoint[]> {
  const query = new URLSearchParams({
    entityId: window.entityId,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
    resolution,
  });

  return readHistoryPages('/history/telemetry', query, telemetryPointSchema, signal);
}

/**
 * Lists every area: the house, its floors, their rooms.
 *
 * @param signal - Cancels the request.
 * @returns Every area, in the order the owner arranged.
 */
export async function fetchAreas(signal?: AbortSignal): Promise<AreaView[]> {
  const response = await apiRequest('/areas', collectionSchema(areaViewSchema), {
    signal,
  });

  return response.items;
}

/**
 * Creates the house, a floor or a room.
 *
 * @param request - The kind, the name, the parent for a floor or a room, and the rest.
 * @returns The area, with nothing in it yet.
 */
export async function createArea(request: AreaCreate): Promise<AreaView> {
  return apiRequest('/areas', areaViewSchema, { method: 'POST', body: request });
}

/**
 * Renames, redraws or moves an area.
 *
 * @param areaId - Which one.
 * @param request - What changes.
 * @returns The area as it now stands.
 */
export async function updateArea(areaId: string, request: AreaUpdate): Promise<AreaView> {
  return apiRequest(`/areas/${areaId}`, areaViewSchema, { method: 'PATCH', body: request });
}

/**
 * Removes an area and everything under it.
 *
 * @param areaId - Which one.
 * @returns A promise that settles once it is gone.
 */
export async function deleteArea(areaId: string): Promise<void> {
  await apiRequest(`/areas/${areaId}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Says how much of the map around the house is on disk.
 *
 * @param houseId - The house.
 * @param signal - Cancels the request.
 * @returns How many tiles the buffer has, and how many are on disk.
 */
export async function fetchTileStatus(
  houseId: string,
  signal?: AbortSignal,
): Promise<TileCacheStatus> {
  return apiRequest(`/areas/${houseId}/tiles`, tileCacheStatusSchema, {
    signal,
  });
}

/**
 * Fetches the map around the house onto the server's disk.
 *
 * @param houseId - The house.
 * @returns What the fetch did.
 */
export async function prefetchTiles(houseId: string): Promise<TilePrefetchResult> {
  return apiRequest(`/areas/${houseId}/tiles`, tilePrefetchResultSchema, { method: 'POST' });
}

/**
 * Lists every tag, with how many devices and entities carry each.
 *
 * @param signal - Cancels the request.
 * @returns Every tag, alphabetically.
 */
export async function fetchTags(signal?: AbortSignal): Promise<TagView[]> {
  const response = await apiRequest('/tags', collectionSchema(tagViewSchema), {
    signal,
  });

  return response.items;
}

/**
 * Creates a tag from a name and a colour.
 *
 * @param request - The name and the colour.
 * @returns The tag, on nothing yet.
 */
export async function createTag(request: TagCreate): Promise<TagView> {
  return apiRequest('/tags', tagViewSchema, { method: 'POST', body: request });
}

/**
 * Renames or recolours a tag.
 *
 * @param tagId - Which one.
 * @param request - The new name, the new colour, or both.
 * @returns The tag as it now stands.
 */
export async function updateTag(tagId: string, request: TagUpdate): Promise<TagView> {
  return apiRequest(`/tags/${tagId}`, tagViewSchema, { method: 'PATCH', body: request });
}

/**
 * Removes a tag from everything, and deletes it.
 *
 * @param tagId - Which one.
 * @returns A promise that settles once it is gone.
 */
export async function deleteTag(tagId: string): Promise<void> {
  await apiRequest(`/tags/${tagId}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Lists every entity the caller may see, with its current state.
 *
 * The endpoint pages; this reads every page, because the callers - the devices table, the
 * entity picker - want the whole registry and the registry of a house fits in memory many times
 * over. What is kept live afterwards is the channel's business, not another request's.
 *
 * @param signal - Cancels the request.
 * @returns Every entity.
 */
export async function fetchEntities(signal?: AbortSignal): Promise<EntityView[]> {
  const items: EntityView[] = [];
  let cursor: string | undefined;

  do {
    const query = new URLSearchParams({ limit: String(MAX_PAGE_LIMIT), includeHidden: 'true' });

    if (cursor !== undefined) {
      query.set('cursor', cursor);
    }

    // Sequential by nature: each page's cursor is only known once the page before it has come.
    // eslint-disable-next-line no-await-in-loop -- see above
    const page = await apiRequest(`/entities?${query.toString()}`, pageSchema(entityViewSchema), {
      signal,
    });

    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== undefined);

  return items;
}

/**
 * Lists every alias, as the list shows them.
 *
 * @param signal - Cancels the request.
 * @returns Every alias, by name.
 */
export async function fetchAliases(signal?: AbortSignal): Promise<AliasListItem[]> {
  const { items } = await apiRequest('/aliases', collectionSchema(aliasListItemSchema), {
    signal,
  });

  return items;
}

/**
 * Reads one alias whole, with what it reads and what uses it.
 *
 * @param aliasId - Which one.
 * @param signal - Cancels the request.
 * @returns The alias, its inputs, its users and whether code can be changed now.
 */
export async function fetchAlias(aliasId: string, signal?: AbortSignal): Promise<AliasDetail> {
  return apiRequest(`/aliases/${aliasId}`, aliasDetailSchema, {
    signal,
  });
}

/**
 * Lists the virtual devices an alias can go on, the shared one first.
 *
 * @param signal - Cancels the request.
 * @returns The devices.
 */
export async function fetchAliasDevices(signal?: AbortSignal): Promise<AliasVirtualDevice[]> {
  const { items } = await apiRequest(
    '/aliases/devices',
    collectionSchema(aliasVirtualDeviceSchema),
    { signal },
  );

  return items;
}

/**
 * Reads the changes made to an alias's setup.
 *
 * @param aliasId - Which one.
 * @param days - How far back.
 * @param signal - Cancels the request.
 * @returns The changes, newest first.
 */
export async function fetchAliasSetupHistory(
  aliasId: string,
  days: number,
  signal?: AbortSignal,
): Promise<AliasSetupChange[]> {
  const { items } = await apiRequest(
    `/aliases/${aliasId}/setup-history?days=${String(days)}`,
    collectionSchema(aliasSetupChangeSchema),
    { signal },
  );

  return items;
}

/**
 * The runs of an alias's actions over the last days, newest first.
 *
 * @param aliasId - The alias.
 * @param days - How far back.
 * @param signal - Cancels the read.
 * @returns The runs, with who sent each and their steps.
 */
export async function fetchAliasActionRuns(
  aliasId: string,
  days: number,
  signal?: AbortSignal,
): Promise<AliasActionRun[]> {
  const { items } = await apiRequest(
    `/aliases/${aliasId}/action-runs?days=${String(days)}`,
    collectionSchema(aliasActionRunSchema),
    { signal },
  );

  return items;
}

/**
 * Creates an alias: every required part starts Stored unless parts are given.
 *
 * @param request - What to create.
 * @returns The alias as it now stands.
 */
export async function createAlias(request: z.input<typeof aliasCreateSchema>): Promise<AliasView> {
  return apiRequest('/aliases', aliasViewSchema, { method: 'POST', body: request });
}

/**
 * Changes an alias; its type and entity id never change.
 *
 * @param aliasId - Which one.
 * @param request - The fields to change.
 * @returns The alias as it now stands.
 */
export async function updateAlias(aliasId: string, request: AliasUpdate): Promise<AliasView> {
  return apiRequest(`/aliases/${aliasId}`, aliasViewSchema, { method: 'PATCH', body: request });
}

/**
 * Puts a value in one stored part of an alias, at once: what no command sets.
 *
 * @param aliasId - Which alias.
 * @param part - The part's key.
 * @param value - Its new value.
 * @returns The value it holds now.
 */
export async function setAliasValue(
  aliasId: string,
  part: string,
  value: AliasValueSet['value'],
): Promise<AliasValueSet> {
  return apiRequest(`/aliases/${aliasId}/values/${part}`, aliasValueSetSchema, {
    method: 'PUT',
    body: { value },
  });
}

/**
 * Tests a block of an alias's action as it is being written, saved or not.
 *
 * @param request - The block, and the test's id.
 * @returns What the test found.
 */
export async function testAliasBlock(
  request: z.input<typeof aliasTestRequestSchema>,
): Promise<AutomationTestReply> {
  return apiRequest('/aliases/test', automationTestReplySchema, { method: 'POST', body: request });
}

/**
 * Stops a test of an alias's action still going.
 *
 * @param testId - Which.
 * @returns Whether there was one to stop.
 */
export async function cancelAliasTest(testId: string): Promise<boolean> {
  const reply = await apiRequest(
    `/aliases/test/${testId}/cancel`,
    z.object({ wasRunning: z.boolean() }),
    { method: 'POST' },
  );

  return reply.wasRunning;
}

/**
 * Makes a copy of an alias under another name.
 *
 * @param aliasId - Which one.
 * @param name - The copy's name.
 * @returns The copy.
 */
export async function duplicateAlias(aliasId: string, name: string): Promise<AliasView> {
  return apiRequest(`/aliases/${aliasId}/duplicate`, aliasViewSchema, {
    method: 'POST',
    body: { name },
  });
}

/**
 * Deletes an alias and its entity.
 *
 * @param aliasId - Which one.
 * @returns What used it, which now stops working.
 */
export async function deleteAlias(
  aliasId: string,
): Promise<z.output<typeof aliasDeleteResultSchema>> {
  return apiRequest(`/aliases/${aliasId}`, aliasDeleteResultSchema, { method: 'DELETE' });
}

/**
 * Reads some aliases, or all, as one file.
 *
 * @param ids - Which ones; every alias when empty.
 * @returns The file.
 */
export async function exportAliases(ids: readonly string[] = []): Promise<AliasFile> {
  const query = ids.length === 0 ? '' : `?ids=${ids.join(',')}`;

  return apiRequest(`/aliases/export${query}`, aliasFileSchema);
}

/**
 * Brings the picked aliases of a file into the house.
 *
 * @param request - The file, the keys picked and the entities to read instead of missing ones.
 * @param request.file - The file.
 * @param request.picks - The keys of the aliases to bring in.
 * @param request.replacements - What to read instead of entities this house has not got.
 * @returns The aliases created and those replaced.
 */
export async function importAliases(request: {
  readonly file: AliasFile;
  readonly picks: readonly string[];
  readonly replacements: Readonly<Record<string, string>>;
}): Promise<{ created: AliasView[]; replaced: AliasView[] }> {
  return apiRequest(
    '/aliases/import',
    z.object({ created: z.array(aliasViewSchema), replaced: z.array(aliasViewSchema) }),
    { method: 'POST', body: request },
  );
}

/**
 * Lists the vendors the hub has loaded, with their drivers, what each asks, and what the owner
 * has done about each.
 *
 * @param signal - Cancels the request.
 * @returns Every vendor. Fails with the hub's absence when it is not reachable: the grid cannot
 * be built without it, and saying so is better than an empty page.
 */
export async function fetchVendors(signal?: AbortSignal): Promise<IntegrationVendorView[]> {
  const { items } = await apiRequest(
    '/integrations/vendors',
    collectionSchema(integrationVendorViewSchema),
    { signal },
  );

  return items;
}

/**
 * Reads one vendor.
 *
 * @param vendorId - Which vendor.
 * @param signal - Cancels the request.
 * @returns The vendor, with its drivers and what the owner has done about it.
 */
export async function fetchVendor(
  vendorId: string,
  signal?: AbortSignal,
): Promise<IntegrationVendorView> {
  return apiRequest(`/integrations/vendors/${vendorId}`, integrationVendorViewSchema, {
    signal,
  });
}

/**
 * Saves what every device of a vendor shares.
 *
 * Merged by the server over what is stored, so a secret the form was not served is kept.
 *
 * @param vendorId - Which vendor.
 * @param request - The values its form collected.
 * @returns The vendor as it now stands.
 */
export async function updateVendorConfig(
  vendorId: string,
  request: IntegrationVendorConfigUpdate,
): Promise<IntegrationVendorView> {
  return apiRequest(`/integrations/vendors/${vendorId}/config`, integrationVendorViewSchema, {
    method: 'PATCH',
    body: request,
  });
}

/**
 * Starts signing in to one of a vendor's accounts: a pairing flow, carried on by its id.
 *
 * @param vendorId - The vendor.
 * @param values - What the owner typed.
 * @returns The first step: connected, a question, something to do elsewhere, or why it failed.
 */
export async function beginAccountSignIn(
  vendorId: string,
  values: JsonObject,
): Promise<PairingStep> {
  return apiRequest(`/integrations/vendors/${vendorId}/accounts`, pairingStepSchema, {
    method: 'POST',
    body: { values },
  });
}

/**
 * Answers what a pairing flow asked.
 *
 * @param flowId - The flow.
 * @param answers - What the owner answered.
 * @returns The next step.
 */
export async function answerPairing(flowId: string, answers: JsonObject): Promise<PairingStep> {
  return apiRequest(`/pairing/${flowId}/answer`, pairingStepSchema, {
    method: 'POST',
    body: { answers },
  });
}

/**
 * Presses one of the actions a pairing flow's question offers instead of answering it.
 *
 * @param flowId - The flow.
 * @param action - The action's id.
 * @returns The next step.
 */
export async function actOnPairing(flowId: string, action: string): Promise<PairingStep> {
  return apiRequest(`/pairing/${flowId}/answer`, pairingStepSchema, {
    method: 'POST',
    body: { answers: {}, action },
  });
}

/**
 * Asks whether what a pairing flow's `link` step waits for has happened.
 *
 * @param flowId - The flow.
 * @returns The next step: the same one while it has not.
 */
export async function pollPairing(flowId: string): Promise<PairingStep> {
  return apiRequest(`/pairing/${flowId}/poll`, pairingStepSchema, { method: 'POST' });
}

/**
 * Cancels a pairing flow, so the hub forgets what it holds.
 *
 * @param flowId - The flow.
 * @returns A promise that settles once it is forgotten.
 */
export async function cancelPairing(flowId: string): Promise<void> {
  await apiRequest(`/pairing/${flowId}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Signs out of one of a vendor's accounts.
 *
 * @param vendorId - The vendor.
 * @param accountId - The account.
 * @returns Whether it was signed in.
 */
export async function signOutOfAccount(
  vendorId: string,
  accountId: string,
): Promise<{ readonly wasSignedIn: boolean }> {
  return apiRequest(
    `/integrations/vendors/${vendorId}/accounts/${encodeURIComponent(accountId)}`,
    accountSignOutReplySchema,
    { method: 'DELETE' },
  );
}

/** The cache keys the library reads under. */
export const LIBRARY_QUERY_KEYS = {
  /** Every automation; one automation and its runs are keyed further by its id. */
  automations: ['library', 'automations'] as const,

  /** An automation's runs, keyed further by its id. */
  automationRuns: ['library', 'automation-runs'] as const,

  /** The house as the automation editor reads it: its zone and its position. */
  automationHouse: ['library', 'automation-house'] as const,

  /** Every automation's webhooks. */
  webhooks: ['library', 'webhooks'] as const,

  /** The calls webhook addresses received, keyed further by the filter. */
  webhookCalls: ['library', 'webhook-calls'] as const,

  /** Every scene. */
  scenes: ['library', 'scenes'] as const,

  /** Every device. */
  devices: ['library', 'devices'] as const,

  /** Every entity, with its state as last read; one entity is keyed further by its address. */
  entities: ['library', 'entities'] as const,

  /** An entity's recorded history, keyed further by the entity, the kind and the window. */
  history: ['library', 'history'] as const,

  /** Every derived entity. */
  aliases: ['library', 'aliases'] as const,

  /** Every tag, with what carries it counted. */
  tags: ['library', 'tags'] as const,

  /** Every area: the house, its floors, their rooms. */
  areas: ['library', 'areas'] as const,

  /** How much of the map around the house is on disk, keyed further by the house. */
  tiles: ['library', 'tiles'] as const,

  /** Pages of the icon catalogue, keyed further by what was asked. */
  icons: ['library', 'icons'] as const,

  /** Every vendor the hub has loaded. */
  vendors: ['library', 'vendors'] as const,

  /** The devices the hub found on the network and nobody has added. */
  discovered: ['library', 'discovered'] as const,

  /** What changed on a device, keyed further by the device. */
  activity: ['library', 'activity'] as const,
} as const;
