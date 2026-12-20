/**
 * Public single sign-on endpoints: method discovery and the two-phase OIDC login flow.
 *
 * No provider secrets, authorization codes, OIDC `state`, or ID/access/refresh tokens ever appear
 * in responses, redirects, or log lines. The callback endpoint redirects with only an opaque
 * `flow=<id>` (or `testFlow=<id>` for owner dry-run tests), and completion verifies the browser's
 * binding secret against its SHA-256 digest before consuming the flow exactly once.
 */
import {
  AuthenticationError,
  ConflictError,
  ValidationError,
  authMethodsResponseSchema,
  ssoCompleteRequestSchema,
  ssoCompleteResponseSchema,
  ssoStartRequestSchema,
  ssoStartResponseSchema,
  type AuthMethodsResponse,
  type SsoCompleteResponse,
  type SsoStartResponse,
} from '@nebulahome/contracts';

import { findUserById } from '../auth/repository.js';
import { loginRateLimit } from '../config.js';
import type { ApiContext } from '../context.js';
import { definePublicRoute, type RouteEnvironment } from '../http/route.js';
import { loadRolesById } from '../services/sso/access.js';
import { safeReturnTo } from '../services/sso/crypto.js';
import {
  loadAccessGroupRules,
  loadRoleMappingRules,
  loadSsoProvider,
  provisionOrQueueIdentity,
} from '../services/sso/provisioning.js';
import {
  isProviderInOutage,
  openOidcRuntimeConfig,
  parseStoredProviderConfig,
} from '../services/sso/sync.js';

import { issueSession } from './auth.js';

/** Sign-in completion route path on the web interface. */
const SSO_COMPLETE_PAGE = '/sign-in/sso';

/** Settings route path where dry-run OIDC test results are polled. */
const SSO_TEST_RESULT_PAGE = '/settings/people/sso';

/**
 * Resolves the canonical OIDC callback URI from `provider.publicUrl` or, when unset, from request
 * forwarding headers.
 *
 * @param publicUrl - Configured canonical base URL on `auth.sso_providers`, or `null`.
 * @param request - Incoming Fastify request metadata.
 * @param request.headers - Request headers map.
 * @param request.protocol - Transport protocol reported by Fastify.
 * @returns Validated callback URI ending in `/api/v1/auth/sso/callback`.
 * @throws {ValidationError} When neither a public URL nor a safe host header is available.
 */
export function resolveOidcRedirectUri(
  publicUrl: string | null,
  request: { readonly headers: Readonly<Record<string, unknown>>; readonly protocol?: string },
): string {
  if (publicUrl !== null && publicUrl.trim().length > 0) {
    return `${publicUrl.trim().replace(/\/+$/u, '')}/api/v1/auth/sso/callback`;
  }

  const forwardedProto = request.headers['x-forwarded-proto'];
  const protoCandidate =
    typeof forwardedProto === 'string' ? forwardedProto.split(',')[0]?.trim() : undefined;
  const proto =
    protoCandidate === 'https' || protoCandidate === 'http'
      ? protoCandidate
      : (request.protocol ?? 'http');

  const rawHost = request.headers['x-forwarded-host'] ?? request.headers['host'];
  const host = typeof rawHost === 'string' ? rawHost.split(',')[0]?.trim() : undefined;

  if (
    host === undefined ||
    host.length === 0 ||
    host.includes('/') ||
    host.includes('@') ||
    host.includes(' ')
  ) {
    throw new ValidationError('Set the public URL before starting single sign-on', {
      details: { reason: 'missing_public_url' },
    });
  }

  let parsed: URL;

  try {
    parsed = new URL(`${proto}://${host}/api/v1/auth/sso/callback`);
  } catch {
    throw new ValidationError('Set a valid public URL before starting single sign-on', {
      details: { reason: 'missing_public_url' },
    });
  }

  if (
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new ValidationError('Set a valid public URL before starting single sign-on', {
      details: { reason: 'missing_public_url' },
    });
  }

  return parsed.href;
}

/**
 * Registers the public SSO discovery and OIDC redirect/exchange endpoints.
 *
 * @param environment - The server, route registry, and API version prefix.
 * @param context - Shared API collaborators.
 */
export function registerSsoPublicRoutes(environment: RouteEnvironment, context: ApiContext): void {
  definePublicRoute(
    environment,
    {
      method: 'GET',
      url: '/auth/methods',
      summary: 'List sign-in methods available on this installation',
      tag: 'Authentication',
      response: authMethodsResponseSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Reports whether local sign-in and an active SSO provider are available without exposing
     * any secrets or internal URLs.
     *
     * @returns Public sign-in methods summary.
     */
    async (): Promise<AuthMethodsResponse> => {
      const provider = await loadSsoProvider(context.db);

      if (provider?.isEnabled !== true) {
        return { local: true, sso: null };
      }

      const isReachable = !isProviderInOutage(provider, context.now());
      let ldapHint: string | undefined;

      if (provider.kind === 'ldap') {
        try {
          const parsed = parseStoredProviderConfig(provider.config);

          if (parsed.kind === 'ldap' && parsed.hint !== null && parsed.hint.trim().length > 0) {
            ldapHint = parsed.hint.trim();
          }
        } catch {
          ldapHint = undefined;
        }
      }

      return authMethodsResponseSchema.parse({
        local: true,
        sso: {
          kind: provider.kind,
          label: provider.label,
          isReachable,
          buttonVisible: provider.kind === 'oidc',
        },
        ...(ldapHint === undefined ? {} : { ldapHint }),
      });
    },
  );

  definePublicRoute(
    environment,
    {
      method: 'POST',
      url: '/auth/sso/start',
      summary: 'Start a browser-bound OIDC authorization code + PKCE sign-in flow',
      tag: 'Authentication',
      body: ssoStartRequestSchema,
      response: ssoStartResponseSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Starts an OIDC login flow bound to the caller's SHA-256 browser token digest.
     *
     * @param route - Parsed request body and raw Fastify request.
     * @returns Provider authorization URL and opaque flow identifier.
     * @throws {ConflictError} When OIDC SSO is not enabled.
     * @throws {AuthenticationError} When the provider is in outage or unreachable.
     */
    async (route): Promise<SsoStartResponse> => {
      const provider = await loadSsoProvider(context.db);

      if (provider?.isEnabled !== true || provider.kind !== 'oidc') {
        throw new ConflictError('OIDC single sign-on is not enabled', {
          details: { reason: 'sso_error' },
        });
      }

      if (isProviderInOutage(provider, context.now())) {
        throw new AuthenticationError('The identity provider is currently unreachable', {
          details: { reason: 'provider_unreachable' },
        });
      }

      const runtime = openOidcRuntimeConfig(provider.config, context.secretsKey);
      const redirectUri = resolveOidcRedirectUri(provider.publicUrl, route.request);

      try {
        const started = await context.sso.oidc.createAuthorizationUrl(runtime, {
          redirectUri,
          browserTokenHash: route.body.browserTokenHash,
          returnTo: safeReturnTo(route.body.returnTo),
          mode: 'login',
        });

        return {
          authorizationUrl: started.authorizationUrl,
          flowId: started.flowId,
        };
      } catch (error: unknown) {
        if (error instanceof ValidationError) {
          throw error;
        }

        context.logger.warn(
          { traceId: route.request.traceId },
          'Failed to initialize OIDC authorization request',
        );

        throw new AuthenticationError('The identity provider is currently unreachable', {
          details: { reason: 'provider_unreachable' },
        });
      }
    },
  );

  definePublicRoute(
    environment,
    {
      method: 'GET',
      url: '/auth/sso/callback',
      summary: 'Handle OIDC provider redirect and forward the browser with an opaque flow id',
      tag: 'Authentication',
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Validates `state`, exchanges the authorization code with PKCE, stores the outcome under a
     * short-lived opaque flow id, and redirects the browser with zero tokens in the URL.
     *
     * @param route - Raw Fastify request and reply.
     */
    async (route): Promise<void> => {
      void route.reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');

      const provider = await loadSsoProvider(context.db);

      if (provider?.kind !== 'oidc') {
        void route.reply.redirect(`${SSO_COMPLETE_PAGE}?error=sso_error`, 302);

        return;
      }

      try {
        const runtime = openOidcRuntimeConfig(provider.config, context.secretsKey);
        const callbackUrl = new URL(route.request.url, 'https://nebula.local');
        const result = await context.sso.oidc.handleCallback(runtime, callbackUrl);

        if (result.mode === 'test') {
          void route.reply.redirect(
            `${SSO_TEST_RESULT_PAGE}?testFlow=${encodeURIComponent(result.flowId)}`,
            302,
          );

          return;
        }

        if (!provider.isEnabled) {
          void route.reply.redirect(`${SSO_COMPLETE_PAGE}?error=sso_error`, 302);

          return;
        }

        void route.reply.redirect(
          `${SSO_COMPLETE_PAGE}?flow=${encodeURIComponent(result.flowId)}`,
          302,
        );
      } catch (error: unknown) {
        context.logger.debug(
          {
            traceId: route.request.traceId,
            reason: error instanceof AuthenticationError ? 'invalid_state' : 'callback_failed',
          },
          'OIDC callback redirected with generic error',
        );
        void route.reply.redirect(`${SSO_COMPLETE_PAGE}?error=sso_error`, 302);
      }
    },
  );

  definePublicRoute(
    environment,
    {
      method: 'POST',
      url: '/auth/sso/complete',
      summary: 'Complete a browser-bound OIDC sign-in flow and issue NebulaHome tokens',
      tag: 'Authentication',
      body: ssoCompleteRequestSchema,
      response: ssoCompleteResponseSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Verifies the browser-binding secret, provisions or resolves the user identity, and either
     * opens an `oidc` session or returns a structured outcome reason.
     *
     * @param route - Parsed body and raw Fastify request.
     * @returns Authenticated token pair and session user, or a structured outcome reason.
     * @throws {AuthenticationError} When the flow id or browser binding token is invalid or expired.
     */
    async (route): Promise<SsoCompleteResponse> => {
      const now = context.now();
      const ipAddress = route.request.ip;
      const userAgent = route.request.headers['user-agent'] ?? null;
      const completed = context.sso.oidc.completeFlow(route.body.flowId, route.body.browserToken);

      if (completed === undefined) {
        await context.audit.record({
          action: 'sso.login_failure',
          resourceType: 'sso_provider',
          result: 'failure',
          ipAddress,
          userAgent,
          traceId: route.request.traceId,
          details: { kind: 'oidc', reason: 'invalid_or_expired_flow' },
        });

        throw new AuthenticationError('Sign-in session is invalid or has expired', {
          details: { reason: 'sso_error' },
        });
      }

      const provider = await loadSsoProvider(context.db);

      if (provider?.isEnabled !== true || provider.kind !== 'oidc') {
        return {
          status: 'outcome',
          reason: 'sso_error',
          message: 'OIDC single sign-on is not enabled',
        };
      }

      if (isProviderInOutage(provider, now)) {
        await context.audit.record({
          action: 'sso.login_failure',
          resourceType: 'sso_provider',
          resourceId: provider.id,
          result: 'failure',
          ipAddress,
          userAgent,
          traceId: route.request.traceId,
          details: { kind: 'oidc', reason: 'provider_unreachable' },
        });

        return {
          status: 'outcome',
          reason: 'provider_unreachable',
          message: 'The identity provider is currently unreachable',
        };
      }

      if (completed.error !== undefined || completed.verifiedClaims === undefined) {
        const reason = completed.error?.reason ?? 'sso_error';

        await context.audit.record({
          action: 'sso.login_failure',
          resourceType: 'sso_provider',
          resourceId: provider.id,
          result: 'failure',
          ipAddress,
          userAgent,
          traceId: route.request.traceId,
          details: { kind: 'oidc', reason },
        });

        return {
          status: 'outcome',
          reason,
          ...(completed.error?.message === undefined ? {} : { message: completed.error.message }),
        };
      }

      const [accessGroups, roleMappings, rolesById] = await Promise.all([
        loadAccessGroupRules(context.db, provider.id),
        loadRoleMappingRules(context.db, provider.id),
        loadRolesById(context.db),
      ]);

      const outcome = await provisionOrQueueIdentity(context, {
        provider,
        profile: {
          externalId: completed.verifiedClaims.sub,
          externalUsername: completed.verifiedClaims.preferredUsername,
          email: completed.verifiedClaims.email,
          emailVerified: completed.verifiedClaims.emailVerified,
          displayName: completed.verifiedClaims.displayName,
          groups: completed.verifiedClaims.groups,
        },
        accessGroups,
        roleMappings,
        rolesById,
        refreshToken: completed.refreshToken ?? null,
        ipAddress,
        traceId: route.request.traceId,
      });

      if (outcome.outcome !== 'authenticated') {
        const actorLabel =
          completed.verifiedClaims.preferredUsername ?? completed.verifiedClaims.email ?? undefined;

        await context.audit.record({
          action: 'sso.login_failure',
          resourceType: 'sso_provider',
          resourceId: provider.id,
          result: 'failure',
          ...(actorLabel === undefined ? {} : { actorLabel }),
          ipAddress,
          userAgent,
          traceId: route.request.traceId,
          details: { kind: 'oidc', reason: outcome.outcome },
        });

        return { status: 'outcome', reason: outcome.outcome };
      }

      const user = await findUserById(context.db, outcome.userId);

      if (!user?.isActive) {
        await context.audit.record({
          action: 'sso.login_failure',
          resourceType: 'user',
          resourceId: outcome.userId,
          result: 'failure',
          ipAddress,
          userAgent,
          traceId: route.request.traceId,
          details: { kind: 'oidc', reason: 'account_disabled' },
        });

        return { status: 'outcome', reason: 'account_disabled' };
      }

      const issued = await issueSession(context, user, {
        ipAddress,
        userAgent,
        authMethod: 'oidc',
      });

      await context.audit.record({
        action: 'sso.login',
        resourceType: 'user',
        resourceId: user.id,
        result: 'success',
        actorLabel: user.username,
        ipAddress,
        userAgent,
        traceId: route.request.traceId,
        details: { kind: 'oidc', created: outcome.created },
      });

      return ssoCompleteResponseSchema.parse({
        status: 'authenticated',
        tokens: issued.tokens,
        user: issued.user,
        returnTo: safeReturnTo(completed.returnTo),
      });
    },
  );
}
