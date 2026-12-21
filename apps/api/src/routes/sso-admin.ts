/**
 * Owner-only single sign-on administration, diagnostics, approvals queue, declined list, and
 * relink routes.
 *
 * Every handler explicitly enforces `requireSession` and `requireOwner` so neither personal access
 * tokens nor delegated roles can ever view or mutate SSO state. Security-sensitive configuration
 * mutations additionally enforce `confirmPassword(..., { allowGrace: true })` per D5.
 */
import { z } from 'zod';

import {
  ConflictError,
  NotFoundError,
  ssoAccessViewSchema,
  ssoActivateRequestSchema,
  ssoActivityQuerySchema,
  ssoActivityResponseSchema,
  ssoApproveIdentityRequestSchema,
  ssoApprovalsPageSchema,
  ssoApprovalsQuerySchema,
  ssoBulkApprovalsRequestSchema,
  ssoBulkApprovalsResponseSchema,
  ssoConnectionViewSchema,
  ssoDeclinedListResponseSchema,
  ssoHybridUpdateSchema,
  ssoLastSyncResultSchema,
  ssoLdapPreviewRequestSchema,
  ssoLdapPreviewResponseSchema,
  ssoMatchPreviewRequestSchema,
  ssoMatchPreviewResponseSchema,
  ssoOverviewResponseSchema,
  ssoProviderOverviewSchema,
  ssoRelinkApplyRequestSchema,
  ssoRelinkPreviewResponseSchema,
  ssoRolesViewSchema,
  ssoSwitchRequestSchema,
  ssoTestConnectionRequestSchema,
  ssoTestConnectionResponseSchema,
  ssoTestSignInResultSchema,
  ssoTestSignInStartResponseSchema,
  ssoTurnOffPreviewResponseSchema,
  ssoTurnOffRequestSchema,
  ssoTurnOffResponseSchema,
  updateSsoAccessSchema,
  updateSsoConnectionSchema,
  updateSsoRolesSchema,
  userViewSchema,
  type Identity,
  type SsoAccessView,
  type SsoActivityResponse,
  type SsoApprovalsPage,
  type SsoBulkApprovalsResponse,
  type SsoConnectionView,
  type SsoDeclinedListResponse,
  type SsoLastSyncResult,
  type SsoLdapPreviewResponse,
  type SsoMatchPreviewResponse,
  type SsoOverviewResponse,
  type SsoProviderOverview,
  type SsoRelinkPreviewResponse,
  type SsoRolesView,
  type SsoTestConnectionResponse,
  type SsoTestSignInResult,
  type SsoTestSignInStartResponse,
  type SsoTurnOffPreviewResponse,
  type SsoTurnOffResponse,
  type UserView,
} from '@nebulahome/contracts';

import { confirmPassword, requireOwner } from '../auth/reauth.js';
import { loginRateLimit } from '../config.js';
import type { ApiContext } from '../context.js';
import { requireSession } from '../http/guard.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { evaluateGroupAccess } from '../services/sso/access.js';
import {
  allowDeclinedAgain,
  applyRelink,
  approveIdentity,
  bulkApprovals,
  declineIdentity,
  getRelinkPreview,
  listApprovalsPage,
  listDeclined,
  loadSsoProvider,
} from '../services/sso/provisioning.js';
import {
  activateSso,
  executeTurnOff,
  getSsoAccess,
  getSsoActivity,
  getSsoConnection,
  getSsoOverview,
  getSsoRoles,
  previewLocalMatches,
  previewTurnOff,
  setHybridCredentials,
  switchSsoProvider,
  updateSsoAccess,
  updateSsoConnection,
  updateSsoRoles,
} from '../services/sso/service.js';
import {
  openLdapRuntimeConfig,
  openOidcRuntimeConfig,
  sanitizeSsoError,
  sealProviderConfigInput,
} from '../services/sso/sync.js';

import { resolveOidcRedirectUri } from './sso-public.js';
import { readUserView } from './users.js';

/** Path parameter schema for identity-scoped endpoints. */
const identityParamsSchema = z.object({ identityId: z.uuid() });

/** Path parameter schema for dry-run OIDC test polling. */
const flowParamsSchema = z.object({ flowId: z.string().min(1).max(128) });

/**
 * Enforces both an interactive signed-in session (never a PAT) and the built-in `owner` role.
 *
 * @param identity - Verified caller identity.
 */
function requireOwnerSession(identity: Identity): void {
  requireSession(identity);
  requireOwner(identity);
}

/** Minimal route shape carrying actor attribution fields. */
type ActorRouteContext = {
  readonly identity: Identity;
  readonly request: { readonly ip: string; readonly traceId: string };
};

/**
 * Builds the audit actor descriptor from a Fastify route context.
 *
 * @param route - Route context carrying identity and request metadata.
 * @returns Actor attribution object accepted by SSO services.
 */
function actorOf(route: ActorRouteContext): {
  readonly identity: Identity;
  readonly ipAddress: string;
  readonly traceId: string;
} {
  return {
    identity: route.identity,
    ipAddress: route.request.ip,
    traceId: route.request.traceId,
  };
}

/**
 * Registers every owner-only SSO management route under `/api/v1/sso`.
 *
 * @param environment - The server, route registry, and API version prefix.
 * @param context - Shared API collaborators.
 */
export function registerSsoAdminRoutes(environment: RouteEnvironment, context: ApiContext): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso',
      summary: 'Read SSO overview, health rollup, and queue counts',
      tag: 'SSO',
      permission: 'settings:read',
      response: ssoOverviewResponseSchema,
    },

    /**
     * Reads the singleton SSO provider overview with masked secrets.
     *
     * @param route - Authenticated owner context.
     * @returns Overview payload (`provider` is null before initial setup).
     */
    async (route): Promise<SsoOverviewResponse> => {
      requireOwnerSession(route.identity);

      return ssoOverviewResponseSchema.parse(await getSsoOverview(context.db, context.now()));
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/connection',
      summary: 'Read masked SSO connection configuration',
      tag: 'SSO',
      permission: 'settings:read',
      response: ssoConnectionViewSchema,
    },

    /**
     * Reads the configured provider connection settings and derived OIDC redirect URI.
     *
     * @param route - Authenticated owner context.
     * @returns Connection view.
     * @throws {NotFoundError} When SSO has not been configured yet.
     */
    async (route): Promise<SsoConnectionView> => {
      requireOwnerSession(route.identity);
      const connection = await getSsoConnection(context.db);

      if (connection === null) {
        throw new NotFoundError('No SSO provider is configured', {
          details: { reason: 'sso_not_configured' },
        });
      }

      return connection;
    },
  );

  defineRoute(
    environment,
    {
      method: 'PUT',
      url: '/sso/connection',
      summary: 'Update SSO connection settings, public URL, CA bundle, or secrets',
      tag: 'SSO',
      permission: 'settings:write',
      body: updateSsoConnectionSchema,
      response: ssoConnectionViewSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Updates connection settings for the current protocol kind (changes require `/sso/switch`).
     *
     * @param route - Validated update payload and owner context.
     * @returns Updated masked connection view.
     */
    async (route): Promise<SsoConnectionView> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.provider_update',
          resourceType: 'sso_provider',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      const updated = await updateSsoConnection(context, route.body, actorOf(route));
      context.sso.oidc.invalidateDiscoveryCache();

      return updated;
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/test-connection',
      summary: 'Probe OIDC discovery/JWKS or LDAP encrypted service bind',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoTestConnectionRequestSchema,
      response: ssoTestConnectionResponseSchema,
      successStatus: 200,
    },

    /**
     * Probes candidate provider settings without saving changes or creating accounts.
     *
     * @param route - Candidate provider configuration and owner context.
     * @returns Diagnostic result including TLS certificate metadata and latency.
     */
    async (route): Promise<SsoTestConnectionResponse> => {
      requireOwnerSession(route.identity);
      const existing = route.body.useStoredSecrets ? await loadSsoProvider(context.db) : null;

      try {
        const sealed = sealProviderConfigInput(
          route.body.config,
          existing?.kind === route.body.config.kind ? existing.config : null,
          context.secretsKey,
          { requireLdapBindPassword: route.body.config.kind === 'ldap' },
        );

        if (sealed.kind === 'oidc') {
          const runtime = openOidcRuntimeConfig(sealed, context.secretsKey);

          return await context.sso.oidc.testConnection(runtime);
        }

        const runtime = openLdapRuntimeConfig(sealed, context.secretsKey);

        return await context.sso.ldap.testBind(runtime);
      } catch (error: unknown) {
        const secrets =
          route.body.config.kind === 'oidc'
            ? route.body.config.clientSecret === undefined
              ? []
              : [route.body.config.clientSecret]
            : route.body.config.bindPassword === undefined
              ? []
              : [route.body.config.bindPassword];

        if (route.body.config.kind === 'oidc') {
          return {
            ok: false,
            kind: 'oidc',
            latencyMs: 0,
            discovery: null,
            error: sanitizeSsoError(error, secrets),
          };
        }

        return {
          ok: false,
          kind: 'ldap',
          latencyMs: 0,
          ldap: null,
          error: sanitizeSsoError(error, secrets),
        };
      }
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/test-sign-in/start',
      summary: 'Start a dry-run OIDC diagnostic sign-in flow',
      tag: 'SSO',
      permission: 'settings:write',
      response: ssoTestSignInStartResponseSchema,
      successStatus: 200,
    },

    /**
     * Opens an owner-scoped OIDC dry-run flow whose callback never creates or links an account.
     *
     * @param route - Owner context and request metadata.
     * @returns Authorization URL, flow identifier, and expiry timestamp.
     * @throws {NotFoundError} When no SSO provider is configured.
     * @throws {ConflictError} When the configured provider is not OIDC.
     */
    async (route): Promise<SsoTestSignInStartResponse> => {
      requireOwnerSession(route.identity);
      const provider = await loadSsoProvider(context.db);

      if (provider === null) {
        throw new NotFoundError('No SSO provider is configured', {
          details: { reason: 'sso_not_configured' },
        });
      }

      if (provider.kind !== 'oidc') {
        throw new ConflictError('Dry-run test sign-in is only supported for OIDC providers');
      }

      const runtime = openOidcRuntimeConfig(provider.config, context.secretsKey);
      const redirectUri = resolveOidcRedirectUri(provider.publicUrl, route.request);

      return context.sso.oidc.createAuthorizationUrl(runtime, {
        redirectUri,
        browserTokenHash: null,
        mode: 'test',
        ownerUserId: route.identity.userId,
        returnTo: '/settings/people/sso',
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/test-sign-in/:flowId',
      summary: 'Poll the result of an owner dry-run OIDC test sign-in flow',
      tag: 'SSO',
      permission: 'settings:write',
      params: flowParamsSchema,
      response: ssoTestSignInResultSchema,
    },

    /**
     * Returns pending state or consumes the completed dry-run claim diagnostic for this owner.
     *
     * @param route - Flow id parameter and owner context.
     * @returns Diagnostic result.
     * @throws {NotFoundError} When the flow is unknown, expired, or owned by another user.
     */
    async (route): Promise<SsoTestSignInResult> => {
      requireOwnerSession(route.identity);
      const result = context.sso.oidc.getTestSignInResult(
        route.params.flowId,
        route.identity.userId,
      );

      if (result === null) {
        throw new NotFoundError('Test sign-in flow not found or expired');
      }

      return Promise.resolve(result);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/ldap/preview',
      summary: 'Preview LDAP organizational units, sample users, and detected groups',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoLdapPreviewRequestSchema,
      response: ssoLdapPreviewResponseSchema,
      successStatus: 200,
    },

    /**
     * Queries a candidate LDAP configuration for wizard Step 3 mapping verification.
     *
     * @param route - Candidate LDAP config, limit, and owner context.
     * @returns Preview payload containing OUs, sample users, and detected groups.
     */
    async (route): Promise<SsoLdapPreviewResponse> => {
      requireOwnerSession(route.identity);
      const existing = route.body.useStoredSecrets ? await loadSsoProvider(context.db) : null;
      const sealed = sealProviderConfigInput(
        route.body.config,
        existing?.kind === 'ldap' ? existing.config : null,
        context.secretsKey,
        { requireLdapBindPassword: true },
      );
      const runtime = openLdapRuntimeConfig(sealed, context.secretsKey);

      return context.sso.ldap.previewDirectory(runtime, route.body.limit);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/match-preview',
      summary: 'Preview existing local accounts matching external directory users',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoMatchPreviewRequestSchema,
      response: ssoMatchPreviewResponseSchema,
      successStatus: 200,
    },

    /**
     * Matches directory users against living local accounts without creating or linking rows.
     *
     * @param route - Candidate config and access rules.
     * @returns Suggested matches and counts for wizard Step 4.
     */
    async (route): Promise<SsoMatchPreviewResponse> => {
      requireOwnerSession(route.identity);

      if (route.body.config.kind === 'oidc') {
        return { matches: [], newUsersCount: 0, existingSsoUsersCount: 0 };
      }

      const existing = route.body.useStoredSecrets ? await loadSsoProvider(context.db) : null;
      const sealed = sealProviderConfigInput(
        route.body.config,
        existing?.kind === 'ldap' ? existing.config : null,
        context.secretsKey,
        { requireLdapBindPassword: true },
      );
      const runtime = openLdapRuntimeConfig(sealed, context.secretsKey);
      const users = await context.sso.ldap.listDirectoryUsers(runtime, { sizeLimit: 500 });
      const filtered =
        route.body.groups === undefined
          ? users
          : users.filter(
              (user) =>
                evaluateGroupAccess({
                  providerKind: 'ldap',
                  defaultAccessPolicy: route.body.defaultAccessPolicy ?? 'blocked',
                  accessGroups: route.body.groups ?? [],
                  userGroups: user.groups,
                }) !== 'blocked',
            );

      return previewLocalMatches(
        context.db,
        filtered.map((user) => ({
          externalId: user.externalId,
          externalUsername: user.username,
          email: user.email,
          displayName: user.displayName,
        })),
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/activate',
      summary: 'Activate the configured SSO provider',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoActivateRequestSchema,
      response: ssoProviderOverviewSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Saves and enables SSO after owner password confirmation.
     *
     * @param route - Full activation request and owner context.
     * @returns Activated provider overview.
     * @throws {ConflictError} When the overview unexpectedly lacks a provider row.
     */
    async (route): Promise<SsoProviderOverview> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.enable',
          resourceType: 'sso_provider',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      const overview = await activateSso(context, route.body, actorOf(route));
      context.sso.oidc.invalidateDiscoveryCache();

      if (overview.provider === null) {
        throw new ConflictError('SSO provider could not be activated');
      }

      return overview.provider;
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/switch',
      summary: 'Atomically switch to a new SSO provider and stage relink candidates',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoSwitchRequestSchema,
      response: ssoProviderOverviewSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Replaces the active provider atomically, revoking prior SSO sessions and staging relinks.
     *
     * @param route - Replacement provider configuration and owner confirmation.
     * @returns Newly active provider overview.
     * @throws {ConflictError} When the overview unexpectedly lacks a provider row.
     */
    async (route): Promise<SsoProviderOverview> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.provider_update',
          resourceType: 'sso_provider',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      const overview = await switchSsoProvider(context, route.body, actorOf(route));
      context.sso.oidc.invalidateDiscoveryCache();

      if (overview.provider === null) {
        throw new ConflictError('SSO provider could not be switched');
      }

      return overview.provider;
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/access',
      summary: 'Read the multi-group SSO access policy matrix',
      tag: 'SSO',
      permission: 'settings:read',
      response: ssoAccessViewSchema,
    },

    /**
     * Reads per-group access rules, default policy, and known provider groups.
     *
     * @param route - Owner context.
     * @returns Access policy view.
     */
    async (route): Promise<SsoAccessView> => {
      requireOwnerSession(route.identity);

      return getSsoAccess(context.db);
    },
  );

  defineRoute(
    environment,
    {
      method: 'PUT',
      url: '/sso/access',
      summary: 'Replace the multi-group SSO access policy matrix',
      tag: 'SSO',
      permission: 'settings:write',
      body: updateSsoAccessSchema,
      response: ssoAccessViewSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Replaces the provider's group access rules after owner password confirmation.
     *
     * @param route - Access matrix update and owner context.
     * @returns Updated access policy view.
     */
    async (route): Promise<SsoAccessView> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.access_update',
          resourceType: 'sso_provider',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      return updateSsoAccess(context, route.body, actorOf(route));
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/roles',
      summary: 'Read SSO group-to-role mappings and eligible roles',
      tag: 'SSO',
      permission: 'settings:read',
      response: ssoRolesViewSchema,
    },

    /**
     * Reads ordered role mappings, default fallback role, known groups, and eligible targets.
     *
     * @param route - Owner context.
     * @returns Role mappings view.
     */
    async (route): Promise<SsoRolesView> => {
      requireOwnerSession(route.identity);

      return getSsoRoles(context.db);
    },
  );

  defineRoute(
    environment,
    {
      method: 'PUT',
      url: '/sso/roles',
      summary: 'Replace SSO group-to-role mappings and default fallback role',
      tag: 'SSO',
      permission: 'settings:write',
      body: updateSsoRolesSchema,
      response: ssoRolesViewSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Replaces ordered role mappings after owner password confirmation.
     *
     * @param route - Role mapping update and owner context.
     * @returns Updated role mappings view.
     */
    async (route): Promise<SsoRolesView> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.roles_update',
          resourceType: 'sso_provider',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      return updateSsoRoles(context, route.body, actorOf(route));
    },
  );

  defineRoute(
    environment,
    {
      method: 'PUT',
      url: '/sso/hybrid',
      summary: 'Toggle hybrid local backup passwords for SSO-linked users',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoHybridUpdateSchema,
      response: ssoProviderOverviewSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Enables or disables hybrid local backup passwords (clearing non-owner hashes when turned off).
     *
     * @param route - Hybrid setting update and owner context.
     * @returns Updated provider overview.
     * @throws {ConflictError} When the overview unexpectedly lacks a provider row.
     */
    async (route): Promise<SsoProviderOverview> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.hybrid_update',
          resourceType: 'sso_provider',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      await setHybridCredentials(context, route.body.allowLocalCredentials, actorOf(route));
      const overview = await getSsoOverview(context.db, context.now());

      if (overview.provider === null) {
        throw new ConflictError('No SSO provider is configured');
      }

      return overview.provider;
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/sync',
      summary: 'Run an immediate LDAP directory sync or OIDC refresh-token check',
      tag: 'SSO',
      permission: 'settings:write',
      response: ssoLastSyncResultSchema,
      successStatus: 200,
    },

    /**
     * Triggers the appropriate single-flight synchronization runner for the active protocol.
     *
     * @param route - Owner context.
     * @returns Sync summary result.
     * @throws {NotFoundError} When SSO is not configured.
     * @throws {ConflictError} When SSO is disabled or sync could not start.
     */
    async (route): Promise<SsoLastSyncResult> => {
      requireOwnerSession(route.identity);
      const provider = await loadSsoProvider(context.db);

      if (provider === null) {
        throw new NotFoundError('No SSO provider is configured', {
          details: { reason: 'sso_not_configured' },
        });
      }

      if (!provider.isEnabled) {
        throw new ConflictError('SSO provider is not enabled');
      }

      const result =
        provider.kind === 'ldap'
          ? await context.sso.sync.syncNow()
          : await context.sso.oidcCheck.checkNow();

      if (result === null) {
        throw new ConflictError('SSO synchronization did not run');
      }

      return result;
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/activity',
      summary: 'Read 24-hour reachability samples and sanitized SSO activity log',
      tag: 'SSO',
      permission: 'settings:read',
      query: ssoActivityQuerySchema,
      response: ssoActivityResponseSchema,
    },

    /**
     * Returns up to 72 persisted 20-minute health buckets and cursor-paginated activity rows.
     *
     * @param route - Query filter/cursor and owner context.
     * @returns Activity response payload.
     */
    async (route): Promise<SsoActivityResponse> => {
      requireOwnerSession(route.identity);

      return getSsoActivity(context.db, route.query, context.now());
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/turn-off/preview',
      summary: 'Preview how linked SSO users convert to local accounts when turning SSO off',
      tag: 'SSO',
      permission: 'settings:write',
      response: ssoTurnOffPreviewResponseSchema,
    },

    /**
     * Returns per-user conversion sources before SSO is disabled.
     *
     * @param route - Owner context.
     * @returns Turn-off preview.
     */
    async (route): Promise<SsoTurnOffPreviewResponse> => {
      requireOwnerSession(route.identity);

      return previewTurnOff(context.db);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/turn-off',
      summary: 'Disable SSO and convert selected users to local accounts',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoTurnOffRequestSchema,
      response: ssoTurnOffResponseSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Disables SSO after owner confirmation, returning one-time passwords exactly once.
     *
     * @param route - Kept user ids, optional confirmation password, and owner context.
     * @returns Conversion counts and generated one-time passwords.
     */
    async (route): Promise<SsoTurnOffResponse> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.disable',
          resourceType: 'sso_provider',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      return executeTurnOff(context, { convertUserIds: route.body.keepUserIds }, actorOf(route));
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/approvals',
      summary: 'List pending and conflicting SSO identities awaiting owner review',
      tag: 'SSO',
      permission: 'settings:read',
      query: ssoApprovalsQuerySchema,
      response: ssoApprovalsPageSchema,
    },

    /**
     * Returns a conflicts-first, cursor-paginated page of queued SSO identities.
     *
     * @param route - Filter/pagination query and owner context.
     * @returns Paginated approvals queue and live counts.
     */
    async (route): Promise<SsoApprovalsPage> => {
      requireOwnerSession(route.identity);
      const provider = await loadSsoProvider(context.db);

      if (provider === null) {
        return {
          items: [],
          counts: { total: 0, ready: 0, conflicts: 0 },
          groups: [],
        };
      }

      return listApprovalsPage(context.db, provider.id, route.query);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/approvals/:identityId/approve',
      summary: 'Approve a pending SSO identity or resolve a local-account conflict',
      tag: 'SSO',
      permission: 'settings:write',
      params: identityParamsSchema,
      body: ssoApproveIdentityRequestSchema,
      response: userViewSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Approves a queued identity. Linking to an existing local account requires owner password
     * confirmation (with 5-minute grace); creating a brand-new account does not (D5).
     *
     * @param route - Identity id, approval options, and owner context.
     * @returns The linked or newly created account view.
     */
    async (route): Promise<UserView> => {
      requireOwnerSession(route.identity);

      if (route.body.conflictResolution === 'link' || route.body.linkUserId !== undefined) {
        await confirmPassword(
          context,
          route.identity,
          route.body.confirmPassword,
          {
            action: 'sso.identity_link',
            resourceType: 'sso_identity',
            resourceId: route.params.identityId,
            ipAddress: route.request.ip,
            traceId: route.request.traceId,
          },
          { allowGrace: true },
        );
      }

      const result = await approveIdentity(
        context,
        route.params.identityId,
        route.body,
        actorOf(route),
      );

      return readUserView(context, result.userId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/approvals/:identityId/decline',
      summary: 'Decline a pending or conflicting SSO identity',
      tag: 'SSO',
      permission: 'settings:write',
      params: identityParamsSchema,
      successStatus: 204,
    },

    /**
     * Moves a queued identity to the declined list without requiring password re-entry (D5).
     *
     * @param route - Identity id and owner context.
     */
    async (route): Promise<void> => {
      requireOwnerSession(route.identity);
      await declineIdentity(context, route.params.identityId, actorOf(route));
      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/approvals/bulk',
      summary: 'Bulk approve non-conflicting or bulk decline queued SSO identities',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoBulkApprovalsRequestSchema,
      response: ssoBulkApprovalsResponseSchema,
      successStatus: 200,
    },

    /**
     * Processes bulk approval or decline requests (conflicts are always skipped on bulk approve).
     *
     * @param route - Action, identity ids, and owner context.
     * @returns Processed and skipped identity summaries.
     */
    async (route): Promise<SsoBulkApprovalsResponse> => {
      requireOwnerSession(route.identity);

      return bulkApprovals(context, route.body, actorOf(route));
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/declined',
      summary: 'List declined and deleted SSO identities eligible for Allow again',
      tag: 'SSO',
      permission: 'settings:read',
      response: ssoDeclinedListResponseSchema,
    },

    /**
     * Lists excluded external identities.
     *
     * @param route - Owner context.
     * @returns Declined identities list.
     */
    async (route): Promise<SsoDeclinedListResponse> => {
      requireOwnerSession(route.identity);
      const provider = await loadSsoProvider(context.db);

      if (provider === null) {
        return { items: [] };
      }

      return listDeclined(context.db, provider.id);
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/sso/declined/:identityId',
      summary: 'Remove an identity from the declined list so it can request access again',
      tag: 'SSO',
      permission: 'settings:write',
      params: identityParamsSchema,
      successStatus: 204,
    },

    /**
     * Removes an excluded identity row without requiring password re-entry (D5).
     *
     * @param route - Identity id and owner context.
     */
    async (route): Promise<void> => {
      requireOwnerSession(route.identity);
      await allowDeclinedAgain(context, route.params.identityId, actorOf(route));
      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/sso/relink',
      summary: 'List identities awaiting relink after switching SSO providers',
      tag: 'SSO',
      permission: 'settings:read',
      response: ssoRelinkPreviewResponseSchema,
    },

    /**
     * Returns staged `relink` identities with suggested local-account matches.
     *
     * @param route - Owner context.
     * @returns Relink candidates and count.
     */
    async (route): Promise<SsoRelinkPreviewResponse> => {
      requireOwnerSession(route.identity);
      const provider = await loadSsoProvider(context.db);

      if (provider === null) {
        return { items: [], total: 0 };
      }

      return getRelinkPreview(context.db, provider.id);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/sso/relink',
      summary: 'Apply explicit bulk relinking of accounts after switching SSO providers',
      tag: 'SSO',
      permission: 'settings:write',
      body: ssoRelinkApplyRequestSchema,
      successStatus: 204,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Relinks staged identities to chosen local accounts after owner password confirmation.
     *
     * @param route - Pairings, profile retention flag, confirmation password, and owner context.
     */
    async (route): Promise<void> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.relink',
          resourceType: 'sso_provider',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      await applyRelink(
        context,
        { links: route.body.links, keepProfile: route.body.keepProfile },
        actorOf(route),
      );
      void route.reply.status(204);
    },
  );
}
