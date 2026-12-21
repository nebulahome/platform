/**
 * High-level SSO management facade consumed by API routes.
 *
 * Orchestrates provider overview/connection/access/roles, wizard match preview, activation,
 * atomic provider switching (D6), hybrid credential toggling (D11), turn-off conversion (D11),
 * single-user unlink (D4), manual identity linking, and 24-hour activity/health queries (D7).
 * Secrets, passwords, refresh tokens, and one-time conversion passwords are never written to
 * logs or audit details.
 */
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { newTraceId } from '@nebulahome/bus';
import {
  ConflictError,
  NotFoundError,
  SSO_CONVERSION_PASSWORD_LENGTH,
  SSO_HEALTH_ACTIVITY_BARS,
  SSO_HEALTH_BUCKET_SECONDS,
  SSO_HEALTH_OVERVIEW_BARS,
  SSO_SIGN_IN_DAYS,
  ValidationError,
  type Identity,
  type SsoAccessGroup,
  type SsoAccessView,
  type SsoActivateRequest,
  type SsoActivityCategory,
  type SsoActivityEntry,
  type SsoActivityQuery,
  type SsoActivityResponse,
  type SsoActivitySeverity,
  type SsoConnectionView,
  type SsoCounts,
  type SsoEligibleRole,
  type SsoHealthSample,
  type SsoSignInDay,
  type SsoHealthStatus,
  type SsoKnownGroup,
  type SsoLastSyncResult,
  type SsoMatchPreviewItem,
  type SsoMatchPreviewResponse,
  type SsoOneTimePasswordEntry,
  type SsoOverviewResponse,
  type SsoRolesView,
  type SsoSwitchRequest,
  type SsoTurnOffPreviewResponse,
  type SsoTurnOffResponse,
  type SsoTurnOffUserPreview,
  type SsoUnlinkUserResponse,
  type UpdateSsoAccess,
  type UpdateSsoConnection,
  type UpdateSsoRoles,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import { hashPassword } from '../../auth/password.js';
/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import type { ApiContext } from '../../context.js';
/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import { decodeCursor, encodeCursor } from '../../http/pagination.js';
import {
  deactivateUserInTx,
  finalizeDeactivation,
  finalizeReactivation,
  reactivateUserInTx,
  type DeactivationResult,
  type LifecycleTransaction,
  type ReactivationResult,
  type UserLifecycleContext,
} from '../user-lifecycle.js';

import {
  loadRolesById,
  normalizeGroupKey,
  SSO_FORBIDDEN_DEFAULT_ROLE_KEYS,
  SSO_FORBIDDEN_ROLE_KEYS,
  validateAccessPolicyInput,
  validateRoleMappingsInput,
  type RoleSummary,
} from './access.js';
import { generateOneTimePassword, normalizeUsername } from './crypto.js';
import { loadSsoProvider, type SsoProviderRecord } from './provisioning.js';
import {
  computeBucketStatus,
  isProviderInOutage,
  maskStoredProviderConfig,
  sealProviderConfigInput,
} from './sync.js';

export { isProviderInOutage } from './sync.js';

/** Email validator used defensively when mapping nullable emails into contract responses. */
const validEmailSchema = z.email();

/** Stored `last_sync_result` validator so JSONB reads never rely on unsafe casts. */
const storedLastSyncResultSchema = z.object({
  outcome: z.enum(['ok', 'partial', 'failed']),
  finishedAt: z.union([z.date(), z.iso.datetime({ offset: true }).transform((v) => new Date(v))]),
  usersSeen: z.int().min(0).optional(),
  usersCreated: z.int().min(0).optional(),
  usersUpdated: z.int().min(0).optional(),
  usersDeactivated: z.int().min(0).optional(),
  usersPending: z.int().min(0).optional(),
  groupsSeen: z.int().min(0).optional(),
  reverifyCount: z.int().min(0).optional(),
  error: z.string().nullable().optional(),
});

/** Sensitive audit-detail keys stripped defensively before returning entries to the UI. */
const SENSITIVE_DETAIL_KEYS = new Set([
  'password',
  'confirmpassword',
  'newpassword',
  'onetimepassword',
  'onetimepasswords',
  'secret',
  'clientsecret',
  'bindpassword',
  'refreshtoken',
  'providerrefreshtoken',
  'directorypasswordhash',
  'passwordhash',
  'accesstoken',
  'idtoken',
  'token',
  'code',
  'state',
  'nonce',
  'codeverifier',
]);

/** Non-`sso.*` audit actions included in the SSO activity feed. */
const EXTRA_ACTIVITY_ACTIONS = [
  'user.merge',
  'user.unlink',
  'user.reset_password',
  'user.reset_two_factor',
  'automation.transfer',
] as const;

/** Audit actions classified as `'problems'` inside the SSO activity feed. */
const PROBLEM_ACTIVITY_ACTIONS = new Set([
  'sso.unreachable',
  'sso.provider_down',
  'sso.user_reverify',
]);

/** Audit actions classified as `'accounts'` inside the SSO activity feed. */
const ACCOUNT_ACTIVITY_ACTIONS = new Set([
  'sso.identity_queue',
  'sso.user_create',
  'sso.user_deactivate',
  'sso.user_reactivate',
  'sso.user_reverify',
  'sso.identity_approve',
  'sso.identity_exclude',
  'sso.identity_include',
  'sso.identity_link',
  'sso.relink',
  'user.unlink',
  'user.merge',
]);

/** Collaborators required by SSO management mutations. */
export type SsoServiceContext = UserLifecycleContext & Pick<ApiContext, 'secretsKey'>;

/** Actor attribution passed into service mutations for auditing. */
export type SsoServiceActor = {
  /** Authenticated owner identity initiating the action. */
  readonly identity?: Identity | undefined;

  /** Request source IP address. */
  readonly ipAddress?: string | null;

  /** Request trace id. */
  readonly traceId?: string;
};

/** Extended overview payload adding explicit `isInOutage` alongside `SsoOverviewResponse`. */
export type SsoOverviewResult = SsoOverviewResponse & {
  /** True when the provider is enabled and has exceeded the 5-minute unreachable grace period. */
  readonly isInOutage: boolean;
};

/** Candidate external account passed to {@link previewLocalMatches}. */
export type LocalMatchCandidate = {
  /** Stable provider subject or directory id. */
  readonly externalId: string;

  /** Provider username hint, or `null`. */
  readonly externalUsername: string | null;

  /** Provider email address, or `null`. */
  readonly email: string | null;

  /** Provider display name, or `null`. */
  readonly displayName: string | null;
};

/** Input accepted by {@link executeTurnOff}. */
export type ExecuteTurnOffInput = {
  /** Linked non-owner user ids to keep active as local accounts. */
  readonly convertUserIds: readonly string[];
};

/** Input accepted by {@link linkExistingUserToSso}. */
export type LinkExistingUserInput = {
  /** Target living non-service user id. */
  readonly userId: string;

  /** External identity row id (`pending`, `conflict`, or `relink`). */
  readonly identityId: string;

  /** Whether subsequent syncs should overwrite local name/email/avatar from the directory. */
  readonly profileFromDirectory: boolean;
};

/**
 * Validates and trims an optional email string for API responses expecting `z.email().nullable()`.
 *
 * @param raw - Raw email string.
 * @returns Valid email or `null`.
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
 * Computes the canonical OIDC redirect URI from a configured `publicUrl`.
 *
 * @param kind - Provider protocol (`oidc` or `ldap`).
 * @param publicUrl - Optional canonical base URL.
 * @returns Full callback URI for OIDC, or `null` otherwise.
 */
function computeRedirectUri(kind: 'oidc' | 'ldap', publicUrl: string | null): string | null {
  if (kind !== 'oidc' || publicUrl === null || publicUrl.trim().length === 0) {
    return null;
  }

  return `${publicUrl.trim().replace(/\/+$/u, '')}/api/v1/auth/sso/callback`;
}

/**
 * Derives the normalized `realm` string persisted on `auth.sso_providers`.
 *
 * @param input - Provider configuration input.
 * @returns OIDC issuer or lowercase trimmed LDAP base DN.
 */
function deriveRealm(input: SsoActivateRequest['config']): string {
  return input.kind === 'oidc' ? input.issuer : input.baseDn.trim().toLowerCase();
}

/**
 * Parses `auth.sso_providers.last_sync_result` defensively without type assertions.
 *
 * @param raw - Raw JSONB column value.
 * @returns Parsed sync summary, or `null` when absent or malformed.
 */
function parseLastSyncResult(raw: unknown): SsoLastSyncResult | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  const parsed = storedLastSyncResultSchema.safeParse(raw);

  return parsed.success ? parsed.data : null;
}

/**
 * Loads the singleton provider or throws `NotFoundError`.
 *
 * @param reader - Database handle or transaction.
 * @returns Configured provider record.
 * @throws {NotFoundError} When no SSO provider is configured.
 */
async function requireSsoProvider(reader: Pick<Database, 'select'>): Promise<SsoProviderRecord> {
  const provider = await loadSsoProvider(reader);

  if (provider === null) {
    throw new NotFoundError('No SSO provider is configured', {
      details: { reason: 'sso_not_configured' },
    });
  }

  return provider;
}

/**
 * Resolves the fallback role id for activation or switching, defaulting to built-in `member`.
 *
 * @param requestedRoleId - Optional role id from the request body.
 * @param rolesById - Role map loaded from `auth.roles`.
 * @returns Valid role id.
 * @throws {ValidationError} When no suitable fallback role exists.
 */
function resolveDefaultRoleId(
  requestedRoleId: string | undefined,
  rolesById: ReadonlyMap<string, RoleSummary>,
): string {
  if (requestedRoleId !== undefined) {
    return requestedRoleId;
  }

  for (const role of rolesById.values()) {
    if (role.key === 'member') {
      return role.id;
    }
  }

  for (const role of rolesById.values()) {
    if (!SSO_FORBIDDEN_DEFAULT_ROLE_KEYS.has(role.key)) {
      return role.id;
    }
  }

  throw new ValidationError('No eligible default SSO role exists', {
    details: { reason: 'missing_default_role' },
  });
}

/**
 * Counts external identities across all UI badge states for a provider.
 *
 * @param db - Database handle.
 * @param providerId - Provider id, or `null` when unconfigured.
 * @returns Aggregate counts object.
 */
async function readIdentityCounts(
  db: Pick<Database, 'select'>,
  providerId: string | null,
): Promise<SsoCounts> {
  const empty: SsoCounts = { linked: 0, pending: 0, conflicts: 0, declined: 0, relink: 0 };

  if (providerId === null) {
    return empty;
  }

  const rows = await db
    .select({ status: schema.auth.ssoIdentities.status })
    .from(schema.auth.ssoIdentities)
    .where(eq(schema.auth.ssoIdentities.providerId, providerId));

  let linked = 0;
  let pending = 0;
  let conflicts = 0;
  let declined = 0;
  let relink = 0;

  for (const row of rows) {
    if (row.status === 'linked' || row.status === 'reverify') {
      linked += 1;
    } else if (row.status === 'pending') {
      pending += 1;
    } else if (row.status === 'conflict') {
      conflicts += 1;
    } else if (row.status === 'excluded') {
      declined += 1;
    } else if (row.status === 'relink') {
      relink += 1;
    }
  }

  return { linked, pending, conflicts, declined, relink };
}

/**
 * Loads up to 72 persisted 20-minute health buckets covering the trailing 24 hours.
 *
 * @param db - Database handle.
 * @param providerId - Provider row id.
 * @param now - Reference timestamp.
 * @returns Ordered ascending buckets and computed 24-hour uptime percentage.
 */
async function readHealthBuckets24h(
  db: Pick<Database, 'select'>,
  providerId: string,
  now: Date,
): Promise<{
  readonly buckets: SsoHealthSample[];
  readonly uptimePercent24h: number | null;
}> {
  const windowStart = new Date(
    now.getTime() - SSO_HEALTH_ACTIVITY_BARS * SSO_HEALTH_BUCKET_SECONDS * 1_000,
  );
  const rows = await db
    .select({
      bucketAt: schema.auth.ssoHealthSamples.bucketAt,
      status: schema.auth.ssoHealthSamples.status,
      okCount: schema.auth.ssoHealthSamples.okCount,
      failCount: schema.auth.ssoHealthSamples.failCount,
      latencyMs: schema.auth.ssoHealthSamples.latencyMs,
      lastError: schema.auth.ssoHealthSamples.lastError,
    })
    .from(schema.auth.ssoHealthSamples)
    .where(
      and(
        eq(schema.auth.ssoHealthSamples.providerId, providerId),
        gte(schema.auth.ssoHealthSamples.bucketAt, windowStart),
      ),
    )
    .orderBy(asc(schema.auth.ssoHealthSamples.bucketAt));

  let totalOk = 0;
  let totalChecks = 0;
  const buckets: SsoHealthSample[] = rows.slice(-SSO_HEALTH_ACTIVITY_BARS).map((row) => {
    totalOk += row.okCount;
    totalChecks += row.okCount + row.failCount;
    const status: SsoHealthStatus = computeBucketStatus(row.okCount, row.failCount);

    return {
      bucketAt: row.bucketAt,
      status,
      okCount: row.okCount,
      failCount: row.failCount,
      latencyMs: row.latencyMs,
      lastError: row.lastError,
    };
  });

  const uptimePercent24h =
    totalChecks === 0 ? null : Math.round((totalOk / totalChecks) * 1_000) / 10;

  return { buckets, uptimePercent24h };
}

/** How long one overview bar covers: the 24 hours of buckets spread over its bars. */
const OVERVIEW_BAR_MS =
  ((SSO_HEALTH_ACTIVITY_BARS * SSO_HEALTH_BUCKET_SECONDS) / SSO_HEALTH_OVERVIEW_BARS) * 1_000;

/**
 * Rolls up 20-minute buckets into bars of {@link OVERVIEW_BAR_MS} for the overview card, grouped
 * by the clock rather than by count, so a gap in the samples stays a gap in time.
 *
 * @param buckets - Ascending 20-minute buckets.
 * @returns One bar per window holding any sample, each dated at its window's start.
 */
function rollupOverviewBars(buckets: readonly SsoHealthSample[]): SsoHealthSample[] {
  const windows = new Map<number, SsoHealthSample[]>();

  for (const bucket of buckets) {
    const start =
      Math.floor(new Date(bucket.bucketAt).getTime() / OVERVIEW_BAR_MS) * OVERVIEW_BAR_MS;
    windows.set(start, [...(windows.get(start) ?? []), bucket]);
  }

  const bars = [...windows.entries()].map(([start, slice]): SsoHealthSample => {
    let okCount = 0;
    let failCount = 0;
    let latencySum = 0;
    let latencyCount = 0;
    let lastError: string | null = null;

    for (const item of slice) {
      okCount += item.okCount;
      failCount += item.failCount;

      if (item.latencyMs !== null) {
        latencySum += item.latencyMs;
        latencyCount += 1;
      }

      if (item.lastError !== null) {
        lastError = item.lastError;
      }
    }

    return {
      bucketAt: new Date(start),
      status: computeBucketStatus(okCount, failCount),
      okCount,
      failCount,
      latencyMs: latencyCount === 0 ? null : Math.round(latencySum / latencyCount),
      lastError,
    };
  });

  return bars.slice(-SSO_HEALTH_OVERVIEW_BARS);
}

/**
 * Loads known provider groups ordered by member count descending then name ascending.
 *
 * @param db - Database handle.
 * @param providerId - Provider row id.
 * @returns List of known groups for UI pickers.
 */
async function readKnownGroups(
  db: Pick<Database, 'select'>,
  providerId: string,
): Promise<SsoKnownGroup[]> {
  const rows = await db
    .select({
      groupName: schema.auth.ssoAccessGroups.groupName,
      seenMemberCount: schema.auth.ssoAccessGroups.seenMemberCount,
      lastSeenAt: schema.auth.ssoAccessGroups.lastSeenAt,
    })
    .from(schema.auth.ssoAccessGroups)
    .where(eq(schema.auth.ssoAccessGroups.providerId, providerId))
    .orderBy(
      desc(schema.auth.ssoAccessGroups.seenMemberCount),
      asc(schema.auth.ssoAccessGroups.groupName),
    );

  return rows.map((row) => ({
    name: row.groupName,
    memberCount: row.seenMemberCount,
    lastSeenAt: row.lastSeenAt,
  }));
}

/**
 * Loads the SSO overview including masked secrets, 18-bar health rollup, counts, and outage flag.
 *
 * @param db - Database handle.
 * @param now - Optional reference timestamp.
 * @returns Overview payload ready for `GET /api/v1/sso`.
 */
export async function getSsoOverview(
  db: Pick<Database, 'select'>,
  now: Date = new Date(),
): Promise<SsoOverviewResult> {
  const provider = await loadSsoProvider(db);

  if (provider === null) {
    return {
      provider: null,
      counts: { linked: 0, pending: 0, conflicts: 0, declined: 0, relink: 0 },
      isInOutage: false,
    };
  }

  const [counts, healthData] = await Promise.all([
    readIdentityCounts(db, provider.id),
    readHealthBuckets24h(db, provider.id, now),
  ]);
  const rolledBars = rollupOverviewBars(healthData.buckets);
  const latestBar = rolledBars[rolledBars.length - 1];
  const inOutage = isProviderInOutage(provider, now);
  const isReachable = provider.unreachableSince === null;
  const overallStatus: SsoHealthStatus = inOutage
    ? 'down'
    : !isReachable
      ? 'degraded'
      : (latestBar?.status ?? 'up');

  return {
    provider: {
      id: provider.id,
      kind: provider.kind,
      realm: provider.realm,
      label: provider.label,
      isEnabled: provider.isEnabled,
      publicUrl: provider.publicUrl,
      defaultAccessPolicy: provider.defaultAccessPolicy,
      allowLocalCredentials: provider.allowLocalCredentials,
      config: maskStoredProviderConfig(provider.config),
      health: {
        status: overallStatus,
        isReachable,
        unreachableSince: provider.unreachableSince,
        uptimePercent24h: healthData.uptimePercent24h,
        lastLatencyMs: latestBar?.latencyMs ?? null,
        lastError: isReachable ? null : (latestBar?.lastError ?? null),
        buckets: rolledBars,
      },
      unreachableSince: provider.unreachableSince,
      counts,
      lastSyncAt: provider.lastSyncAt,
      lastSyncResult: parseLastSyncResult(provider.lastSyncResult),
      updatedAt: provider.updatedAt,
    },
    counts,
    isInOutage: inOutage,
  };
}

/**
 * Reads masked provider connection settings and derived OIDC redirect URI.
 *
 * @param db - Database handle.
 * @returns Connection view, or `null` when SSO is not configured yet.
 */
export async function getSsoConnection(
  db: Pick<Database, 'select'>,
): Promise<SsoConnectionView | null> {
  const provider = await loadSsoProvider(db);

  if (provider === null) {
    return null;
  }

  return {
    id: provider.id,
    kind: provider.kind,
    realm: provider.realm,
    label: provider.label,
    isEnabled: provider.isEnabled,
    publicUrl: provider.publicUrl,
    redirectUri: computeRedirectUri(provider.kind, provider.publicUrl),
    config: maskStoredProviderConfig(provider.config),
    updatedAt: provider.updatedAt,
  };
}

/**
 * Updates connection metadata, URLs, CA bundle, or sealed secrets for the active protocol.
 *
 * Refuses changing `kind` here so protocol switches always go through {@link switchSsoProvider}.
 *
 * @param context - SSO service collaborators.
 * @param input - Partial connection update payload.
 * @param actor - Owner attribution for auditing.
 * @returns Updated masked connection view.
 * @throws {NotFoundError} When SSO is not configured.
 * @throws {ConflictError} When attempting to change protocol kind via update.
 * @throws {ValidationError} When CA PEM or required LDAP secrets are invalid.
 */
export async function updateSsoConnection(
  context: SsoServiceContext,
  input: UpdateSsoConnection,
  actor: SsoServiceActor = {},
): Promise<SsoConnectionView> {
  const now = context.now();
  const updated = await context.db.transaction(async (tx) => {
    const provider = await requireSsoProvider(tx);

    if (input.config !== undefined && input.config.kind !== provider.kind) {
      throw new ConflictError('Use Switch provider to change SSO protocol', {
        details: { reason: 'protocol_change_requires_switch' },
      });
    }

    const nextConfig =
      input.config !== undefined
        ? sealProviderConfigInput(input.config, provider.config, context.secretsKey, {
            requireLdapBindPassword: true,
          })
        : provider.config;
    const nextRealm = input.config !== undefined ? deriveRealm(input.config) : provider.realm;
    const nextLabel = input.label ?? provider.label;
    const nextPublicUrl = input.publicUrl === undefined ? provider.publicUrl : input.publicUrl;

    const [row] = await tx
      .update(schema.auth.ssoProviders)
      .set({
        label: nextLabel,
        publicUrl: nextPublicUrl,
        realm: nextRealm,
        config: nextConfig,
        updatedAt: now,
      })
      .where(eq(schema.auth.ssoProviders.id, provider.id))
      .returning({
        id: schema.auth.ssoProviders.id,
        realm: schema.auth.ssoProviders.realm,
        label: schema.auth.ssoProviders.label,
        isEnabled: schema.auth.ssoProviders.isEnabled,
        publicUrl: schema.auth.ssoProviders.publicUrl,
        config: schema.auth.ssoProviders.config,
        updatedAt: schema.auth.ssoProviders.updatedAt,
      });

    if (row === undefined) {
      throw new NotFoundError('No SSO provider is configured');
    }

    // Another issuer or directory answers for other people: a matching id is not the same person.
    const relinked =
      nextRealm === provider.realm ? null : await moveLinkedToRelink(tx, provider.id, now);

    return {
      ...row,
      kind: provider.kind,
      relinked,
    };
  });

  if (updated.relinked !== null) {
    cutRelinkedSessions(context, updated.relinked, now);
  }

  await context.audit.record({
    action: 'sso.provider_update',
    resourceType: 'sso_provider',
    resourceId: updated.id,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      kind: updated.kind,
      label: updated.label,
      movedToRelink: updated.relinked?.movedToRelink ?? 0,
      secretRotated:
        input.config === undefined
          ? false
          : input.config.kind === 'oidc'
            ? input.config.clientSecret !== undefined
            : input.config.bindPassword !== undefined,
    },
  });

  return {
    id: updated.id,
    kind: updated.kind,
    realm: updated.realm,
    label: updated.label,
    isEnabled: updated.isEnabled,
    publicUrl: updated.publicUrl,
    redirectUri: computeRedirectUri(updated.kind, updated.publicUrl),
    config: maskStoredProviderConfig(updated.config),
    updatedAt: updated.updatedAt,
  };
}

/**
 * Reads the configured multi-group access matrix and known provider groups.
 *
 * @param db - Database handle.
 * @returns Access matrix view.
 * @throws {NotFoundError} When SSO is not configured.
 */
export async function getSsoAccess(db: Pick<Database, 'select'>): Promise<SsoAccessView> {
  const provider = await requireSsoProvider(db);
  const [groupRows, knownGroups] = await Promise.all([
    db
      .select({
        groupName: schema.auth.ssoAccessGroups.groupName,
        policy: schema.auth.ssoAccessGroups.policy,
        seenMemberCount: schema.auth.ssoAccessGroups.seenMemberCount,
        lastSeenAt: schema.auth.ssoAccessGroups.lastSeenAt,
      })
      .from(schema.auth.ssoAccessGroups)
      .where(eq(schema.auth.ssoAccessGroups.providerId, provider.id))
      .orderBy(asc(schema.auth.ssoAccessGroups.groupName)),
    readKnownGroups(db, provider.id),
  ]);

  const groups: SsoAccessGroup[] = groupRows.map((row) => ({
    groupName: row.groupName,
    policy: row.policy === 'auto' || row.policy === 'approve' ? row.policy : 'blocked',
    seenMemberCount: row.seenMemberCount,
    lastSeenAt: row.lastSeenAt,
  }));

  return {
    kind: provider.kind,
    defaultAccessPolicy: provider.defaultAccessPolicy,
    groups,
    knownGroups,
  };
}

/**
 * Atomically replaces the provider's group access policy matrix and fallback policy.
 *
 * Preserves `seenMemberCount` and `lastSeenAt` for groups retained across the update.
 *
 * @param context - SSO service collaborators.
 * @param input - New fallback policy and group policy rows.
 * @param actor - Owner attribution for auditing.
 * @returns Updated access matrix view.
 * @throws {NotFoundError} When SSO is not configured.
 * @throws {ValidationError} When LDAP or duplicate-group rules are violated.
 */
export async function updateSsoAccess(
  context: SsoServiceContext,
  input: UpdateSsoAccess,
  actor: SsoServiceActor = {},
): Promise<SsoAccessView> {
  const now = context.now();
  const providerId = await context.db.transaction(async (tx) => {
    const provider = await requireSsoProvider(tx);

    validateAccessPolicyInput({
      kind: provider.kind,
      defaultAccessPolicy: input.defaultAccessPolicy,
      groups: input.groups,
    });

    const existingRows = await tx
      .select({
        groupName: schema.auth.ssoAccessGroups.groupName,
        seenMemberCount: schema.auth.ssoAccessGroups.seenMemberCount,
        lastSeenAt: schema.auth.ssoAccessGroups.lastSeenAt,
      })
      .from(schema.auth.ssoAccessGroups)
      .where(eq(schema.auth.ssoAccessGroups.providerId, provider.id));
    const existingByKey = new Map(
      existingRows.map((row) => [normalizeGroupKey(row.groupName), row]),
    );

    await tx
      .update(schema.auth.ssoProviders)
      .set({ defaultAccessPolicy: input.defaultAccessPolicy, updatedAt: now })
      .where(eq(schema.auth.ssoProviders.id, provider.id));

    await tx
      .delete(schema.auth.ssoAccessGroups)
      .where(eq(schema.auth.ssoAccessGroups.providerId, provider.id));

    if (input.groups.length > 0) {
      await tx.insert(schema.auth.ssoAccessGroups).values(
        input.groups.map((group) => {
          const previous = existingByKey.get(normalizeGroupKey(group.groupName));

          return {
            providerId: provider.id,
            groupName: group.groupName.trim(),
            policy: group.policy,
            seenMemberCount: previous?.seenMemberCount ?? 0,
            lastSeenAt: previous?.lastSeenAt ?? null,
            createdAt: now,
            updatedAt: now,
          };
        }),
      );
    }

    return provider.id;
  });

  await context.audit.record({
    action: 'sso.access_update',
    resourceType: 'sso_provider',
    resourceId: providerId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      defaultAccessPolicy: input.defaultAccessPolicy,
      groupCount: input.groups.length,
    },
  });

  return getSsoAccess(context.db);
}

/**
 * Reads ordered group-to-role mappings, default role, known groups, and eligible roles.
 *
 * @param db - Database handle.
 * @returns Role mappings view.
 * @throws {NotFoundError} When SSO is not configured.
 */
export async function getSsoRoles(db: Pick<Database, 'select'>): Promise<SsoRolesView> {
  const provider = await requireSsoProvider(db);
  const [rolesById, mappingRows, knownGroups] = await Promise.all([
    loadRolesById(db),
    db
      .select({
        groupName: schema.auth.ssoRoleMappings.groupName,
        roleId: schema.auth.ssoRoleMappings.roleId,
        sortOrder: schema.auth.ssoRoleMappings.sortOrder,
      })
      .from(schema.auth.ssoRoleMappings)
      .where(eq(schema.auth.ssoRoleMappings.providerId, provider.id))
      .orderBy(asc(schema.auth.ssoRoleMappings.sortOrder)),
    readKnownGroups(db, provider.id),
  ]);

  const eligibleRoles: SsoEligibleRole[] = [...rolesById.values()]
    .filter((role) => !SSO_FORBIDDEN_ROLE_KEYS.has(role.key))
    .map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      isBuiltin: role.isBuiltin,
      canBeDefault: !SSO_FORBIDDEN_DEFAULT_ROLE_KEYS.has(role.key),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    defaultRoleId: provider.defaultRoleId,
    mappings: mappingRows.map((row) => {
      const role = rolesById.get(row.roleId);

      return {
        groupName: row.groupName,
        roleId: row.roleId,
        ...(role === undefined ? {} : { roleKey: role.key, roleName: role.name }),
        sortOrder: row.sortOrder,
      };
    }),
    knownGroups,
    eligibleRoles,
  };
}

/**
 * Atomically replaces the provider's ordered role mappings and fallback default role.
 *
 * @param context - SSO service collaborators.
 * @param input - Default role id and ordered mapping entries.
 * @param actor - Owner attribution for auditing.
 * @returns Updated role mappings view.
 * @throws {NotFoundError} When SSO is not configured.
 * @throws {ValidationError} When forbidden roles or duplicate group mappings are submitted.
 */
export async function updateSsoRoles(
  context: SsoServiceContext,
  input: UpdateSsoRoles,
  actor: SsoServiceActor = {},
): Promise<SsoRolesView> {
  const now = context.now();
  const providerId = await context.db.transaction(async (tx) => {
    const provider = await requireSsoProvider(tx);
    const rolesById = await loadRolesById(tx);

    validateRoleMappingsInput({
      defaultRoleId: input.defaultRoleId,
      mappings: input.mappings,
      rolesById,
    });

    await tx
      .update(schema.auth.ssoProviders)
      .set({ defaultRoleId: input.defaultRoleId, updatedAt: now })
      .where(eq(schema.auth.ssoProviders.id, provider.id));

    await tx
      .delete(schema.auth.ssoRoleMappings)
      .where(eq(schema.auth.ssoRoleMappings.providerId, provider.id));

    if (input.mappings.length > 0) {
      await tx.insert(schema.auth.ssoRoleMappings).values(
        input.mappings.map((mapping) => ({
          providerId: provider.id,
          groupName: mapping.groupName.trim(),
          roleId: mapping.roleId,
          sortOrder: mapping.sortOrder,
          createdAt: now,
        })),
      );
    }

    return provider.id;
  });

  await context.audit.record({
    action: 'sso.roles_update',
    resourceType: 'sso_provider',
    resourceId: providerId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      defaultRoleId: input.defaultRoleId,
      mappingCount: input.mappings.length,
    },
  });

  return getSsoRoles(context.db);
}

/**
 * Matches Step-4 wizard candidate accounts against living local accounts without auto-linking.
 *
 * @param db - Database handle.
 * @param candidates - Candidate identities discovered via LDAP preview or OIDC test sign-in.
 * @returns Matched pairs alongside new-user and already-linked counts.
 */
export async function previewLocalMatches(
  db: Pick<Database, 'select'>,
  candidates: readonly LocalMatchCandidate[],
): Promise<SsoMatchPreviewResponse> {
  const [users, existingLinks] = await Promise.all([
    db
      .select({
        id: schema.auth.users.id,
        username: schema.auth.users.username,
        displayName: schema.auth.users.displayName,
        email: schema.auth.users.email,
        roleKey: schema.auth.roles.key,
      })
      .from(schema.auth.users)
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(isNull(schema.auth.users.deletedAt)),
    db
      .select({ userId: schema.auth.ssoIdentities.userId })
      .from(schema.auth.ssoIdentities)
      .where(inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify'])),
  ]);

  const linkedUserIds = new Set(
    existingLinks.map((row) => row.userId).filter((id): id is string => id !== null),
  );
  const nonServiceUsers = users.filter((user) => user.roleKey !== 'service');
  const byEmail = new Map<string, (typeof nonServiceUsers)[number]>();
  const byUsername = new Map<string, (typeof nonServiceUsers)[number]>();

  for (const user of nonServiceUsers) {
    if (user.email !== null && user.email.trim().length > 0) {
      byEmail.set(user.email.trim().toLowerCase(), user);
    }

    byUsername.set(user.username.toLowerCase(), user);
  }

  const matches: SsoMatchPreviewItem[] = [];
  let newUsersCount = 0;
  let existingSsoUsersCount = 0;

  for (const candidate of candidates) {
    let matched: (typeof nonServiceUsers)[number] | undefined;
    let matchBy: 'email' | 'username' = 'email';

    if (candidate.email !== null && candidate.email.trim().length > 0) {
      matched = byEmail.get(candidate.email.trim().toLowerCase());
      matchBy = 'email';
    }

    if (matched === undefined && candidate.externalUsername !== null) {
      const normalized = normalizeUsername(candidate.externalUsername);

      if (normalized !== null) {
        matched = byUsername.get(normalized);
        matchBy = 'username';
      }
    }

    if (matched === undefined) {
      newUsersCount += 1;
      continue;
    }

    if (linkedUserIds.has(matched.id)) {
      existingSsoUsersCount += 1;
      continue;
    }

    matches.push({
      externalId: candidate.externalId,
      externalUsername: candidate.externalUsername,
      email: candidate.email,
      displayName: candidate.displayName,
      matchedUserId: matched.id,
      matchedUsername: matched.username,
      matchedDisplayName: matched.displayName,
      matchedEmail: matched.email,
      matchBy,
    });
  }

  return {
    matches,
    newUsersCount,
    existingSsoUsersCount,
  };
}

/**
 * Activates SSO configuration and reactivates `sso_off` accounts when re-enabling the same realm.
 *
 * @param context - SSO service collaborators.
 * @param input - Full provider, access policy, and role mapping payload.
 * @param actor - Owner attribution for auditing.
 * @returns Updated SSO overview.
 * @throws {ValidationError} When access policy, role mappings, CA PEM, or secrets are invalid.
 */
export async function activateSso(
  context: SsoServiceContext,
  input: SsoActivateRequest,
  actor: SsoServiceActor = {},
): Promise<SsoOverviewResult> {
  const now = context.now();
  const traceId = actor.traceId ?? newTraceId();

  const txOutcome = await context.db.transaction(async (tx) => {
    const [existing, rolesById] = await Promise.all([loadSsoProvider(tx), loadRolesById(tx)]);

    if (existing?.isEnabled === true) {
      throw new ConflictError('Single sign-on is already on. Use Switch provider instead.', {
        details: { reason: 'already_active' },
      });
    }

    const defaultRoleId = resolveDefaultRoleId(input.defaultRoleId, rolesById);
    const roleMappings = input.roleMappings ?? [];

    validateAccessPolicyInput({
      kind: input.config.kind,
      defaultAccessPolicy: input.defaultAccessPolicy,
      groups: input.groups,
    });
    validateRoleMappingsInput({
      defaultRoleId,
      mappings: roleMappings,
      rolesById,
    });

    const sealedConfig = sealProviderConfigInput(
      input.config,
      existing?.config,
      context.secretsKey,
      {
        requireLdapBindPassword: true,
      },
    );
    const realm = deriveRealm(input.config);

    let providerId: string;

    if (existing === null) {
      const [inserted] = await tx
        .insert(schema.auth.ssoProviders)
        .values({
          kind: input.config.kind,
          realm,
          label: input.label,
          isEnabled: true,
          config: sealedConfig,
          publicUrl: input.publicUrl,
          defaultAccessPolicy: input.defaultAccessPolicy,
          defaultRoleId,
          allowLocalCredentials: input.allowLocalCredentials,
          unreachableSince: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.auth.ssoProviders.id });

      if (inserted === undefined) {
        throw new ConflictError('Could not save SSO provider configuration');
      }

      providerId = inserted.id;
    } else {
      await tx
        .update(schema.auth.ssoProviders)
        .set({
          kind: input.config.kind,
          realm,
          label: input.label,
          isEnabled: true,
          config: sealedConfig,
          publicUrl: input.publicUrl,
          defaultAccessPolicy: input.defaultAccessPolicy,
          defaultRoleId,
          allowLocalCredentials: input.allowLocalCredentials,
          unreachableSince: null,
          updatedAt: now,
        })
        .where(eq(schema.auth.ssoProviders.id, existing.id));

      providerId = existing.id;
    }

    await tx
      .delete(schema.auth.ssoAccessGroups)
      .where(eq(schema.auth.ssoAccessGroups.providerId, providerId));

    if (input.groups.length > 0) {
      await tx.insert(schema.auth.ssoAccessGroups).values(
        input.groups.map((group) => ({
          providerId,
          groupName: group.groupName.trim(),
          policy: group.policy,
          seenMemberCount: 0,
          lastSeenAt: null,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }

    await tx
      .delete(schema.auth.ssoRoleMappings)
      .where(eq(schema.auth.ssoRoleMappings.providerId, providerId));

    if (roleMappings.length > 0) {
      await tx.insert(schema.auth.ssoRoleMappings).values(
        roleMappings.map((mapping) => ({
          providerId,
          groupName: mapping.groupName.trim(),
          roleId: mapping.roleId,
          sortOrder: mapping.sortOrder,
          createdAt: now,
        })),
      );
    }

    const reactivated: ReactivationResult[] = [];

    // Turned back on against another issuer or directory: the old links name other people.
    if (existing !== null && (existing.kind !== input.config.kind || existing.realm !== realm)) {
      await moveLinkedToRelink(tx, providerId, now);
      await tx
        .delete(schema.auth.ssoIdentities)
        .where(
          and(
            eq(schema.auth.ssoIdentities.providerId, providerId),
            inArray(schema.auth.ssoIdentities.status, ['pending', 'conflict', 'excluded']),
          ),
        );
    }

    if (existing !== null && existing.kind === input.config.kind && existing.realm === realm) {
      const ssoOffUsers = await tx
        .select({
          userId: schema.auth.users.id,
          roleKey: schema.auth.roles.key,
        })
        .from(schema.auth.ssoIdentities)
        .innerJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
        .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
        .where(
          and(
            eq(schema.auth.ssoIdentities.providerId, providerId),
            eq(schema.auth.users.deactivatedBy, 'sso_off'),
            isNull(schema.auth.users.deletedAt),
          ),
        );

      const nonOwnerPasswordClears = ssoOffUsers
        .filter((row) => !input.allowLocalCredentials && row.roleKey !== 'owner')
        .map((row) => row.userId);

      const results = await ssoOffUsers.reduce<Promise<ReactivationResult[]>>(
        async (chain, row) => {
          const acc = await chain;
          const result = await reactivateUserInTx(tx, row.userId, 'sso_reenable', now);
          acc.push(result);

          return acc;
        },
        Promise.resolve([]),
      );
      reactivated.push(...results);

      if (nonOwnerPasswordClears.length > 0) {
        await tx
          .update(schema.auth.users)
          .set({ passwordHash: '', mustChangePassword: false, updatedAt: now })
          .where(inArray(schema.auth.users.id, nonOwnerPasswordClears));
      }
    }

    return { providerId, reactivated };
  });

  await Promise.all(
    txOutcome.reactivated.map((user) =>
      finalizeReactivation(context, user, {
        by: 'sso_reenable',
        actor: { identity: actor.identity },
        ipAddress: actor.ipAddress ?? null,
        traceId,
      }),
    ),
  );

  await context.audit.record({
    action: 'sso.enable',
    resourceType: 'sso_provider',
    resourceId: txOutcome.providerId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId,
    details: {
      kind: input.config.kind,
      label: input.label,
      allowLocalCredentials: input.allowLocalCredentials,
      reactivatedCount: txOutcome.reactivated.length,
    },
  });

  return getSsoOverview(context.db, now);
}

/** What moving a provider's linked people to relink revoked, for the cuts after commit. */
type RelinkOutcome = {
  readonly movedToRelink: number;
  readonly nonOwnerUserIds: readonly string[];
  readonly revokedOwnerSsoSessionIds: readonly string[];
  readonly allRevokedSessionIds: readonly string[];
};

/**
 * Moves a provider's linked identities to relink and revokes their sessions: everyone but the owner
 * loses every session, the owner only the ones single sign-on opened.
 *
 * @param tx - Active transaction.
 * @param providerId - The provider whose people now answer to another identity source.
 * @param now - Timestamp written on the rows.
 * @returns What was moved and revoked.
 */
async function moveLinkedToRelink(
  tx: LifecycleTransaction,
  providerId: string,
  now: Date,
): Promise<RelinkOutcome> {
  const priorLinked = await tx
    .select({
      id: schema.auth.ssoIdentities.id,
      userId: schema.auth.ssoIdentities.userId,
      roleKey: schema.auth.roles.key,
    })
    .from(schema.auth.ssoIdentities)
    .leftJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
    .leftJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
    .where(
      and(
        eq(schema.auth.ssoIdentities.providerId, providerId),
        inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify']),
      ),
    );

  const movedToRelink = priorLinked.length;
  const nonOwnerUserIds: string[] = [];
  const ownerUserIds: string[] = [];

  for (const row of priorLinked) {
    if (row.userId === null) {
      continue;
    }

    if (row.roleKey === 'owner') {
      ownerUserIds.push(row.userId);
    } else {
      nonOwnerUserIds.push(row.userId);
    }
  }

  const revokedNonOwnerSessionIds: string[] = [];
  const revokedOwnerSsoSessionIds: string[] = [];

  if (nonOwnerUserIds.length > 0) {
    const revoked = await tx
      .update(schema.auth.sessions)
      .set({ revokedAt: now, revokedReason: 'sso_relink' })
      .where(
        and(
          inArray(schema.auth.sessions.userId, nonOwnerUserIds),
          isNull(schema.auth.sessions.revokedAt),
        ),
      )
      .returning({ id: schema.auth.sessions.id });

    revokedNonOwnerSessionIds.push(...revoked.map((row) => row.id));
  }

  if (ownerUserIds.length > 0) {
    const revoked = await tx
      .update(schema.auth.sessions)
      .set({ revokedAt: now, revokedReason: 'sso_relink' })
      .where(
        and(
          inArray(schema.auth.sessions.userId, ownerUserIds),
          inArray(schema.auth.sessions.authMethod, ['oidc', 'ldap']),
          isNull(schema.auth.sessions.revokedAt),
        ),
      )
      .returning({ id: schema.auth.sessions.id });

    revokedOwnerSsoSessionIds.push(...revoked.map((row) => row.id));
  }

  const allRevokedSessionIds = [...revokedNonOwnerSessionIds, ...revokedOwnerSsoSessionIds];

  if (allRevokedSessionIds.length > 0) {
    await tx
      .update(schema.auth.refreshTokens)
      .set({ revokedAt: now })
      .where(
        and(
          inArray(schema.auth.refreshTokens.sessionId, allRevokedSessionIds),
          isNull(schema.auth.refreshTokens.revokedAt),
        ),
      );
  }

  if (movedToRelink > 0) {
    await tx
      .update(schema.auth.ssoIdentities)
      .set({
        status: 'relink',
        providerRefreshToken: null,
        directoryPasswordHash: null,
        conflictUserId: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, providerId),
          inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify']),
        ),
      );
  }

  return { movedToRelink, nonOwnerUserIds, revokedOwnerSsoSessionIds, allRevokedSessionIds };
}

/**
 * Cuts the tokens and sockets of sessions {@link moveLinkedToRelink} revoked, once committed.
 *
 * @param context - SSO service collaborators.
 * @param outcome - What was revoked.
 * @param now - The revocation moment.
 */
function cutRelinkedSessions(context: SsoServiceContext, outcome: RelinkOutcome, now: Date): void {
  for (const userId of outcome.nonOwnerUserIds) {
    context.authenticator.rejectUserTokensIssuedBefore(userId, now);
    context.wsRegistry.closeUser(userId);
  }

  for (const sessionId of outcome.revokedOwnerSsoSessionIds) {
    context.authenticator.rejectSession(sessionId, now);
    context.wsRegistry.closeSession(sessionId);
  }

  context.reauth.clearMany(outcome.allRevokedSessionIds);
}

/**
 * Atomically cuts over to a new SSO provider configuration (D6).
 *
 * Revokes all SSO sessions (`revoked_reason = 'sso_relink'`, keeping the owner's local password
 * session alive) and moves previously linked identities to `status = 'relink'` while preserving
 * `userId` as a match hint for the Relink screen.
 *
 * @param context - SSO service collaborators.
 * @param input - New provider, access policy, and role mapping payload.
 * @param actor - Owner attribution for auditing.
 * @returns Updated SSO overview.
 */
export async function switchSsoProvider(
  context: SsoServiceContext,
  input: SsoSwitchRequest,
  actor: SsoServiceActor = {},
): Promise<SsoOverviewResult> {
  const now = context.now();
  const traceId = actor.traceId ?? newTraceId();

  const txOutcome = await context.db.transaction(async (tx) => {
    const [existing, rolesById] = await Promise.all([loadSsoProvider(tx), loadRolesById(tx)]);
    const defaultRoleId = resolveDefaultRoleId(input.defaultRoleId, rolesById);
    const roleMappings = input.roleMappings ?? [];

    validateAccessPolicyInput({
      kind: input.config.kind,
      defaultAccessPolicy: input.defaultAccessPolicy,
      groups: input.groups,
    });
    validateRoleMappingsInput({
      defaultRoleId,
      mappings: roleMappings,
      rolesById,
    });

    const sealedConfig = sealProviderConfigInput(
      input.config,
      existing?.config,
      context.secretsKey,
      {
        requireLdapBindPassword: true,
      },
    );
    const realm = deriveRealm(input.config);
    const previousKind = existing?.kind ?? null;
    let providerId: string;

    if (existing === null) {
      const [inserted] = await tx
        .insert(schema.auth.ssoProviders)
        .values({
          kind: input.config.kind,
          realm,
          label: input.label,
          isEnabled: true,
          config: sealedConfig,
          publicUrl: input.publicUrl,
          defaultAccessPolicy: input.defaultAccessPolicy,
          defaultRoleId,
          allowLocalCredentials: input.allowLocalCredentials,
          unreachableSince: null,
          lastSyncAt: null,
          lastSyncResult: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: schema.auth.ssoProviders.id });

      if (inserted === undefined) {
        throw new ConflictError('Could not save switched SSO provider');
      }

      providerId = inserted.id;
    } else {
      await tx
        .update(schema.auth.ssoProviders)
        .set({
          kind: input.config.kind,
          realm,
          label: input.label,
          isEnabled: true,
          config: sealedConfig,
          publicUrl: input.publicUrl,
          defaultAccessPolicy: input.defaultAccessPolicy,
          defaultRoleId,
          allowLocalCredentials: input.allowLocalCredentials,
          unreachableSince: null,
          lastSyncAt: null,
          lastSyncResult: null,
          updatedAt: now,
        })
        .where(eq(schema.auth.ssoProviders.id, existing.id));

      providerId = existing.id;
    }

    await tx
      .delete(schema.auth.ssoAccessGroups)
      .where(eq(schema.auth.ssoAccessGroups.providerId, providerId));

    if (input.groups.length > 0) {
      await tx.insert(schema.auth.ssoAccessGroups).values(
        input.groups.map((group) => ({
          providerId,
          groupName: group.groupName.trim(),
          policy: group.policy,
          seenMemberCount: 0,
          lastSeenAt: null,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }

    await tx
      .delete(schema.auth.ssoRoleMappings)
      .where(eq(schema.auth.ssoRoleMappings.providerId, providerId));

    if (roleMappings.length > 0) {
      await tx.insert(schema.auth.ssoRoleMappings).values(
        roleMappings.map((mapping) => ({
          providerId,
          groupName: mapping.groupName.trim(),
          roleId: mapping.roleId,
          sortOrder: mapping.sortOrder,
          createdAt: now,
        })),
      );
    }

    const relinked = await moveLinkedToRelink(tx, providerId, now);

    // Requests and refusals of the old provider name people it can no longer bring back.
    await tx
      .delete(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, providerId),
          inArray(schema.auth.ssoIdentities.status, ['pending', 'conflict', 'excluded']),
        ),
      );

    return {
      providerId,
      previousKind,
      hadLocalCredentials: existing?.allowLocalCredentials === true,
      ...relinked,
    };
  });

  cutRelinkedSessions(context, txOutcome, now);

  await context.audit.record({
    action: 'sso.provider_update',
    resourceType: 'sso_provider',
    resourceId: txOutcome.providerId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId,
    details: {
      switched: true,
      previousKind: txOutcome.previousKind,
      nextKind: input.config.kind,
      movedToRelink: txOutcome.movedToRelink,
      revokedSessions: txOutcome.allRevokedSessionIds.length,
    },
  });

  if (txOutcome.hadLocalCredentials && !input.allowLocalCredentials) {
    await setHybridCredentials(context, false, actor);
  }

  return getSsoOverview(context.db, now);
}

/**
 * Toggles hybrid local backup passwords for SSO-linked users (D11).
 *
 * Disabling hybrid clears `password_hash` and revokes `auth_method = 'password'` sessions for all
 * non-owner SSO-linked accounts immediately.
 *
 * @param context - SSO service collaborators.
 * @param allowLocalCredentials - New hybrid setting.
 * @param actor - Owner attribution for auditing.
 * @returns Updated setting and count of affected accounts/sessions.
 * @throws {NotFoundError} When SSO is not configured.
 */
export async function setHybridCredentials(
  context: SsoServiceContext,
  allowLocalCredentials: boolean,
  actor: SsoServiceActor = {},
): Promise<{
  readonly allowLocalCredentials: boolean;
  readonly clearedUsers: number;
  readonly revokedSessions: number;
}> {
  const now = context.now();
  const txOutcome = await context.db.transaction(async (tx) => {
    const provider = await requireSsoProvider(tx);

    await tx
      .update(schema.auth.ssoProviders)
      .set({ allowLocalCredentials, updatedAt: now })
      .where(eq(schema.auth.ssoProviders.id, provider.id));

    if (allowLocalCredentials) {
      return {
        providerId: provider.id,
        clearedUsers: 0,
        revokedSessionIds: [] as string[],
      };
    }

    const linkedNonOwners = await tx
      .select({ userId: schema.auth.ssoIdentities.userId })
      .from(schema.auth.ssoIdentities)
      .innerJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, provider.id),
          inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify', 'relink']),
          isNull(schema.auth.users.deletedAt),
          ne(schema.auth.roles.key, 'owner'),
        ),
      );

    const userIds = [
      ...new Set(
        linkedNonOwners.map((row) => row.userId).filter((id): id is string => id !== null),
      ),
    ];

    if (userIds.length === 0) {
      return {
        providerId: provider.id,
        clearedUsers: 0,
        revokedSessionIds: [] as string[],
      };
    }

    await tx
      .update(schema.auth.users)
      .set({ passwordHash: '', mustChangePassword: false, updatedAt: now })
      .where(inArray(schema.auth.users.id, userIds));

    const revoked = await tx
      .update(schema.auth.sessions)
      .set({ revokedAt: now, revokedReason: 'sso_off' })
      .where(
        and(
          inArray(schema.auth.sessions.userId, userIds),
          eq(schema.auth.sessions.authMethod, 'password'),
          isNull(schema.auth.sessions.revokedAt),
        ),
      )
      .returning({ id: schema.auth.sessions.id });

    const revokedSessionIds = revoked.map((row) => row.id);

    if (revokedSessionIds.length > 0) {
      await tx
        .update(schema.auth.refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            inArray(schema.auth.refreshTokens.sessionId, revokedSessionIds),
            isNull(schema.auth.refreshTokens.revokedAt),
          ),
        );
    }

    return {
      providerId: provider.id,
      clearedUsers: userIds.length,
      revokedSessionIds,
    };
  });

  context.reauth.clearMany(txOutcome.revokedSessionIds);

  for (const sessionId of txOutcome.revokedSessionIds) {
    context.authenticator.rejectSession(sessionId, now);
    context.wsRegistry.closeSession(sessionId);
  }

  await context.audit.record({
    action: 'sso.hybrid_update',
    resourceType: 'sso_provider',
    resourceId: txOutcome.providerId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      allowLocalCredentials,
      clearedUsers: txOutcome.clearedUsers,
      revokedSessions: txOutcome.revokedSessionIds.length,
    },
  });

  return {
    allowLocalCredentials,
    clearedUsers: txOutcome.clearedUsers,
    revokedSessions: txOutcome.revokedSessionIds.length,
  };
}

/**
 * Previews how each active non-owner SSO user will convert to local sign-in when turning SSO off.
 *
 * @param db - Database handle.
 * @returns Per-user conversion preview and aggregate counts.
 * @throws {NotFoundError} When SSO is not configured.
 */
export async function previewTurnOff(
  db: Pick<Database, 'select'>,
): Promise<SsoTurnOffPreviewResponse> {
  const provider = await requireSsoProvider(db);
  const rows = await db
    .select({
      userId: schema.auth.users.id,
      username: schema.auth.users.username,
      displayName: schema.auth.users.displayName,
      email: schema.auth.users.email,
      role: schema.auth.roles.key,
      passwordHash: schema.auth.users.passwordHash,
      directoryPasswordHash: schema.auth.ssoIdentities.directoryPasswordHash,
    })
    .from(schema.auth.ssoIdentities)
    .innerJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
    .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
    .where(
      and(
        eq(schema.auth.ssoIdentities.providerId, provider.id),
        inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify', 'relink']),
        isNull(schema.auth.users.deletedAt),
        eq(schema.auth.users.isActive, true),
        ne(schema.auth.roles.key, 'owner'),
      ),
    )
    .orderBy(asc(schema.auth.users.displayName), asc(schema.auth.users.username));

  let directoryPassword = 0;
  let existingHybridPassword = 0;
  let oneTimePassword = 0;

  const users: SsoTurnOffUserPreview[] = rows.map((row) => {
    const hasCachedDirectoryPassword =
      provider.kind === 'ldap' &&
      row.directoryPasswordHash !== null &&
      row.directoryPasswordHash.length > 0;
    const hasHybridPassword = row.passwordHash.length > 0;

    let conversionSource: SsoTurnOffUserPreview['conversionSource'];

    if (hasCachedDirectoryPassword) {
      conversionSource = 'directory_password';
      directoryPassword += 1;
    } else if (hasHybridPassword) {
      conversionSource = 'existing_hybrid_password';
      existingHybridPassword += 1;
    } else {
      conversionSource = 'one_time_password';
      oneTimePassword += 1;
    }

    return {
      userId: row.userId,
      username: row.username,
      displayName: row.displayName,
      email: sanitizeEmail(row.email),
      role: row.role,
      conversionSource,
      hasHybridPassword,
      hasCachedDirectoryPassword,
    };
  });

  return {
    kind: provider.kind,
    label: provider.label,
    users,
    counts: {
      total: users.length,
      directoryPassword,
      existingHybridPassword,
      oneTimePassword,
    },
  };
}

/**
 * Turns SSO off and converts owner-selected users to local credentials (D11).
 *
 * Selected users inherit cached LDAP `directory_password_hash`, keep existing hybrid password,
 * or receive a CSPRNG 24-character one-time password (`must_change_password = true`, returned once,
 * never logged or audited). Unselected users are deactivated with `deactivated_by = 'sso_off'`.
 *
 * @param context - SSO service collaborators.
 * @param input - List of user ids to keep active as local accounts.
 * @param actor - Owner attribution for auditing.
 * @returns Kept count, deactivated count, and generated one-time passwords (shown once).
 * @throws {NotFoundError} When SSO is not configured.
 */
export async function executeTurnOff(
  context: SsoServiceContext,
  input: ExecuteTurnOffInput,
  actor: SsoServiceActor = {},
): Promise<SsoTurnOffResponse> {
  const now = context.now();
  const traceId = actor.traceId ?? newTraceId();
  const keepSet = new Set(input.convertUserIds);

  // Inspect conversion targets and hash one-time passwords outside the DB transaction.
  const previewProvider = await requireSsoProvider(context.db);
  const candidateRows = await context.db
    .select({
      userId: schema.auth.users.id,
      username: schema.auth.users.username,
      roleKey: schema.auth.roles.key,
      passwordHash: schema.auth.users.passwordHash,
      directoryPasswordHash: schema.auth.ssoIdentities.directoryPasswordHash,
    })
    .from(schema.auth.ssoIdentities)
    .innerJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
    .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
    .where(
      and(
        eq(schema.auth.ssoIdentities.providerId, previewProvider.id),
        inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify', 'relink']),
        isNull(schema.auth.users.deletedAt),
      ),
    );

  const precomputedPasswords = new Map<string, { readonly plain: string; readonly hash: string }>();

  await candidateRows.reduce<Promise<void>>(async (chain, row) => {
    await chain;

    if (row.roleKey === 'owner' || !keepSet.has(row.userId)) {
      return;
    }

    const hasDirHash =
      previewProvider.kind === 'ldap' &&
      row.directoryPasswordHash !== null &&
      row.directoryPasswordHash.length > 0;
    const hasHybrid = row.passwordHash.length > 0;

    if (!hasDirHash && !hasHybrid) {
      const plain = generateOneTimePassword(SSO_CONVERSION_PASSWORD_LENGTH);
      const hash = await hashPassword(plain);
      precomputedPasswords.set(row.userId, { plain, hash });
    }
  }, Promise.resolve());

  const txOutcome = await context.db.transaction(async (tx) => {
    const provider = await requireSsoProvider(tx);
    const linkedRows = await tx
      .select({
        identityId: schema.auth.ssoIdentities.id,
        userId: schema.auth.users.id,
        username: schema.auth.users.username,
        roleKey: schema.auth.roles.key,
        isActive: schema.auth.users.isActive,
        passwordHash: schema.auth.users.passwordHash,
        directoryPasswordHash: schema.auth.ssoIdentities.directoryPasswordHash,
      })
      .from(schema.auth.ssoIdentities)
      .innerJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, provider.id),
          inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify', 'relink']),
          isNull(schema.auth.users.deletedAt),
        ),
      );

    const oneTimePasswords: SsoOneTimePasswordEntry[] = [];
    const deactivations: DeactivationResult[] = [];
    const revokedSsoSessionIds: string[] = [];
    const ssoSessionUserIds: string[] = [];
    const passwordUpdates: {
      readonly userId: string;
      readonly passwordHash: string;
      readonly mustChangePassword: boolean;
    }[] = [];
    const deactivateTargets: string[] = [];
    let keptUserCount = 0;

    for (const row of linkedRows) {
      if (row.roleKey === 'owner') {
        ssoSessionUserIds.push(row.userId);
        continue;
      }

      if (keepSet.has(row.userId)) {
        const hasDirHash =
          provider.kind === 'ldap' &&
          row.directoryPasswordHash !== null &&
          row.directoryPasswordHash.length > 0;
        const hasHybrid = row.passwordHash.length > 0;

        if (hasDirHash && row.directoryPasswordHash !== null) {
          passwordUpdates.push({
            userId: row.userId,
            passwordHash: row.directoryPasswordHash,
            mustChangePassword: false,
          });
        } else if (!hasHybrid) {
          const generated = precomputedPasswords.get(row.userId);

          if (generated !== undefined) {
            passwordUpdates.push({
              userId: row.userId,
              passwordHash: generated.hash,
              mustChangePassword: true,
            });
            oneTimePasswords.push({
              userId: row.userId,
              username: row.username,
              password: generated.plain,
            });
          }
        }

        ssoSessionUserIds.push(row.userId);
        keptUserCount += 1;
      } else if (row.isActive) {
        deactivateTargets.push(row.userId);
      }
    }

    await Promise.all(
      passwordUpdates.map((item) =>
        tx
          .update(schema.auth.users)
          .set({
            passwordHash: item.passwordHash,
            mustChangePassword: item.mustChangePassword,
            updatedAt: now,
          })
          .where(eq(schema.auth.users.id, item.userId)),
      ),
    );

    if (ssoSessionUserIds.length > 0) {
      const revoked = await tx
        .update(schema.auth.sessions)
        .set({ revokedAt: now, revokedReason: 'sso_off' })
        .where(
          and(
            inArray(schema.auth.sessions.userId, ssoSessionUserIds),
            inArray(schema.auth.sessions.authMethod, ['oidc', 'ldap']),
            isNull(schema.auth.sessions.revokedAt),
          ),
        )
        .returning({ id: schema.auth.sessions.id });
      revokedSsoSessionIds.push(...revoked.map((item) => item.id));
    }

    const completedDeactivations = await deactivateTargets.reduce<Promise<DeactivationResult[]>>(
      async (chain, targetUserId) => {
        const acc = await chain;
        acc.push(await deactivateUserInTx(tx, targetUserId, 'sso_off', 'sso_off', now));

        return acc;
      },
      Promise.resolve([]),
    );
    deactivations.push(...completedDeactivations);

    if (revokedSsoSessionIds.length > 0) {
      await tx
        .update(schema.auth.refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            inArray(schema.auth.refreshTokens.sessionId, revokedSsoSessionIds),
            isNull(schema.auth.refreshTokens.revokedAt),
          ),
        );
    }

    await tx
      .update(schema.auth.ssoIdentities)
      .set({
        providerRefreshToken: null,
        directoryPasswordHash: null,
        updatedAt: now,
      })
      .where(eq(schema.auth.ssoIdentities.providerId, provider.id));

    await tx
      .update(schema.auth.ssoProviders)
      .set({
        isEnabled: false,
        unreachableSince: null,
        updatedAt: now,
      })
      .where(eq(schema.auth.ssoProviders.id, provider.id));

    return {
      providerId: provider.id,
      kind: provider.kind,
      keptUserCount,
      deactivations,
      revokedSsoSessionIds,
      oneTimePasswords,
    };
  });

  context.reauth.clearMany(txOutcome.revokedSsoSessionIds);

  for (const sessionId of txOutcome.revokedSsoSessionIds) {
    context.authenticator.rejectSession(sessionId, now);
    context.wsRegistry.closeSession(sessionId);
  }

  await Promise.all(
    txOutcome.deactivations.map((deactivation) =>
      finalizeDeactivation(context, deactivation, {
        by: 'sso_off',
        actor: { identity: actor.identity },
        revokedReason: 'sso_off',
        ipAddress: actor.ipAddress ?? null,
        traceId,
      }),
    ),
  );

  await context.audit.record({
    action: 'sso.disable',
    resourceType: 'sso_provider',
    resourceId: txOutcome.providerId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId,
    details: {
      kind: txOutcome.kind,
      keptUserCount: txOutcome.keptUserCount,
      deactivatedUserCount: txOutcome.deactivations.length,
      oneTimePasswordCount: txOutcome.oneTimePasswords.length,
    },
  });

  return {
    keptUserCount: txOutcome.keptUserCount,
    deactivatedUserCount: txOutcome.deactivations.length,
    oneTimePasswords: txOutcome.oneTimePasswords,
  };
}

/**
 * Unlinks a single user from SSO while keeping their account active as a local user (D4).
 *
 * Deletes the `auth.sso_identities` row (never adds to Declined). Preserves an existing local
 * password hash; otherwise generates a CSPRNG 24-character one-time password and sets
 * `must_change_password = true`.
 *
 * @param context - SSO service collaborators.
 * @param userId - User to unlink from SSO.
 * @param actor - Owner attribution for auditing.
 * @returns Conversion mode and optional one-time password (returned once, never logged).
 * @throws {NotFoundError} When the user or their linked SSO identity does not exist.
 */
export async function unlinkSsoUser(
  context: SsoServiceContext,
  userId: string,
  actor: SsoServiceActor = {},
): Promise<SsoUnlinkUserResponse> {
  const now = context.now();
  const userCheck = await context.db
    .select({
      id: schema.auth.users.id,
      username: schema.auth.users.username,
      passwordHash: schema.auth.users.passwordHash,
    })
    .from(schema.auth.users)
    .where(and(eq(schema.auth.users.id, userId), isNull(schema.auth.users.deletedAt)))
    .limit(1);
  const existingUser = userCheck[0];

  if (existingUser === undefined) {
    throw new NotFoundError('No such user', { details: { userId } });
  }

  let precomputedOtp: { readonly plain: string; readonly hash: string } | undefined;

  if (existingUser.passwordHash.length === 0) {
    const plain = generateOneTimePassword(SSO_CONVERSION_PASSWORD_LENGTH);
    precomputedOtp = { plain, hash: await hashPassword(plain) };
  }

  const txOutcome = await context.db.transaction(async (tx) => {
    const userRows = await tx
      .select({
        id: schema.auth.users.id,
        username: schema.auth.users.username,
        passwordHash: schema.auth.users.passwordHash,
      })
      .from(schema.auth.users)
      .where(and(eq(schema.auth.users.id, userId), isNull(schema.auth.users.deletedAt)))
      .limit(1);
    const user = userRows[0];

    if (user === undefined) {
      throw new NotFoundError('No such user', { details: { userId } });
    }

    const deletedIdentities = await tx
      .delete(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.userId, user.id))
      .returning({
        id: schema.auth.ssoIdentities.id,
        providerId: schema.auth.ssoIdentities.providerId,
      });

    if (deletedIdentities.length === 0) {
      throw new NotFoundError('User is not linked to an SSO identity', {
        details: { reason: 'not_sso_linked', userId: user.id },
      });
    }

    const revoked = await tx
      .update(schema.auth.sessions)
      .set({ revokedAt: now, revokedReason: 'sso_off' })
      .where(
        and(
          eq(schema.auth.sessions.userId, user.id),
          inArray(schema.auth.sessions.authMethod, ['oidc', 'ldap']),
          isNull(schema.auth.sessions.revokedAt),
        ),
      )
      .returning({ id: schema.auth.sessions.id });
    const revokedSessionIds = revoked.map((row) => row.id);

    if (revokedSessionIds.length > 0) {
      await tx
        .update(schema.auth.refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            inArray(schema.auth.refreshTokens.sessionId, revokedSessionIds),
            isNull(schema.auth.refreshTokens.revokedAt),
          ),
        );
    }

    let convertedWith: SsoUnlinkUserResponse['convertedWith'] = 'existing_hybrid_password';
    let oneTimePassword: string | undefined;

    if (user.passwordHash.length === 0) {
      const otp = precomputedOtp ?? {
        plain: generateOneTimePassword(SSO_CONVERSION_PASSWORD_LENGTH),
        hash: '',
      };

      if (otp.hash.length === 0) {
        throw new ConflictError('One-time password could not be prepared; retry unlink');
      }

      await tx
        .update(schema.auth.users)
        .set({ passwordHash: otp.hash, mustChangePassword: true, updatedAt: now })
        .where(eq(schema.auth.users.id, user.id));
      convertedWith = 'one_time_password';
      oneTimePassword = otp.plain;
    }

    return {
      userId: user.id,
      username: user.username,
      convertedWith,
      oneTimePassword,
      revokedSessionIds,
    };
  });

  context.reauth.clearMany(txOutcome.revokedSessionIds);

  for (const sessionId of txOutcome.revokedSessionIds) {
    context.authenticator.rejectSession(sessionId, now);
    context.wsRegistry.closeSession(sessionId);
  }

  await context.audit.record({
    action: 'user.unlink',
    resourceType: 'user',
    resourceId: txOutcome.userId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      username: txOutcome.username,
      convertedWith: txOutcome.convertedWith,
      revokedSessions: txOutcome.revokedSessionIds.length,
    },
  });

  return {
    userId: txOutcome.userId,
    username: txOutcome.username,
    convertedWith: txOutcome.convertedWith,
    ...(txOutcome.oneTimePassword === undefined
      ? {}
      : { oneTimePassword: txOutcome.oneTimePassword }),
  };
}

/**
 * Manually links a living non-service local user to an unlinked SSO identity.
 *
 * @param context - SSO service collaborators.
 * @param input - Target user id, external identity id, and `profileFromDirectory` choice.
 * @param actor - Owner attribution for auditing.
 * @returns Linked user id and identity id.
 * @throws {NotFoundError} When the user or identity is missing.
 * @throws {ConflictError} When the identity cannot be linked or the user is `service` / already linked.
 */
export async function linkExistingUserToSso(
  context: SsoServiceContext,
  input: LinkExistingUserInput,
  actor: SsoServiceActor = {},
): Promise<{ readonly userId: string; readonly identityId: string }> {
  const now = context.now();
  const txOutcome = await context.db.transaction(async (tx) => {
    const provider = await requireSsoProvider(tx);

    const userRows = await tx
      .select({
        id: schema.auth.users.id,
        username: schema.auth.users.username,
        roleKey: schema.auth.roles.key,
      })
      .from(schema.auth.users)
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(and(eq(schema.auth.users.id, input.userId), isNull(schema.auth.users.deletedAt)))
      .limit(1);
    const user = userRows[0];

    if (user === undefined) {
      throw new NotFoundError('No such user', { details: { userId: input.userId } });
    }

    if (user.roleKey === 'service') {
      throw new ConflictError('Service accounts cannot be linked to SSO', {
        details: { reason: 'cannot_link_service' },
      });
    }

    const identityRows = await tx
      .select({
        id: schema.auth.ssoIdentities.id,
        providerId: schema.auth.ssoIdentities.providerId,
        status: schema.auth.ssoIdentities.status,
      })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.id, input.identityId))
      .limit(1);
    const identity = identityRows[0];

    if (identity?.providerId !== provider.id) {
      throw new NotFoundError('SSO identity not found', {
        details: { identityId: input.identityId },
      });
    }

    if (
      identity.status !== 'pending' &&
      identity.status !== 'conflict' &&
      identity.status !== 'relink'
    ) {
      throw new ConflictError('This SSO identity cannot be linked in its current state', {
        details: { reason: 'invalid_identity_status', status: identity.status },
      });
    }

    const existingLink = await tx
      .select({ id: schema.auth.ssoIdentities.id })
      .from(schema.auth.ssoIdentities)
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, provider.id),
          eq(schema.auth.ssoIdentities.userId, user.id),
          ne(schema.auth.ssoIdentities.id, identity.id),
          inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify']),
        ),
      )
      .limit(1);

    if (existingLink.length > 0) {
      throw new ConflictError('That local user is already linked to another SSO identity', {
        details: { reason: 'already_linked', userId: user.id },
      });
    }

    // Clear any stale relink hint holding user.id so the partial unique index stays satisfied.
    await tx
      .update(schema.auth.ssoIdentities)
      .set({ userId: null, updatedAt: now })
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, provider.id),
          eq(schema.auth.ssoIdentities.userId, user.id),
          eq(schema.auth.ssoIdentities.status, 'relink'),
          ne(schema.auth.ssoIdentities.id, identity.id),
        ),
      );

    await tx
      .update(schema.auth.ssoIdentities)
      .set({
        userId: user.id,
        status: 'linked',
        conflictUserId: null,
        profileFromDirectory: input.profileFromDirectory,
        lastVerifiedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.auth.ssoIdentities.id, identity.id));

    return {
      providerId: provider.id,
      userId: user.id,
      username: user.username,
      identityId: identity.id,
    };
  });

  await context.audit.record({
    action: 'sso.identity_link',
    resourceType: 'sso_identity',
    resourceId: txOutcome.identityId,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      providerId: txOutcome.providerId,
      userId: txOutcome.userId,
      username: txOutcome.username,
      profileFromDirectory: input.profileFromDirectory,
    },
  });

  return { userId: txOutcome.userId, identityId: txOutcome.identityId };
}

/**
 * Scrubs any potentially sensitive keys from an audit details object before serving it to clients.
 *
 * @param raw - Raw `system.audit_log.details` value.
 * @returns Shallow sanitized record safe for API output.
 */
function sanitizeAuditDetails(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }

  const output: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (SENSITIVE_DETAIL_KEYS.has(key.toLowerCase())) {
      continue;
    }

    output[key] = value;
  }

  return output;
}

/**
 * Classifies an audit row into UI category, severity, and readable summary.
 *
 * @param action - Audit action string.
 * @param result - Audit result (`success`, `failure`, `denied`).
 * @param details - Sanitized detail payload.
 * @returns Category, severity, and summary.
 */
function classifyActivityRow(
  action: string,
  result: string,
  details: Readonly<Record<string, unknown>>,
): {
  readonly category: SsoActivityCategory;
  readonly severity: SsoActivitySeverity;
  readonly summary: string;
} {
  const isProblem = result !== 'success' || PROBLEM_ACTIVITY_ACTIONS.has(action);
  const category: SsoActivityCategory = isProblem
    ? 'problems'
    : ACCOUNT_ACTIVITY_ACTIONS.has(action)
      ? 'accounts'
      : 'system';
  const severity: SsoActivitySeverity =
    result === 'failure'
      ? 'error'
      : result === 'denied' || PROBLEM_ACTIVITY_ACTIONS.has(action)
        ? 'warning'
        : 'info';

  const username = typeof details['username'] === 'string' ? details['username'] : null;
  const suffix = username !== null ? ` (${username})` : '';
  const summary = `${action}${suffix}`;

  return { category, severity, summary };
}

/**
 * Reads the day, `YYYY-MM-DD`, a moment falls on in a time zone.
 *
 * @param moment - The moment.
 * @param zone - An IANA time zone.
 * @returns The calendar day there.
 */
function dayIn(moment: Date, zone: string): string {
  // en-CA writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(moment);
}

/**
 * Counts the sign-ins through the provider on each of the last {@link SSO_SIGN_IN_DAYS} days of
 * the house's calendar, days without any included. People asking to come in are not failures.
 *
 * @param db - Database handle.
 * @param now - The current moment.
 * @returns The days, oldest first.
 */
async function readSignInDays(db: Pick<Database, 'select'>, now: Date): Promise<SsoSignInDay[]> {
  const [zoneRow] = await db
    .select({ value: schema.system.settings.value })
    .from(schema.system.settings)
    .where(eq(schema.system.settings.key, 'house.timezone'))
    .limit(1);
  let zone = typeof zoneRow?.value === 'string' ? zoneRow.value : 'UTC';

  try {
    dayIn(now, zone);
  } catch {
    zone = 'UTC';
  }

  const today = dayIn(now, zone);
  const todayUtc = Date.parse(`${today}T00:00:00Z`);
  const days = [...Array.from({ length: SSO_SIGN_IN_DAYS }).keys()].map((index) =>
    new Date(todayUtc - (SSO_SIGN_IN_DAYS - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );
  // A day more than the window, so the first day is whole in any zone.
  const since = new Date(now.getTime() - (SSO_SIGN_IN_DAYS + 1) * 86_400_000);
  const day = sql<string>`to_char(${schema.system.auditLog.time} AT TIME ZONE ${zone}, 'YYYY-MM-DD')`;
  const rows = await db
    .select({
      day,
      succeeded: sql<number>`(count(*) FILTER (WHERE ${schema.system.auditLog.action} = 'sso.login' AND ${schema.system.auditLog.result} = 'success'))::int`,
      failed: sql<number>`(count(*) FILTER (WHERE ${schema.system.auditLog.action} = 'sso.login_failure' AND coalesce(${schema.system.auditLog.details}->>'reason', '') <> 'pending_approval'))::int`,
    })
    .from(schema.system.auditLog)
    .where(
      and(
        inArray(schema.system.auditLog.action, ['sso.login', 'sso.login_failure']),
        gte(schema.system.auditLog.time, since),
      ),
    )
    // By position: the day's expression carries the zone as a parameter, which Postgres would not
    // match against a second copy of it.
    .groupBy(sql`1`);
  const byDay = new Map(rows.map((row) => [row.day, row]));

  return days.map((key) => ({
    day: key,
    succeeded: byDay.get(key)?.succeeded ?? 0,
    failed: byDay.get(key)?.failed ?? 0,
  }));
}

/**
 * Reads the 72-bucket 24-hour health strip and cursor-paginated SSO/lifecycle audit activity feed.
 *
 * @param db - Database handle.
 * @param query - Pagination and category filter (`all`, `problems`, `accounts`).
 * @param now - Optional reference timestamp.
 * @returns Activity response payload.
 */
export async function getSsoActivity(
  db: Pick<Database, 'select'>,
  query: SsoActivityQuery,
  now: Date = new Date(),
): Promise<SsoActivityResponse> {
  const provider = await loadSsoProvider(db);
  const health =
    provider !== null
      ? await readHealthBuckets24h(db, provider.id, now)
      : { buckets: [] as SsoHealthSample[], uptimePercent24h: null };
  const signIns = await readSignInDays(db, now);

  const baseActionFilter = or(
    sql`${schema.system.auditLog.action} LIKE 'sso.%'`,
    inArray(schema.system.auditLog.action, [...EXTRA_ACTIVITY_ACTIONS]),
  );

  const conditions = [
    baseActionFilter,
    // Someone waiting who tries again is not news: sso.identity_queue said it once.
    sql`NOT (${schema.system.auditLog.action} = 'sso.login_failure' AND coalesce(${schema.system.auditLog.details}->>'reason', '') = 'pending_approval')`,
  ];

  if (query.filter === 'problems') {
    conditions.push(
      or(
        ne(schema.system.auditLog.result, 'success'),
        inArray(schema.system.auditLog.action, [...PROBLEM_ACTIVITY_ACTIONS]),
      ),
    );
  } else if (query.filter === 'accounts') {
    conditions.push(inArray(schema.system.auditLog.action, [...ACCOUNT_ACTIVITY_ACTIONS]));
  }

  if (query.cursor !== undefined) {
    const cursor = decodeCursor(query.cursor);
    const parsedTime = Date.parse(cursor.key);

    if (Number.isNaN(parsedTime) || cursor.id === undefined) {
      throw new ValidationError('Cursor is not readable', { details: { cursor: query.cursor } });
    }

    const cursorIso = new Date(parsedTime).toISOString();
    conditions.push(
      sql`(
        ${schema.system.auditLog.time} < ${cursorIso}::timestamptz
        OR (${schema.system.auditLog.time} = ${cursorIso}::timestamptz AND ${schema.system.auditLog.id} < ${cursor.id}::uuid)
      )`,
    );
  }

  const rows = await db
    .select({
      id: schema.system.auditLog.id,
      time: schema.system.auditLog.time,
      actorLabel: schema.system.auditLog.actorLabel,
      action: schema.system.auditLog.action,
      result: schema.system.auditLog.result,
      details: schema.system.auditLog.details,
    })
    .from(schema.system.auditLog)
    .where(and(...conditions))
    .orderBy(desc(schema.system.auditLog.time), desc(schema.system.auditLog.id))
    .limit(query.limit + 1);

  const sliced = rows.slice(0, query.limit);
  const items: SsoActivityEntry[] = sliced.map((row) => {
    const details = sanitizeAuditDetails(row.details);
    const classified = classifyActivityRow(row.action, row.result, details);
    const targetUsername =
      typeof details['username'] === 'string'
        ? details['username']
        : typeof details['targetUsername'] === 'string'
          ? details['targetUsername']
          : null;

    return {
      id: row.id,
      occurredAt: row.time,
      action: row.action,
      category: classified.category,
      severity: classified.severity,
      summary: classified.summary,
      actorUsername: row.actorLabel,
      targetUsername,
      details,
    };
  });

  const hasMore = rows.length > query.limit && sliced.length > 0;
  const lastRow = hasMore ? sliced[sliced.length - 1] : undefined;
  const nextCursor =
    lastRow === undefined
      ? undefined
      : encodeCursor({ key: lastRow.time.toISOString(), id: lastRow.id });

  return {
    buckets: health.buckets,
    signIns,
    uptimePercent24h: health.uptimePercent24h,
    unreachableSince: provider?.unreachableSince ?? null,
    items,
    ...(nextCursor === undefined ? {} : { nextCursor }),
  };
}
