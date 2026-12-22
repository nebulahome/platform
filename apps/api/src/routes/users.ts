/**
 * People, roles, sessions and personal access tokens.
 *
 * Two rules run through the whole file. **A person may always act on themselves** - read their
 * profile, change their own password, list and end their own sessions, manage their own tokens -
 * without holding `user:manage`. And **a person may never raise themselves**: creating a user
 * with a role, or changing someone's role, requires `user:manage`, and nothing here lets a
 * caller grant a permission they do not hold.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';

import {
  ConflictError,
  NotFoundError,
  PERSONAL_ACCESS_TOKEN_PREFIX,
  PermissionError,
  SSO_CONVERSION_PASSWORD_LENGTH,
  SSO_FRESH_LOGIN_SECONDS,
  TOTP_RECOVERY_CODE_COUNT,
  ValidationError,
  accessTokenViewSchema,
  changePasswordRequestSchema,
  confirmPasswordBodySchema,
  createAccessTokenRequestSchema,
  createAccessTokenResponseSchema,
  createUserRequestSchema,
  isSupportedLocale,
  resetPasswordRequestSchema,
  resetPasswordResponseSchema,
  sessionViewSchema,
  setAvatarRequestSchema,
  setLocalPasswordRequestSchema,
  ssoLinkUserRequestSchema,
  ssoMergePreviewRequestSchema,
  ssoMergePreviewResponseSchema,
  ssoMergeRequestSchema,
  ssoMergeResponseSchema,
  ssoUnlinkUserRequestSchema,
  ssoUnlinkUserResponseSchema,
  transferAutomationsRequestSchema,
  transferAutomationsResponseSchema,
  twoFactorConfirmRequestSchema,
  twoFactorConfirmResponseSchema,
  twoFactorSetupResponseSchema,
  updateUserRequestSchema,
  userViewSchema,
  type AccessTokenView,
  type CreateAccessTokenResponse,
  type Identity,
  type ResetPasswordResponse,
  type SessionView,
  type SsoMergePreviewResponse,
  type SsoMergeResponse,
  type SsoUnlinkUserResponse,
  type SupportedLocale,
  type TransferAutomationsResponse,
  type TwoFactorConfirmResponse,
  type TwoFactorSetupResponse,
  type UserDeactivatedBy,
  type UserSignIn,
  type UserSsoSummary,
  type UserView,
} from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';

import { hashPassword, verifyPassword } from '../auth/password.js';
import { isPermitted, requirePermission } from '../auth/permissions.js';
import { confirmPassword, requireOwner } from '../auth/reauth.js';
import {
  findSessionSummary,
  findUserById,
  readRoleGrants,
  revokeAllSessionsWithIds,
  revokeSession,
} from '../auth/repository.js';
import { generateOpaqueToken, hashOpaqueToken } from '../auth/tokens.js';
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  totpUri,
  verifyTotp,
} from '../auth/totp.js';
import { loginRateLimit } from '../config.js';
import type { ApiContext } from '../context.js';
import { collectionSchema } from '../http/collection.js';
import { requireSession } from '../http/guard.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { readRoleChange } from '../services/audit-trail.js';
import { auditOrigin } from '../services/audit.js';
import { syncAutomationOnCore } from '../services/automations-core.js';
import { deleteAvatar, readAvatarUrl, readAvatarUrls, writeAvatar } from '../services/avatars.js';
import { createPersonalCalendar, removePersonalCalendar } from '../services/calendar-store.js';
import { lockOwners, refuseOwnerLoss } from '../services/owners.js';
import { refuseEscalation } from '../services/roles.js';
import { narrowIdentityStatus } from '../services/sso/access.js';
import { generateOneTimePassword } from '../services/sso/crypto.js';
import { executeUserMerge, previewUserMerge } from '../services/sso/merge.js';
import { loadSsoProvider } from '../services/sso/provisioning.js';
import { linkExistingUserToSso, unlinkSsoUser } from '../services/sso/service.js';
import {
  deactivateUserInTx,
  finalizeDeactivation,
  finalizeReactivation,
  reactivateUserInTx,
} from '../services/user-lifecycle.js';

import { settleCalendarWrite } from './calendars.js';

/** The path parameters of the per-user routes. */
const userParamsSchema = z.object({ userId: z.uuid() });

/** The path parameters of routes addressing one of the caller's own things. */
const idParamsSchema = z.object({ id: z.uuid() });

/** The name shown in an authenticator app. */
const TOTP_ISSUER = 'Nebula Home';

/** Active SSO link statuses shown on `user.signIn`. */
const ACTIVE_SSO_LINK_STATUSES = ['linked', 'reverify', 'disabled', 'relink'] as const;

/**
 * Reads whether a user is tied to single sign-on, and whether the house lets such accounts keep a
 * local password.
 *
 * @param context - The service context.
 * @param userId - Whose link to read.
 * @returns The house's hybrid switch, or `undefined` for an account no provider holds.
 */
async function readSsoLink(
  context: ApiContext,
  userId: string,
): Promise<{ allowLocalCredentials: boolean } | undefined> {
  const rows = await context.db
    .select({ allowLocalCredentials: schema.auth.ssoProviders.allowLocalCredentials })
    .from(schema.auth.ssoIdentities)
    .innerJoin(
      schema.auth.ssoProviders,
      eq(schema.auth.ssoProviders.id, schema.auth.ssoIdentities.providerId),
    )
    .where(
      and(
        eq(schema.auth.ssoIdentities.userId, userId),
        eq(schema.auth.ssoProviders.isEnabled, true),
        inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
      ),
    )
    .limit(1);

  return rows[0];
}

/** Defensive email validator for projecting nullable email columns into contract views. */
const validEmailSchema = z.email();

/**
 * Validates and trims an email address string for contract responses.
 *
 * @param raw - Nullable email string from Postgres.
 * @returns Valid email string or `null`.
 */
function sanitizeEmail(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }

  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    return null;
  }

  const parsed = validEmailSchema.safeParse(trimmed);

  return parsed.success ? parsed.data : null;
}

/**
 * Narrows a stored `deactivated_by` column without type assertions.
 *
 * @param raw - Raw database column value.
 * @returns Narrowed reason or `null`.
 */
function narrowDeactivatedBy(raw: string | null | undefined): UserDeactivatedBy | null {
  if (raw === 'admin' || raw === 'directory' || raw === 'sso_off') {
    return raw;
  }

  return null;
}

/**
 * Projects a raw SSO identity row and password hash presence into {@link UserSignIn}.
 *
 * @param hasLocalPassword - Whether `auth.users.password_hash` is non-empty.
 * @param identity - Optional active SSO identity row for this user.
 * @returns Structured credential source summary.
 */
function toUserSignIn(
  hasLocalPassword: boolean,
  identity:
    | {
        readonly identityId: string;
        readonly externalUsername: string | null;
        readonly email: string | null;
        readonly groups: readonly string[];
        readonly status: string;
        readonly profileFromDirectory: boolean;
        readonly lastVerifiedAt: Date | null;
      }
    | undefined,
): UserSignIn {
  if (identity === undefined) {
    return { source: 'local', sso: null };
  }

  const sso: UserSsoSummary = {
    identityId: identity.identityId,
    externalUsername: identity.externalUsername,
    email: sanitizeEmail(identity.email),
    groups: [...identity.groups],
    status: narrowIdentityStatus(identity.status),
    profileFromDirectory: identity.profileFromDirectory,
    lastVerifiedAt: identity.lastVerifiedAt,
  };

  return {
    source: hasLocalPassword ? 'both' : 'sso',
    sso,
  };
}

/**
 * Counts active and creator-paused automations per user id from raw automation rows.
 *
 * @param rows - Automation ownership and pause state rows.
 * @returns Map from user id to active and paused counts.
 */
function countAutomationsByCreator(
  rows: readonly {
    readonly createdBy: string | null;
    readonly isEnabled: boolean;
    readonly pausedReason: string | null;
  }[],
): Map<string, { paused: number; active: number }> {
  const counts = new Map<string, { paused: number; active: number }>();

  for (const row of rows) {
    if (row.createdBy === null) {
      continue;
    }

    const entry = counts.get(row.createdBy) ?? { paused: 0, active: 0 };

    if (row.isEnabled) {
      entry.active += 1;
    } else if (row.pausedReason === 'creator_deactivated') {
      entry.paused += 1;
    }

    counts.set(row.createdBy, entry);
  }

  return counts;
}

/**
 * Enforces both an interactive signed-in session and the built-in `owner` role.
 *
 * @param identity - Verified caller identity.
 */
function requireOwnerSession(identity: Identity): void {
  requireSession(identity);
  requireOwner(identity);
}

/**
 * A person's language as the API shows it: one this build carries, or null for "the house's".
 *
 * A tag a later build stopped carrying is read as no choice rather than failing every read of
 * the people page.
 *
 * @param stored - The column.
 * @returns The language, or null.
 */
function languageOf(stored: string | null): SupportedLocale | null {
  return isSupportedLocale(stored) ? stored : null;
}

/**
 * Reads a user and shapes it for the API, including sign-in sources and automation counts.
 *
 * @param context - The service context.
 * @param userId - Which user.
 * @returns The view.
 * @throws {NotFoundError} When no living user has that id.
 */
export async function readUserView(context: ApiContext, userId: string): Promise<UserView> {
  const user = await findUserById(context.db, userId);

  if (user === undefined) {
    throw new NotFoundError('No such user', { details: { userId } });
  }

  const [totp, avatarUrl, ssoRows, automationRows] = await Promise.all([
    context.db
      .select({ confirmedAt: schema.auth.totpSecrets.confirmedAt })
      .from(schema.auth.totpSecrets)
      .where(eq(schema.auth.totpSecrets.userId, userId))
      .limit(1),
    readAvatarUrl(context.db, userId),
    context.db
      .select({
        identityId: schema.auth.ssoIdentities.id,
        externalUsername: schema.auth.ssoIdentities.externalUsername,
        email: schema.auth.ssoIdentities.email,
        groups: schema.auth.ssoIdentities.groups,
        status: schema.auth.ssoIdentities.status,
        profileFromDirectory: schema.auth.ssoIdentities.profileFromDirectory,
        lastVerifiedAt: schema.auth.ssoIdentities.lastVerifiedAt,
      })
      .from(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.userId, userId),
          inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
        ),
      )
      .limit(1),
    context.db
      .select({
        createdBy: schema.registry.automations.createdBy,
        isEnabled: schema.registry.automations.isEnabled,
        pausedReason: schema.registry.automations.pausedReason,
      })
      .from(schema.registry.automations)
      .where(eq(schema.registry.automations.createdBy, userId)),
  ]);

  const counts = countAutomationsByCreator(automationRows).get(userId) ?? {
    paused: 0,
    active: 0,
  };

  return userViewSchema.parse({
    id: user.id,
    username: user.username,
    email: sanitizeEmail(user.email),
    displayName: user.displayName,
    role: user.roleKey,
    locale: languageOf(user.locale),
    timezone: user.timezone,
    isActive: user.isActive,
    isTwoFactorEnabled: totp[0]?.confirmedAt != null,
    avatarUrl,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    lockedUntil: user.lockedUntil,
    signIn: toUserSignIn(user.passwordHash !== '', ssoRows[0]),
    deactivatedBy: narrowDeactivatedBy(user.deactivatedBy),
    pausedAutomationCount: counts.paused,
    activeAutomationCount: counts.active,
    createdAt: user.createdAt,
  });
}

/**
 * Finds a role the caller may hand out: one granting nothing they do not hold themselves. Without
 * that, `user:manage` alone would make anyone, themselves included, the owner.
 *
 * @param context - The service context.
 * @param identity - Who is handing it out.
 * @param key - The role key.
 * @returns The role's id.
 * @throws {ValidationError} When no role has that key.
 * @throws {PermissionError} When the role grants something the caller does not hold.
 */
async function requireAssignableRoleId(
  context: ApiContext,
  identity: Identity,
  key: string,
): Promise<string> {
  const rows = await context.db
    .select({ id: schema.auth.roles.id })
    .from(schema.auth.roles)
    .where(eq(schema.auth.roles.key, key))
    .limit(1);

  const role = rows[0];

  if (role === undefined) {
    throw new ValidationError(`No role ${key}`, { details: { role: key } });
  }

  refuseEscalation(
    identity,
    (await readRoleGrants(context.db, role.id)).map((grant) => grant.key),
  );

  return role.id;
}

/**
 * Registers the people and credentials endpoints.
 *
 * @param environment - The server, the registry and the version prefix.
 * @param context - The service context.
 */
export function registerUserRoutes(environment: RouteEnvironment, context: ApiContext): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/users',
      summary: 'List people with accounts',
      tag: 'People',
      permission: 'user:read',
      response: collectionSchema(userViewSchema),
    },

    /**
     * Lists users.
     *
     * @param route - Who is asking.
     * @returns Every living account.
     */
    async (route): Promise<{ items: UserView[] }> => {
      requirePermission(route.identity, 'user:read');

      const rows = await context.db
        .select({
          id: schema.auth.users.id,
          username: schema.auth.users.username,
          email: schema.auth.users.email,
          displayName: schema.auth.users.displayName,
          role: schema.auth.roles.key,
          locale: schema.auth.users.locale,
          timezone: schema.auth.users.timezone,
          isActive: schema.auth.users.isActive,
          deactivatedBy: schema.auth.users.deactivatedBy,
          passwordHash: schema.auth.users.passwordHash,
          mustChangePassword: schema.auth.users.mustChangePassword,
          lastLoginAt: schema.auth.users.lastLoginAt,
          lockedUntil: schema.auth.users.lockedUntil,
          createdAt: schema.auth.users.createdAt,
          confirmedAt: schema.auth.totpSecrets.confirmedAt,
        })
        .from(schema.auth.users)
        .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
        .leftJoin(schema.auth.totpSecrets, eq(schema.auth.totpSecrets.userId, schema.auth.users.id))
        .where(isNull(schema.auth.users.deletedAt))
        .orderBy(asc(schema.auth.users.username));

      const userIds = rows.map((row) => row.id);
      const [avatars, ssoRows, automationRows] = await Promise.all([
        readAvatarUrls(context.db, userIds),
        userIds.length === 0
          ? Promise.resolve([])
          : context.db
              .select({
                userId: schema.auth.ssoIdentities.userId,
                identityId: schema.auth.ssoIdentities.id,
                externalUsername: schema.auth.ssoIdentities.externalUsername,
                email: schema.auth.ssoIdentities.email,
                groups: schema.auth.ssoIdentities.groups,
                status: schema.auth.ssoIdentities.status,
                profileFromDirectory: schema.auth.ssoIdentities.profileFromDirectory,
                lastVerifiedAt: schema.auth.ssoIdentities.lastVerifiedAt,
              })
              .from(schema.auth.ssoIdentities)
              .where(
                and(
                  inArray(schema.auth.ssoIdentities.userId, userIds),
                  inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
                ),
              ),
        userIds.length === 0
          ? Promise.resolve([])
          : context.db
              .select({
                createdBy: schema.registry.automations.createdBy,
                isEnabled: schema.registry.automations.isEnabled,
                pausedReason: schema.registry.automations.pausedReason,
              })
              .from(schema.registry.automations)
              .where(inArray(schema.registry.automations.createdBy, userIds)),
      ]);

      const ssoByUser = new Map<string, (typeof ssoRows)[number]>();

      for (const ssoRow of ssoRows) {
        if (ssoRow.userId !== null && !ssoByUser.has(ssoRow.userId)) {
          ssoByUser.set(ssoRow.userId, ssoRow);
        }
      }

      const automationsByUser = countAutomationsByCreator(automationRows);

      return {
        items: rows.map((row) => {
          const counts = automationsByUser.get(row.id) ?? { paused: 0, active: 0 };

          return userViewSchema.parse({
            id: row.id,
            username: row.username,
            email: sanitizeEmail(row.email),
            displayName: row.displayName,
            role: row.role,
            locale: languageOf(row.locale),
            timezone: row.timezone,
            isActive: row.isActive,
            isTwoFactorEnabled: row.confirmedAt != null,
            mustChangePassword: row.mustChangePassword,
            avatarUrl: avatars.get(row.id) ?? null,
            lastLoginAt: row.lastLoginAt,
            lockedUntil: row.lockedUntil,
            signIn: toUserSignIn(row.passwordHash !== '', ssoByUser.get(row.id)),
            deactivatedBy: narrowDeactivatedBy(row.deactivatedBy),
            pausedAutomationCount: counts.paused,
            activeAutomationCount: counts.active,
            createdAt: row.createdAt,
          });
        }),
      };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users',
      summary: 'Create an account',
      tag: 'People',
      permission: 'user:manage',
      body: createUserRequestSchema,
      response: userViewSchema,
      successStatus: 201,
    },

    /**
     * Creates a user.
     *
     * @param route - The parsed body and who is asking.
     * @returns The new account.
     * @throws {ConflictError} When the username or email is already taken by a living account.
     */
    async (route): Promise<UserView> => {
      requirePermission(route.identity, 'user:manage');

      const roleId = await requireAssignableRoleId(context, route.identity, route.body.role);
      const now = context.now();

      const existing = await context.db
        .select({ id: schema.auth.users.id })
        .from(schema.auth.users)
        .where(
          and(
            eq(schema.auth.users.username, route.body.username),
            isNull(schema.auth.users.deletedAt),
          ),
        )
        .limit(1);

      if (existing.length > 0) {
        throw new ConflictError('That username is taken', {
          details: { username: route.body.username },
        });
      }

      const [created] = await context.db
        .insert(schema.auth.users)
        .values({
          username: route.body.username,
          email: route.body.email ?? null,
          displayName: route.body.displayName,
          passwordHash: await hashPassword(route.body.password),
          roleId,
          locale: route.body.locale,
          timezone: route.body.timezone,
          mustChangePassword: route.body.mustChangePassword,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.auth.users.id });

      if (created === undefined) {
        throw new ConflictError('The account could not be created');
      }

      await context.audit.record({
        action: 'user.create',
        resourceType: 'user',
        resourceId: created.id,
        result: 'success',
        ...auditOrigin(route),
        details: { username: route.body.username, role: route.body.role },
      });

      // Everyone has a calendar of their own, and a member or above edits House and Waste.
      const calendarId = await createPersonalCalendar(context.db, {
        id: created.id,
        username: route.body.username,
        displayName: route.body.displayName,
        roleKey: route.body.role,
      });

      if (calendarId !== null) {
        await settleCalendarWrite(context, route, 'calendar.create', calendarId, {
          kind: 'personal',
        });
      }

      void route.reply
        .status(201)
        .header('location', `${environment.basePath}/users/${created.id}`);

      return readUserView(context, created.id);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/users/me',
      summary: 'Read your own account',
      tag: 'People',
      permission: null,
      response: userViewSchema,
    },

    /**
     * Reads the caller's own account.
     *
     * @param route - Who is asking.
     * @returns Their account.
     */
    async (route): Promise<UserView> => readUserView(context, route.identity.userId),
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/users/:userId',
      summary: 'Read one account',
      tag: 'People',
      permission: 'user:read',
      params: userParamsSchema,
      response: userViewSchema,
    },

    /**
     * Reads one account.
     *
     * @param route - The path parameters and who is asking.
     * @returns The account.
     */
    async (route): Promise<UserView> => {
      if (route.params.userId !== route.identity.userId) {
        requirePermission(route.identity, 'user:read');
      }

      return readUserView(context, route.params.userId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'PATCH',
      url: '/users/:userId',
      summary: 'Change an account',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      body: updateUserRequestSchema,
      response: userViewSchema,
    },

    /**
     * Changes an account.
     *
     * A person may edit their own profile without `user:manage`, but not their own role or
     * whether they are active - those are the two fields that would let anyone promote
     * themselves. Taking the owner role from someone, by another role or by deactivation, also
     * needs an owner and another active owner left ({@link refuseOwnerLoss}).
     *
     * @param route - The path parameters, the body and who is asking.
     * @returns The updated account.
     */
    async (route): Promise<UserView> => {
      const isSelf = route.params.userId === route.identity.userId;
      const changesPrivilege =
        route.body.role !== undefined ||
        route.body.isActive !== undefined ||
        route.body.profileFromDirectory !== undefined;
      const mayLoseOwner =
        (route.body.role !== undefined && route.body.role !== 'owner') ||
        route.body.isActive === false;

      if (!isSelf || changesPrivilege) {
        requirePermission(route.identity, 'user:manage');
      }

      if (
        isSelf &&
        route.body.profileFromDirectory !== true &&
        (route.body.displayName !== undefined || route.body.email !== undefined)
      ) {
        const ssoRows = await context.db
          .select({ profileFromDirectory: schema.auth.ssoIdentities.profileFromDirectory })
          .from(schema.auth.ssoIdentities)
          .where(
            and(
              eq(schema.auth.ssoIdentities.userId, route.params.userId),
              inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
            ),
          )
          .limit(1);

        if (
          ssoRows[0]?.profileFromDirectory === true &&
          route.body.profileFromDirectory !== false
        ) {
          throw new ConflictError('Display name and email are managed by your identity provider', {
            details: { reason: 'profile_managed_by_directory' },
          });
        }
      }

      const now = context.now();
      const values: Record<string, unknown> = { updatedAt: now };

      if (route.body.email !== undefined) {
        values['email'] = route.body.email;
      }

      if (route.body.displayName !== undefined) {
        values['displayName'] = route.body.displayName;
      }

      if (route.body.locale !== undefined) {
        values['locale'] = route.body.locale;
      }

      if (route.body.timezone !== undefined) {
        values['timezone'] = route.body.timezone;
      }

      if (route.body.role !== undefined) {
        const nextRoleId = await requireAssignableRoleId(context, route.identity, route.body.role);
        values['roleId'] = nextRoleId;

        // An owner confirms sensitive changes with a local password and keeps it through outages.
        if (route.body.role === 'owner') {
          const target = await findUserById(context.db, route.params.userId);

          if (target?.passwordHash === '') {
            throw new ConflictError(
              'An owner needs a local password. Reset this account’s password first.',
              { details: { reason: 'owner_needs_local_password' } },
            );
          }
        }

        const ssoLinkRows = await context.db
          .select({
            providerId: schema.auth.ssoIdentities.providerId,
            roleId: schema.auth.users.roleId,
            roleKey: schema.auth.roles.key,
          })
          .from(schema.auth.ssoIdentities)
          .innerJoin(
            schema.auth.ssoProviders,
            eq(schema.auth.ssoProviders.id, schema.auth.ssoIdentities.providerId),
          )
          .innerJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
          .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
          .where(
            and(
              eq(schema.auth.ssoIdentities.userId, route.params.userId),
              eq(schema.auth.ssoProviders.isEnabled, true),
              inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
            ),
          )
          .limit(1);
        const ssoLink = ssoLinkRows[0];

        if (ssoLink !== undefined && ssoLink.roleKey !== 'owner' && nextRoleId !== ssoLink.roleId) {
          const mappings = await context.db
            .select({ id: schema.auth.ssoRoleMappings.id })
            .from(schema.auth.ssoRoleMappings)
            .where(eq(schema.auth.ssoRoleMappings.providerId, ssoLink.providerId))
            .limit(1);

          if (mappings.length > 0) {
            throw new ConflictError('This role is managed by single sign-on', {
              details: { reason: 'role_managed_by_sso' },
            });
          }
        }
      }

      const hasOtherFields = Object.keys(values).length > 1;
      const roleChanges =
        route.body.role === undefined
          ? []
          : [await readRoleChange(context.db, route.params.userId, route.body.role)];
      const profileFromDirectory = route.body.profileFromDirectory;

      if (route.body.isActive === false) {
        const deactivated = await context.db.transaction(async (tx) => {
          if (mayLoseOwner) {
            refuseOwnerLoss(await lockOwners(tx), route.identity.userId, route.params.userId);
          }

          if (hasOtherFields) {
            await tx
              .update(schema.auth.users)
              .set(values)
              .where(
                and(
                  eq(schema.auth.users.id, route.params.userId),
                  isNull(schema.auth.users.deletedAt),
                ),
              );
          }

          if (profileFromDirectory !== undefined) {
            await tx
              .update(schema.auth.ssoIdentities)
              .set({ profileFromDirectory, updatedAt: now })
              .where(
                and(
                  eq(schema.auth.ssoIdentities.userId, route.params.userId),
                  inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
                ),
              );
          }

          return deactivateUserInTx(tx, route.params.userId, 'admin', 'admin', now);
        });

        await finalizeDeactivation(context, deactivated, {
          by: 'admin',
          actor: { identity: route.identity },
          revokedReason: 'admin',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        });

        if (route.body.role !== undefined) {
          await context.audit.record({
            action: 'user.update',
            resourceType: 'user',
            resourceId: route.params.userId,
            result: 'success',
            ...auditOrigin(route),
            details: { role: route.body.role, changes: roleChanges },
          });
        }

        return readUserView(context, route.params.userId);
      }

      if (route.body.isActive === true) {
        const reactivated = await context.db.transaction(async (tx) => {
          if (mayLoseOwner) {
            refuseOwnerLoss(await lockOwners(tx), route.identity.userId, route.params.userId);
          }

          const result = await reactivateUserInTx(tx, route.params.userId, 'admin', now);

          if (hasOtherFields) {
            await tx
              .update(schema.auth.users)
              .set(values)
              .where(
                and(
                  eq(schema.auth.users.id, route.params.userId),
                  isNull(schema.auth.users.deletedAt),
                ),
              );
          }

          if (profileFromDirectory !== undefined) {
            await tx
              .update(schema.auth.ssoIdentities)
              .set({ profileFromDirectory, updatedAt: now })
              .where(
                and(
                  eq(schema.auth.ssoIdentities.userId, route.params.userId),
                  inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
                ),
              );
          }

          return result;
        });

        await finalizeReactivation(context, reactivated, {
          by: 'admin',
          actor: { identity: route.identity },
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        });

        if (route.body.role !== undefined) {
          await context.audit.record({
            action: 'user.update',
            resourceType: 'user',
            resourceId: route.params.userId,
            result: 'success',
            ...auditOrigin(route),
            details: { role: route.body.role, changes: roleChanges },
          });
        }

        return readUserView(context, route.params.userId);
      }

      const updated = await context.db.transaction(async (tx) => {
        if (mayLoseOwner) {
          refuseOwnerLoss(await lockOwners(tx), route.identity.userId, route.params.userId);
        }

        const rows = await tx
          .update(schema.auth.users)
          .set(values)
          .where(
            and(eq(schema.auth.users.id, route.params.userId), isNull(schema.auth.users.deletedAt)),
          )
          .returning({ id: schema.auth.users.id });

        if (rows.length > 0 && profileFromDirectory !== undefined) {
          await tx
            .update(schema.auth.ssoIdentities)
            .set({ profileFromDirectory, updatedAt: now })
            .where(
              and(
                eq(schema.auth.ssoIdentities.userId, route.params.userId),
                inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
              ),
            );
        }

        return rows;
      });

      if (updated.length === 0) {
        throw new NotFoundError('No such user', { details: { userId: route.params.userId } });
      }

      if (changesPrivilege) {
        await context.audit.record({
          action: 'user.update',
          resourceType: 'user',
          resourceId: route.params.userId,
          result: 'success',
          ...auditOrigin(route),
          details: {
            ...(route.body.role === undefined
              ? {}
              : { role: route.body.role, changes: roleChanges }),
            ...(profileFromDirectory === undefined ? {} : { profileFromDirectory }),
          },
        });
      }

      return readUserView(context, route.params.userId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/users/:userId',
      summary: 'Delete an account',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      successStatus: 204,
    },

    /**
     * Soft-deletes an account and revokes everything it could sign in with.
     *
     * Soft, because `system.audit_log` and `registry.automations.created_by` name this user, and
     * an audit trail that loses the identity of the actor is not an audit trail.
     *
     * @param route - The path parameters and who is asking.
     * @throws {ValidationError} When a caller tries to delete their own account. Someone else has
     * to do it.
     * @throws {PermissionError} When the account is an owner's and the caller is not an owner.
     * @throws {ConflictError} When the account is the last active owner's.
     */
    async (route): Promise<void> => {
      requirePermission(route.identity, 'user:manage');

      if (route.params.userId === route.identity.userId) {
        throw new ValidationError('You cannot delete your own account');
      }

      const now = context.now();
      const deleted = await context.db.transaction(async (tx) => {
        refuseOwnerLoss(await lockOwners(tx), route.identity.userId, route.params.userId);

        const rows = await tx
          .update(schema.auth.users)
          .set({
            deletedAt: now,
            isActive: false,

            // Cleared rather than kept: a soft-deleted row that still holds a verifiable hash is
            // a dormant account waiting for the deletion to be undone by a bug.
            passwordHash: '',
            updatedAt: now,
          })
          .where(
            and(eq(schema.auth.users.id, route.params.userId), isNull(schema.auth.users.deletedAt)),
          )
          .returning({ id: schema.auth.users.id, username: schema.auth.users.username });

        const target = rows[0];
        let pausedAutomationIds: string[] = [];

        if (target !== undefined) {
          // Move linked SSO identities to Declined (`excluded_reason = 'deleted'`) so they are not auto-recreated.
          await tx
            .update(schema.auth.ssoIdentities)
            .set({
              userId: null,
              status: 'excluded',
              excludedReason: 'deleted',
              excludedBy: route.identity.userId,
              conflictUserId: null,
              providerRefreshToken: null,
              directoryPasswordHash: null,
              updatedAt: now,
            })
            .where(
              and(
                eq(schema.auth.ssoIdentities.userId, target.id),
                inArray(schema.auth.ssoIdentities.status, [...ACTIVE_SSO_LINK_STATUSES]),
              ),
            );

          await tx
            .update(schema.auth.ssoIdentities)
            .set({ userId: null, updatedAt: now })
            .where(
              and(
                eq(schema.auth.ssoIdentities.userId, target.id),
                eq(schema.auth.ssoIdentities.status, 'relink'),
              ),
            );

          const paused = await tx
            .update(schema.registry.automations)
            .set({ isEnabled: false, pausedReason: 'creator_deactivated', updatedAt: now })
            .where(
              and(
                eq(schema.registry.automations.createdBy, target.id),
                eq(schema.registry.automations.isEnabled, true),
              ),
            )
            .returning({ id: schema.registry.automations.id });

          pausedAutomationIds = paused.map((entry) => entry.id);
        }

        return { rows, pausedAutomationIds };
      });

      const row = deleted.rows[0];

      if (row === undefined) {
        throw new NotFoundError('No such user', { details: { userId: route.params.userId } });
      }

      const revokedIds = await revokeAllSessionsWithIds(context.db, row.id, 'admin', now);
      context.reauth.clearMany(revokedIds);
      context.authenticator.rejectUserTokensIssuedBefore(row.id, now);
      context.wsRegistry.closeUser(row.id);

      const automationLink = {
        bus: context.bus,
        traceId: route.request.traceId,
        timeoutMs: context.config.API_BUS_TIMEOUT_MS,
        logger: context.logger,
      };
      await Promise.all(
        deleted.pausedAutomationIds.map((automationId) =>
          syncAutomationOnCore(automationLink, automationId),
        ),
      );

      // The row stays, so its cascades never fire: the personal calendar and the editor rows
      // go here, its events, entity and share-link membership with it.
      const calendarId = await removePersonalCalendar(context.db, row.id);

      if (calendarId !== null) {
        await settleCalendarWrite(context, route, 'calendar.delete', calendarId, {
          kind: 'personal',
        });
      }
      await context.db
        .update(schema.auth.accessTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(schema.auth.accessTokens.userId, row.id),
            isNull(schema.auth.accessTokens.revokedAt),
          ),
        );

      await context.audit.record({
        action: 'user.delete',
        resourceType: 'user',
        resourceId: row.id,
        result: 'success',
        ...auditOrigin(route),
        details: { username: row.username },
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/me/password',
      summary: 'Change your own password',
      tag: 'People',
      permission: null,
      body: changePasswordRequestSchema,
      successStatus: 204,
    },

    /**
     * Replaces the caller's password and signs every session out, this one included.
     *
     * @param route - The parsed body and who is asking.
     * @throws {AuthenticationError} With a personal access token.
     * @throws {ValidationError} When the current password is wrong.
     */
    async (route): Promise<void> => {
      requireSession(route.identity);

      const user = await findUserById(context.db, route.identity.userId);

      if (user === undefined) {
        throw new NotFoundError('No such user');
      }

      if (!(await verifyPassword(user.passwordHash, route.body.currentPassword))) {
        throw new ValidationError('The current password is not correct');
      }

      const now = context.now();

      await context.db
        .update(schema.auth.users)
        .set({
          passwordHash: await hashPassword(route.body.newPassword),
          mustChangePassword: false,
          updatedAt: now,
        })
        .where(eq(schema.auth.users.id, user.id));

      // Every session, this one too, so the caller signs in again with the new password: changing
      // a password is what someone does after suspecting it was learned, and leaving the other
      // sessions alive would leave the suspicion standing.
      const revokedIds = await revokeAllSessionsWithIds(
        context.db,
        user.id,
        'password_change',
        now,
      );
      context.reauth.clearMany(revokedIds);

      for (const sessionId of revokedIds) {
        if (sessionId !== route.identity.sessionId) {
          context.authenticator.rejectSession(sessionId, now);
        }
      }

      await context.audit.record({
        action: 'user.password_change',
        resourceType: 'user',
        resourceId: user.id,
        result: 'success',
        ...auditOrigin(route),
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/users/me/sessions',
      summary: 'List your own sessions',
      tag: 'People',
      permission: null,
      response: collectionSchema(sessionViewSchema),
    },

    /**
     * Lists the caller's live sessions.
     *
     * @param route - Who is asking.
     * @returns Every session that has not been revoked.
     */
    async (route): Promise<{ items: SessionView[] }> => {
      const rows = await context.db
        .select({
          id: schema.auth.sessions.id,
          ipAddress: schema.auth.sessions.ipAddress,
          userAgent: schema.auth.sessions.userAgent,
          createdAt: schema.auth.sessions.createdAt,
          lastSeenAt: schema.auth.sessions.lastSeenAt,
          expiresAt: schema.auth.sessions.expiresAt,
          trusted: schema.auth.sessions.trusted,
          authMethod: schema.auth.sessions.authMethod,
        })
        .from(schema.auth.sessions)
        .where(
          and(
            eq(schema.auth.sessions.userId, route.identity.userId),
            isNull(schema.auth.sessions.revokedAt),
          ),
        )
        .orderBy(asc(schema.auth.sessions.createdAt));

      return {
        items: rows.map((row) =>
          sessionViewSchema.parse({ ...row, isCurrent: row.id === route.identity.sessionId }),
        ),
      };
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/users/me/sessions/:id',
      summary: 'End one of your own sessions',
      tag: 'People',
      permission: null,
      params: idParamsSchema,
      successStatus: 204,
    },

    /**
     * Revokes one of the caller's sessions.
     *
     * @param route - The path parameters and who is asking.
     * @throws {NotFoundError} When the session is not theirs. Not `403`: whether a session id
     * exists is not something one person should learn about another.
     */
    async (route): Promise<void> => {
      const rows = await context.db
        .select({ id: schema.auth.sessions.id })
        .from(schema.auth.sessions)
        .where(
          and(
            eq(schema.auth.sessions.id, route.params.id),
            eq(schema.auth.sessions.userId, route.identity.userId),
          ),
        )
        .limit(1);

      if (rows.length === 0) {
        throw new NotFoundError('No such session');
      }

      await revokeSession(context.db, route.params.id, 'logout', context.now());
      context.reauth.clear(route.params.id);
      await context.audit.record({
        action: 'auth.session_end',
        resourceType: 'session',
        resourceId: route.params.id,
        result: 'success',
        ...auditOrigin(route),
      });
      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/users/me/tokens',
      summary: 'List your own personal access tokens',
      tag: 'People',
      permission: null,
      response: collectionSchema(accessTokenViewSchema),
    },

    /**
     * Lists the caller's tokens.
     *
     * @param route - Who is asking.
     * @returns Every token they have issued and not revoked.
     */
    async (route): Promise<{ items: AccessTokenView[] }> => {
      const rows = await context.db
        .select({
          id: schema.auth.accessTokens.id,
          name: schema.auth.accessTokens.name,
          tokenPrefix: schema.auth.accessTokens.tokenPrefix,
          lastUsedAt: schema.auth.accessTokens.lastUsedAt,
          expiresAt: schema.auth.accessTokens.expiresAt,
          createdAt: schema.auth.accessTokens.createdAt,
          trusted: schema.auth.accessTokens.trusted,
        })
        .from(schema.auth.accessTokens)
        .where(
          and(
            eq(schema.auth.accessTokens.userId, route.identity.userId),
            isNull(schema.auth.accessTokens.revokedAt),
          ),
        )
        .orderBy(asc(schema.auth.accessTokens.createdAt));

      const tokenIds = rows.map((row) => row.id);
      const grants =
        tokenIds.length === 0
          ? []
          : await context.db
              .select({
                accessTokenId: schema.auth.accessTokenPermissions.accessTokenId,
                key: schema.auth.permissions.key,
                scope: schema.auth.accessTokenPermissions.scope,
              })
              .from(schema.auth.accessTokenPermissions)
              .innerJoin(
                schema.auth.permissions,
                eq(schema.auth.permissions.id, schema.auth.accessTokenPermissions.permissionId),
              )
              .where(inArray(schema.auth.accessTokenPermissions.accessTokenId, tokenIds));

      const byToken = new Map<string, { key: string; scope: string }[]>();

      for (const grant of grants) {
        byToken.set(grant.accessTokenId, [
          ...(byToken.get(grant.accessTokenId) ?? []),
          { key: grant.key, scope: grant.scope },
        ]);
      }

      return {
        items: rows.map((row) =>
          accessTokenViewSchema.parse({ ...row, permissions: byToken.get(row.id) ?? [] }),
        ),
      };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/me/tokens',
      summary: 'Issue a personal access token',
      tag: 'People',
      permission: null,
      body: createAccessTokenRequestSchema,
      response: createAccessTokenResponseSchema,
      successStatus: 201,
    },

    /**
     * Issues a token, scoped to permissions the caller already holds.
     *
     * @param route - The parsed body and who is asking.
     * @returns The token, with its secret shown exactly once.
     * @throws {AuthenticationError} With a personal access token: a token does not mint tokens.
     * @throws {PermissionError} When the token would declare something the caller cannot do.
     * Refused rather than silently narrowed: a token that quietly does less than it was asked
     * for fails later, somewhere else, for reasons nobody can see.
     */
    async (route): Promise<CreateAccessTokenResponse> => {
      requireSession(route.identity);

      for (const declared of route.body.permissions) {
        if (
          !isPermitted(
            route.identity.permissions,
            declared.key,
            declared.scope === '*' ? [] : [declared.scope],
          )
        ) {
          requirePermission(route.identity, declared.key, [declared.scope]);
        }
      }

      const now = context.now();
      const secret = generateOpaqueToken(PERSONAL_ACCESS_TOKEN_PREFIX);
      const tokenPrefix = secret.secret.slice(0, PERSONAL_ACCESS_TOKEN_PREFIX.length + 6);

      const created = await context.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(schema.auth.accessTokens)
          .values({
            userId: route.identity.userId,
            name: route.body.name,
            tokenHash: secret.digest,
            tokenPrefix,
            expiresAt: route.body.expiresAt === null ? null : new Date(route.body.expiresAt),
            createdAt: now,
          })
          .returning({ id: schema.auth.accessTokens.id });

        if (row === undefined) {
          throw new ConflictError('The token could not be created');
        }

        const keys = route.body.permissions.map((entry) => entry.key);
        const permissionRows = await tx
          .select({ id: schema.auth.permissions.id, key: schema.auth.permissions.key })
          .from(schema.auth.permissions)
          .where(inArray(schema.auth.permissions.key, keys));

        const idByKey = new Map(permissionRows.map((entry) => [entry.key, entry.id]));

        await tx.insert(schema.auth.accessTokenPermissions).values(
          route.body.permissions.map((entry) => {
            const permissionId = idByKey.get(entry.key);

            if (permissionId === undefined) {
              throw new ValidationError(`No permission ${entry.key}`, {
                details: { permission: entry.key },
              });
            }

            return { accessTokenId: row.id, permissionId, scope: entry.scope };
          }),
        );

        return row.id;
      });

      await context.audit.record({
        action: 'token.create',
        resourceType: 'access_token',
        resourceId: created,
        result: 'success',
        ...auditOrigin(route),
        details: { name: route.body.name, permissions: route.body.permissions.map((e) => e.key) },
      });

      void route.reply.status(201);

      return createAccessTokenResponseSchema.parse({
        token: {
          id: created,
          name: route.body.name,
          tokenPrefix,
          permissions: route.body.permissions,
          lastUsedAt: null,
          expiresAt: route.body.expiresAt === null ? null : new Date(route.body.expiresAt),
          createdAt: now,
        },
        secret: secret.secret,
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/users/me/tokens/:id',
      summary: 'Revoke one of your own personal access tokens',
      tag: 'People',
      permission: null,
      params: idParamsSchema,
      successStatus: 204,
    },

    /**
     * Revokes a token.
     *
     * @param route - The path parameters and who is asking.
     * @throws {NotFoundError} When the token is not theirs.
     */
    async (route): Promise<void> => {
      const revoked = await context.db
        .update(schema.auth.accessTokens)
        .set({ revokedAt: context.now() })
        .where(
          and(
            eq(schema.auth.accessTokens.id, route.params.id),
            eq(schema.auth.accessTokens.userId, route.identity.userId),
            isNull(schema.auth.accessTokens.revokedAt),
          ),
        )
        .returning({ id: schema.auth.accessTokens.id });

      if (revoked.length === 0) {
        throw new NotFoundError('No such token');
      }

      await context.audit.record({
        action: 'token.revoke',
        resourceType: 'access_token',
        resourceId: route.params.id,
        result: 'success',
        ...auditOrigin(route),
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/me/two-factor',
      summary: 'Begin two-factor enrolment',
      tag: 'People',
      permission: null,
      response: twoFactorSetupResponseSchema,

      // 200, not the 201 a POST defaults to: this starts an enrolment, it does not create a
      // resource with a location. Nothing is enforced until the next call confirms it.
      successStatus: 200,
    },

    /**
     * Generates and stores an unconfirmed secret.
     *
     * Nothing is enforced yet. A secret stored as confirmed here would lock out anyone who
     * scanned the code into the wrong app or lost the phone before testing it.
     *
     * @param route - Who is asking.
     * @returns The secret and the URI to scan.
     * @throws {AuthenticationError} With a personal access token.
     * @throws {ConflictError} When a second factor is already on: storing an unconfirmed secret
     * over it would turn it off without a word, since sign-in only asks for a confirmed one.
     */
    async (route): Promise<TwoFactorSetupResponse> => {
      requireSession(route.identity);

      const secret = generateTotpSecret();
      const now = context.now();

      const stored = await context.db
        .insert(schema.auth.totpSecrets)
        .values({
          userId: route.identity.userId,
          secret: encryptSecret(secret, context.totpKey),
          confirmedAt: null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.auth.totpSecrets.userId,
          set: {
            secret: encryptSecret(secret, context.totpKey),
            confirmedAt: null,
            updatedAt: now,
          },
          // Only an enrolment never confirmed is started over.
          setWhere: isNull(schema.auth.totpSecrets.confirmedAt),
        })
        .returning({ userId: schema.auth.totpSecrets.userId });

      if (stored.length === 0) {
        throw new ConflictError('Two-factor authentication is already on; turn it off first');
      }

      return twoFactorSetupResponseSchema.parse({
        secret: secret.toString('base64'),
        uri: totpUri(secret, route.identity.username, TOTP_ISSUER),
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/me/two-factor/confirm',
      summary: 'Confirm two-factor enrolment and receive recovery codes',
      tag: 'People',
      permission: null,
      body: twoFactorConfirmRequestSchema,
      response: twoFactorConfirmResponseSchema,
      successStatus: 200,
    },

    /**
     * Confirms enrolment by checking one generated code.
     *
     * @param route - The parsed body and who is asking.
     * @returns The recovery codes, shown exactly once.
     * @throws {AuthenticationError} With a personal access token.
     * @throws {ValidationError} When enrolment was never started, or the code is wrong.
     */
    async (route): Promise<TwoFactorConfirmResponse> => {
      requireSession(route.identity);

      const rows = await context.db
        .select({ secret: schema.auth.totpSecrets.secret })
        .from(schema.auth.totpSecrets)
        .where(eq(schema.auth.totpSecrets.userId, route.identity.userId))
        .limit(1);

      const stored = rows[0];

      if (stored === undefined) {
        throw new ValidationError('Two-factor enrolment has not been started');
      }

      if (
        !verifyTotp(decryptSecret(stored.secret, context.totpKey), route.body.code, context.now)
      ) {
        throw new ValidationError('That code is not correct');
      }

      const now = context.now();
      const codes = generateRecoveryCodes(TOTP_RECOVERY_CODE_COUNT);

      await context.db.transaction(async (tx) => {
        await tx
          .update(schema.auth.totpSecrets)
          .set({ confirmedAt: now, updatedAt: now })
          .where(eq(schema.auth.totpSecrets.userId, route.identity.userId));

        await tx
          .delete(schema.auth.totpRecoveryCodes)
          .where(eq(schema.auth.totpRecoveryCodes.userId, route.identity.userId));

        await tx.insert(schema.auth.totpRecoveryCodes).values(
          codes.map((code) => ({
            userId: route.identity.userId,
            codeHash: hashOpaqueToken(code),
            createdAt: now,
          })),
        );
      });

      await context.audit.record({
        action: 'user.two_factor_enabled',
        resourceType: 'user',
        resourceId: route.identity.userId,
        result: 'success',
        ...auditOrigin(route),
      });

      return twoFactorConfirmResponseSchema.parse({ recoveryCodes: codes });
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/users/me/two-factor',
      summary: 'Turn off two-factor authentication',
      tag: 'People',
      permission: null,
      successStatus: 204,
    },

    /**
     * Removes the caller's second factor.
     *
     * @param route - Who is asking.
     * @throws {AuthenticationError} With a personal access token.
     */
    async (route): Promise<void> => {
      requireSession(route.identity);

      await context.db.transaction(async (tx) => {
        await tx
          .delete(schema.auth.totpSecrets)
          .where(eq(schema.auth.totpSecrets.userId, route.identity.userId));
        await tx
          .delete(schema.auth.totpRecoveryCodes)
          .where(eq(schema.auth.totpRecoveryCodes.userId, route.identity.userId));
      });

      await context.audit.record({
        action: 'user.two_factor_disabled',
        resourceType: 'user',
        resourceId: route.identity.userId,
        result: 'success',
        ...auditOrigin(route),
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'PUT',
      url: '/users/:userId/avatar',
      summary: 'Set a picture for an account',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      body: setAvatarRequestSchema,
      response: userViewSchema,
      successStatus: 200,
    },

    /**
     * Stores a picture.
     *
     * A person may set their own without `user:manage`, on the same rule as the rest of their
     * profile: a picture says who you are, and who you are is yours to say.
     *
     * @param route - The path parameters, the body and who is asking.
     * @returns The account as it now stands.
     * @throws {NotFoundError} When no living user has that id.
     */
    async (route): Promise<UserView> => {
      const isSelf = route.params.userId === route.identity.userId;

      if (!isSelf) {
        requirePermission(route.identity, 'user:manage');
      }

      // Read first, so an id that names nobody is a 404 rather than a foreign key violation
      // reported as a 500.
      const target = await findUserById(context.db, route.params.userId);

      if (target === undefined) {
        throw new NotFoundError('No such user', { details: { userId: route.params.userId } });
      }

      await writeAvatar(context.db, route.params.userId, route.body.mime, route.body.data);

      if (!isSelf) {
        // Only when it is somebody else's account. Changing your own picture is not an event
        // anybody needs to be able to look up later.
        await context.audit.record({
          action: 'user.avatar_set',
          resourceType: 'user',
          resourceId: route.params.userId,
          result: 'success',
          ...auditOrigin(route),
        });
      }

      return readUserView(context, route.params.userId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/users/:userId/avatar',
      summary: 'Remove the picture from an account',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      successStatus: 204,
    },

    /**
     * Removes a picture.
     *
     * Silent when there was none. The caller asked for an account with no picture and that is
     * what they have.
     *
     * @param route - The path parameters and who is asking.
     */
    async (route): Promise<void> => {
      if (route.params.userId !== route.identity.userId) {
        requirePermission(route.identity, 'user:manage');
      }

      await deleteAvatar(context.db, route.params.userId);
      await context.audit.record({
        action: 'user.avatar_remove',
        resourceType: 'user',
        resourceId: route.params.userId,
        result: 'success',
        ...auditOrigin(route),
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/me/local-password',
      summary: 'Set a hybrid local backup password after a fresh SSO sign-in',
      tag: 'People',
      permission: null,
      body: setLocalPasswordRequestSchema,
      successStatus: 204,
    },

    /**
     * Allows an SSO-linked user to set a local backup password when hybrid mode is enabled and
     * their current session authenticated via SSO within {@link SSO_FRESH_LOGIN_SECONDS}.
     *
     * @param route - New password payload and caller identity.
     */
    async (route): Promise<void> => {
      requireSession(route.identity);
      const sessionId = route.identity.sessionId;

      if (sessionId === undefined) {
        throw new PermissionError('Sign in with SSO again to set a local backup password', {
          details: { reason: 'fresh_sso_login_required' },
        });
      }

      const provider = await loadSsoProvider(context.db);

      if (provider?.isEnabled !== true || !provider.allowLocalCredentials) {
        throw new ConflictError('Hybrid local backup passwords are not enabled');
      }

      const linked = await context.db
        .select({ id: schema.auth.ssoIdentities.id })
        .from(schema.auth.ssoIdentities)
        .where(
          and(
            eq(schema.auth.ssoIdentities.providerId, provider.id),
            eq(schema.auth.ssoIdentities.userId, route.identity.userId),
            inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify']),
          ),
        )
        .limit(1);

      if (linked.length === 0) {
        throw new ConflictError('Local backup passwords apply only to SSO-linked accounts');
      }

      const session = await findSessionSummary(context.db, sessionId);
      const now = context.now();
      const isFreshSso =
        session !== undefined &&
        (session.authMethod === 'oidc' || session.authMethod === 'ldap') &&
        now.getTime() - session.createdAt.getTime() <= SSO_FRESH_LOGIN_SECONDS * 1_000;

      if (!isFreshSso) {
        throw new PermissionError('Sign in with SSO again to set a local backup password', {
          details: { reason: 'fresh_sso_login_required' },
        });
      }

      await context.db
        .update(schema.auth.users)
        .set({
          passwordHash: await hashPassword(route.body.newPassword),
          mustChangePassword: false,
          updatedAt: now,
        })
        .where(eq(schema.auth.users.id, route.identity.userId));

      await context.audit.record({
        action: 'user.password_change',
        resourceType: 'user',
        resourceId: route.identity.userId,
        result: 'success',
        ...auditOrigin(route),
        details: { hybridLocalPassword: true },
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/merge/preview',
      summary: 'Preview resources moved when merging an SSO account and a local account',
      tag: 'People',
      permission: 'user:manage',
      body: ssoMergePreviewRequestSchema,
      response: ssoMergePreviewResponseSchema,
      successStatus: 200,
    },

    /**
     * Validates a candidate merge pair and returns resource counts without modifying data.
     *
     * @param route - Merge preview request and owner identity.
     * @returns Preview payload shaped for the merge confirmation modal.
     */
    async (route): Promise<SsoMergePreviewResponse> => {
      requireOwnerSession(route.identity);
      const winnerUserId =
        route.body.winner === 'sso' ? route.body.ssoUserId : route.body.localUserId;
      const loserUserId =
        route.body.winner === 'sso' ? route.body.localUserId : route.body.ssoUserId;
      const preview = await previewUserMerge(context.db, { winnerUserId, loserUserId });

      return ssoMergePreviewResponseSchema.parse({
        ssoUser: route.body.winner === 'sso' ? preview.winnerUser : preview.loserUser,
        localUser: route.body.winner === 'local' ? preview.winnerUser : preview.loserUser,
        winner: route.body.winner,
        loserResources: preview.loserResources,
        deduplicatesPersonalCalendar: preview.deduplicatesPersonalCalendar,
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/merge',
      summary: 'Merge an SSO account and a local account transactionally',
      tag: 'People',
      permission: 'user:manage',
      body: ssoMergeRequestSchema,
      response: ssoMergeResponseSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Executes a serializable account merge after owner password confirmation (D5, D12).
     *
     * @param route - Merge request and owner identity.
     * @returns Winner/loser ids and moved resource counts.
     */
    async (route): Promise<SsoMergeResponse> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'user.merge',
          resourceType: 'user',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      const winnerUserId =
        route.body.winner === 'sso' ? route.body.ssoUserId : route.body.localUserId;
      const loserUserId =
        route.body.winner === 'sso' ? route.body.localUserId : route.body.ssoUserId;
      const result = await executeUserMerge(
        context,
        { winnerUserId, loserUserId },
        {
          identity: route.identity,
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
      );

      return ssoMergeResponseSchema.parse(result);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/:userId/link-sso',
      summary: 'Link an existing local account to an unlinked SSO identity',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      body: ssoLinkUserRequestSchema,
      response: userViewSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Explicitly links a local account to a queued or relink SSO identity (owner-only, D5, D12).
     *
     * @param route - Target user id, identity id, confirmation password, and owner context.
     * @returns Updated user view.
     */
    async (route): Promise<UserView> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'sso.identity_link',
          resourceType: 'user',
          resourceId: route.params.userId,
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      await linkExistingUserToSso(
        context,
        {
          userId: route.params.userId,
          identityId: route.body.identityId,
          profileFromDirectory: route.body.profileFromDirectory,
        },
        {
          identity: route.identity,
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
      );

      return readUserView(context, route.params.userId);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/:userId/unlink-sso',
      summary: 'Unlink an account from SSO and keep it active locally',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      body: ssoUnlinkUserRequestSchema,
      response: ssoUnlinkUserResponseSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Unlinks one user from SSO, returning a one-time password only when no local password exists.
     *
     * @param route - Target user id, optional confirmation password, and owner context.
     * @returns Conversion summary.
     */
    async (route): Promise<SsoUnlinkUserResponse> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'user.unlink',
          resourceType: 'user',
          resourceId: route.params.userId,
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      return unlinkSsoUser(context, route.params.userId, {
        identity: route.identity,
        ipAddress: route.request.ip,
        traceId: route.request.traceId,
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/users/:userId/local-password',
      summary: 'Remove a non-owner user hybrid backup local password',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      body: confirmPasswordBodySchema.optional(),
      successStatus: 204,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Clears a non-owner user's local password hash, revokes password sessions, and cuts JWT/WS.
     *
     * @param route - Target user id, optional confirmation password, and owner context.
     */
    async (route): Promise<void> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body?.confirmPassword,
        {
          action: 'user.update',
          resourceType: 'user',
          resourceId: route.params.userId,
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      const target = await findUserById(context.db, route.params.userId);

      if (target === undefined) {
        throw new NotFoundError('No such user', { details: { userId: route.params.userId } });
      }

      if (target.roleKey === 'owner') {
        throw new ConflictError('Owner accounts must keep a local password');
      }

      // A local account without its password could never sign in again.
      if ((await readSsoLink(context, target.id)) === undefined) {
        throw new ConflictError('Only single sign-on accounts can do without a local password', {
          details: { reason: 'not_sso_linked' },
        });
      }

      const now = context.now();
      const revokedSessionIds = await context.db.transaction(async (tx) => {
        await tx
          .update(schema.auth.users)
          .set({ passwordHash: '', mustChangePassword: false, updatedAt: now })
          .where(eq(schema.auth.users.id, target.id));

        const revoked = await tx
          .update(schema.auth.sessions)
          .set({ revokedAt: now, revokedReason: 'sso_off' })
          .where(
            and(
              eq(schema.auth.sessions.userId, target.id),
              eq(schema.auth.sessions.authMethod, 'password'),
              isNull(schema.auth.sessions.revokedAt),
            ),
          )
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
      context.authenticator.rejectUserTokensIssuedBefore(target.id, now);

      for (const sessionId of revokedSessionIds) {
        context.wsRegistry.closeSession(sessionId);
      }

      await context.audit.record({
        action: 'user.update',
        resourceType: 'user',
        resourceId: target.id,
        result: 'success',
        ...auditOrigin(route),
        details: {
          removedLocalPassword: true,
          username: target.username,
          revokedSessions: revokedSessionIds.length,
        },
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/:userId/reset-password',
      summary: 'Generate a one-time password and force password change on next sign-in',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      body: resetPasswordRequestSchema,
      response: resetPasswordResponseSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Resets another non-service user's password to a CSPRNG 24-char one-time value (shown once).
     *
     * @param route - Target user id, optional confirmation password, and owner context.
     * @returns Generated one-time password response (never logged or audited).
     */
    async (route): Promise<ResetPasswordResponse> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body.confirmPassword,
        {
          action: 'user.reset_password',
          resourceType: 'user',
          resourceId: route.params.userId,
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      if (route.params.userId === route.identity.userId) {
        throw new ValidationError('Use Change password to update your own password');
      }

      const target = await findUserById(context.db, route.params.userId);

      if (target === undefined) {
        throw new NotFoundError('No such user', { details: { userId: route.params.userId } });
      }

      if (target.roleKey === 'service') {
        throw new ConflictError('Service accounts do not use passwords');
      }

      // With local passwords off the new one could not sign in, yet it would demand to be changed.
      if (
        target.roleKey !== 'owner' &&
        (await readSsoLink(context, target.id))?.allowLocalCredentials === false
      ) {
        throw new ConflictError(
          'Local passwords are turned off for single sign-on accounts. Turn them on first.',
          { details: { reason: 'local_credentials_disabled' } },
        );
      }

      const now = context.now();
      const oneTimePassword = generateOneTimePassword(SSO_CONVERSION_PASSWORD_LENGTH);
      const passwordHash = await hashPassword(oneTimePassword);

      const revokedSessionIds = await context.db.transaction(async (tx) => {
        await tx
          .update(schema.auth.users)
          .set({
            passwordHash,
            mustChangePassword: true,
            failedLoginCount: 0,
            lockedUntil: null,
            updatedAt: now,
          })
          .where(eq(schema.auth.users.id, target.id));

        const revoked = await tx
          .update(schema.auth.sessions)
          .set({ revokedAt: now, revokedReason: 'password_change' })
          .where(
            and(eq(schema.auth.sessions.userId, target.id), isNull(schema.auth.sessions.revokedAt)),
          )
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
      context.authenticator.rejectUserTokensIssuedBefore(target.id, now);
      context.wsRegistry.closeUser(target.id);

      await context.audit.record({
        action: 'user.reset_password',
        resourceType: 'user',
        resourceId: target.id,
        result: 'success',
        ...auditOrigin(route),
        details: { username: target.username, revokedSessions: revokedSessionIds.length },
      });

      return resetPasswordResponseSchema.parse({
        userId: target.id,
        username: target.username,
        oneTimePassword,
        mustChangePassword: true,
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/users/:userId/two-factor',
      summary: 'Reset another user two-factor enrolment',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      body: confirmPasswordBodySchema.optional(),
      successStatus: 204,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Deletes a user's TOTP secret and recovery codes after owner password confirmation.
     *
     * @param route - Target user id, optional confirmation password, and owner context.
     */
    async (route): Promise<void> => {
      requireOwnerSession(route.identity);
      await confirmPassword(
        context,
        route.identity,
        route.body?.confirmPassword,
        {
          action: 'user.reset_two_factor',
          resourceType: 'user',
          resourceId: route.params.userId,
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: true },
      );

      const target = await findUserById(context.db, route.params.userId);

      if (target === undefined) {
        throw new NotFoundError('No such user', { details: { userId: route.params.userId } });
      }

      await context.db.transaction(async (tx) => {
        await tx
          .delete(schema.auth.totpSecrets)
          .where(eq(schema.auth.totpSecrets.userId, target.id));
        await tx
          .delete(schema.auth.totpRecoveryCodes)
          .where(eq(schema.auth.totpRecoveryCodes.userId, target.id));
      });

      await context.audit.record({
        action: 'user.reset_two_factor',
        resourceType: 'user',
        resourceId: target.id,
        result: 'success',
        ...auditOrigin(route),
        details: { username: target.username },
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/:userId/sign-out',
      summary: 'Sign a user out of every active session and socket',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      successStatus: 204,
    },

    /**
     * Revokes all active sessions, cuts in-flight JWTs, and closes WebSockets for the target user.
     *
     * @param route - Target user id and owner context.
     */
    async (route): Promise<void> => {
      requireOwnerSession(route.identity);
      const target = await findUserById(context.db, route.params.userId);

      if (target === undefined) {
        throw new NotFoundError('No such user', { details: { userId: route.params.userId } });
      }

      const now = context.now();
      const revokedIds = await revokeAllSessionsWithIds(context.db, target.id, 'admin', now);
      context.reauth.clearMany(revokedIds);
      context.authenticator.rejectUserTokensIssuedBefore(target.id, now);
      context.wsRegistry.closeUser(target.id);

      await context.audit.record({
        action: 'auth.logout_all',
        resourceType: 'user',
        resourceId: target.id,
        result: 'success',
        ...auditOrigin(route),
        details: { byOwner: true, username: target.username, sessions: revokedIds.length },
      });

      void route.reply.status(204);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/users/:userId/transfer-automations',
      summary: 'Transfer ownership of automations created by one user to another',
      tag: 'People',
      permission: 'user:manage',
      params: userParamsSchema,
      body: transferAutomationsRequestSchema,
      response: transferAutomationsResponseSchema,
      successStatus: 200,
    },

    /**
     * Reassigns either all or creator-paused automations from `:userId` to `targetUserId` and
     * notifies `core` for each updated automation.
     *
     * @param route - Source user id, target user id, scope, and owner context.
     * @returns Transfer count and affected automation ids.
     */
    async (route): Promise<TransferAutomationsResponse> => {
      requireOwnerSession(route.identity);

      if (route.params.userId === route.body.targetUserId) {
        throw new ValidationError('Choose a different target user');
      }

      const [sourceUser, targetUser] = await Promise.all([
        findUserById(context.db, route.params.userId),
        findUserById(context.db, route.body.targetUserId),
      ]);

      if (sourceUser === undefined) {
        throw new NotFoundError('No such user', { details: { userId: route.params.userId } });
      }

      if (targetUser === undefined) {
        throw new NotFoundError('Target user not found', {
          details: { userId: route.body.targetUserId },
        });
      }

      const now = context.now();
      const whereClause =
        route.body.scope === 'paused'
          ? and(
              eq(schema.registry.automations.createdBy, sourceUser.id),
              eq(schema.registry.automations.isEnabled, false),
              eq(schema.registry.automations.pausedReason, 'creator_deactivated'),
            )
          : eq(schema.registry.automations.createdBy, sourceUser.id);

      const updated = await context.db
        .update(schema.registry.automations)
        .set({ createdBy: targetUser.id, updatedAt: now })
        .where(whereClause)
        .returning({ id: schema.registry.automations.id });

      const automationIds = updated.map((row) => row.id);
      const link = {
        bus: context.bus,
        traceId: route.request.traceId,
        timeoutMs: context.config.API_BUS_TIMEOUT_MS,
        logger: context.logger,
      };

      await Promise.all(automationIds.map((id) => syncAutomationOnCore(link, id)));

      await context.audit.record({
        action: 'automation.transfer',
        resourceType: 'user',
        resourceId: sourceUser.id,
        result: 'success',
        ...auditOrigin(route),
        details: {
          fromUserId: sourceUser.id,
          fromUsername: sourceUser.username,
          targetUserId: targetUser.id,
          targetUsername: targetUser.username,
          scope: route.body.scope,
          transferredCount: automationIds.length,
        },
      });

      return transferAutomationsResponseSchema.parse({
        fromUserId: sourceUser.id,
        targetUserId: targetUser.id,
        transferredCount: automationIds.length,
        automationIds,
      });
    },
  );
}
