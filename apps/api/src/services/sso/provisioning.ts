/**
 * Identity provisioning, local-conflict detection, approvals queue, declined list, and relink
 * workflows for SSO.
 *
 * External identities are never automatically linked to existing local accounts. Any collision on
 * normalized username or case-insensitive email queues the identity with `status = 'conflict'`
 * for explicit owner review. Newly provisioned accounts receive an empty `password_hash`, a
 * personal calendar via `createPersonalCalendar`, and a role resolved by {@link resolveMappedRole}.
 */
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { newTraceId } from '@nebulahome/bus';
import {
  AVATAR_MAXIMUM_BYTES,
  AVATAR_MIME_TYPES,
  ConflictError,
  NotFoundError,
  SSO_USERNAME_PATTERN,
  ValidationError,
  type AvatarMimeType,
  type Identity,
  type SsoApproveIdentityRequest,
  type SsoApprovalsPage,
  type SsoApprovalsQuery,
  type SsoBulkApprovalsRequest,
  type SsoBulkApprovalsResponse,
  type SsoConflictUser,
  type SsoDeclinedIdentity,
  type SsoDeclinedListResponse,
  type SsoDefaultAccessPolicy,
  type SsoIdentityView,
  type SsoProviderKind,
  type SsoRelinkCandidate,
  type SsoRelinkPreviewResponse,
} from '@nebulahome/contracts';
import { schema, sealSecret, type Database } from '@nebulahome/db';

/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import type { ApiContext } from '../../context.js';
/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import { decodeCursor, encodeCursor } from '../../http/pagination.js';
import { createPersonalCalendar } from '../calendar-store.js';

import {
  builtInForbiddenRoleIdsFrom,
  evaluateGroupAccess,
  loadRolesById,
  narrowAccessPolicy,
  narrowDefaultAccessPolicy,
  narrowIdentityStatus,
  narrowProviderKind,
  normalizeGroupKey,
  recordSeenGroupNames,
  resolveMappedRole,
  SSO_FORBIDDEN_ROLE_KEYS,
  type AccessGroupRule,
  type RoleMappingRule,
  type RoleSummary,
} from './access.js';
import { normalizeUsername, type ValidatedLdapAvatar } from './crypto.js';

/** Maximum suffix retries when generating a unique non-conflicting username. */
const MAX_USERNAME_SUFFIX_ATTEMPTS = 500;

/** Email schema used when projecting optional external emails into API views. */
const validEmailSchema = z.email();

/** Database transaction handle produced by `Database.transaction`. */
export type ProvisionTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Read/write query surface usable both inside and outside transactions. */
export type ProvisionWriter = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;

/** Collaborators required by provisioning, approvals, declined, and relink operations. */
export type ProvisionContext = Pick<ApiContext, 'db' | 'audit' | 'secretsKey' | 'now'>;

/** Actor attribution passed into mutation methods for auditing. */
export type ProvisionActor = {
  /** Authenticated owner identity initiating the action. */
  readonly identity?: Identity | undefined;

  /** True when initiated by background sync or a non-interactive system task. */
  readonly isSystem?: boolean;

  /** Request source IP address. */
  readonly ipAddress?: string | null;

  /** Request or pass trace id. */
  readonly traceId?: string;
};

/** Narrowed singleton provider record read from `auth.sso_providers`. */
export type SsoProviderRecord = {
  /** Provider row id. */
  readonly id: string;

  /** Protocol (`oidc` or `ldap`). */
  readonly kind: SsoProviderKind;

  /** OIDC issuer or LDAP base DN. */
  readonly realm: string;

  /** Human-readable provider display name. */
  readonly label: string;

  /** Whether SSO is actively enforced. */
  readonly isEnabled: boolean;

  /** Raw JSON configuration document containing sealed secrets. */
  readonly config: unknown;

  /** Canonical NebulaHome base URL for OIDC redirect URIs. */
  readonly publicUrl: string | null;

  /** Fallback access policy for unmatched groups. */
  readonly defaultAccessPolicy: SsoDefaultAccessPolicy;

  /** Default fallback role id. */
  readonly defaultRoleId: string;

  /** Whether SSO users may set a local hybrid backup password. */
  readonly allowLocalCredentials: boolean;

  /** Timestamp of the latest sync or OIDC liveness pass. */
  readonly lastSyncAt: Date | null;

  /** Summary JSON of the latest sync pass. */
  readonly lastSyncResult: unknown;

  /** Start of the current consecutive reachability outage, or `null` when reachable. */
  readonly unreachableSince: Date | null;

  /** Last modification timestamp. */
  readonly updatedAt: Date;
};

/** Normalized identity attributes supplied by OIDC callback or LDAP bind/sync. */
export type SsoIdentityProfile = {
  /** Immutable external subject or directory identifier. */
  readonly externalId: string;

  /** External username hint, or `null` when absent. */
  readonly externalUsername: string | null;

  /** Email address reported by the provider, or `null` when absent. */
  readonly email: string | null;

  /** Whether the provider verified ownership of `email`. */
  readonly emailVerified: boolean;

  /** Human-readable display name reported by the provider. */
  readonly displayName: string | null;

  /** Group names reported by the provider. */
  readonly groups: readonly string[];

  /** Validated LDAP avatar image (never fetched from an OIDC URL). */
  readonly avatar?: ValidatedLdapAvatar | null;

  /** True when the directory reports the account disabled or expired. */
  readonly isDisabled?: boolean;
};

/** Existing living local user that collided with an incoming external identity. */
export type LocalConflict = {
  /** Matching living local user row. */
  readonly user: {
    readonly id: string;
    readonly username: string;
    readonly displayName: string;
    readonly email: string | null;
    readonly roleId: string;
    readonly roleKey: string;
    readonly isActive: boolean;
  };

  /** Which attribute caused the conflict. */
  readonly reason: 'email' | 'username';
};

/** Input accepted by {@link provisionOrQueueIdentity}. */
export type ProvisionOrQueueInput = {
  /** Active provider row. */
  readonly provider: SsoProviderRecord;

  /** Verified external identity attributes from OIDC or LDAP. */
  readonly profile: SsoIdentityProfile;

  /** Configured per-group access policy matrix. */
  readonly accessGroups: readonly AccessGroupRule[];

  /** Configured ordered group-to-role mappings. */
  readonly roleMappings: readonly RoleMappingRule[];

  /** Roles loaded from `auth.roles`, indexed by id. */
  readonly rolesById: ReadonlyMap<string, RoleSummary>;

  /** Optional plaintext OIDC refresh token (sealed before persistence, never logged). */
  readonly refreshToken?: string | null;

  /** Optional argon2id hash cached after a successful LDAP bind. */
  readonly directoryPasswordHash?: string | null;

  /** Optional request IP address for audit attribution. */
  readonly ipAddress?: string | null;

  /** Optional trace id for audit attribution. */
  readonly traceId?: string;
};

/** Outcome returned by {@link provisionOrQueueIdentity}. */
export type ProvisionOutcome =
  | {
      /** Identity is linked and active; caller may issue a session. */
      readonly outcome: 'authenticated';
      /** NebulaHome user id. */
      readonly userId: string;
      /** True when this call created a new local user record. */
      readonly created: boolean;
    }
  | {
      /** Identity requires explicit owner approval or conflict resolution. */
      readonly outcome: 'pending_approval';
      /** Queued `auth.sso_identities` row id. */
      readonly identityId: string;
      /** True when queued due to a collision with an existing local user. */
      readonly isConflict: boolean;
    }
  | {
      /** Account or external identity is disabled. */
      readonly outcome: 'account_disabled';
    }
  | {
      /** External identity is excluded or denied by group access policy. */
      readonly outcome: 'not_authorized';
    };

/** Result returned by {@link approveIdentity}. */
export type ApproveIdentityResult = {
  /** Approved `auth.sso_identities` row id. */
  readonly identityId: string;

  /** Linked or newly created NebulaHome user id. */
  readonly userId: string;

  /** Whether the approval linked an existing account or created a new one. */
  readonly mode: 'link' | 'create';
};

/** One explicit relink pairing applied by {@link applyRelink}. */
export type RelinkPair = {
  /** `status = 'relink'` row id in `auth.sso_identities`. */
  readonly identityId: string;

  /** Target living non-service user id in `auth.users`. */
  readonly userId: string;
};

/** Input accepted by {@link applyRelink}. */
export type ApplyRelinkInput = {
  /** Pairs to link atomically. */
  readonly links: readonly RelinkPair[];

  /** When true, existing local profiles are kept (`profileFromDirectory = false`). */
  readonly keepProfile: boolean;
};

/**
 * Validates and trims an email string for API responses expecting `z.email().nullable()`.
 *
 * @param raw - Raw email string from storage or a provider.
 * @returns Valid trimmed email string, or `null` when absent or malformed.
 */
function sanitizeEmailForView(raw: string | null): string | null {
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
 * Checks whether a MIME type string is allowed by `auth.user_avatars`.
 *
 * @param mime - Candidate MIME string.
 * @returns True when `mime` is PNG, JPEG, or WebP.
 */
function isAllowedAvatarMime(mime: string): mime is AvatarMimeType {
  return AVATAR_MIME_TYPES.some((allowed) => allowed === mime);
}

/**
 * Upserts a pre-validated LDAP avatar into `auth.user_avatars`.
 *
 * Enforces size and MIME allow-lists defensively before touching the database.
 *
 * @param tx - Database handle or transaction.
 * @param userId - Target user id.
 * @param avatar - Validated avatar bytes from LDAP (never fetched from an OIDC URL).
 */
export async function syncUserAvatarIfValid(
  tx: ProvisionWriter,
  userId: string,
  avatar: ValidatedLdapAvatar | null | undefined,
): Promise<void> {
  if (avatar === null || avatar === undefined) {
    return;
  }

  if (
    avatar.image.length === 0 ||
    avatar.image.length > AVATAR_MAXIMUM_BYTES ||
    !isAllowedAvatarMime(avatar.mime)
  ) {
    return;
  }

  await tx
    .insert(schema.auth.userAvatars)
    .values({ userId, image: avatar.image, mime: avatar.mime })
    .onConflictDoUpdate({
      target: schema.auth.userAvatars.userId,
      set: { image: avatar.image, mime: avatar.mime },
    });
}

/**
 * Loads the singleton SSO provider row with narrowed `kind` and `defaultAccessPolicy`.
 *
 * @param reader - Database handle or transaction.
 * @returns Provider row, or `null` when SSO has not been configured yet.
 */
export async function loadSsoProvider(
  reader: Pick<Database, 'select'>,
): Promise<SsoProviderRecord | null> {
  const rows = await reader
    .select({
      id: schema.auth.ssoProviders.id,
      kind: schema.auth.ssoProviders.kind,
      realm: schema.auth.ssoProviders.realm,
      label: schema.auth.ssoProviders.label,
      isEnabled: schema.auth.ssoProviders.isEnabled,
      config: schema.auth.ssoProviders.config,
      publicUrl: schema.auth.ssoProviders.publicUrl,
      defaultAccessPolicy: schema.auth.ssoProviders.defaultAccessPolicy,
      defaultRoleId: schema.auth.ssoProviders.defaultRoleId,
      allowLocalCredentials: schema.auth.ssoProviders.allowLocalCredentials,
      lastSyncAt: schema.auth.ssoProviders.lastSyncAt,
      lastSyncResult: schema.auth.ssoProviders.lastSyncResult,
      unreachableSince: schema.auth.ssoProviders.unreachableSince,
      updatedAt: schema.auth.ssoProviders.updatedAt,
    })
    .from(schema.auth.ssoProviders)
    .limit(1);

  const row = rows[0];

  if (row === undefined) {
    return null;
  }

  return {
    ...row,
    kind: narrowProviderKind(row.kind),
    defaultAccessPolicy: narrowDefaultAccessPolicy(row.defaultAccessPolicy),
  };
}

/**
 * Loads per-group access policy rules for a provider.
 *
 * @param reader - Database handle or transaction.
 * @param providerId - Provider row id.
 * @returns Array of narrowed access rules.
 */
export async function loadAccessGroupRules(
  reader: Pick<Database, 'select'>,
  providerId: string,
): Promise<AccessGroupRule[]> {
  const rows = await reader
    .select({
      groupName: schema.auth.ssoAccessGroups.groupName,
      policy: schema.auth.ssoAccessGroups.policy,
    })
    .from(schema.auth.ssoAccessGroups)
    .where(eq(schema.auth.ssoAccessGroups.providerId, providerId));

  return rows.map((row) => ({
    groupName: row.groupName,
    policy: narrowAccessPolicy(row.policy),
  }));
}

/**
 * Loads ordered group-to-role mapping rules for a provider.
 *
 * @param reader - Database handle or transaction.
 * @param providerId - Provider row id.
 * @returns Mapping rules ordered by ascending `sortOrder`.
 */
export async function loadRoleMappingRules(
  reader: Pick<Database, 'select'>,
  providerId: string,
): Promise<RoleMappingRule[]> {
  return reader
    .select({
      groupName: schema.auth.ssoRoleMappings.groupName,
      roleId: schema.auth.ssoRoleMappings.roleId,
      sortOrder: schema.auth.ssoRoleMappings.sortOrder,
    })
    .from(schema.auth.ssoRoleMappings)
    .where(eq(schema.auth.ssoRoleMappings.providerId, providerId))
    .orderBy(asc(schema.auth.ssoRoleMappings.sortOrder));
}

/** Minimal identity attributes used to derive a normalized NebulaHome username. */
export type UsernameCandidateProfile = {
  /** External username hint from OIDC or LDAP. */
  readonly externalUsername: string | null;

  /** External email address from OIDC or LDAP. */
  readonly email: string | null;

  /** External display name from OIDC or LDAP. */
  readonly displayName: string | null;
};

/** Input accepted by {@link syncLinkedUserProfile}. */
export type SyncLinkedUserInput = {
  /** Active provider kind (avatars sync only for LDAP). */
  readonly providerKind: SsoProviderKind;

  /** Current living user row joined with role key. */
  readonly user: {
    readonly id: string;
    readonly roleId: string;
    readonly roleKey: string;
    readonly displayName: string;
    readonly email: string | null;
  };

  /** Whether directory profile fields overwrite local ones. */
  readonly profileFromDirectory: boolean;

  /** Incoming provider profile. */
  readonly profile: SsoIdentityProfile;

  /** Ordered group-to-role mappings. */
  readonly roleMappings: readonly RoleMappingRule[];

  /** Provider fallback role id. */
  readonly defaultRoleId: string;

  /** Role map loaded from `auth.roles`. */
  readonly rolesById: ReadonlyMap<string, RoleSummary>;

  /** Current timestamp. */
  readonly now: Date;
};

/**
 * Returns `null` for null, undefined, or whitespace-only strings, otherwise the trimmed value.
 *
 * @param value - Optional input string.
 * @returns Trimmed non-empty string or `null`.
 */
function emptyToNull(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Derives a normalized candidate NebulaHome username from an external profile.
 *
 * @param profile - Provider identity fields.
 * @returns Normalized username conforming to `SSO_USERNAME_PATTERN`.
 */
export function deriveUsernameCandidate(profile: UsernameCandidateProfile): string {
  const fromUsername =
    profile.externalUsername !== null ? normalizeUsername(profile.externalUsername) : null;

  if (fromUsername !== null) {
    return fromUsername;
  }

  const fromEmail = profile.email !== null ? normalizeUsername(profile.email) : null;

  if (fromEmail !== null) {
    return fromEmail;
  }

  const fromDisplayName =
    profile.displayName !== null ? normalizeUsername(profile.displayName) : null;

  return fromDisplayName ?? 'user';
}

/**
 * Finds an existing living local user matching an external email or normalized username.
 *
 * Checks case-insensitive email first and normalized username second against non-deleted users
 * (both active and deactivated, matching `users_username_active_key` and `users_email_active_key`).
 * Never auto-links.
 *
 * @param tx - Database handle or transaction.
 * @param candidate - Candidate username and email from the identity provider.
 * @param candidate.usernameCandidate - Raw or normalized username candidate.
 * @param candidate.email - Raw email address, or `null`.
 * @returns Matching user and conflict reason, or `null` when no collision exists.
 */
export async function findLocalConflict(
  tx: Pick<Database, 'select'>,
  candidate: { readonly usernameCandidate: string | null; readonly email: string | null },
): Promise<LocalConflict | null> {
  const trimmedEmail = candidate.email?.trim() ?? '';

  if (trimmedEmail.length > 0) {
    const emailRows = await tx
      .select({
        id: schema.auth.users.id,
        username: schema.auth.users.username,
        displayName: schema.auth.users.displayName,
        email: schema.auth.users.email,
        roleId: schema.auth.users.roleId,
        roleKey: schema.auth.roles.key,
        isActive: schema.auth.users.isActive,
      })
      .from(schema.auth.users)
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(
        and(
          isNull(schema.auth.users.deletedAt),
          sql`lower(${schema.auth.users.email}::text) = ${trimmedEmail.toLowerCase()}`,
        ),
      )
      .limit(1);

    const emailMatch = emailRows[0];

    if (emailMatch !== undefined) {
      return { user: emailMatch, reason: 'email' };
    }
  }

  const normalizedUsername =
    candidate.usernameCandidate !== null ? normalizeUsername(candidate.usernameCandidate) : null;

  if (normalizedUsername !== null) {
    const usernameRows = await tx
      .select({
        id: schema.auth.users.id,
        username: schema.auth.users.username,
        displayName: schema.auth.users.displayName,
        email: schema.auth.users.email,
        roleId: schema.auth.users.roleId,
        roleKey: schema.auth.roles.key,
        isActive: schema.auth.users.isActive,
      })
      .from(schema.auth.users)
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(
        and(
          isNull(schema.auth.users.deletedAt),
          sql`lower(${schema.auth.users.username}::text) = ${normalizedUsername}`,
        ),
      )
      .limit(1);

    const usernameMatch = usernameRows[0];

    if (usernameMatch !== undefined) {
      return { user: usernameMatch, reason: 'username' };
    }
  }

  return null;
}

/**
 * Checks whether any living user other than `excludeUserId` already holds an email address.
 *
 * @param tx - Database handle or transaction.
 * @param email - Candidate email address.
 * @param excludeUserId - Optional current user id to ignore.
 * @returns True when another living user holds the same email case-insensitively.
 */
async function isEmailTaken(
  tx: Pick<Database, 'select'>,
  email: string,
  excludeUserId?: string,
): Promise<boolean> {
  const lowered = email.trim().toLowerCase();

  if (lowered.length === 0) {
    return false;
  }

  const condition =
    excludeUserId === undefined
      ? and(
          isNull(schema.auth.users.deletedAt),
          sql`lower(${schema.auth.users.email}::text) = ${lowered}`,
        )
      : and(
          isNull(schema.auth.users.deletedAt),
          ne(schema.auth.users.id, excludeUserId),
          sql`lower(${schema.auth.users.email}::text) = ${lowered}`,
        );

  const rows = await tx
    .select({ id: schema.auth.users.id })
    .from(schema.auth.users)
    .where(condition)
    .limit(1);

  return rows.length > 0;
}

/**
 * Allocates an available normalized username, appending `-2`, `-3`, ... if already taken.
 *
 * @param tx - Database handle or transaction.
 * @param baseCandidate - Preferred normalized username.
 * @returns Available username conforming to `SSO_USERNAME_PATTERN`.
 * @throws {ConflictError} When no unique suffix can be allocated within bounds.
 */
async function allocateUniqueUsername(
  tx: Pick<Database, 'select'>,
  baseCandidate: string,
): Promise<string> {
  const base = normalizeUsername(baseCandidate) ?? 'user';
  const candidates: string[] = [];

  for (let attempt = 1; attempt <= MAX_USERNAME_SUFFIX_ATTEMPTS; attempt += 1) {
    let candidate = base;

    if (attempt > 1) {
      const suffix = `-${String(attempt)}`;
      const head = base.slice(0, Math.max(1, 32 - suffix.length)).replaceAll(/[._-]+$/gu, '');
      candidate = `${head.length > 0 ? head : 'u'}${suffix}`;
    }

    if (SSO_USERNAME_PATTERN.test(candidate)) {
      candidates.push(candidate);
    }
  }

  const existing =
    candidates.length === 0
      ? []
      : await tx
          .select({ username: schema.auth.users.username })
          .from(schema.auth.users)
          .where(
            and(
              isNull(schema.auth.users.deletedAt),
              inArray(sql`lower(${schema.auth.users.username}::text)`, candidates),
            ),
          );
  const taken = new Set(existing.map((row) => row.username.toLowerCase()));

  for (const candidate of candidates) {
    if (!taken.has(candidate)) {
      return candidate;
    }
  }

  throw new ConflictError('Unable to allocate a unique username for SSO account', {
    details: { reason: 'username_exhausted' },
  });
}

/**
 * Synchronizes a linked user's role, directory profile fields, and optional LDAP avatar.
 *
 * Never modifies an `owner`'s role. Skips email updates when another living account already holds
 * the incoming email so `users_email_active_key` is never violated.
 *
 * @param tx - Database handle or transaction.
 * @param input - Sync inputs for the linked user.
 */
export async function syncLinkedUserProfile(
  tx: ProvisionWriter,
  input: SyncLinkedUserInput,
): Promise<void> {
  const patch: {
    roleId?: string;
    displayName?: string;
    email?: string | null;
    updatedAt?: Date;
  } = {};

  // With no group mappings the role is the owner's to set: the default only seeds new accounts.
  if (input.user.roleKey !== 'owner' && input.roleMappings.length > 0) {
    const resolved = resolveMappedRole({
      mappings: input.roleMappings,
      userGroups: input.profile.groups,
      defaultRoleId: input.defaultRoleId,
      currentRoleKey: input.user.roleKey,
      currentRoleId: input.user.roleId,
      builtInForbiddenRoleIds: builtInForbiddenRoleIdsFrom(input.rolesById),
    });

    if (resolved.roleId !== input.user.roleId) {
      patch.roleId = resolved.roleId;
    }
  }

  if (input.profileFromDirectory) {
    const incomingName = input.profile.displayName?.trim() ?? '';

    if (incomingName.length > 0 && incomingName !== input.user.displayName) {
      patch.displayName = incomingName.slice(0, 128);
    }

    const incomingEmail = input.profile.email?.trim() ?? '';

    if (
      incomingEmail.length > 0 &&
      incomingEmail.toLowerCase() !== (input.user.email ?? '').toLowerCase() &&
      !(await isEmailTaken(tx, incomingEmail, input.user.id))
    ) {
      patch.email = incomingEmail;
    }

    if (input.providerKind === 'ldap') {
      await syncUserAvatarIfValid(tx, input.user.id, input.profile.avatar);
    }
  }

  if (patch.roleId !== undefined || patch.displayName !== undefined || patch.email !== undefined) {
    patch.updatedAt = input.now;
    await tx.update(schema.auth.users).set(patch).where(eq(schema.auth.users.id, input.user.id));
  }
}

/**
 * Resolves an authenticated external identity into sign-in, approval queuing, or refusal.
 *
 * Enforces D1 (owner protection), D2 (multi-group access matrix), D3 (role precedence), D6
 * (`relink` remains blocked until owner confirms), and D12 (conflicts never auto-link).
 *
 * @param context - Database, audit writer, secrets key, and clock.
 * @param input - Provider, verified identity profile, policies, roles, and optional credentials.
 * @returns Provisioning outcome driving session creation or structured sign-in feedback.
 */
export async function provisionOrQueueIdentity(
  context: ProvisionContext,
  input: ProvisionOrQueueInput,
): Promise<ProvisionOutcome> {
  const now = context.now();
  const sealedRefreshToken =
    typeof input.refreshToken === 'string' && input.refreshToken.length > 0
      ? sealSecret(input.refreshToken, context.secretsKey)
      : undefined;

  // A person who asked to come in for the first time, announced once the row is committed.
  const queue: { queued: { readonly identityId: string; readonly isConflict: boolean } | null } = {
    queued: null,
  };
  const txResult = await context.db.transaction(async (tx) => {
    // Two first sign-ins of one identity (two tabs) take turns, so the second finds the first's row.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`${input.provider.id}:${input.profile.externalId}`}))`,
    );
    await recordSeenGroupNames(tx, input.provider.id, input.profile.groups, now);

    const existingRows = await tx
      .select({
        id: schema.auth.ssoIdentities.id,
        userId: schema.auth.ssoIdentities.userId,
        status: schema.auth.ssoIdentities.status,
        profileFromDirectory: schema.auth.ssoIdentities.profileFromDirectory,
      })
      .from(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, input.provider.id),
          eq(schema.auth.ssoIdentities.externalId, input.profile.externalId),
        ),
      )
      .limit(1);

    const existing = existingRows[0];
    const trimmedEmail = emptyToNull(input.profile.email);
    const trimmedName = emptyToNull(input.profile.displayName);
    const trimmedUsername = emptyToNull(input.profile.externalUsername);

    if (existing !== undefined) {
      const status = narrowIdentityStatus(existing.status);

      if (status === 'excluded') {
        return { outcome: 'not_authorized' as const };
      }

      if (status === 'disabled') {
        await tx
          .update(schema.auth.ssoIdentities)
          .set({ lastSeenAt: now, updatedAt: now })
          .where(eq(schema.auth.ssoIdentities.id, existing.id));

        return { outcome: 'account_disabled' as const };
      }

      if (status === 'relink' || status === 'pending' || status === 'conflict') {
        await tx
          .update(schema.auth.ssoIdentities)
          .set({
            externalUsername: trimmedUsername,
            email: trimmedEmail,
            emailVerified: input.profile.emailVerified,
            displayName: trimmedName,
            groups: [...input.profile.groups],
            lastSeenAt: now,
            updatedAt: now,
            ...(input.directoryPasswordHash !== undefined
              ? { directoryPasswordHash: input.directoryPasswordHash }
              : {}),
            ...(sealedRefreshToken !== undefined
              ? { providerRefreshToken: sealedRefreshToken }
              : {}),
          })
          .where(eq(schema.auth.ssoIdentities.id, existing.id));

        return {
          outcome: 'pending_approval' as const,
          identityId: existing.id,
          isConflict: status === 'conflict' || status === 'relink',
        };
      }

      if (existing.userId === null) {
        return { outcome: 'not_authorized' as const };
      }

      const userRows = await tx
        .select({
          id: schema.auth.users.id,
          username: schema.auth.users.username,
          displayName: schema.auth.users.displayName,
          email: schema.auth.users.email,
          roleId: schema.auth.users.roleId,
          roleKey: schema.auth.roles.key,
          isActive: schema.auth.users.isActive,
        })
        .from(schema.auth.users)
        .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
        .where(and(eq(schema.auth.users.id, existing.userId), isNull(schema.auth.users.deletedAt)))
        .limit(1);

      const user = userRows[0];

      if (user === undefined) {
        return { outcome: 'not_authorized' as const };
      }

      if (input.profile.isDisabled === true || !user.isActive) {
        await tx
          .update(schema.auth.ssoIdentities)
          .set({ lastSeenAt: now, updatedAt: now })
          .where(eq(schema.auth.ssoIdentities.id, existing.id));

        return { outcome: 'account_disabled' as const };
      }

      if (user.roleKey !== 'owner') {
        const decision = evaluateGroupAccess({
          providerKind: input.provider.kind,
          defaultAccessPolicy: input.provider.defaultAccessPolicy,
          accessGroups: input.accessGroups,
          userGroups: input.profile.groups,
        });

        if (decision === 'blocked') {
          await tx
            .update(schema.auth.ssoIdentities)
            .set({ lastSeenAt: now, updatedAt: now })
            .where(eq(schema.auth.ssoIdentities.id, existing.id));

          return { outcome: 'not_authorized' as const };
        }
      }

      await syncLinkedUserProfile(tx, {
        providerKind: input.provider.kind,
        user,
        profileFromDirectory: existing.profileFromDirectory,
        profile: input.profile,
        roleMappings: input.roleMappings,
        defaultRoleId: input.provider.defaultRoleId,
        rolesById: input.rolesById,
        now,
      });

      await tx
        .update(schema.auth.ssoIdentities)
        .set({
          externalUsername: trimmedUsername,
          email: trimmedEmail,
          emailVerified: input.profile.emailVerified,
          displayName: trimmedName,
          groups: [...input.profile.groups],
          status: 'linked',
          lastVerifiedAt: now,
          lastSeenAt: now,
          updatedAt: now,
          ...(input.directoryPasswordHash !== undefined
            ? { directoryPasswordHash: input.directoryPasswordHash }
            : {}),
          ...(sealedRefreshToken !== undefined ? { providerRefreshToken: sealedRefreshToken } : {}),
        })
        .where(eq(schema.auth.ssoIdentities.id, existing.id));

      return { outcome: 'authenticated' as const, userId: user.id, created: false };
    }

    if (input.profile.isDisabled === true) {
      return { outcome: 'account_disabled' as const };
    }

    const access = evaluateGroupAccess({
      providerKind: input.provider.kind,
      defaultAccessPolicy: input.provider.defaultAccessPolicy,
      accessGroups: input.accessGroups,
      userGroups: input.profile.groups,
    });

    if (access === 'blocked') {
      return { outcome: 'not_authorized' as const };
    }

    const usernameCandidate = deriveUsernameCandidate(input.profile);
    const conflict = await findLocalConflict(tx, {
      usernameCandidate,
      email: trimmedEmail,
    });

    if (conflict !== null) {
      const [inserted] = await tx
        .insert(schema.auth.ssoIdentities)
        .values({
          providerId: input.provider.id,
          externalId: input.profile.externalId,
          externalUsername: trimmedUsername,
          email: trimmedEmail,
          emailVerified: input.profile.emailVerified,
          displayName: trimmedName,
          groups: [...input.profile.groups],
          status: 'conflict',
          conflictUserId: conflict.user.id,
          profileFromDirectory: true,
          ...(input.directoryPasswordHash !== undefined
            ? { directoryPasswordHash: input.directoryPasswordHash }
            : {}),
          ...(sealedRefreshToken !== undefined ? { providerRefreshToken: sealedRefreshToken } : {}),
          lastSeenAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.auth.ssoIdentities.id });

      if (inserted === undefined) {
        throw new ConflictError('Could not queue conflicted SSO identity');
      }

      queue.queued = { identityId: inserted.id, isConflict: true };

      return { outcome: 'pending_approval' as const, identityId: inserted.id, isConflict: true };
    }

    if (access === 'approve') {
      const [inserted] = await tx
        .insert(schema.auth.ssoIdentities)
        .values({
          providerId: input.provider.id,
          externalId: input.profile.externalId,
          externalUsername: trimmedUsername,
          email: trimmedEmail,
          emailVerified: input.profile.emailVerified,
          displayName: trimmedName,
          groups: [...input.profile.groups],
          status: 'pending',
          profileFromDirectory: true,
          ...(input.directoryPasswordHash !== undefined
            ? { directoryPasswordHash: input.directoryPasswordHash }
            : {}),
          ...(sealedRefreshToken !== undefined ? { providerRefreshToken: sealedRefreshToken } : {}),
          lastSeenAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.auth.ssoIdentities.id });

      if (inserted === undefined) {
        throw new ConflictError('Could not queue pending SSO identity');
      }

      queue.queued = { identityId: inserted.id, isConflict: false };

      return { outcome: 'pending_approval' as const, identityId: inserted.id, isConflict: false };
    }

    const username = await allocateUniqueUsername(tx, usernameCandidate);
    const resolvedRole = resolveMappedRole({
      mappings: input.roleMappings,
      userGroups: input.profile.groups,
      defaultRoleId: input.provider.defaultRoleId,
      builtInForbiddenRoleIds: builtInForbiddenRoleIdsFrom(input.rolesById),
    });
    const roleSummary = input.rolesById.get(resolvedRole.roleId);
    const displayName = (trimmedName ?? username).slice(0, 128);

    const [createdUser] = await tx
      .insert(schema.auth.users)
      .values({
        username,
        email: trimmedEmail,
        displayName,
        passwordHash: '',
        roleId: resolvedRole.roleId,
        isActive: true,
        mustChangePassword: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: schema.auth.users.id, username: schema.auth.users.username });

    if (createdUser === undefined) {
      throw new ConflictError('Could not create SSO user account');
    }

    await createPersonalCalendar(tx, {
      id: createdUser.id,
      username: createdUser.username,
      displayName,
      roleKey: roleSummary?.key ?? 'member',
    });

    if (input.provider.kind === 'ldap') {
      await syncUserAvatarIfValid(tx, createdUser.id, input.profile.avatar);
    }

    await tx.insert(schema.auth.ssoIdentities).values({
      providerId: input.provider.id,
      userId: createdUser.id,
      externalId: input.profile.externalId,
      externalUsername: trimmedUsername,
      email: trimmedEmail,
      emailVerified: input.profile.emailVerified,
      displayName: trimmedName,
      groups: [...input.profile.groups],
      status: 'linked',
      profileFromDirectory: true,
      ...(input.directoryPasswordHash !== undefined
        ? { directoryPasswordHash: input.directoryPasswordHash }
        : {}),
      ...(sealedRefreshToken !== undefined ? { providerRefreshToken: sealedRefreshToken } : {}),
      lastVerifiedAt: now,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    });

    return {
      outcome: 'authenticated' as const,
      userId: createdUser.id,
      created: true,
      createdUsername: createdUser.username,
      roleKey: roleSummary?.key ?? null,
    };
  });

  const { queued } = queue;

  if (queued !== null) {
    await context.audit.record({
      action: 'sso.identity_queue',
      resourceType: 'sso_identity',
      resourceId: queued.identityId,
      result: 'success',
      isSystem: true,
      ipAddress: input.ipAddress ?? null,
      traceId: input.traceId ?? newTraceId(),
      details: {
        providerId: input.provider.id,
        kind: input.provider.kind,
        username: input.profile.externalUsername ?? input.profile.email,
        isConflict: queued.isConflict,
      },
    });
  }

  if (txResult.outcome === 'authenticated' && txResult.created) {
    await context.audit.record({
      action: 'sso.user_create',
      resourceType: 'user',
      resourceId: txResult.userId,
      result: 'success',
      isSystem: true,
      ipAddress: input.ipAddress ?? null,
      traceId: input.traceId ?? newTraceId(),
      details: {
        providerId: input.provider.id,
        kind: input.provider.kind,
        username: txResult.createdUsername,
        role: txResult.roleKey,
      },
    });
  }

  return txResult.outcome === 'authenticated'
    ? { outcome: 'authenticated', userId: txResult.userId, created: txResult.created }
    : txResult;
}

/**
 * Escapes `%`, `_`, and `\` for PostgreSQL `ILIKE` substring matching.
 *
 * @param value - Raw user search term.
 * @returns Escaped pattern suitable for `%...%`.
 */
function escapeLikePattern(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

/**
 * Parses a conflicts-first approvals pagination cursor encoded by {@link listApprovalsPage}.
 *
 * @param rawCursor - Opaque `cursor` query parameter.
 * @returns Numeric conflict rank, timestamp, and tie-breaking identity id.
 * @throws {ValidationError} When the cursor format is invalid.
 */
function decodeApprovalsCursor(rawCursor: string): {
  readonly rank: number;
  readonly createdAt: Date;
  readonly id: string;
} {
  const decoded = decodeCursor(rawCursor);

  if (decoded.id === undefined) {
    throw new ValidationError('Cursor is not readable', { details: { cursor: rawCursor } });
  }

  const separator = decoded.key.indexOf(':');

  if (separator === -1) {
    throw new ValidationError('Cursor is not readable', { details: { cursor: rawCursor } });
  }

  const rankText = decoded.key.slice(0, separator);
  const isoText = decoded.key.slice(separator + 1);
  const rank = Number.parseInt(rankText, 10);
  const parsedTime = Date.parse(isoText);

  if ((rank !== 0 && rank !== 1) || Number.isNaN(parsedTime)) {
    throw new ValidationError('Cursor is not readable', { details: { cursor: rawCursor } });
  }

  return { rank, createdAt: new Date(parsedTime), id: decoded.id };
}

/**
 * Determines whether a conflict identity collided by email or username against a local user.
 *
 * @param identityEmail - External identity email.
 * @param localEmail - Local user email.
 * @returns `'email'` when emails match case-insensitively, otherwise `'username'`.
 */
function determineConflictMatchBy(
  identityEmail: string | null,
  localEmail: string | null,
): 'email' | 'username' {
  if (
    identityEmail !== null &&
    localEmail !== null &&
    identityEmail.trim().toLowerCase() === localEmail.trim().toLowerCase()
  ) {
    return 'email';
  }

  return 'username';
}

/**
 * Queries the cursor-paginated Approvals queue ordered conflicts-first.
 *
 * Returns live counts (`total`, `ready`, `conflicts`) and the distinct list of groups across all
 * pending/conflict entries for filtering.
 *
 * @param db - Database handle.
 * @param providerId - Active provider id.
 * @param query - Pagination, search term, status filter, and group filter.
 * @returns Hydrated approvals page.
 */
export async function listApprovalsPage(
  db: Pick<Database, 'select'>,
  providerId: string,
  query: SsoApprovalsQuery,
): Promise<SsoApprovalsPage> {
  const [provider, roleMappings, rolesById, allQueueRows] = await Promise.all([
    loadSsoProvider(db),
    loadRoleMappingRules(db, providerId),
    loadRolesById(db),
    db
      .select({
        status: schema.auth.ssoIdentities.status,
        groups: schema.auth.ssoIdentities.groups,
      })
      .from(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, providerId),
          inArray(schema.auth.ssoIdentities.status, ['pending', 'conflict']),
        ),
      ),
  ]);

  let ready = 0;
  let conflicts = 0;
  const distinctGroups = new Set<string>();

  for (const row of allQueueRows) {
    if (row.status === 'conflict') {
      conflicts += 1;
    } else {
      ready += 1;
    }

    for (const group of row.groups) {
      const trimmed = group.trim();

      if (trimmed.length > 0) {
        distinctGroups.add(trimmed);
      }
    }
  }

  const conditions = [eq(schema.auth.ssoIdentities.providerId, providerId)];

  if (query.status === 'ready') {
    conditions.push(eq(schema.auth.ssoIdentities.status, 'pending'));
  } else if (query.status === 'conflicts') {
    conditions.push(eq(schema.auth.ssoIdentities.status, 'conflict'));
  } else {
    conditions.push(inArray(schema.auth.ssoIdentities.status, ['pending', 'conflict']));
  }

  if (query.group !== undefined && query.group.trim().length > 0) {
    const groupKey = normalizeGroupKey(query.group);
    conditions.push(
      sql`EXISTS (SELECT 1 FROM unnest(${schema.auth.ssoIdentities.groups}) AS g WHERE lower(btrim(g)) = ${groupKey})`,
    );
  }

  if (query.q !== undefined && query.q.trim().length > 0) {
    const pattern = `%${escapeLikePattern(query.q.trim())}%`;
    conditions.push(
      sql`(
        COALESCE(${schema.auth.ssoIdentities.displayName}, '') ILIKE ${pattern} ESCAPE '\\'
        OR COALESCE(${schema.auth.ssoIdentities.email}::text, '') ILIKE ${pattern} ESCAPE '\\'
        OR COALESCE(${schema.auth.ssoIdentities.externalUsername}, '') ILIKE ${pattern} ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM unnest(${schema.auth.ssoIdentities.groups}) AS g WHERE g ILIKE ${pattern} ESCAPE '\\')
      )`,
    );
  }

  const rankExpr = sql<number>`CASE WHEN ${schema.auth.ssoIdentities.status} = 'conflict' THEN 0 ELSE 1 END`;

  if (query.cursor !== undefined) {
    const cursor = decodeApprovalsCursor(query.cursor);
    const cursorIso = cursor.createdAt.toISOString();
    conditions.push(
      sql`(
        (${rankExpr}) > ${cursor.rank}
        OR (
          (${rankExpr}) = ${cursor.rank}
          AND (
            ${schema.auth.ssoIdentities.createdAt} < ${cursorIso}::timestamptz
            OR (
              ${schema.auth.ssoIdentities.createdAt} = ${cursorIso}::timestamptz
              AND ${schema.auth.ssoIdentities.id} < ${cursor.id}::uuid
            )
          )
        )
      )`,
    );
  }

  const rows = await db
    .select({
      id: schema.auth.ssoIdentities.id,
      providerId: schema.auth.ssoIdentities.providerId,
      userId: schema.auth.ssoIdentities.userId,
      externalId: schema.auth.ssoIdentities.externalId,
      externalUsername: schema.auth.ssoIdentities.externalUsername,
      email: schema.auth.ssoIdentities.email,
      emailVerified: schema.auth.ssoIdentities.emailVerified,
      displayName: schema.auth.ssoIdentities.displayName,
      groups: schema.auth.ssoIdentities.groups,
      status: schema.auth.ssoIdentities.status,
      conflictUserId: schema.auth.ssoIdentities.conflictUserId,
      profileFromDirectory: schema.auth.ssoIdentities.profileFromDirectory,
      lastVerifiedAt: schema.auth.ssoIdentities.lastVerifiedAt,
      lastSeenAt: schema.auth.ssoIdentities.lastSeenAt,
      createdAt: schema.auth.ssoIdentities.createdAt,
    })
    .from(schema.auth.ssoIdentities)
    .where(and(...conditions))
    .orderBy(
      asc(rankExpr),
      desc(schema.auth.ssoIdentities.createdAt),
      desc(schema.auth.ssoIdentities.id),
    )
    .limit(query.limit + 1);

  const conflictIds = rows
    .map((row) => row.conflictUserId)
    .filter((id): id is string => id !== null);
  const conflictUsersById = new Map<
    string,
    {
      readonly id: string;
      readonly username: string;
      readonly displayName: string;
      readonly email: string | null;
      readonly role: string;
    }
  >();

  if (conflictIds.length > 0) {
    const localUsers = await db
      .select({
        id: schema.auth.users.id,
        username: schema.auth.users.username,
        displayName: schema.auth.users.displayName,
        email: schema.auth.users.email,
        role: schema.auth.roles.key,
      })
      .from(schema.auth.users)
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(and(inArray(schema.auth.users.id, conflictIds), isNull(schema.auth.users.deletedAt)));

    for (const local of localUsers) {
      conflictUsersById.set(local.id, local);
    }
  }

  const forbiddenRoleIds = builtInForbiddenRoleIdsFrom(rolesById);
  const sliced = rows.slice(0, query.limit);
  const items: SsoIdentityView[] = sliced.map((row) => {
    const status = narrowIdentityStatus(row.status);
    let assignedRole: SsoIdentityView['assignedRole'] = null;

    if (provider !== null) {
      const resolved = resolveMappedRole({
        mappings: roleMappings,
        userGroups: row.groups,
        defaultRoleId: provider.defaultRoleId,
        builtInForbiddenRoleIds: forbiddenRoleIds,
      });
      const role = rolesById.get(resolved.roleId);

      if (role !== undefined) {
        assignedRole = { id: role.id, key: role.key, name: role.name };
      }
    }

    const matchedLocal =
      row.conflictUserId !== null ? conflictUsersById.get(row.conflictUserId) : undefined;
    const conflictUser: SsoConflictUser | null =
      matchedLocal === undefined
        ? null
        : {
            id: matchedLocal.id,
            username: matchedLocal.username,
            displayName: matchedLocal.displayName,
            email: sanitizeEmailForView(matchedLocal.email),
            role: matchedLocal.role,
            matchedBy: determineConflictMatchBy(row.email, matchedLocal.email),
          };

    return {
      id: row.id,
      providerId: row.providerId,
      userId: row.userId,
      externalId: row.externalId,
      externalUsername: row.externalUsername,
      email: sanitizeEmailForView(row.email),
      emailVerified: row.emailVerified,
      displayName: row.displayName,
      groups: row.groups,
      status,
      suggestedUsername: deriveUsernameCandidate(row),
      assignedRole,
      conflictUser,
      profileFromDirectory: row.profileFromDirectory,
      lastVerifiedAt: row.lastVerifiedAt,
      lastSeenAt: row.lastSeenAt,
      createdAt: row.createdAt,
    };
  });

  const hasMore = rows.length > query.limit && sliced.length > 0;
  const lastRow = hasMore ? sliced[sliced.length - 1] : undefined;
  const nextCursor =
    lastRow === undefined
      ? undefined
      : encodeCursor({
          key: `${lastRow.status === 'conflict' ? '0' : '1'}:${lastRow.createdAt.toISOString()}`,
          id: lastRow.id,
        });

  return {
    items,
    ...(nextCursor === undefined ? {} : { nextCursor }),
    counts: { total: ready + conflicts, ready, conflicts },
    groups: [...distinctGroups].sort((left, right) => left.localeCompare(right)),
  };
}

/**
 * Resolves the role to assign during owner approval, rejecting `owner` and `service`.
 *
 * @param overrideRoleId - Optional explicit role id requested by the owner.
 * @param providerDefaultRoleId - Provider fallback role id.
 * @param roleMappings - Configured group-to-role mappings.
 * @param userGroups - Groups reported for the pending identity.
 * @param rolesById - Role map loaded from `auth.roles`.
 * @returns Validated role summary.
 * @throws {ValidationError} When the override role does not exist or is forbidden.
 */
function pickApprovedRole(
  overrideRoleId: string | undefined,
  providerDefaultRoleId: string,
  roleMappings: readonly RoleMappingRule[],
  userGroups: readonly string[],
  rolesById: ReadonlyMap<string, RoleSummary>,
): RoleSummary {
  if (overrideRoleId !== undefined) {
    const chosen = rolesById.get(overrideRoleId);

    if (chosen === undefined) {
      throw new ValidationError('Requested role does not exist', {
        details: { reason: 'unknown_role', roleId: overrideRoleId },
      });
    }

    if (SSO_FORBIDDEN_ROLE_KEYS.has(chosen.key)) {
      throw new ValidationError(`The "${chosen.key}" role cannot be assigned via SSO`, {
        details: { reason: 'forbidden_role', roleKey: chosen.key },
      });
    }

    return chosen;
  }

  const resolved = resolveMappedRole({
    mappings: roleMappings,
    userGroups,
    defaultRoleId: providerDefaultRoleId,
    builtInForbiddenRoleIds: builtInForbiddenRoleIdsFrom(rolesById),
  });
  const role = rolesById.get(resolved.roleId);

  if (role === undefined) {
    throw new ValidationError('Resolved default SSO role does not exist', {
      details: { reason: 'unknown_role', roleId: resolved.roleId },
    });
  }

  return role;
}

/**
 * Approves a single pending or conflicted identity, either linking an existing user or creating a
 * new account with a personal calendar.
 *
 * @param context - Database, audit writer, secrets key, and clock.
 * @param identityId - Queued `auth.sso_identities` row id.
 * @param body - Optional username override, conflict resolution mode, link target, or role override.
 * @param actor - Owner attribution for auditing.
 * @returns Linked/created user id and resolution mode.
 * @throws {NotFoundError} When the identity or link target does not exist.
 * @throws {ConflictError} When the identity is not queued, lacks conflict resolution, or collides.
 * @throws {ValidationError} When an invalid or forbidden role or username is supplied.
 */
export async function approveIdentity(
  context: ProvisionContext,
  identityId: string,
  body: SsoApproveIdentityRequest,
  actor: ProvisionActor = {},
): Promise<ApproveIdentityResult> {
  const now = context.now();
  const txOutcome = await context.db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: schema.auth.ssoIdentities.id,
        providerId: schema.auth.ssoIdentities.providerId,
        externalUsername: schema.auth.ssoIdentities.externalUsername,
        email: schema.auth.ssoIdentities.email,
        displayName: schema.auth.ssoIdentities.displayName,
        groups: schema.auth.ssoIdentities.groups,
        status: schema.auth.ssoIdentities.status,
        conflictUserId: schema.auth.ssoIdentities.conflictUserId,
      })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.id, identityId))
      .limit(1)
      // A second approval (double click, bulk racing single) waits here and then reads 'linked'.
      .for('update');

    const identity = rows[0];

    if (identity === undefined) {
      throw new NotFoundError('Pending SSO identity not found', { details: { identityId } });
    }

    const status = narrowIdentityStatus(identity.status);

    if (status !== 'pending' && status !== 'conflict') {
      throw new ConflictError('Only pending or conflicted identities can be approved', {
        details: { reason: 'not_pending', status, identityId },
      });
    }

    const provider = await loadSsoProvider(tx);

    if (provider?.id !== identity.providerId) {
      throw new ConflictError('SSO provider is no longer available');
    }

    const [roleMappings, rolesById] = await Promise.all([
      loadRoleMappingRules(tx, provider.id),
      loadRolesById(tx),
    ]);

    if (body.conflictResolution === 'link' || body.linkUserId !== undefined) {
      const targetUserId = body.linkUserId ?? identity.conflictUserId;

      if (targetUserId === null) {
        throw new ValidationError('A target user id is required to link this identity', {
          details: { reason: 'missing_link_target', identityId },
        });
      }

      const targetRows = await tx
        .select({
          id: schema.auth.users.id,
          username: schema.auth.users.username,
          roleKey: schema.auth.roles.key,
        })
        .from(schema.auth.users)
        .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
        .where(and(eq(schema.auth.users.id, targetUserId), isNull(schema.auth.users.deletedAt)))
        .limit(1);
      const targetUser = targetRows[0];

      if (targetUser === undefined) {
        throw new NotFoundError('Target local user not found', {
          details: { userId: targetUserId },
        });
      }

      if (targetUser.roleKey === 'service') {
        throw new ConflictError('Service accounts cannot be linked to SSO', {
          details: { reason: 'cannot_link_service' },
        });
      }

      const existingLink = await tx
        .select({ id: schema.auth.ssoIdentities.id })
        .from(schema.auth.ssoIdentities)
        .where(
          and(
            eq(schema.auth.ssoIdentities.providerId, provider.id),
            eq(schema.auth.ssoIdentities.userId, targetUser.id),
            ne(schema.auth.ssoIdentities.id, identity.id),
          ),
        )
        .limit(1);

      if (existingLink.length > 0) {
        throw new ConflictError('That local user is already linked to another SSO identity', {
          details: { reason: 'already_linked', userId: targetUser.id },
        });
      }

      await tx
        .update(schema.auth.ssoIdentities)
        .set({
          userId: targetUser.id,
          status: 'linked',
          conflictUserId: null,
          lastVerifiedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.auth.ssoIdentities.id, identity.id));

      return {
        identityId: identity.id,
        userId: targetUser.id,
        username: targetUser.username,
        providerId: provider.id,
        mode: 'link' as const,
        roleKey: targetUser.roleKey,
      };
    }

    if (status === 'conflict' && body.conflictResolution !== 'create_new') {
      throw new ConflictError(
        'Conflict identities require explicit conflictResolution (link or create_new)',
        { details: { reason: 'conflict_resolution_required', identityId } },
      );
    }

    const role = pickApprovedRole(
      body.roleId,
      provider.defaultRoleId,
      roleMappings,
      identity.groups,
      rolesById,
    );

    let username: string;

    if (body.username !== undefined) {
      const taken = await tx
        .select({ id: schema.auth.users.id })
        .from(schema.auth.users)
        .where(
          and(
            isNull(schema.auth.users.deletedAt),
            sql`lower(${schema.auth.users.username}::text) = ${body.username.toLowerCase()}`,
          ),
        )
        .limit(1);

      if (taken.length > 0) {
        throw new ConflictError('That username is already in use', {
          details: { reason: 'username_taken', username: body.username },
        });
      }

      username = body.username;
    } else {
      username = await allocateUniqueUsername(tx, deriveUsernameCandidate(identity));
    }

    const candidateEmail = emptyToNull(identity.email);
    const emailForNewUser =
      candidateEmail !== null && !(await isEmailTaken(tx, candidateEmail)) ? candidateEmail : null;
    const displayName = (emptyToNull(identity.displayName) ?? username).slice(0, 128);

    const [createdUser] = await tx
      .insert(schema.auth.users)
      .values({
        username,
        email: emailForNewUser,
        displayName,
        passwordHash: '',
        roleId: role.id,
        isActive: true,
        mustChangePassword: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: schema.auth.users.id, username: schema.auth.users.username });

    if (createdUser === undefined) {
      throw new ConflictError('Could not create approved user account');
    }

    await createPersonalCalendar(tx, {
      id: createdUser.id,
      username: createdUser.username,
      displayName,
      roleKey: role.key,
    });

    await tx
      .update(schema.auth.ssoIdentities)
      .set({
        userId: createdUser.id,
        status: 'linked',
        conflictUserId: null,
        lastVerifiedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.auth.ssoIdentities.id, identity.id));

    return {
      identityId: identity.id,
      userId: createdUser.id,
      username: createdUser.username,
      providerId: provider.id,
      mode: 'create' as const,
      roleKey: role.key,
    };
  });

  const traceId = actor.traceId ?? newTraceId();

  if (txOutcome.mode === 'create') {
    await context.audit.record({
      action: 'sso.user_create',
      resourceType: 'user',
      resourceId: txOutcome.userId,
      result: 'success',
      ...(actor.identity === undefined ? {} : { identity: actor.identity }),
      ...(actor.isSystem === true ? { isSystem: true } : {}),
      ipAddress: actor.ipAddress ?? null,
      traceId,
      details: {
        providerId: txOutcome.providerId,
        username: txOutcome.username,
        role: txOutcome.roleKey,
      },
    });
  }

  await context.audit.record({
    action: 'sso.identity_approve',
    resourceType: 'sso_identity',
    resourceId: txOutcome.identityId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ...(actor.isSystem === true ? { isSystem: true } : {}),
    ipAddress: actor.ipAddress ?? null,
    traceId,
    details: {
      providerId: txOutcome.providerId,
      userId: txOutcome.userId,
      username: txOutcome.username,
      mode: txOutcome.mode,
    },
  });

  return {
    identityId: txOutcome.identityId,
    userId: txOutcome.userId,
    mode: txOutcome.mode,
  };
}

/**
 * Declines a pending or conflicted external identity and moves it to the Declined list.
 *
 * @param context - Database, audit writer, secrets key, and clock.
 * @param identityId - Queued `auth.sso_identities` row id.
 * @param actor - Owner attribution for auditing.
 * @throws {NotFoundError} When no pending or conflicted identity has `identityId`.
 */
export async function declineIdentity(
  context: ProvisionContext,
  identityId: string,
  actor: ProvisionActor = {},
): Promise<void> {
  const now = context.now();
  const [updated] = await context.db
    .update(schema.auth.ssoIdentities)
    .set({
      status: 'excluded',
      excludedReason: 'rejected',
      excludedBy: actor.identity?.userId ?? null,
      conflictUserId: null,
      providerRefreshToken: null,
      directoryPasswordHash: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(schema.auth.ssoIdentities.id, identityId),
        inArray(schema.auth.ssoIdentities.status, ['pending', 'conflict']),
      ),
    )
    .returning({
      id: schema.auth.ssoIdentities.id,
      providerId: schema.auth.ssoIdentities.providerId,
      externalUsername: schema.auth.ssoIdentities.externalUsername,
      displayName: schema.auth.ssoIdentities.displayName,
    });

  if (updated === undefined) {
    throw new NotFoundError('Pending SSO identity not found', { details: { identityId } });
  }

  await context.audit.record({
    action: 'sso.identity_exclude',
    resourceType: 'sso_identity',
    resourceId: updated.id,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ...(actor.isSystem === true ? { isSystem: true } : {}),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      providerId: updated.providerId,
      reason: 'rejected',
      username: updated.externalUsername ?? updated.displayName,
    },
  });
}

/**
 * Runs bulk approve or bulk decline across the Approvals queue.
 *
 * Under D13, bulk `'approve'` explicitly skips every conflicted identity (and re-checks for newly
 * introduced local collisions before creating accounts) so conflicts are never silently linked
 * or bypassed.
 *
 * @param context - Database, audit writer, secrets key, and clock.
 * @param body - Action (`approve` or `decline`) and target identity ids.
 * @param actor - Owner attribution for auditing.
 * @returns Lists of processed and skipped identity ids with reasons.
 */
export async function bulkApprovals(
  context: ProvisionContext,
  body: SsoBulkApprovalsRequest,
  actor: ProvisionActor = {},
): Promise<SsoBulkApprovalsResponse> {
  const uniqueIds = [...new Set(body.identityIds)];
  const processedIds: string[] = [];
  const skipped: { readonly identityId: string; readonly reason: string }[] = [];

  const rows = await context.db
    .select({
      id: schema.auth.ssoIdentities.id,
      status: schema.auth.ssoIdentities.status,
      externalUsername: schema.auth.ssoIdentities.externalUsername,
      email: schema.auth.ssoIdentities.email,
      displayName: schema.auth.ssoIdentities.displayName,
    })
    .from(schema.auth.ssoIdentities)
    .where(inArray(schema.auth.ssoIdentities.id, uniqueIds));

  const byId = new Map(rows.map((row) => [row.id, row]));

  await uniqueIds.reduce<Promise<void>>(async (chain, identityId) => {
    await chain;
    const row = byId.get(identityId);

    if (row === undefined) {
      skipped.push({ identityId, reason: 'not_found' });

      return;
    }

    const status = narrowIdentityStatus(row.status);

    if (status !== 'pending' && status !== 'conflict') {
      skipped.push({ identityId, reason: 'not_pending' });

      return;
    }

    if (body.action === 'decline') {
      try {
        await declineIdentity(context, identityId, actor);
        processedIds.push(identityId);
      } catch {
        skipped.push({ identityId, reason: 'not_pending' });
      }

      return;
    }

    if (status === 'conflict') {
      skipped.push({ identityId, reason: 'conflict_requires_review' });

      return;
    }

    const liveConflict = await findLocalConflict(context.db, {
      usernameCandidate: deriveUsernameCandidate(row),
      email: row.email,
    });

    if (liveConflict !== null) {
      await context.db
        .update(schema.auth.ssoIdentities)
        .set({
          status: 'conflict',
          conflictUserId: liveConflict.user.id,
          updatedAt: context.now(),
        })
        .where(eq(schema.auth.ssoIdentities.id, identityId));
      skipped.push({ identityId, reason: 'conflict_requires_review' });

      return;
    }

    try {
      await approveIdentity(context, identityId, {}, actor);
      processedIds.push(identityId);
    } catch {
      skipped.push({ identityId, reason: 'approval_failed' });
    }
  }, Promise.resolve());

  return {
    action: body.action,
    processedIds,
    skipped,
  };
}

/**
 * Lists all declined or deleted external identities for `Users > Declined`.
 *
 * @param db - Database handle.
 * @param providerId - Provider row id.
 * @returns Declined identity list ordered by most recently updated first.
 */
export async function listDeclined(
  db: Pick<Database, 'select'>,
  providerId: string,
): Promise<SsoDeclinedListResponse> {
  const rows = await db
    .select({
      id: schema.auth.ssoIdentities.id,
      externalId: schema.auth.ssoIdentities.externalId,
      externalUsername: schema.auth.ssoIdentities.externalUsername,
      email: schema.auth.ssoIdentities.email,
      displayName: schema.auth.ssoIdentities.displayName,
      groups: schema.auth.ssoIdentities.groups,
      excludedReason: schema.auth.ssoIdentities.excludedReason,
      excludedBy: schema.auth.ssoIdentities.excludedBy,
      updatedAt: schema.auth.ssoIdentities.updatedAt,
    })
    .from(schema.auth.ssoIdentities)
    .where(
      and(
        eq(schema.auth.ssoIdentities.providerId, providerId),
        eq(schema.auth.ssoIdentities.status, 'excluded'),
      ),
    )
    .orderBy(desc(schema.auth.ssoIdentities.updatedAt));

  const actorIds = rows.map((row) => row.excludedBy).filter((id): id is string => id !== null);
  const actorsById = new Map<
    string,
    { readonly id: string; readonly username: string; readonly displayName: string }
  >();

  if (actorIds.length > 0) {
    const actors = await db
      .select({
        id: schema.auth.users.id,
        username: schema.auth.users.username,
        displayName: schema.auth.users.displayName,
      })
      .from(schema.auth.users)
      .where(inArray(schema.auth.users.id, actorIds));

    for (const actor of actors) {
      actorsById.set(actor.id, actor);
    }
  }

  const items: SsoDeclinedIdentity[] = rows.map((row) => {
    const excludedReason: 'rejected' | 'deleted' =
      row.excludedReason === 'deleted' ? 'deleted' : 'rejected';
    const actor = row.excludedBy !== null ? (actorsById.get(row.excludedBy) ?? null) : null;

    return {
      id: row.id,
      externalId: row.externalId,
      externalUsername: row.externalUsername,
      email: sanitizeEmailForView(row.email),
      displayName: row.displayName,
      groups: row.groups,
      excludedReason,
      excludedBy: actor,
      updatedAt: row.updatedAt,
    };
  });

  return { items };
}

/**
 * Removes an external identity from the Declined list so it can re-enter sign-in evaluation.
 *
 * @param context - Database, audit writer, secrets key, and clock.
 * @param identityId - Excluded `auth.sso_identities` row id.
 * @param actor - Owner attribution for auditing.
 * @throws {NotFoundError} When no excluded identity has `identityId`.
 */
export async function allowDeclinedAgain(
  context: ProvisionContext,
  identityId: string,
  actor: ProvisionActor = {},
): Promise<void> {
  const [deleted] = await context.db
    .delete(schema.auth.ssoIdentities)
    .where(
      and(
        eq(schema.auth.ssoIdentities.id, identityId),
        eq(schema.auth.ssoIdentities.status, 'excluded'),
      ),
    )
    .returning({
      id: schema.auth.ssoIdentities.id,
      providerId: schema.auth.ssoIdentities.providerId,
      externalUsername: schema.auth.ssoIdentities.externalUsername,
      displayName: schema.auth.ssoIdentities.displayName,
    });

  if (deleted === undefined) {
    throw new NotFoundError('Declined SSO identity not found', { details: { identityId } });
  }

  await context.audit.record({
    action: 'sso.identity_include',
    resourceType: 'sso_identity',
    resourceId: deleted.id,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ...(actor.isSystem === true ? { isSystem: true } : {}),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      providerId: deleted.providerId,
      username: deleted.externalUsername ?? deleted.displayName,
    },
  });
}

/**
 * Previews suggested matches for `status = 'relink'` identities after a provider switch (D6).
 *
 * Match priority: prior `userId`, case-insensitive email, then normalized username. Never writes
 * or auto-links any account.
 *
 * @param db - Database handle.
 * @param providerId - Provider row id.
 * @returns Candidate relink items and total count.
 */
export async function getRelinkPreview(
  db: Pick<Database, 'select'>,
  providerId: string,
): Promise<SsoRelinkPreviewResponse> {
  const [relinkRows, activeLinks, allUsers] = await Promise.all([
    db
      .select({
        id: schema.auth.ssoIdentities.id,
        userId: schema.auth.ssoIdentities.userId,
        externalId: schema.auth.ssoIdentities.externalId,
        externalUsername: schema.auth.ssoIdentities.externalUsername,
        email: schema.auth.ssoIdentities.email,
        displayName: schema.auth.ssoIdentities.displayName,
        groups: schema.auth.ssoIdentities.groups,
      })
      .from(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, providerId),
          eq(schema.auth.ssoIdentities.status, 'relink'),
        ),
      )
      .orderBy(asc(schema.auth.ssoIdentities.createdAt)),
    db
      .select({ userId: schema.auth.ssoIdentities.userId })
      .from(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, providerId),
          inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify']),
        ),
      ),
    db
      .select({
        id: schema.auth.users.id,
        username: schema.auth.users.username,
        displayName: schema.auth.users.displayName,
        email: schema.auth.users.email,
        role: schema.auth.roles.key,
      })
      .from(schema.auth.users)
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(isNull(schema.auth.users.deletedAt)),
  ]);

  const unavailableUserIds = new Set(
    activeLinks.map((row) => row.userId).filter((id): id is string => id !== null),
  );
  const availableUsers = allUsers.filter(
    (user) => user.role !== 'service' && !unavailableUserIds.has(user.id),
  );

  const byId = new Map(availableUsers.map((user) => [user.id, user]));
  const byEmail = new Map<string, (typeof availableUsers)[number]>();
  const byUsername = new Map<string, (typeof availableUsers)[number]>();

  for (const user of availableUsers) {
    if (user.email !== null && user.email.trim().length > 0) {
      byEmail.set(user.email.trim().toLowerCase(), user);
    }

    byUsername.set(user.username.toLowerCase(), user);
  }

  const items: SsoRelinkCandidate[] = relinkRows.map((row) => {
    let matchedUser: (typeof availableUsers)[number] | undefined;
    let matchBy: SsoRelinkCandidate['matchBy'] = null;

    if (row.userId !== null) {
      matchedUser = byId.get(row.userId);

      if (matchedUser !== undefined) {
        matchBy = 'previous_link';
      }
    }

    if (matchedUser === undefined && row.email !== null && row.email.trim().length > 0) {
      matchedUser = byEmail.get(row.email.trim().toLowerCase());

      if (matchedUser !== undefined) {
        matchBy = 'email';
      }
    }

    if (matchedUser === undefined && row.externalUsername !== null) {
      const normalized = normalizeUsername(row.externalUsername);

      if (normalized !== null) {
        matchedUser = byUsername.get(normalized);

        if (matchedUser !== undefined) {
          matchBy = 'username';
        }
      }
    }

    return {
      identityId: row.id,
      externalId: row.externalId,
      externalUsername: row.externalUsername,
      email: sanitizeEmailForView(row.email),
      displayName: row.displayName,
      groups: row.groups,
      matchedUser:
        matchedUser === undefined
          ? null
          : {
              id: matchedUser.id,
              username: matchedUser.username,
              displayName: matchedUser.displayName,
              email: sanitizeEmailForView(matchedUser.email),
              role: matchedUser.role,
            },
      matchBy,
    };
  });

  return { items, total: items.length };
}

/**
 * Atomically applies explicit relink pairings after a provider switch (D6).
 *
 * Clears prior `user_id` hints on the affected `relink` rows first so swapping targets never hits
 * the `sso_identities_user_key` partial unique index.
 *
 * @param context - Database, audit writer, secrets key, and clock.
 * @param input - Explicit identity-to-user pairs and `keepProfile` flag.
 * @param actor - Owner attribution for auditing.
 * @returns Number of identities relinked.
 * @throws {ValidationError} When duplicate identity ids or user ids appear in `links`.
 * @throws {NotFoundError} When any identity or user does not exist or is not relinkable.
 * @throws {ConflictError} When any target user is `service` or already linked.
 */
export async function applyRelink(
  context: ProvisionContext,
  input: ApplyRelinkInput,
  actor: ProvisionActor = {},
): Promise<{ readonly relinkedCount: number }> {
  const identityIds = new Set<string>();
  const userIds = new Set<string>();

  for (const link of input.links) {
    if (identityIds.has(link.identityId)) {
      throw new ValidationError('Duplicate identityId in relink request', {
        details: { identityId: link.identityId },
      });
    }

    if (userIds.has(link.userId)) {
      throw new ValidationError('Duplicate userId in relink request', {
        details: { userId: link.userId },
      });
    }

    identityIds.add(link.identityId);
    userIds.add(link.userId);
  }

  const now = context.now();
  const relinkIdentityIds = [...identityIds];
  const targetUserIds = [...userIds];

  await context.db.transaction(async (tx) => {
    const provider = await loadSsoProvider(tx);

    if (provider === null) {
      throw new NotFoundError('No SSO provider is configured');
    }

    const identityRows = await tx
      .select({
        id: schema.auth.ssoIdentities.id,
        status: schema.auth.ssoIdentities.status,
      })
      .from(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, provider.id),
          inArray(schema.auth.ssoIdentities.id, relinkIdentityIds),
        ),
      );

    if (identityRows.length !== relinkIdentityIds.length) {
      throw new NotFoundError('One or more relink identities were not found');
    }

    for (const row of identityRows) {
      if (row.status !== 'relink') {
        throw new ConflictError('Only identities in relink state can be relinked', {
          details: { identityId: row.id, status: row.status },
        });
      }
    }

    const userRows = await tx
      .select({
        id: schema.auth.users.id,
        roleKey: schema.auth.roles.key,
      })
      .from(schema.auth.users)
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(
        and(inArray(schema.auth.users.id, targetUserIds), isNull(schema.auth.users.deletedAt)),
      );

    if (userRows.length !== targetUserIds.length) {
      throw new NotFoundError('One or more target users were not found');
    }

    for (const user of userRows) {
      if (user.roleKey === 'service') {
        throw new ConflictError('Service accounts cannot be linked to SSO', {
          details: { reason: 'cannot_link_service', userId: user.id },
        });
      }
    }

    const conflictingLinks = await tx
      .select({
        id: schema.auth.ssoIdentities.id,
        userId: schema.auth.ssoIdentities.userId,
      })
      .from(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, provider.id),
          inArray(schema.auth.ssoIdentities.userId, targetUserIds),
          inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify']),
        ),
      );

    if (conflictingLinks.length > 0) {
      throw new ConflictError('One or more target users are already linked to SSO', {
        details: { reason: 'already_linked' },
      });
    }

    // Clear hints on any relink rows holding target userIds so swaps never violate uniqueness.
    await tx
      .update(schema.auth.ssoIdentities)
      .set({ userId: null, updatedAt: now })
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, provider.id),
          eq(schema.auth.ssoIdentities.status, 'relink'),
          or(
            inArray(schema.auth.ssoIdentities.id, relinkIdentityIds),
            inArray(schema.auth.ssoIdentities.userId, targetUserIds),
          ),
        ),
      );

    await Promise.all(
      input.links.map((link) =>
        tx
          .update(schema.auth.ssoIdentities)
          .set({
            userId: link.userId,
            status: 'linked',
            conflictUserId: null,
            profileFromDirectory: !input.keepProfile,
            lastVerifiedAt: now,
            updatedAt: now,
          })
          .where(eq(schema.auth.ssoIdentities.id, link.identityId)),
      ),
    );
  });

  await context.audit.record({
    action: 'sso.relink',
    resourceType: 'sso_provider',
    resourceId: null,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      relinkedCount: input.links.length,
      keepProfile: input.keepProfile,
    },
  });

  return { relinkedCount: input.links.length };
}
