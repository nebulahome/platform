/**
 * Preview and transactional execution for merging two user accounts (D12).
 *
 * The surviving account keeps all single-value profile fields and `auth.user_permissions`.
 * Every additive foreign-key reference to `auth.users(id)` across `auth`, `registry`, and
 * `system` (including `system.firewall_rules.created_by`) is reassigned inside a single
 * serializable transaction, colliding token and calendar names receive `" (2)"` suffixes,
 * `system.audit_log` is never rewritten, and the losing account is soft-deleted with
 * `merged_into = winnerUserId` and all credentials/sessions revoked.
 */
import { and, count, eq, isNull, ne, or } from 'drizzle-orm';

import { newTraceId } from '@nebulahome/bus';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  type Identity,
  type SsoMergeResourceCounts,
  type SsoMergeUserSummary,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import { revokeAllSessionsInTx } from '../../auth/repository.js';
/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import type { ApiContext } from '../../context.js';

/** Maximum character length enforced by `calendars_name_not_blank` in PostgreSQL. */
const MAX_CALENDAR_NAME_LENGTH = 40;

/** Database transaction handle produced by `Database.transaction`. */
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Query handle shared by preview and transactional merge helpers. */
type Reader = Pick<Database, 'select'>;

/** Collaborators required by {@link executeUserMerge}. */
export type MergeContext = Pick<
  ApiContext,
  'db' | 'authenticator' | 'reauth' | 'wsRegistry' | 'audit' | 'now'
>;

/** Actor attribution recorded on `user.merge` audit entries. */
export type MergeActor = {
  /** Authenticated owner identity initiating the merge. */
  readonly identity?: Identity | undefined;

  /** Request source IP address. */
  readonly ipAddress?: string | null;

  /** Request trace id. */
  readonly traceId?: string;
};

/** Pair of accounts passed to {@link previewUserMerge} and {@link executeUserMerge}. */
export type MergePairInput = {
  /** Account that survives and receives all additive resources. */
  readonly winnerUserId: string;

  /** Account that is soft-deleted and merged into the winner. */
  readonly loserUserId: string;
};

/** Resource counts moved from the losing account, including calendar events. */
export type MergeResourceCounts = SsoMergeResourceCounts & {
  /** Number of `registry.calendar_events` rows created by the losing account. */
  readonly calendarEvents: number;
};

/** Detailed preview returned by {@link previewUserMerge}. */
export type UserMergePreview = {
  /** Summary of the surviving account. */
  readonly winnerUser: SsoMergeUserSummary;

  /** Summary of the account to be soft-deleted. */
  readonly loserUser: SsoMergeUserSummary;

  /** Counts of transferable resources owned by the losing account. */
  readonly loserResources: MergeResourceCounts;

  /** True when both accounts own personal calendars so the loser's becomes a custom calendar. */
  readonly deduplicatesPersonalCalendar: boolean;
};

/** Outcome returned by {@link executeUserMerge}. */
export type UserMergeResult = {
  /** Surviving account id. */
  readonly winnerUserId: string;

  /** Soft-deleted account id. */
  readonly loserUserId: string;

  /** Counts and renamed items reassigned during the transaction. */
  readonly movedResources: MergeResourceCounts;
};

/** Internal user row loaded for merge validation. */
type MergeUserRow = {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly roleKey: string;
  readonly isActive: boolean;
  readonly passwordHash: string;
};

/**
 * Generates a unique display name by appending `" (2)"`, `" (3)"`, etc. when `base` is taken.
 *
 * @param base - Original name to preserve if available.
 * @param taken - Set of already-used names (mutated with the returned name).
 * @param maxLength - Optional database length limit (base is trimmed to leave room for the suffix).
 * @returns The resulting unique name.
 * @throws {ConflictError} When no unique suffix can be allocated within bounds.
 */
export function allocateMergedName(base: string, taken: Set<string>, maxLength?: number): string {
  const normalizedBase =
    maxLength !== undefined && base.length > maxLength ? base.slice(0, maxLength).trimEnd() : base;

  if (!taken.has(normalizedBase)) {
    taken.add(normalizedBase);

    return normalizedBase;
  }

  let index = 2;

  while (index < 10_000) {
    const suffix = ` (${String(index)})`;
    const head =
      maxLength !== undefined && normalizedBase.length + suffix.length > maxLength
        ? normalizedBase.slice(0, Math.max(1, maxLength - suffix.length)).trimEnd()
        : normalizedBase;
    const candidate = `${head}${suffix}`;

    if (!taken.has(candidate)) {
      taken.add(candidate);

      return candidate;
    }

    index += 1;
  }

  throw new ConflictError('Could not generate a unique name while merging resources');
}

/**
 * Loads one living user joined with their role key.
 *
 * @param reader - Database handle or transaction.
 * @param userId - User identifier to load.
 * @returns User row, or `undefined` when missing or soft-deleted.
 */
async function loadLivingUser(reader: Reader, userId: string): Promise<MergeUserRow | undefined> {
  const rows = await reader
    .select({
      id: schema.auth.users.id,
      username: schema.auth.users.username,
      displayName: schema.auth.users.displayName,
      email: schema.auth.users.email,
      roleKey: schema.auth.roles.key,
      isActive: schema.auth.users.isActive,
      passwordHash: schema.auth.users.passwordHash,
    })
    .from(schema.auth.users)
    .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
    .where(and(eq(schema.auth.users.id, userId), isNull(schema.auth.users.deletedAt)))
    .limit(1);

  return rows[0];
}

/**
 * Validates that both merge accounts exist, are distinct, are non-service, and never remove an owner.
 *
 * @param reader - Database handle or transaction.
 * @param input - Winner and loser user ids.
 * @returns Validated winner and loser user rows.
 * @throws {ValidationError} When `winnerUserId === loserUserId`.
 * @throws {NotFoundError} When either user is missing or soft-deleted.
 * @throws {ConflictError} When either user is a `service` account or the loser is an `owner`.
 */
async function validateMergePair(
  reader: Reader,
  input: MergePairInput,
): Promise<{ readonly winner: MergeUserRow; readonly loser: MergeUserRow }> {
  if (input.winnerUserId === input.loserUserId) {
    throw new ValidationError('Cannot merge an account with itself', {
      details: { reason: 'same_user', userId: input.winnerUserId },
    });
  }

  const [winner, loser] = await Promise.all([
    loadLivingUser(reader, input.winnerUserId),
    loadLivingUser(reader, input.loserUserId),
  ]);

  if (winner === undefined) {
    throw new NotFoundError('Winning user does not exist', {
      details: { userId: input.winnerUserId },
    });
  }

  if (loser === undefined) {
    throw new NotFoundError('Losing user does not exist', {
      details: { userId: input.loserUserId },
    });
  }

  if (winner.roleKey === 'service' || loser.roleKey === 'service') {
    throw new ConflictError('Service accounts cannot be merged', {
      details: { reason: 'cannot_merge_service' },
    });
  }

  if (loser.roleKey === 'owner') {
    throw new ConflictError('An owner account cannot be merged away', {
      details: { reason: 'cannot_merge_owner', userId: loser.id },
    });
  }

  return { winner, loser };
}

/**
 * Checks whether a user currently holds at least one linked or reverify SSO identity.
 *
 * @param reader - Database handle or transaction.
 * @param userId - User id to inspect.
 * @returns True when an active SSO identity references `userId`.
 */
async function hasSsoIdentity(reader: Reader, userId: string): Promise<boolean> {
  const rows = await reader
    .select({ id: schema.auth.ssoIdentities.id })
    .from(schema.auth.ssoIdentities)
    .where(eq(schema.auth.ssoIdentities.userId, userId))
    .limit(1);

  return rows.length > 0;
}

/**
 * Converts a database row into the public {@link SsoMergeUserSummary} shape.
 *
 * @param user - Loaded user row.
 * @param linkedSso - True when the user holds an SSO identity link.
 * @returns Summary safe for UI preview responses.
 */
function toMergeSummary(user: MergeUserRow, linkedSso: boolean): SsoMergeUserSummary {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    role: user.roleKey,
    isActive: user.isActive,
    hasLocalPassword: user.passwordHash.length > 0,
    hasSsoIdentity: linkedSso,
  };
}

/**
 * Extracts a scalar count from a Drizzle `count()` projection.
 *
 * @param rows - Query result array.
 * @returns Numeric count (defaults to 0 when empty).
 */
function readCount(rows: readonly { readonly total: number }[]): number {
  return rows[0]?.total ?? 0;
}

/**
 * Counts every transferable resource owned by the losing account and computes planned renames.
 *
 * @param reader - Database handle or transaction.
 * @param winnerUserId - Surviving account id.
 * @param loserUserId - Account being merged away.
 * @returns Resource counts, rename previews, and personal calendar deduplication flag.
 */
async function inspectLoserResources(
  reader: Reader,
  winnerUserId: string,
  loserUserId: string,
): Promise<{
  readonly counts: MergeResourceCounts;
  readonly deduplicatesPersonalCalendar: boolean;
}> {
  const [
    automationsRows,
    scenesRows,
    aliasesRows,
    dashboardsRows,
    dashboardSharesRows,
    calendarsRows,
    calendarEventsRows,
    accessTokensRows,
    firewallRulesRows,
    packagesRows,
    backupLocationsRows,
    backupRunsRows,
    winnerTokens,
    loserTokens,
    winnerPersonal,
    loserPersonal,
    winnerCalendars,
  ] = await Promise.all([
    reader
      .select({ total: count() })
      .from(schema.registry.automations)
      .where(eq(schema.registry.automations.createdBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.registry.scenes)
      .where(eq(schema.registry.scenes.createdBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.registry.aliases)
      .where(eq(schema.registry.aliases.createdBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.registry.dashboards)
      .where(eq(schema.registry.dashboards.createdBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.registry.dashboardUsers)
      .where(eq(schema.registry.dashboardUsers.userId, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.createdBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.registry.calendarEvents)
      .where(eq(schema.registry.calendarEvents.createdBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.auth.accessTokens)
      .where(eq(schema.auth.accessTokens.userId, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.system.firewallRules)
      .where(eq(schema.system.firewallRules.createdBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.system.packages)
      .where(eq(schema.system.packages.installedBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.system.backupLocations)
      .where(eq(schema.system.backupLocations.createdBy, loserUserId)),
    reader
      .select({ total: count() })
      .from(schema.system.backupRuns)
      .where(eq(schema.system.backupRuns.requestedBy, loserUserId)),
    reader
      .select({ name: schema.auth.accessTokens.name })
      .from(schema.auth.accessTokens)
      .where(eq(schema.auth.accessTokens.userId, winnerUserId)),
    reader
      .select({ name: schema.auth.accessTokens.name })
      .from(schema.auth.accessTokens)
      .where(eq(schema.auth.accessTokens.userId, loserUserId)),
    reader
      .select({ id: schema.registry.calendars.id, name: schema.registry.calendars.name })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.ownerUserId, winnerUserId))
      .limit(1),
    reader
      .select({ id: schema.registry.calendars.id, name: schema.registry.calendars.name })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.ownerUserId, loserUserId))
      .limit(1),
    reader.select({ name: schema.registry.calendars.name }).from(schema.registry.calendars),
  ]);

  const takenTokenNames = new Set(winnerTokens.map((row) => row.name));
  const renamedAccessTokens: string[] = [];

  for (const token of loserTokens) {
    const nextName = allocateMergedName(token.name, takenTokenNames);

    if (nextName !== token.name) {
      renamedAccessTokens.push(nextName);
    }
  }

  const deduplicatesPersonalCalendar = winnerPersonal.length > 0 && loserPersonal.length > 0;
  const renamedCalendars: string[] = [];
  const loserCalendar = loserPersonal[0];

  if (deduplicatesPersonalCalendar && loserCalendar !== undefined) {
    const takenCalendarNames = new Set(winnerCalendars.map((row) => row.name));
    const candidate = allocateMergedName(
      loserCalendar.name,
      takenCalendarNames,
      MAX_CALENDAR_NAME_LENGTH,
    );
    renamedCalendars.push(candidate);
  }

  return {
    counts: {
      automations: readCount(automationsRows),
      scenes: readCount(scenesRows),
      aliases: readCount(aliasesRows),
      dashboards: readCount(dashboardsRows),
      dashboardShares: readCount(dashboardSharesRows),
      calendars: readCount(calendarsRows),
      calendarEvents: readCount(calendarEventsRows),
      accessTokens: readCount(accessTokensRows),
      firewallRules: readCount(firewallRulesRows),
      packages: readCount(packagesRows),
      backups: readCount(backupLocationsRows) + readCount(backupRunsRows),
      renamedCalendars,
      renamedAccessTokens,
    },
    deduplicatesPersonalCalendar,
  };
}

/**
 * Validates a proposed merge and previews every transferable resource without mutating state.
 *
 * @param db - Database handle or transaction.
 * @param input - Winning and losing user identifiers.
 * @returns User summaries, resource counts, rename previews, and calendar deduplication flag.
 * @throws {ValidationError} When winner and loser are identical.
 * @throws {NotFoundError} When either user is missing or deleted.
 * @throws {ConflictError} When either user is `service` or the loser is `owner`.
 */
export async function previewUserMerge(
  db: Reader,
  input: MergePairInput,
): Promise<UserMergePreview> {
  const { winner, loser } = await validateMergePair(db, input);
  const [winnerHasSso, loserHasSso, inspection] = await Promise.all([
    hasSsoIdentity(db, winner.id),
    hasSsoIdentity(db, loser.id),
    inspectLoserResources(db, winner.id, loser.id),
  ]);

  return {
    winnerUser: toMergeSummary(winner, winnerHasSso),
    loserUser: toMergeSummary(loser, loserHasSso),
    loserResources: inspection.counts,
    deduplicatesPersonalCalendar: inspection.deduplicatesPersonalCalendar,
  };
}

/**
 * Reassigns personal access tokens from the loser to the winner, renaming collisions with `" (2)"`.
 *
 * @param tx - Active serializable transaction.
 * @param winnerUserId - Surviving account id.
 * @param loserUserId - Losing account id.
 * @returns Renamed token names and total moved token count.
 */
async function mergeAccessTokens(
  tx: Transaction,
  winnerUserId: string,
  loserUserId: string,
): Promise<{ readonly moved: number; readonly renamed: string[] }> {
  const [winnerTokens, loserTokens] = await Promise.all([
    tx
      .select({ name: schema.auth.accessTokens.name })
      .from(schema.auth.accessTokens)
      .where(eq(schema.auth.accessTokens.userId, winnerUserId)),
    tx
      .select({ id: schema.auth.accessTokens.id, name: schema.auth.accessTokens.name })
      .from(schema.auth.accessTokens)
      .where(eq(schema.auth.accessTokens.userId, loserUserId)),
  ]);

  const takenNames = new Set(winnerTokens.map((row) => row.name));
  const renamed: string[] = [];
  const updates = loserTokens.map((token) => {
    const nextName = allocateMergedName(token.name, takenNames);

    if (nextName !== token.name) {
      renamed.push(nextName);
    }

    return { id: token.id, nextName };
  });

  await Promise.all(
    updates.map((row) =>
      tx
        .update(schema.auth.accessTokens)
        .set({ userId: winnerUserId, name: row.nextName })
        .where(eq(schema.auth.accessTokens.id, row.id)),
    ),
  );

  return { moved: loserTokens.length, renamed };
}

/**
 * Transfers the loser's personal calendar cleanly without breaking `owner_user_id` uniqueness
 * or the `calendars_owner` CHECK constraint.
 *
 * When both accounts own personal calendars, the loser's personal calendar becomes a `custom`
 * calendar owned by no single user (`ownerUserId = null`, `createdBy = winnerUserId`) with a
 * deduplicated `" (2)"` suffix capped at 40 characters so all events, models, and feeds stay intact.
 *
 * @param tx - Active serializable transaction.
 * @param winnerUserId - Surviving account id.
 * @param loserUserId - Losing account id.
 * @param now - Timestamp applied to updated rows.
 * @returns List of renamed calendars.
 */
async function mergePersonalCalendars(
  tx: Transaction,
  winnerUserId: string,
  loserUserId: string,
  now: Date,
): Promise<{ readonly movedPersonal: boolean; readonly renamed: string[] }> {
  const [winnerPersonal, loserPersonal] = await Promise.all([
    tx
      .select({ id: schema.registry.calendars.id })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.ownerUserId, winnerUserId))
      .limit(1),
    tx
      .select({ id: schema.registry.calendars.id, name: schema.registry.calendars.name })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.ownerUserId, loserUserId))
      .limit(1),
  ]);

  const loserCalendar = loserPersonal[0];

  if (loserCalendar === undefined) {
    return { movedPersonal: false, renamed: [] };
  }

  if (winnerPersonal.length === 0) {
    await tx
      .update(schema.registry.calendars)
      .set({ ownerUserId: winnerUserId, createdBy: winnerUserId, updatedAt: now })
      .where(eq(schema.registry.calendars.id, loserCalendar.id));

    return { movedPersonal: true, renamed: [] };
  }

  const allCalendars = await tx
    .select({ id: schema.registry.calendars.id, name: schema.registry.calendars.name })
    .from(schema.registry.calendars);
  const takenNames = new Set(allCalendars.map((row) => row.name));
  const nextName = allocateMergedName(loserCalendar.name, takenNames, MAX_CALENDAR_NAME_LENGTH);

  await tx
    .update(schema.registry.calendars)
    .set({
      kind: 'custom',
      ownerUserId: null,
      name: nextName,
      createdBy: winnerUserId,
      updatedAt: now,
    })
    .where(eq(schema.registry.calendars.id, loserCalendar.id));

  return { movedPersonal: true, renamed: [nextName] };
}

/**
 * Reassigns SSO identity rows referencing the losing account without violating partial uniqueness.
 *
 * When the loser holds a linked SSO identity and the winner has none for that provider, the link
 * moves to the winner with `profileFromDirectory = false` so the winner's profile remains authoritative.
 *
 * @param tx - Active serializable transaction.
 * @param winnerUserId - Surviving account id.
 * @param loserUserId - Losing account id.
 * @param now - Timestamp applied to updated rows.
 */
async function mergeSsoIdentities(
  tx: Transaction,
  winnerUserId: string,
  loserUserId: string,
  now: Date,
): Promise<void> {
  const [winnerIdentities, loserIdentities] = await Promise.all([
    tx
      .select({ providerId: schema.auth.ssoIdentities.providerId })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.userId, winnerUserId)),
    tx
      .select({
        id: schema.auth.ssoIdentities.id,
        providerId: schema.auth.ssoIdentities.providerId,
      })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.userId, loserUserId)),
  ]);

  const winnerProviderIds = new Set(winnerIdentities.map((row) => row.providerId));
  const toTransfer: string[] = [];
  const toExclude: string[] = [];

  for (const identity of loserIdentities) {
    if (!winnerProviderIds.has(identity.providerId)) {
      toTransfer.push(identity.id);
      winnerProviderIds.add(identity.providerId);
    } else {
      toExclude.push(identity.id);
    }
  }

  await Promise.all([
    ...toTransfer.map((identityId) =>
      tx
        .update(schema.auth.ssoIdentities)
        .set({ userId: winnerUserId, profileFromDirectory: false, updatedAt: now })
        .where(eq(schema.auth.ssoIdentities.id, identityId)),
    ),
    ...toExclude.map((identityId) =>
      tx
        .update(schema.auth.ssoIdentities)
        .set({
          userId: null,
          status: 'excluded',
          excludedReason: 'deleted',
          providerRefreshToken: null,
          directoryPasswordHash: null,
          updatedAt: now,
        })
        .where(eq(schema.auth.ssoIdentities.id, identityId)),
    ),
  ]);

  await tx
    .update(schema.auth.ssoIdentities)
    .set({ conflictUserId: winnerUserId, updatedAt: now })
    .where(
      and(
        eq(schema.auth.ssoIdentities.conflictUserId, loserUserId),
        or(
          isNull(schema.auth.ssoIdentities.userId),
          ne(schema.auth.ssoIdentities.userId, winnerUserId),
        ),
      ),
    );
  await tx
    .update(schema.auth.ssoIdentities)
    .set({ conflictUserId: null, updatedAt: now })
    .where(eq(schema.auth.ssoIdentities.conflictUserId, loserUserId));

  await tx
    .update(schema.auth.ssoIdentities)
    .set({ excludedBy: winnerUserId, updatedAt: now })
    .where(eq(schema.auth.ssoIdentities.excludedBy, loserUserId));
}

/**
 * Deduplicates and moves composite-key join rows (`dashboard_users` and `calendar_editors`).
 *
 * @param tx - Active serializable transaction.
 * @param winnerUserId - Surviving account id.
 * @param loserUserId - Losing account id.
 * @returns Count of dashboard share rows owned by the loser before merge.
 */
async function mergeMembershipRows(
  tx: Transaction,
  winnerUserId: string,
  loserUserId: string,
): Promise<number> {
  const [winnerDashboards, loserDashboards] = await Promise.all([
    tx
      .select({ dashboardId: schema.registry.dashboardUsers.dashboardId })
      .from(schema.registry.dashboardUsers)
      .where(eq(schema.registry.dashboardUsers.userId, winnerUserId)),
    tx
      .select({ dashboardId: schema.registry.dashboardUsers.dashboardId })
      .from(schema.registry.dashboardUsers)
      .where(eq(schema.registry.dashboardUsers.userId, loserUserId)),
  ]);
  const winnerDashboardSet = new Set(winnerDashboards.map((row) => row.dashboardId));

  await Promise.all(
    loserDashboards.map((row) =>
      winnerDashboardSet.has(row.dashboardId)
        ? tx
            .delete(schema.registry.dashboardUsers)
            .where(
              and(
                eq(schema.registry.dashboardUsers.dashboardId, row.dashboardId),
                eq(schema.registry.dashboardUsers.userId, loserUserId),
              ),
            )
        : tx
            .update(schema.registry.dashboardUsers)
            .set({ userId: winnerUserId })
            .where(
              and(
                eq(schema.registry.dashboardUsers.dashboardId, row.dashboardId),
                eq(schema.registry.dashboardUsers.userId, loserUserId),
              ),
            ),
    ),
  );

  const [winnerEditors, loserEditors] = await Promise.all([
    tx
      .select({ calendarId: schema.registry.calendarEditors.calendarId })
      .from(schema.registry.calendarEditors)
      .where(eq(schema.registry.calendarEditors.userId, winnerUserId)),
    tx
      .select({ calendarId: schema.registry.calendarEditors.calendarId })
      .from(schema.registry.calendarEditors)
      .where(eq(schema.registry.calendarEditors.userId, loserUserId)),
  ]);
  const winnerEditorSet = new Set(winnerEditors.map((row) => row.calendarId));

  await Promise.all(
    loserEditors.map((row) =>
      winnerEditorSet.has(row.calendarId)
        ? tx
            .delete(schema.registry.calendarEditors)
            .where(
              and(
                eq(schema.registry.calendarEditors.calendarId, row.calendarId),
                eq(schema.registry.calendarEditors.userId, loserUserId),
              ),
            )
        : tx
            .update(schema.registry.calendarEditors)
            .set({ userId: winnerUserId })
            .where(
              and(
                eq(schema.registry.calendarEditors.calendarId, row.calendarId),
                eq(schema.registry.calendarEditors.userId, loserUserId),
              ),
            ),
    ),
  );

  return loserDashboards.length;
}

/**
 * Merges the losing account into the winning account in one serializable transaction (D12).
 *
 * Winner retains single-value profile fields and `auth.user_permissions`. `system.audit_log` is
 * never rewritten. After commit, the loser's JWTs are cut off, reauth grace entries are cleared,
 * open WebSocket connections are closed, and `user.merge` is recorded.
 *
 * @param context - Database, authenticator, reauth store, WS registry, audit log, and clock.
 * @param input - Winner and loser user identifiers.
 * @param actor - Request attribution for auditing.
 * @returns Surviving/deleted ids and moved resource counts.
 * @throws {ValidationError} When winner and loser are identical.
 * @throws {NotFoundError} When either user is missing or deleted.
 * @throws {ConflictError} When either user is `service` or the loser is `owner`.
 */
export async function executeUserMerge(
  context: MergeContext,
  input: MergePairInput,
  actor: MergeActor = {},
): Promise<UserMergeResult> {
  const now = context.now();
  const txOutcome = await context.db.transaction(
    async (tx) => {
      const { winner, loser } = await validateMergePair(tx, input);

      const tokenOutcome = await mergeAccessTokens(tx, winner.id, loser.id);

      // Winner keeps its own user_permissions strictly; loser's grants are discarded.
      await tx
        .delete(schema.auth.userPermissions)
        .where(eq(schema.auth.userPermissions.userId, loser.id));
      await tx
        .update(schema.auth.userPermissions)
        .set({ grantedBy: winner.id })
        .where(eq(schema.auth.userPermissions.grantedBy, loser.id));

      const aliasesMoved = await tx
        .update(schema.registry.aliases)
        .set({ createdBy: winner.id })
        .where(eq(schema.registry.aliases.createdBy, loser.id))
        .returning({ id: schema.registry.aliases.id });

      const scenesMoved = await tx
        .update(schema.registry.scenes)
        .set({ createdBy: winner.id })
        .where(eq(schema.registry.scenes.createdBy, loser.id))
        .returning({ id: schema.registry.scenes.id });

      const automationsMoved = await tx
        .update(schema.registry.automations)
        .set({ createdBy: winner.id })
        .where(eq(schema.registry.automations.createdBy, loser.id))
        .returning({ id: schema.registry.automations.id });

      const dashboardsMoved = await tx
        .update(schema.registry.dashboards)
        .set({ createdBy: winner.id })
        .where(eq(schema.registry.dashboards.createdBy, loser.id))
        .returning({ id: schema.registry.dashboards.id });

      const dashboardShares = await mergeMembershipRows(tx, winner.id, loser.id);
      const personalOutcome = await mergePersonalCalendars(tx, winner.id, loser.id, now);

      const calendarsMoved = await tx
        .update(schema.registry.calendars)
        .set({ createdBy: winner.id, updatedAt: now })
        .where(eq(schema.registry.calendars.createdBy, loser.id))
        .returning({ id: schema.registry.calendars.id });

      const calendarEventsMoved = await tx
        .update(schema.registry.calendarEvents)
        .set({ createdBy: winner.id })
        .where(eq(schema.registry.calendarEvents.createdBy, loser.id))
        .returning({ id: schema.registry.calendarEvents.id });

      await tx
        .update(schema.registry.calendarIcsFiles)
        .set({ uploadedBy: winner.id })
        .where(eq(schema.registry.calendarIcsFiles.uploadedBy, loser.id));

      await tx
        .update(schema.registry.calendarFeeds)
        .set({ createdBy: winner.id })
        .where(eq(schema.registry.calendarFeeds.createdBy, loser.id));

      const packagesMoved = await tx
        .update(schema.system.packages)
        .set({ installedBy: winner.id })
        .where(eq(schema.system.packages.installedBy, loser.id))
        .returning({ id: schema.system.packages.id });

      await tx
        .update(schema.system.settings)
        .set({ updatedBy: winner.id })
        .where(eq(schema.system.settings.updatedBy, loser.id));

      const backupLocationsMoved = await tx
        .update(schema.system.backupLocations)
        .set({ createdBy: winner.id })
        .where(eq(schema.system.backupLocations.createdBy, loser.id))
        .returning({ id: schema.system.backupLocations.id });

      const backupRunsMoved = await tx
        .update(schema.system.backupRuns)
        .set({ requestedBy: winner.id })
        .where(eq(schema.system.backupRuns.requestedBy, loser.id))
        .returning({ id: schema.system.backupRuns.id });

      const firewallRulesMoved = await tx
        .update(schema.system.firewallRules)
        .set({ createdBy: winner.id })
        .where(eq(schema.system.firewallRules.createdBy, loser.id))
        .returning({ id: schema.system.firewallRules.id });

      await mergeSsoIdentities(tx, winner.id, loser.id, now);

      const revokedSessionIds = await revokeAllSessionsInTx(tx, loser.id, 'merged', now);

      await tx.delete(schema.auth.totpSecrets).where(eq(schema.auth.totpSecrets.userId, loser.id));
      await tx
        .delete(schema.auth.totpRecoveryCodes)
        .where(eq(schema.auth.totpRecoveryCodes.userId, loser.id));
      await tx.delete(schema.auth.userAvatars).where(eq(schema.auth.userAvatars.userId, loser.id));

      await tx
        .update(schema.auth.users)
        .set({
          deletedAt: now,
          isActive: false,
          passwordHash: '',
          mustChangePassword: false,
          mergedInto: winner.id,
          updatedAt: now,
        })
        .where(eq(schema.auth.users.id, loser.id));

      const movedResources: MergeResourceCounts = {
        automations: automationsMoved.length,
        scenes: scenesMoved.length,
        aliases: aliasesMoved.length,
        dashboards: dashboardsMoved.length,
        dashboardShares,
        calendars: calendarsMoved.length + (personalOutcome.movedPersonal ? 1 : 0),
        calendarEvents: calendarEventsMoved.length,
        accessTokens: tokenOutcome.moved,
        firewallRules: firewallRulesMoved.length,
        packages: packagesMoved.length,
        backups: backupLocationsMoved.length + backupRunsMoved.length,
        renamedCalendars: personalOutcome.renamed,
        renamedAccessTokens: tokenOutcome.renamed,
      };

      return {
        winner,
        loser,
        revokedSessionIds,
        movedResources,
      };
    },
    { isolationLevel: 'serializable' },
  );

  context.authenticator.rejectUserTokensIssuedBefore(txOutcome.loser.id, now);
  context.reauth.clearMany(txOutcome.revokedSessionIds);
  context.wsRegistry.closeUser(txOutcome.loser.id);

  await context.audit.record({
    action: 'user.merge',
    resourceType: 'user',
    resourceId: txOutcome.winner.id,
    result: 'success',
    ...(actor.identity === undefined ? {} : { identity: actor.identity }),
    ipAddress: actor.ipAddress ?? null,
    traceId: actor.traceId ?? newTraceId(),
    details: {
      winnerUserId: txOutcome.winner.id,
      loserUserId: txOutcome.loser.id,
      username: txOutcome.winner.username,
      loserUsername: txOutcome.loser.username,
      revokedSessions: txOutcome.revokedSessionIds.length,
      movedResources: txOutcome.movedResources,
    },
  });

  return {
    winnerUserId: txOutcome.winner.id,
    loserUserId: txOutcome.loser.id,
    movedResources: txOutcome.movedResources,
  };
}
