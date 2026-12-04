/**
 * `/discovery`: the devices the hub heard announce themselves, adopting one, and looking now.
 *
 * A list and one action on each entry. The list is the hub's, read through; adopting is adding a
 * device with the answers discovery already has, and it is audited as the addition it is. Looking
 * now asks the hub to ask the network again instead of at its next scheduled question.
 */
import { z } from 'zod';

import {
  deviceViewSchema,
  discoveredReplySchema,
  discoverReplySchema,
  discoverRequestSchema,
  discoveryAdoptManyReplySchema,
  discoveryAdoptManyRequestSchema,
  discoveryAdoptSchema,
  discoveryDismissReplySchema,
  discoveryDismissRequestSchema,
  VENDOR_ID_PATTERN,
  type DeviceView,
  type DiscoveredDevice,
  type DiscoveredReply,
  type DiscoverReply,
  type DiscoveryAdoptManyReply,
} from '@nebulahome/contracts';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { auditOrigin } from '../services/audit.js';
import {
  adoptDiscovered,
  adoptMany,
  dismissDiscovered,
  foundOf,
  listDiscovered,
  requestScan,
} from '../services/discovery.js';

import { forRequest } from './devices.js';

/** The status a scan is answered with: asked for, answers still to come. */
const SCAN_ACCEPTED_STATUS = 202;

/** Which proposed device a request is about, as the hub listed it. */
const candidateParamsSchema = z.object({ candidateId: z.string().regex(/^[a-f0-9]{16,64}$/) });

/**
 * Registers the discovery routes.
 *
 * @param environment - Where routes are registered and documented.
 * @param context - The service's collaborators.
 */
export function registerDiscoveryRoutes(environment: RouteEnvironment, context: ApiContext): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/discovery',
      summary: 'List the devices found on the network and not yet added',
      tag: 'Devices',
      permission: 'device:read',
      response: discoveredReplySchema,
    },

    /**
     * Lists what the hub proposes, not the candidates typed in the wizard.
     *
     * @param route - Who is asking.
     * @returns Every device heard and not yet added; none when the hub is not there.
     */
    async (route): Promise<DiscoveredReply> => {
      requirePermission(route.identity, 'device:read');

      return { items: await listDiscovered(forRequest(context, route.request.traceId)) };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/discovery/scan',
      summary: 'Look for devices on the network now',
      tag: 'Devices',
      permission: 'device:write',
      body: discoverRequestSchema,
      response: discoverReplySchema,
      successStatus: SCAN_ACCEPTED_STATUS,
    },

    /**
     * Asks the hub to look now for one vendor's devices.
     *
     * Asked of whoever may add devices: looking is what comes before adding, and it makes the
     * hub talk to every device of the vendor on the network.
     *
     * @param route - Which vendor, and who is asking.
     * @returns The vendor being looked for, and for how long.
     */
    async (route): Promise<DiscoverReply> => {
      requirePermission(route.identity, 'device:write');

      return requestScan(forRequest(context, route.request.traceId), route.body.vendorId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/discovery/:candidateId/adopt',
      summary: 'Add a device found on the network or recognised in the wizard',
      tag: 'Devices',
      permission: 'device:write',
      params: candidateParamsSchema,
      body: discoveryAdoptSchema,
      response: deviceViewSchema,
    },

    /**
     * Adds a candidate - found, recognised in the wizard, listed by an account - with what the
     * hub knows of it filled in.
     *
     * @param route - Which candidate, what the owner decided, and who is asking.
     * @returns The device as it now stands: for a second way in, the device it joined.
     */
    async (route): Promise<DeviceView> => {
      requirePermission(route.identity, 'device:write');

      const { deviceId, kind, model, device, candidate } = await adoptDiscovered(
        forRequest(context, route.request.traceId),
        route.params.candidateId,
        route.body,
      );

      // As `POST /devices` records it, with where it came from: the field names only, since a
      // transport configuration carries credentials. A second way in is the device it joined.
      await context.audit.record({
        action: 'device.create',
        resourceType: 'device',
        resourceId: deviceId,
        result: 'success',
        ...auditOrigin(route),
        details: {
          via: 'discovery',
          kind,
          model,
          origin: candidate.origin,
          connectionId: candidate.connectionId,
          fields: Object.keys(route.body.transportConfig),
          options: Object.keys(route.body.options),
          ...(route.body.asTwinOf === undefined ? {} : { asTwinOf: route.body.asTwinOf }),
        },
      });

      return device;
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/discovery/dismiss',
      summary: 'Set devices found on the network aside, or bring them back',
      tag: 'Devices',
      permission: 'device:write',
      body: discoveryDismissRequestSchema,
      response: discoveryDismissReplySchema,
    },

    /**
     * Sets found devices aside until they are next forgotten.
     *
     * @param route - Which, and who is asking.
     * @returns How many the hub still had.
     */
    async (route): Promise<{ changed: number }> => {
      requirePermission(route.identity, 'device:write');

      return {
        changed: await dismissDiscovered(forRequest(context, route.request.traceId), route.body),
      };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/discovery/adopt',
      summary: 'Add several devices found on the network at once, named after their model',
      tag: 'Devices',
      permission: 'device:write',
      body: discoveryAdoptManyRequestSchema,
      response: discoveryAdoptManyReplySchema,
    },

    /**
     * Adds the found devices, each in one step.
     *
     * @param route - Which, and who is asking.
     * @returns What became of each.
     */
    async (route): Promise<DiscoveryAdoptManyReply> => {
      requirePermission(route.identity, 'device:write');

      const items = await adoptMany(forRequest(context, route.request.traceId), route.body.ids);

      for (const item of items) {
        if (item.deviceId !== null) {
          // eslint-disable-next-line no-await-in-loop -- recorded as it happens, in order
          await context.audit.record({
            action: 'device.create',
            resourceType: 'device',
            resourceId: item.deviceId,
            result: 'success',
            ...auditOrigin(route),
            details: { via: 'discovery', candidate: item.id },
          });
        }
      }

      return { items };
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/integrations/vendors/:vendorId/found',
      summary: 'List what an integration found on the network and the house does not have',
      tag: 'Integrations',
      permission: 'device:read',
      params: z.object({ vendorId: z.string().regex(VENDOR_ID_PATTERN) }),
      response: discoveredReplySchema,
    },

    /**
     * Lists the vendor's found devices, set aside or not.
     *
     * @param route - The vendor and who asks.
     * @returns The devices.
     */
    async (route): Promise<{ items: DiscoveredDevice[] }> => {
      requirePermission(route.identity, 'device:read');

      return {
        items: await foundOf(forRequest(context, route.request.traceId), route.params.vendorId),
      };
    },
  );
}
