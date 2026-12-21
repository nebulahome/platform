/**
 * Integrations: the vendors the hub offers, what each was given, and installing them.
 *
 * Three routes around one form. The vendors list says what each vendor and each of its drivers
 * asks, and how many devices have been added under it; a vendor's settings are saved once for
 * every device of theirs. Devices themselves - added, named, configured - are `/devices`. Both
 * routes need the hub, because the hub holds the bundles - and while the bus is away they say so
 * rather than storing what nothing could check.
 *
 * Beside them, the store: the Community Hub's integrations searched (`integration:read`, as the
 * packages' catalogue is `package:read`), and a vendor's bundle installed, updated or removed
 * (`integration:install`). Removing takes everything that came in through the vendor with it -
 * its devices, its accounts, its settings - and each install and removal is audited.
 *
 * And the files a vendor's dashboard cards are made of: public, as a package's interface files
 * are - code, not the house's data, imported by the browser with no way to add a token.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  accountSignOutReplySchema,
  hubDetailSchema,
  integrationCatalogueQuerySchema,
  integrationInstallBodySchema,
  integrationInstallReplySchema,
  integrationRemovedSchema,
  integrationSearchReplySchema,
  integrationVendorConfigUpdateSchema,
  integrationVendorViewSchema,
  VENDOR_ID_PATTERN,
  type HubDetail,
  type IntegrationInstallReply,
  type IntegrationRemoved,
  type IntegrationSearchReply,
  type IntegrationVendorView,
} from '@nebulahome/contracts';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { signOutAccount } from '../services/accounts.js';
import { audited, auditOrigin } from '../services/audit.js';
import {
  installIntegration,
  readHubDetail,
  removeIntegration,
  searchIntegrations,
} from '../services/integration-install.js';
import { listVendors, readVendor, updateVendorConfig } from '../services/integrations.js';
import { readVendorUiFile } from '../services/vendor-ui.js';

import { forRequest } from './devices.js';
import { sendFile } from './packages.js';

/** Which vendor a request is about. */
const vendorParamsSchema = z.object({ vendorId: z.string().min(1).max(64) });

/** Which integration of the Hub a request is about: a vendor's id, as the Hub's paths take it. */
const catalogueParamsSchema = z.object({ vendorId: z.string().regex(VENDOR_ID_PATTERN) });

/** `DELETE /integrations/vendors/:vendorId`: whether what its containers kept goes too. */
const removeQuerySchema = z.object({ data: z.stringbool().default(false) });

/** Which account of which vendor a request is about. */
const accountParamsSchema = vendorParamsSchema.extend({
  accountId: z.string().min(1).max(128),
});

/**
 * Registers the integration routes.
 *
 * @param environment - Where routes are defined.
 * @param context - The service's collaborators.
 */
export function registerIntegrationRoutes(
  environment: RouteEnvironment,
  context: ApiContext,
): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/integrations/vendors',
      summary: 'List the vendors the hub has loaded, with their drivers and settings',
      tag: 'Integrations',
      permission: 'integration:read',
      response: z.object({ items: z.array(integrationVendorViewSchema) }),
    },

    /**
     * Lists every vendor, with its drivers, what each asks, and what the owner has done about it.
     *
     * @param route - Who is asking.
     * @returns The vendors.
     */
    async (route): Promise<{ items: IntegrationVendorView[] }> => {
      requirePermission(route.identity, 'integration:read');

      return { items: await listVendors(forRequest(context, route.request.traceId)) };
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/integrations/vendors/:vendorId',
      summary: 'Read one vendor',
      tag: 'Integrations',
      permission: 'integration:read',
      params: vendorParamsSchema,
      response: integrationVendorViewSchema,
    },

    /**
     * Reads one vendor.
     *
     * @param route - The id and who is asking.
     * @returns The vendor.
     */
    async (route): Promise<IntegrationVendorView> => {
      requirePermission(route.identity, 'integration:read');

      return readVendor(forRequest(context, route.request.traceId), route.params.vendorId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/integrations/catalogue',
      summary: 'Search the Community Hub, each integration with what installing it here would take',
      tag: 'Integrations',
      permission: 'integration:read',
      query: integrationCatalogueQuerySchema,
      response: integrationSearchReplySchema,
    },

    /**
     * Searches the Hub's integrations, and the local integrations folder's.
     *
     * @param route - Who is asking, and what for.
     * @returns What was found, and why the Hub could not be asked, when it could not.
     */
    async (route): Promise<IntegrationSearchReply> => {
      requirePermission(route.identity, 'integration:read');

      return searchIntegrations(forRequest(context, route.request.traceId), {
        ...(route.query.q === undefined ? {} : { q: route.query.q }),
        ...(route.query.cursor === undefined ? {} : { cursor: route.query.cursor }),
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/integrations/catalogue/:vendorId',
      summary: 'What the Community Hub says of one integration beyond its search row',
      tag: 'Integrations',
      permission: 'integration:read',
      params: catalogueParamsSchema,
      response: hubDetailSchema,
    },

    /**
     * Reads what the Hub says of one integration.
     *
     * @param route - Who is asking, and which integration.
     * @returns Whose it is, what it works with, what its drivers speak.
     */
    async (route): Promise<HubDetail> => {
      requirePermission(route.identity, 'integration:read');

      return readHubDetail(
        forRequest(context, route.request.traceId),
        'integration',
        route.params.vendorId,
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/integrations/vendors/:vendorId/install',
      summary: "Install, update or reinstall an integration's bundle",
      tag: 'Integrations',
      permission: 'integration:install',
      successStatus: 200,
      params: catalogueParamsSchema,
      body: integrationInstallBodySchema,
      response: integrationInstallReplySchema,
    },

    /**
     * Installs a vendor's bundle and has the hub load it.
     *
     * @param route - Who is asking, which vendor, which release.
     * @returns What was done, and the build the hub runs.
     */
    async (route): Promise<IntegrationInstallReply> => {
      requirePermission(route.identity, 'integration:install');

      return audited(
        context.audit,
        route,
        {
          action: 'integration.install',
          resourceType: 'integration',
          resourceId: route.params.vendorId,
        },
        async () =>
          installIntegration(
            forRequest(context, route.request.traceId),
            route.params.vendorId,
            route.body.version,
            route.identity.userId,
            route.body.trustPublisher,
          ),
        (reply) => ({
          action: reply.action,
          version: reply.install.version,
          source: reply.install.source,
        }),
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/integrations/vendors/:vendorId',
      summary:
        'Remove an integration: its devices, accounts, settings, bundle and containers - and what its containers kept with `data=true`',
      tag: 'Integrations',
      permission: 'integration:install',
      successStatus: 200,
      params: catalogueParamsSchema,
      query: removeQuerySchema,
      response: integrationRemovedSchema,
    },

    /**
     * Removes an integration the platform installed, and everything that came in through it.
     *
     * @param route - Who is asking, and which vendor.
     * @returns How many devices and accounts went with it.
     */
    async (route): Promise<IntegrationRemoved> => {
      requirePermission(route.identity, 'integration:install');

      return audited(
        context.audit,
        route,
        {
          action: 'integration.remove',
          resourceType: 'integration',
          resourceId: route.params.vendorId,
        },
        async () =>
          removeIntegration(
            forRequest(context, route.request.traceId),
            route.params.vendorId,
            route.query.data,
          ),
        (removed) => ({ devices: removed.devices, accounts: removed.accounts }),
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'PATCH',
      url: '/integrations/vendors/:vendorId/config',
      summary: "Save a vendor's settings",
      tag: 'Integrations',
      permission: 'integration:configure',
      params: vendorParamsSchema,
      body: integrationVendorConfigUpdateSchema,
      response: integrationVendorViewSchema,
    },

    /**
     * Saves what every device of a vendor shares, and has its instances start again with it.
     *
     * @param route - The body, the id and who is asking.
     * @returns The vendor as it now stands.
     */
    async (route): Promise<IntegrationVendorView> => {
      requirePermission(route.identity, 'integration:configure');

      const vendor = await updateVendorConfig(
        forRequest(context, route.request.traceId),
        route.params.vendorId,
        route.body,
      );

      await context.audit.record({
        action: 'integration.configure',
        resourceType: 'integration',
        resourceId: vendor.id,
        result: 'success',
        ...auditOrigin(route),
        details: { vendor: vendor.id, changed: Object.keys(route.body) },
      });

      return vendor;
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/integrations/vendors/:vendorId/accounts/:accountId',
      summary: "Sign out of a vendor's account",
      tag: 'Integrations',
      permission: 'integration:configure',
      params: accountParamsSchema,
      response: accountSignOutReplySchema,
    },

    /**
     * Forgets an account; its devices stay until they are removed.
     *
     * @param route - The account and who is asking.
     * @returns Whether it was there.
     */
    async (route): Promise<{ wasSignedIn: boolean }> => {
      requirePermission(route.identity, 'integration:configure');

      const wasSignedIn = await signOutAccount(
        forRequest(context, route.request.traceId),
        route.params.vendorId,
        route.params.accountId,
      );

      await context.audit.record({
        action: 'integration.account.sign_out',
        resourceType: 'integration',
        resourceId: route.params.vendorId,
        result: 'success',
        ...auditOrigin(route),
        details: { vendor: route.params.vendorId, account: route.params.accountId },
      });

      return { wasSignedIn };
    },
  );
}

/**
 * Registers the files a vendor's cards are made of: public, cached for good under their build.
 *
 * @param server - The server.
 * @param context - The service's collaborators.
 * @param basePath - The versioned prefix.
 */
export function registerVendorFileRoutes(
  server: FastifyInstance,
  context: ApiContext,
  basePath: string,
): void {
  const fileParamsSchema = z.object({
    vendorId: z.string().regex(VENDOR_ID_PATTERN),

    /** Its build: a new one is another address, never a stale cache. */
    build: z.string().regex(/^[0-9A-Za-z.+-]{1,96}$/),
    '*': z.string().min(1).max(512),
  });

  server.get(
    `${basePath}/integrations/vendors/:vendorId/ui/:build/*`,

    /**
     * Serves one file of a vendor's cards.
     *
     * @param request - Which vendor, which build, which file.
     * @param reply - Where it goes.
     * @returns The file.
     */
    async (request: FastifyRequest, reply: FastifyReply): Promise<Buffer> => {
      const params = fileParamsSchema.parse(request.params);
      const file = await readVendorUiFile(
        forRequest(context, request.traceId),
        params.vendorId,
        params.build,
        params['*'],
      );

      return sendFile(reply, file, 'public, max-age=31536000, immutable');
    },
  );
}
