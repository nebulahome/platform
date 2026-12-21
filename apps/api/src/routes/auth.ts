/**
 * Signing in, staying in, and signing out.
 *
 * The three things this file gets right or gets wrong:
 *
 * 1. **Enumeration.** A wrong username and a wrong password produce the same message after the
 *    same amount of work, because the username path hashes against a decoy.
 * 2. **Reuse detection.** A refresh token is single-use. Presenting a spent one means it was
 *    copied, so the whole session family is revoked rather than the request merely refused - the
 *    legitimate holder is signed out too, which is the point: they find out. Only once a short
 *    grace has passed since it was spent: before that it is another tab of the same browser.
 * 3. **The second factor is not optional once enabled.** The password step hands back a
 *    challenge id and nothing else. There is no token to intercept, and no branch that issues one
 *    before the code is checked.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';

import {
  ACCOUNT_LOCK_SECONDS,
  ACCESS_TOKEN_TTL_SECONDS,
  AuthenticationError,
  FAILED_LOGIN_LIMIT,
  LDAP_FAILED_LOGIN_LIMIT,
  authenticatedResponseSchema,
  loginRequestSchema,
  loginResponseSchema,
  logoutRequestSchema,
  refreshRequestSchema,
  sessionUserSchema,
  twoFactorRequestSchema,
  type AuthenticatedResponse,
  type GrantedPermission,
  isSupportedLocale,
  type LoginResponse,
  type SessionAuthMethod,
  type SessionUser,
  type SessionUserSso,
  type SupportedLocale,
  UpstreamError,
} from '@nebulahome/contracts';
import { isSealed, schema, sealSecret } from '@nebulahome/db';

import { hashPassword, needsRehash, verifyAgainstDecoy, verifyPassword } from '../auth/password.js';
import { resolveGrants } from '../auth/permissions.js';
import {
  findRefreshToken,
  findSessionSummary,
  findUserById,
  findUserByUsername,
  hasConfirmedTotp,
  issueRefreshToken,
  openSession,
  readIdentityGrants,
  readTotpSecret,
  recordLoginFailure,
  recordLoginSuccess,
  revokeAllSessionsWithIds,
  revokeSession,
  rotateRefreshToken,
  updatePasswordHash,
  type UserRecord,
} from '../auth/repository.js';
import { generateOpaqueToken, hashOpaqueToken, signAccessToken } from '../auth/tokens.js';
import { decryptSecret, verifyTotp } from '../auth/totp.js';
import { loginRateLimit } from '../config.js';
import type { ApiContext } from '../context.js';
import { requireSession } from '../http/guard.js';
import { definePublicRoute, defineRoute, type RouteEnvironment } from '../http/route.js';
import { auditOrigin } from '../services/audit.js';
import { readAvatarUrl } from '../services/avatars.js';
import { readHouseLocale } from '../services/settings.js';
import {
  evaluateGroupAccess,
  loadRolesById,
  narrowIdentityStatus,
  narrowProviderKind,
} from '../services/sso/access.js';
import type { LdapDirectoryUser } from '../services/sso/ldap.js';
import {
  loadAccessGroupRules,
  loadRoleMappingRules,
  loadSsoProvider,
  provisionOrQueueIdentity,
  type SsoProviderRecord,
} from '../services/sso/provisioning.js';
import {
  isProviderInOutage,
  openLdapRuntimeConfig,
  openOidcRuntimeConfig,
} from '../services/sso/sync.js';

import { CLEARED_INGRESS_COOKIE } from './ingress.js';

/** One message for every way a sign-in can fail, so none of them is an oracle. */
export const REJECTED = 'Username or password is not correct';

/** Defensive email validator for projecting nullable database email columns. */
const validEmailSchema = z.email();

/** Active SSO identity statuses tied to an existing user account. */
const ACTIVE_LINK_STATUSES = ['linked', 'reverify', 'disabled', 'relink'] as const;

/** Optional SSO and session metadata layered onto {@link SessionUser}. */
export type SessionUserExtras = {
  /** Authentication method used to create the current session. */
  readonly authMethod?: SessionAuthMethod;

  /** Linked SSO identity summary, or `null` for local-only accounts. */
  readonly sso?: SessionUserSso | null;

  /** Expiry of owner password-confirmation grace, or `null`. */
  readonly reauthValidUntil?: Date | null;
};

/**
 * How long after a refresh token was spent presenting it again is taken for a second tab, not a
 * copy: the tabs of one browser share the stored token, and one that read it just before another
 * rotated it presents a token spent a moment ago.
 */
const REFRESH_REUSE_GRACE_MS = 20_000;

/**
 * Normalizes a nullable raw auth method string into {@link SessionAuthMethod}.
 *
 * @param raw - Value from `auth.sessions.auth_method`.
 * @returns Narrowed auth method (defaults to `'password'`).
 */
function narrowAuthMethod(raw: string | undefined): SessionAuthMethod {
  return raw === 'ldap' || raw === 'oidc' ? raw : 'password';
}

/**
 * Loads the active linked SSO summary for a session user, or `null` for local-only accounts.
 *
 * @param db - Database handle.
 * @param userId - Target user identifier.
 * @returns Session SSO metadata or `null`.
 */
export async function readSessionUserSso(
  db: ApiContext['db'],
  userId: string,
): Promise<SessionUserSso | null> {
  const rows = await db
    .select({
      providerLabel: schema.auth.ssoProviders.label,
      kind: schema.auth.ssoProviders.kind,
      status: schema.auth.ssoIdentities.status,
      profileFromDirectory: schema.auth.ssoIdentities.profileFromDirectory,
      allowLocalCredentials: schema.auth.ssoProviders.allowLocalCredentials,
    })
    .from(schema.auth.ssoIdentities)
    .innerJoin(
      schema.auth.ssoProviders,
      eq(schema.auth.ssoProviders.id, schema.auth.ssoIdentities.providerId),
    )
    .where(
      and(
        eq(schema.auth.ssoIdentities.userId, userId),
        inArray(schema.auth.ssoIdentities.status, [...ACTIVE_LINK_STATUSES]),
      ),
    )
    .limit(1);

  const row = rows[0];

  if (row === undefined) {
    return null;
  }

  return {
    providerLabel: row.providerLabel,
    kind: narrowProviderKind(row.kind),
    status: narrowIdentityStatus(row.status),
    profileFromDirectory: row.profileFromDirectory,
    allowLocalCredentials: row.allowLocalCredentials,
  };
}

/**
 * Builds the user object the interface needs.
 *
 * @param user - The row.
 * @param permissions - Their resolved grants.
 * @param isTwoFactorEnabled - Whether they have confirmed a second factor.
 * @param avatarUrl - Their picture, or null when they have not set one.
 * @param houseLocale - The house language, which they read while they have chosen none.
 * @param extras - Optional auth method, SSO summary, and re-authentication grace expiry.
 * @returns The session user.
 */
export function toSessionUser(
  user: UserRecord,
  permissions: readonly GrantedPermission[],
  isTwoFactorEnabled: boolean,
  avatarUrl: string | null,
  houseLocale: SupportedLocale,
  extras: SessionUserExtras = {},
): SessionUser {
  const emailCheck = user.email === null ? null : validEmailSchema.safeParse(user.email);

  return sessionUserSchema.parse({
    id: user.id,
    username: user.username,
    email: emailCheck?.success === true ? emailCheck.data : null,
    displayName: user.displayName,
    role: user.roleKey,
    permissions,
    avatarUrl,
    // A language a later build stopped carrying reads as no choice, not as a failed sign-in.
    locale: isSupportedLocale(user.locale) ? user.locale : null,
    houseLocale,
    timezone: user.timezone,
    isTwoFactorEnabled,
    mustChangePassword: user.mustChangePassword,
    ...(extras.authMethod === undefined ? {} : { authMethod: extras.authMethod }),
    hasLocalPassword: user.passwordHash !== '',
    ...(extras.sso === undefined ? {} : { sso: extras.sso }),
    ...(extras.reauthValidUntil === undefined ? {} : { reauthValidUntil: extras.reauthValidUntil }),
  });
}

/**
 * Opens a session and mints the first pair of tokens.
 *
 * @param context - The service context.
 * @param user - Who is signing in.
 * @param request - Where from and with what.
 * @param request.ipAddress - The address the sign-in came from.
 * @param request.userAgent - What signed in.
 * @param request.authMethod - Authentication mechanism that verified the user.
 * @returns The tokens and the user.
 */
export async function issueSession(
  context: ApiContext,
  user: UserRecord,
  request: { ipAddress: string | null; userAgent: string | null; authMethod?: SessionAuthMethod },
): Promise<AuthenticatedResponse> {
  const now = context.now();
  const refresh = generateOpaqueToken();
  const authMethod = request.authMethod ?? 'password';

  const [permissions, isTwoFactorEnabled, avatarUrl, houseLocale, sso, session] = await Promise.all(
    [
      readIdentityGrants(context.db, user, (roleGrants, userGrants) =>
        resolveGrants(roleGrants, userGrants, now),
      ),
      hasConfirmedTotp(context.db, user.id),
      readAvatarUrl(context.db, user.id),
      readHouseLocale(context.db),
      readSessionUserSso(context.db, user.id),
      openSession(context.db, {
        userId: user.id,
        ipAddress: request.ipAddress,
        userAgent: request.userAgent,
        refreshDigest: refresh.digest,
        now,
        authMethod,
      }),
    ],
  );

  const accessToken = await signAccessToken(
    {
      userId: user.id,
      sessionId: session.sessionId,
      username: user.username,
      role: user.roleKey,
      permissions,
      mustChangePassword: user.mustChangePassword,
    },
    context.jwtSecret,
    context.now,
  );

  // Sessions opened strictly at or after a revocation inside the same second must not be refused
  // by the integer-second truncation of the JWT `iat` claim.
  context.authenticator.allowIssuedSession(user.id, session.sessionId, now);

  await recordLoginSuccess(context.db, user.id, now);

  return authenticatedResponseSchema.parse({
    tokens: {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshToken: refresh.secret,
    },
    user: toSessionUser(user, permissions, isTwoFactorEnabled, avatarUrl, houseLocale, {
      authMethod,
      sso,
      reauthValidUntil: context.reauth.validUntil(session.sessionId),
    }),
  });
}

/**
 * Loads the active SSO link row belonging to a user for the currently active provider.
 *
 * @param db - Database handle.
 * @param providerId - Active provider id.
 * @param userId - Local user id.
 * @returns Linked identity metadata, or undefined when none exists.
 */
async function findUserSsoIdentityForProvider(
  db: ApiContext['db'],
  providerId: string,
  userId: string,
): Promise<
  | {
      readonly id: string;
      readonly externalId: string;
      readonly status: string;
      readonly providerRefreshToken: unknown;
    }
  | undefined
> {
  const rows = await db
    .select({
      id: schema.auth.ssoIdentities.id,
      externalId: schema.auth.ssoIdentities.externalId,
      status: schema.auth.ssoIdentities.status,
      providerRefreshToken: schema.auth.ssoIdentities.providerRefreshToken,
    })
    .from(schema.auth.ssoIdentities)
    .where(
      and(
        eq(schema.auth.ssoIdentities.providerId, providerId),
        eq(schema.auth.ssoIdentities.userId, userId),
        inArray(schema.auth.ssoIdentities.status, [...ACTIVE_LINK_STATUSES]),
      ),
    )
    .limit(1);

  return rows[0];
}

/**
 * Maps a non-authenticated provisioning outcome to its structured {@link AuthenticationError}.
 *
 * @param outcome - Non-authenticated outcome returned by `provisionOrQueueIdentity`.
 * @returns Structured authentication error matching `AUTH_FAILURE_REASONS`.
 */
function errorForProvisionOutcome(
  outcome: 'pending_approval' | 'account_disabled' | 'not_authorized',
): AuthenticationError {
  if (outcome === 'pending_approval') {
    return new AuthenticationError('Your account is waiting for administrator approval', {
      details: { reason: 'pending_approval' },
    });
  }

  if (outcome === 'account_disabled') {
    return new AuthenticationError('This account is disabled', {
      details: { reason: 'account_disabled' },
    });
  }

  return new AuthenticationError('Your account is not authorized to sign in', {
    details: { reason: 'not_authorized' },
  });
}

/**
 * Marks a linked OIDC identity `reverify` and revokes its active OIDC sessions after `invalid_grant`.
 *
 * @param context - Service context.
 * @param providerId - Active OIDC provider id.
 * @param identityId - Identity row id to flag.
 * @param user - Linked user row.
 * @param traceId - Request trace id.
 * @param now - Current timestamp.
 */
async function markOidcReverifyAndRevoke(
  context: ApiContext,
  providerId: string,
  identityId: string,
  user: UserRecord,
  traceId: string,
  now: Date,
): Promise<void> {
  const revokedSessionIds = await context.db.transaction(async (tx) => {
    await tx
      .update(schema.auth.ssoIdentities)
      .set({ status: 'reverify', providerRefreshToken: null, updatedAt: now })
      .where(eq(schema.auth.ssoIdentities.id, identityId));

    const revoked = await tx
      .update(schema.auth.sessions)
      .set({ revokedAt: now, revokedReason: 'sso_disabled' })
      .where(and(eq(schema.auth.sessions.userId, user.id), isNull(schema.auth.sessions.revokedAt)))
      .returning({ id: schema.auth.sessions.id });

    const ids = revoked.map((row) => row.id);

    if (ids.length > 0) {
      await tx
        .update(schema.auth.refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            inArray(schema.auth.refreshTokens.sessionId, ids),
            isNull(schema.auth.refreshTokens.revokedAt),
          ),
        );
    }

    return ids;
  });

  context.reauth.clearMany(revokedSessionIds);
  context.authenticator.rejectUserTokensIssuedBefore(user.id, now);
  context.wsRegistry.closeUser(user.id);

  await context.audit.record({
    action: 'sso.user_reverify',
    resourceType: 'user',
    resourceId: user.id,
    result: 'success',
    isSystem: true,
    traceId,
    details: {
      providerId,
      identityId,
      username: user.username,
      isOwner: false,
      revokedSessions: revokedSessionIds.length,
    },
  });
}

/**
 * Completes an LDAP-verified login by provisioning/updating the identity, honoring Nebula TOTP,
 * and minting an `ldap` session when allowed.
 *
 * @param context - Service context.
 * @param provider - Active LDAP provider row.
 * @param ldapUser - Directory user returned after a valid bind.
 * @param password - Verified plaintext password (hashed with argon2id for turn-off conversion).
 * @param meta - Request origin metadata.
 * @param meta.ipAddress - Client IP address.
 * @param meta.userAgent - Client user agent string.
 * @param meta.traceId - Request trace id.
 * @param meta.usernameAttempt - Raw username entered at login.
 * @returns Login response (tokens or two-factor challenge).
 */
async function completeLdapLogin(
  context: ApiContext,
  provider: SsoProviderRecord,
  ldapUser: LdapDirectoryUser,
  password: string,
  meta: {
    readonly ipAddress: string;
    readonly userAgent: string | null;
    readonly traceId: string;
    readonly usernameAttempt: string;
  },
): Promise<LoginResponse> {
  if (ldapUser.isTemporarilyLocked) {
    await context.audit.record({
      action: 'sso.login_failure',
      resourceType: 'user',
      result: 'failure',
      actorLabel: ldapUser.username ?? meta.usernameAttempt,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      traceId: meta.traceId,
      details: { kind: 'ldap', reason: 'locked' },
    });

    throw new AuthenticationError('This account is temporarily locked');
  }

  const [accessGroups, roleMappings, rolesById, directoryPasswordHash] = await Promise.all([
    loadAccessGroupRules(context.db, provider.id),
    loadRoleMappingRules(context.db, provider.id),
    loadRolesById(context.db),
    ldapUser.isDisabled ? Promise.resolve(undefined) : hashPassword(password),
  ]);

  const outcome = await provisionOrQueueIdentity(context, {
    provider,
    profile: {
      externalId: ldapUser.externalId,
      externalUsername: ldapUser.username,
      email: ldapUser.email,
      emailVerified: ldapUser.email !== null,
      displayName: ldapUser.displayName,
      groups: ldapUser.groups,
      avatar: ldapUser.avatar,
      isDisabled: ldapUser.isDisabled,
    },
    accessGroups,
    roleMappings,
    rolesById,
    ...(directoryPasswordHash === undefined ? {} : { directoryPasswordHash }),
    ipAddress: meta.ipAddress,
    traceId: meta.traceId,
  });

  if (outcome.outcome !== 'authenticated') {
    await context.audit.record({
      action: 'sso.login_failure',
      resourceType: 'user',
      result: 'failure',
      actorLabel: ldapUser.username ?? meta.usernameAttempt,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      traceId: meta.traceId,
      details: { kind: 'ldap', reason: outcome.outcome },
    });

    throw errorForProvisionOutcome(outcome.outcome);
  }

  const user = await findUserById(context.db, outcome.userId);

  if (!user?.isActive) {
    throw errorForProvisionOutcome('account_disabled');
  }

  if (await hasConfirmedTotp(context.db, user.id)) {
    const challenge = context.challenges.open(user.id, meta.ipAddress, meta.userAgent, {
      authMethod: 'ldap',
    });

    return loginResponseSchema.parse({
      status: 'two_factor_required',
      challengeId: challenge.id,
      expiresAt: challenge.expiresAt.toISOString(),
    });
  }

  const issued = await issueSession(context, user, {
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    authMethod: 'ldap',
  });

  await context.audit.record({
    action: 'sso.login',
    resourceType: 'user',
    resourceId: user.id,
    result: 'success',
    actorLabel: user.username,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    traceId: meta.traceId,
    details: { kind: 'ldap', created: outcome.created },
  });

  return loginResponseSchema.parse({ status: 'authenticated', ...issued });
}

/**
 * Checks a code against the user's authenticator, then against their recovery codes.
 *
 * A recovery code is burned whether or not the rest of the sign-in succeeds, because it has been
 * disclosed by being typed - leaving it usable would mean a code shoulder-surfed once is a code
 * that works again.
 *
 * @param context - The service context.
 * @param userId - Whose second factor.
 * @param code - What they typed.
 * @returns True when the code was accepted.
 */
async function verifySecondFactor(
  context: ApiContext,
  userId: string,
  code: string,
): Promise<boolean> {
  const stored = await readTotpSecret(context.db, userId);

  if (stored?.confirmedAt == null) {
    return false;
  }

  if (verifyTotp(decryptSecret(stored.secret, context.totpKey), code, context.now)) {
    return true;
  }

  const candidates = await context.db
    .select({
      id: schema.auth.totpRecoveryCodes.id,
      codeHash: schema.auth.totpRecoveryCodes.codeHash,
    })
    .from(schema.auth.totpRecoveryCodes)
    .where(
      and(
        eq(schema.auth.totpRecoveryCodes.userId, userId),
        isNull(schema.auth.totpRecoveryCodes.usedAt),
      ),
    );

  const digest = hashOpaqueToken(code.trim().toLowerCase());
  const match = candidates.find((candidate) => candidate.codeHash.equals(digest));

  if (match === undefined) {
    return false;
  }

  // Only while still unused: of two sign-ins racing with one code, one gets in.
  const burned = await context.db
    .update(schema.auth.totpRecoveryCodes)
    .set({ usedAt: context.now() })
    .where(
      and(
        eq(schema.auth.totpRecoveryCodes.id, match.id),
        isNull(schema.auth.totpRecoveryCodes.usedAt),
      ),
    )
    .returning({ id: schema.auth.totpRecoveryCodes.id });

  return burned.length > 0;
}

/**
 * Registers the sign-in endpoints.
 *
 * @param environment - The server, the registry and the version prefix.
 * @param context - The service context.
 */
export function registerAuthRoutes(environment: RouteEnvironment, context: ApiContext): void {
  definePublicRoute(
    environment,
    {
      method: 'POST',
      url: '/auth/login',
      summary: 'Exchange a username and password for tokens, or for a two-factor challenge',
      tag: 'Authentication',
      body: loginRequestSchema,
      response: loginResponseSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Checks a password and either signs the caller in or asks for their second factor.
     *
     * @param route - The parsed body and the raw request.
     * @returns Tokens, or a challenge.
     * @throws {AuthenticationError} When the credentials are wrong, the account is inactive, or
     * it is locked after repeated failures.
     */
    async (route): Promise<LoginResponse> => {
      const now = context.now();
      const ipAddress = route.request.ip;
      // The username tried is kept with the call, for the firewall (U32); the password never.
      route.request.firewallUsername = route.body.username.slice(0, 120);
      const userAgent = route.request.headers['user-agent'] ?? null;
      const user = await findUserByUsername(context.db, route.body.username);
      const provider = await loadSsoProvider(context.db);
      const isSsoActive = provider?.isEnabled === true;

      if (user === undefined) {
        if (isSsoActive && provider.kind === 'ldap' && !isProviderInOutage(provider, now)) {
          if (context.sso.unknownUsers.isBlocked(route.body.username)) {
            await verifyAgainstDecoy(route.body.password);
            await context.audit.record({
              action: 'auth.login',
              resourceType: 'user',
              result: 'failure',
              actorLabel: route.body.username,
              ipAddress,
              userAgent,
              traceId: route.request.traceId,
              details: { reason: 'unknown_user_throttled' },
            });

            throw new AuthenticationError(REJECTED);
          }

          // Anything the check refuses before asking (an empty password) reads as a wrong password.
          let result: Awaited<ReturnType<typeof context.sso.ldap.verifyUserCredentials>> = {
            ok: false,
            reason: 'invalid_credentials',
          };

          try {
            const runtime = openLdapRuntimeConfig(provider.config, context.secretsKey);
            result = await context.sso.ldap.verifyUserCredentials(
              runtime,
              { by: 'username', value: route.body.username },
              route.body.password,
            );
          } catch (error: unknown) {
            // The directory did not answer: the same for every name, so it says nothing about this one.
            if (error instanceof UpstreamError) {
              await context.audit.record({
                action: 'sso.login_failure',
                resourceType: 'user',
                result: 'failure',
                actorLabel: route.body.username,
                ipAddress,
                userAgent,
                traceId: route.request.traceId,
                details: { kind: 'ldap', reason: 'provider_unreachable' },
              });

              throw new AuthenticationError('The identity provider could not be reached', {
                details: { reason: 'provider_unreachable' },
              });
            }
          }

          if (result.ok) {
            context.sso.unknownUsers.reset(route.body.username);

            return completeLdapLogin(context, provider, result.user, route.body.password, {
              ipAddress,
              userAgent,
              traceId: route.request.traceId,
              usernameAttempt: route.body.username,
            });
          }

          context.sso.unknownUsers.recordFailure(route.body.username);
          await verifyAgainstDecoy(route.body.password);
          await context.audit.record({
            action: 'sso.login_failure',
            resourceType: 'user',
            result: 'failure',
            actorLabel: route.body.username,
            ipAddress,
            userAgent,
            traceId: route.request.traceId,
            details: { kind: 'ldap', reason: 'invalid_credentials' },
          });

          throw new AuthenticationError(REJECTED);
        }

        // The work is done anyway, so that a missing account and a wrong password take the same
        // time. Skipping it here is what turns a login endpoint into a list of valid usernames.
        await verifyAgainstDecoy(route.body.password);
        await context.audit.record({
          action: 'auth.login',
          resourceType: 'user',
          result: 'failure',
          actorLabel: route.body.username,
          ipAddress,
          userAgent,
          traceId: route.request.traceId,
          details: { reason: 'unknown_user' },
        });

        throw new AuthenticationError(REJECTED);
      }

      if ((user.lockedUntil?.getTime() ?? 0) > now.getTime()) {
        await context.audit.record({
          action: 'auth.login',
          resourceType: 'user',
          resourceId: user.id,
          result: 'failure',
          actorLabel: user.username,
          ipAddress,
          userAgent,
          traceId: route.request.traceId,
          details: { reason: 'locked' },
        });

        throw new AuthenticationError('This account is temporarily locked');
      }

      const ssoIdentity =
        isSsoActive && user.roleKey !== 'owner'
          ? await findUserSsoIdentityForProvider(context.db, provider.id, user.id)
          : undefined;

      if (isSsoActive && ssoIdentity !== undefined && user.roleKey !== 'owner') {
        if (isProviderInOutage(provider, now)) {
          await context.audit.record({
            action: 'sso.login_failure',
            resourceType: 'user',
            resourceId: user.id,
            result: 'failure',
            actorLabel: user.username,
            ipAddress,
            userAgent,
            traceId: route.request.traceId,
            details: { kind: provider.kind, reason: 'provider_unreachable' },
          });

          throw new AuthenticationError('The identity provider is currently unreachable', {
            details: { reason: 'provider_unreachable' },
          });
        }

        if (ssoIdentity.status === 'relink') {
          await verifyAgainstDecoy(route.body.password);
          const { failedLoginCount: attempts } = await recordLoginFailure(
            context.db,
            user.id,
            now,
            { limit: FAILED_LOGIN_LIMIT, lockSeconds: ACCOUNT_LOCK_SECONDS },
          );

          await context.audit.record({
            action: 'auth.login',
            resourceType: 'user',
            resourceId: user.id,
            result: 'failure',
            actorLabel: user.username,
            ipAddress,
            userAgent,
            traceId: route.request.traceId,
            details: { reason: 'sso_relink_required', attempts },
          });

          throw new AuthenticationError(REJECTED);
        }

        if (provider.kind === 'oidc') {
          if (!provider.allowLocalCredentials || user.passwordHash === '') {
            await verifyAgainstDecoy(route.body.password);
            const { failedLoginCount: attempts } = await recordLoginFailure(
              context.db,
              user.id,
              now,
              { limit: FAILED_LOGIN_LIMIT, lockSeconds: ACCOUNT_LOCK_SECONDS },
            );

            await context.audit.record({
              action: 'auth.login',
              resourceType: 'user',
              resourceId: user.id,
              result: 'failure',
              actorLabel: user.username,
              ipAddress,
              userAgent,
              traceId: route.request.traceId,
              details: { reason: 'local_credentials_disabled', attempts },
            });

            throw new AuthenticationError(REJECTED);
          }

          const isCorrect = await verifyPassword(user.passwordHash, route.body.password);

          if (!isCorrect) {
            const { failedLoginCount: attempts } = await recordLoginFailure(
              context.db,
              user.id,
              now,
              { limit: FAILED_LOGIN_LIMIT, lockSeconds: ACCOUNT_LOCK_SECONDS },
            );

            await context.audit.record({
              action: 'auth.login',
              resourceType: 'user',
              resourceId: user.id,
              result: 'failure',
              actorLabel: user.username,
              ipAddress,
              userAgent,
              traceId: route.request.traceId,
              details: { reason: 'bad_password', attempts },
            });

            throw new AuthenticationError(REJECTED);
          }

          if (!user.isActive || ssoIdentity.status === 'disabled') {
            throw errorForProvisionOutcome('account_disabled');
          }

          const runtime = openOidcRuntimeConfig(provider.config, context.secretsKey);

          if (!isSealed(ssoIdentity.providerRefreshToken)) {
            await markOidcReverifyAndRevoke(
              context,
              provider.id,
              ssoIdentity.id,
              user,
              route.request.traceId,
              now,
            );
            throw new AuthenticationError(
              'Your account must sign in with the identity provider again',
              { details: { reason: 'sso_error' } },
            );
          }

          const refreshCheck = await context.sso.oidc.verifyRefreshToken(
            runtime,
            ssoIdentity.providerRefreshToken,
            context.secretsKey,
          );

          if (refreshCheck.status === 'invalid_grant') {
            await markOidcReverifyAndRevoke(
              context,
              provider.id,
              ssoIdentity.id,
              user,
              route.request.traceId,
              now,
            );
            throw new AuthenticationError(
              'Your account must sign in with the identity provider again',
              { details: { reason: 'sso_error' } },
            );
          }

          if (refreshCheck.status === 'unreachable') {
            throw new AuthenticationError('The identity provider is currently unreachable', {
              details: { reason: 'provider_unreachable' },
            });
          }

          await context.db
            .update(schema.auth.ssoIdentities)
            .set({
              lastVerifiedAt: now,
              updatedAt: now,
              ...(refreshCheck.rotatedRefreshToken === undefined
                ? {}
                : {
                    providerRefreshToken: sealSecret(
                      refreshCheck.rotatedRefreshToken,
                      context.secretsKey,
                    ),
                  }),
            })
            .where(eq(schema.auth.ssoIdentities.id, ssoIdentity.id));
        } else {
          const runtime = openLdapRuntimeConfig(provider.config, context.secretsKey);
          let ldapResult: Awaited<ReturnType<typeof context.sso.ldap.verifyUserCredentials>>;

          try {
            ldapResult = await context.sso.ldap.verifyUserCredentials(
              runtime,
              { by: 'externalId', value: ssoIdentity.externalId },
              route.body.password,
            );
          } catch (error: unknown) {
            if (error instanceof AuthenticationError) {
              throw new AuthenticationError(REJECTED);
            }

            await context.audit.record({
              action: 'sso.login_failure',
              resourceType: 'user',
              resourceId: user.id,
              result: 'failure',
              actorLabel: user.username,
              ipAddress,
              userAgent,
              traceId: route.request.traceId,
              details: { kind: 'ldap', reason: 'provider_unreachable' },
            });

            throw new AuthenticationError('The identity provider is currently unreachable', {
              details: { reason: 'provider_unreachable' },
            });
          }

          if (ldapResult.ok) {
            return completeLdapLogin(context, provider, ldapResult.user, route.body.password, {
              ipAddress,
              userAgent,
              traceId: route.request.traceId,
              usernameAttempt: user.username,
            });
          }

          // Hybrid fallback is permitted only after confirming the directory account is still enabled and allowed.
          const canCheckHybrid = provider.allowLocalCredentials && user.passwordHash !== '';

          if (canCheckHybrid) {
            const localOk = await verifyPassword(user.passwordHash, route.body.password);

            if (localOk) {
              if (!user.isActive || ssoIdentity.status === 'disabled') {
                throw errorForProvisionOutcome('account_disabled');
              }

              let dirUser: LdapDirectoryUser | null;
              let accessGroups: Awaited<ReturnType<typeof loadAccessGroupRules>>;

              try {
                [dirUser, accessGroups] = await Promise.all([
                  context.sso.ldap.lookupDirectoryUserByExternalId(runtime, ssoIdentity.externalId),
                  loadAccessGroupRules(context.db, provider.id),
                ]);
              } catch {
                await context.audit.record({
                  action: 'sso.login_failure',
                  resourceType: 'user',
                  resourceId: user.id,
                  result: 'failure',
                  actorLabel: user.username,
                  ipAddress,
                  userAgent,
                  traceId: route.request.traceId,
                  details: { kind: 'ldap', reason: 'provider_unreachable' },
                });

                throw new AuthenticationError('The identity provider could not be reached', {
                  details: { reason: 'provider_unreachable' },
                });
              }

              if (dirUser === null || dirUser.isDisabled) {
                throw errorForProvisionOutcome('account_disabled');
              }

              const decision = evaluateGroupAccess({
                providerKind: 'ldap',
                defaultAccessPolicy: provider.defaultAccessPolicy,
                accessGroups,
                userGroups: dirUser.groups,
              });

              if (decision === 'blocked') {
                throw errorForProvisionOutcome('not_authorized');
              }

              if (needsRehash(user.passwordHash)) {
                await updatePasswordHash(
                  context.db,
                  user.id,
                  await hashPassword(route.body.password),
                  now,
                );
              }

              if (await hasConfirmedTotp(context.db, user.id)) {
                const challenge = context.challenges.open(user.id, ipAddress, userAgent, {
                  authMethod: 'password',
                });

                return loginResponseSchema.parse({
                  status: 'two_factor_required',
                  challengeId: challenge.id,
                  expiresAt: challenge.expiresAt.toISOString(),
                });
              }

              const issued = await issueSession(context, user, {
                ipAddress,
                userAgent,
                authMethod: 'password',
              });

              await context.audit.record({
                action: 'auth.login',
                resourceType: 'user',
                resourceId: user.id,
                result: 'success',
                actorLabel: user.username,
                ipAddress,
                userAgent,
                traceId: route.request.traceId,
                details: { hybridFallback: true },
              });

              return loginResponseSchema.parse({ status: 'authenticated', ...issued });
            }
          }

          const { failedLoginCount: attempts } = await recordLoginFailure(
            context.db,
            user.id,
            now,
            { limit: LDAP_FAILED_LOGIN_LIMIT, lockSeconds: ACCOUNT_LOCK_SECONDS },
          );

          await context.audit.record({
            action: 'sso.login_failure',
            resourceType: 'user',
            resourceId: user.id,
            result: 'failure',
            actorLabel: user.username,
            ipAddress,
            userAgent,
            traceId: route.request.traceId,
            details: { kind: 'ldap', reason: 'invalid_credentials', attempts },
          });

          throw new AuthenticationError(REJECTED);
        }
      } else {
        const isCorrect =
          user.passwordHash === ''
            ? await verifyAgainstDecoy(route.body.password)
            : await verifyPassword(user.passwordHash, route.body.password);

        if (!isCorrect || !user.isActive) {
          const { failedLoginCount: attempts } = await recordLoginFailure(
            context.db,
            user.id,
            now,
            {
              limit: FAILED_LOGIN_LIMIT,
              lockSeconds: ACCOUNT_LOCK_SECONDS,
            },
          );

          await context.audit.record({
            action: 'auth.login',
            resourceType: 'user',
            resourceId: user.id,
            result: 'failure',
            actorLabel: user.username,
            ipAddress,
            userAgent,
            traceId: route.request.traceId,
            details: { reason: isCorrect ? 'inactive' : 'bad_password', attempts },
          });

          throw new AuthenticationError(REJECTED);
        }
      }

      // The plaintext is in hand exactly once per sign-in, which is the only moment a hash made
      // with weaker parameters can be upgraded without asking anyone to reset anything.
      if (needsRehash(user.passwordHash)) {
        await updatePasswordHash(context.db, user.id, await hashPassword(route.body.password), now);
      }

      if (await hasConfirmedTotp(context.db, user.id)) {
        const challenge = context.challenges.open(user.id, ipAddress, userAgent, {
          authMethod: 'password',
        });

        return loginResponseSchema.parse({
          status: 'two_factor_required',
          challengeId: challenge.id,
          expiresAt: challenge.expiresAt.toISOString(),
        });
      }

      const issued = await issueSession(context, user, {
        ipAddress,
        userAgent,
        authMethod: 'password',
      });

      await context.audit.record({
        action: 'auth.login',
        resourceType: 'user',
        resourceId: user.id,
        result: 'success',
        actorLabel: user.username,
        ipAddress,
        userAgent,
        traceId: route.request.traceId,
      });

      return loginResponseSchema.parse({ status: 'authenticated', ...issued });
    },
  );

  definePublicRoute(
    environment,
    {
      method: 'POST',
      url: '/auth/two-factor',
      summary: 'Complete a sign-in with a one-time code or a recovery code',
      tag: 'Authentication',
      body: twoFactorRequestSchema,
      response: authenticatedResponseSchema,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Checks the second factor and finishes the sign-in.
     *
     * @param route - The parsed body and the raw request.
     * @returns The tokens and the user.
     * @throws {AuthenticationError} When the challenge is unknown, expired or exhausted, or the
     * code is wrong.
     */
    async (route): Promise<AuthenticatedResponse> => {
      const challenge = context.challenges.attempt(route.body.challengeId);

      if (challenge === undefined) {
        throw new AuthenticationError('This sign-in has expired, start again');
      }

      if (!(await verifySecondFactor(context, challenge.userId, route.body.code))) {
        await context.audit.record({
          action: 'auth.two_factor',
          resourceType: 'user',
          resourceId: challenge.userId,
          result: 'failure',
          ipAddress: challenge.ipAddress,
          userAgent: challenge.userAgent,
          traceId: route.request.traceId,
        });

        throw new AuthenticationError('That code is not correct');
      }

      context.challenges.close(route.body.challengeId);

      const user = await findUserById(context.db, challenge.userId);

      if (!user?.isActive) {
        throw new AuthenticationError(REJECTED);
      }

      const authMethod = challenge.authMethod ?? 'password';
      const issued = await issueSession(context, user, {
        ipAddress: challenge.ipAddress,
        userAgent: challenge.userAgent,
        authMethod,
      });

      await context.audit.record({
        action: authMethod === 'ldap' ? 'sso.login' : 'auth.login',
        resourceType: 'user',
        resourceId: user.id,
        result: 'success',
        actorLabel: user.username,
        ipAddress: challenge.ipAddress,
        userAgent: challenge.userAgent,
        traceId: route.request.traceId,
        details: { secondFactor: true, ...(authMethod === 'ldap' ? { kind: 'ldap' } : {}) },
      });

      return issued;
    },
  );

  definePublicRoute(
    environment,
    {
      method: 'POST',
      url: '/auth/refresh',
      summary: 'Exchange a refresh token for a new pair',
      tag: 'Authentication',
      body: refreshRequestSchema,
      response: authenticatedResponseSchema,
    },

    /**
     * Rotates a refresh token.
     *
     * @param route - The parsed body and the raw request.
     * @returns A new pair of tokens and the current user.
     * @throws {AuthenticationError} When the token is unknown, expired, revoked, or was used
     * longer than {@link REFRESH_REUSE_GRACE_MS} ago - the last of which also revokes the entire
     * session.
     */
    async (route): Promise<AuthenticatedResponse> => {
      const now = context.now();
      const record = await findRefreshToken(context.db, hashOpaqueToken(route.body.refreshToken));

      if (record === undefined) {
        throw new AuthenticationError('That refresh token is not valid');
      }

      if (
        record.usedAt !== null &&
        now.getTime() - record.usedAt.getTime() > REFRESH_REUSE_GRACE_MS
      ) {
        // A spent token being presented again means two parties hold it, and only one of them
        // is supposed to. There is no way to tell which, so the session ends for both.
        await revokeSession(context.db, record.sessionId, 'token_reuse', now);
        context.reauth.clear(record.sessionId);

        // The username is looked up for the trail rather than left as "unknown". This is the
        // one entry an owner will go looking for after a security scare, and an audit record
        // that cannot say whose session was stolen is most of the way to useless.
        const owner = await findUserById(context.db, record.userId);

        await context.audit.record({
          action: 'auth.token_reuse',
          resourceType: 'session',
          resourceId: record.sessionId,
          result: 'failure',
          actorLabel: owner?.username ?? 'unknown',
          ipAddress: route.request.ip,
          userAgent: route.request.headers['user-agent'] ?? null,
          traceId: route.request.traceId,
          details: { userId: record.userId },
        });

        context.logger.warn(
          { sessionId: record.sessionId, userId: record.userId },
          'Refresh token reuse detected, session revoked',
        );

        throw new AuthenticationError('That refresh token is not valid');
      }

      if (
        record.revokedAt !== null ||
        record.sessionRevokedAt !== null ||
        record.expiresAt.getTime() <= now.getTime() ||
        record.sessionExpiresAt.getTime() <= now.getTime()
      ) {
        throw new AuthenticationError('That refresh token is not valid');
      }

      // A country the house does not admit is let in by a trusted session only (F5.4).
      context.firewallGate.admit(route.request, { sessionId: record.sessionId });

      const user = await findUserById(context.db, record.userId);

      if (!user?.isActive) {
        await revokeSession(context.db, record.sessionId, 'admin', now);
        context.reauth.clear(record.sessionId);

        throw new AuthenticationError('That refresh token is not valid');
      }

      if (user.roleKey !== 'owner') {
        const provider = await loadSsoProvider(context.db);

        if (provider?.isEnabled === true && isProviderInOutage(provider, now)) {
          const ssoIdentity = await findUserSsoIdentityForProvider(
            context.db,
            provider.id,
            user.id,
          );

          if (ssoIdentity !== undefined) {
            await revokeSession(context.db, record.sessionId, 'sso_unreachable', now);
            context.authenticator.rejectSession(record.sessionId, now);
            context.reauth.clear(record.sessionId);
            context.wsRegistry.closeSession(record.sessionId);

            throw new AuthenticationError('The identity provider is currently unreachable', {
              details: { reason: 'provider_unreachable' },
            });
          }
        }
      }

      const next = generateOpaqueToken();
      const rotated =
        record.usedAt === null &&
        (await rotateRefreshToken(context.db, {
          previousId: record.id,
          sessionId: record.sessionId,
          digest: next.digest,
          now,
          ip: route.request.ip,
        })) !== undefined;

      // Spent a moment ago - by another tab, or by a request racing this one: a pair of its own
      // in the same session, rather than signing every tab out.
      if (!rotated) {
        await issueRefreshToken(context.db, {
          sessionId: record.sessionId,
          digest: next.digest,
          now,
          ip: route.request.ip,
        });
      }

      const [permissions, isTwoFactorEnabled, sso] = await Promise.all([
        readIdentityGrants(context.db, user, (roleGrants, userGrants) =>
          resolveGrants(roleGrants, userGrants, now),
        ),
        hasConfirmedTotp(context.db, user.id),
        readSessionUserSso(context.db, user.id),
      ]);
      const avatarUrl = await readAvatarUrl(context.db, user.id);
      const houseLocale = await readHouseLocale(context.db);

      const accessToken = await signAccessToken(
        {
          userId: user.id,
          sessionId: record.sessionId,
          username: user.username,
          role: user.roleKey,
          permissions,
          mustChangePassword: user.mustChangePassword,
        },
        context.jwtSecret,
        context.now,
      );

      return authenticatedResponseSchema.parse({
        tokens: {
          accessToken,
          tokenType: 'Bearer',
          expiresIn: ACCESS_TOKEN_TTL_SECONDS,
          refreshToken: next.secret,
        },
        user: toSessionUser(user, permissions, isTwoFactorEnabled, avatarUrl, houseLocale, {
          authMethod: narrowAuthMethod(record.authMethod),
          sso,
          reauthValidUntil: context.reauth.validUntil(record.sessionId),
        }),
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/auth/logout',
      summary: 'End this session, or every session',
      tag: 'Authentication',
      permission: null,
      body: logoutRequestSchema,
      successStatus: 204,
    },

    /**
     * Revokes the caller's session or all of them.
     *
     * @param route - The parsed body and who is asking.
     * @throws {AuthenticationError} When a personal access token asks to end every session.
     */
    async (route): Promise<void> => {
      const now = context.now();

      if (route.body.allSessions) {
        requireSession(route.identity);

        const revokedIds = await revokeAllSessionsWithIds(
          context.db,
          route.identity.userId,
          'logout',
          now,
        );
        context.reauth.clearMany(revokedIds);

        await context.audit.record({
          action: 'auth.logout_all',
          resourceType: 'user',
          resourceId: route.identity.userId,
          result: 'success',
          ...auditOrigin(route),
          details: { sessions: revokedIds.length },
        });
      } else if (route.identity.sessionId !== undefined) {
        await revokeSession(context.db, route.identity.sessionId, 'logout', now);
        context.reauth.clear(route.identity.sessionId);

        await context.audit.record({
          action: 'auth.logout',
          resourceType: 'session',
          resourceId: route.identity.sessionId,
          result: 'success',
          ...auditOrigin(route),
        });
      }

      // The containers' pages close with the session.
      void route.reply.header('set-cookie', CLEARED_INGRESS_COOKIE).status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/auth/session',
      summary: 'Who the current credential belongs to',
      tag: 'Authentication',
      permission: null,
      response: sessionUserSchema,
    },

    /**
     * Describes the caller.
     *
     * @param route - Who is asking.
     * @returns The session user.
     * @throws {AuthenticationError} When the credential names a user who no longer exists.
     */
    async (route): Promise<SessionUser> => {
      const user = await findUserById(context.db, route.identity.userId);

      if (user === undefined) {
        throw new AuthenticationError('This account no longer exists');
      }

      const [isTwoFactorEnabled, avatarUrl, houseLocale, sessionSummary, sso] = await Promise.all([
        hasConfirmedTotp(context.db, user.id),
        readAvatarUrl(context.db, user.id),
        readHouseLocale(context.db),
        route.identity.sessionId === undefined
          ? Promise.resolve(undefined)
          : findSessionSummary(context.db, route.identity.sessionId),
        readSessionUserSso(context.db, user.id),
      ]);

      return toSessionUser(
        user,
        route.identity.permissions,
        isTwoFactorEnabled,
        avatarUrl,
        houseLocale,
        {
          ...(sessionSummary === undefined ? {} : { authMethod: sessionSummary.authMethod }),
          sso,
          reauthValidUntil:
            route.identity.sessionId === undefined
              ? null
              : context.reauth.validUntil(route.identity.sessionId),
        },
      );
    },
  );
}
