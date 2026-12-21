/**
 * Single source of truth for activating and deactivating user accounts.
 *
 * Shared by `PATCH /users/:userId`, LDAP directory synchronization, periodic OIDC checks and
 * turn-off conversions so every deactivation enforces the exact same security invariants:
 * credentials (sessions, refresh tokens, personal access tokens) are revoked atomically, access
 * tokens issued before deactivation are rejected in memory, live WebSockets are closed, and the
 * user's enabled automations are paused with `paused_reason = 'creator_deactivated'`.
 *
 * Reactivation never re-enables paused automations and refuses admin reactivation of a user whose
 * account was disabled by the directory while SSO remains enabled.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import { newTraceId } from '@nebulahome/bus';
import {
  ConflictError,
  NotFoundError,
  type Identity,
  type UserDeactivatedBy,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

import { revokeAllSessionsInTx, type SessionRevokedReason } from '../auth/repository.js';
import type { ApiContext } from '../context.js';

import { syncAutomationOnCore } from './automations-core.js';

/** Transaction handle passed to `Database.transaction` callbacks. */
export type LifecycleTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Collaborators required by user lifecycle operations. */
export type UserLifecycleContext = Pick<
  ApiContext,
  'db' | 'bus' | 'config' | 'logger' | 'authenticator' | 'reauth' | 'wsRegistry' | 'audit' | 'now'
>;

/** Who initiated a deactivation or reactivation. */
export type LifecycleActor = {
  /** Authenticated identity when triggered by a user request. */
  readonly identity?: Identity | undefined;

  /** True when triggered by a background job or synchronization pass. */
  readonly isSystem?: boolean;
};

/** Options for {@link deactivateUser}. */
export type DeactivateUserOptions = {
  /** What triggered deactivation (`admin`, `directory` or `sso_off`). */
  readonly by: UserDeactivatedBy;

  /** Who performed the action, for audit attribution. */
  readonly actor: LifecycleActor;

  /** Reason recorded on revoked sessions. */
  readonly revokedReason: SessionRevokedReason;

  /** Request source IP address when initiated over HTTP. */
  readonly ipAddress?: string | null;

  /** Request or background pass trace id. */
  readonly traceId?: string;

  /** Optional invariant check executed inside the transaction before modifying the user row. */
  readonly guard?: (tx: LifecycleTransaction) => Promise<void>;
};

/** Outcome produced by {@link deactivateUserInTx} and consumed by {@link finalizeDeactivation}. */
export type DeactivationResult = {
  /** The deactivated user's id. */
  readonly userId: string;

  /** The deactivated user's username snapshot for auditing. */
  readonly username: string;

  /** Moment the deactivation took effect. */
  readonly at: Date;

  /** Session ids revoked during the transaction. */
  readonly revokedSessionIds: readonly string[];

  /** Enabled automations paused during the transaction. */
  readonly pausedAutomationIds: readonly string[];
};

/** Options for {@link reactivateUser}. */
export type ReactivateUserOptions = {
  /** What triggered reactivation (`admin`, `directory` or `sso_reenable`). */
  readonly by: 'admin' | 'directory' | 'sso_reenable';

  /** Who performed the action, for audit attribution. */
  readonly actor: LifecycleActor;

  /** Request source IP address when initiated over HTTP. */
  readonly ipAddress?: string | null;

  /** Request or background pass trace id. */
  readonly traceId?: string;

  /** Optional invariant check executed inside the transaction before modifying the user row. */
  readonly guard?: (tx: LifecycleTransaction) => Promise<void>;
};

/** Outcome produced by {@link reactivateUserInTx} and consumed by {@link finalizeReactivation}. */
export type ReactivationResult = {
  /** The reactivated user's id. */
  readonly userId: string;

  /** The reactivated user's username snapshot for auditing. */
  readonly username: string;
};

/**
 * Performs all database mutations for deactivating a living user inside an existing transaction.
 *
 * Sets `isActive = false` and `deactivatedBy`, revokes all active sessions and refresh tokens,
 * permanently revokes all personal access tokens (they remain revoked after reactivation), and
 * pauses every enabled automation owned by the user with `pausedReason = 'creator_deactivated'`.
 *
 * @param tx - Active database transaction.
 * @param targetUserId - User to deactivate.
 * @param by - Source of deactivation.
 * @param revokedReason - Reason stored on revoked sessions.
 * @param now - Timestamp applied to all updates.
 * @returns Snapshot of revoked sessions and paused automations for post-commit cleanup.
 * @throws {NotFoundError} When no living user has `targetUserId`.
 */
export async function deactivateUserInTx(
  tx: LifecycleTransaction,
  targetUserId: string,
  by: UserDeactivatedBy,
  revokedReason: SessionRevokedReason,
  now: Date,
): Promise<DeactivationResult> {
  const [updated] = await tx
    .update(schema.auth.users)
    .set({
      isActive: false,
      // Already off: who turned it off first stays, so off-then-on cannot launder a directory block.
      deactivatedBy: sql`CASE WHEN ${schema.auth.users.isActive} THEN ${by} ELSE COALESCE(${schema.auth.users.deactivatedBy}, ${by}) END`,
      updatedAt: now,
    })
    .where(and(eq(schema.auth.users.id, targetUserId), isNull(schema.auth.users.deletedAt)))
    .returning({ id: schema.auth.users.id, username: schema.auth.users.username });

  if (updated === undefined) {
    throw new NotFoundError('No such user', { details: { userId: targetUserId } });
  }

  const revokedSessionIds = await revokeAllSessionsInTx(tx, targetUserId, revokedReason, now);

  // Personal access tokens stay revoked even if the account is reactivated later.
  await tx
    .update(schema.auth.accessTokens)
    .set({ revokedAt: now })
    .where(
      and(
        eq(schema.auth.accessTokens.userId, targetUserId),
        isNull(schema.auth.accessTokens.revokedAt),
      ),
    );

  const pausedAutomations = await tx
    .update(schema.registry.automations)
    .set({ isEnabled: false, pausedReason: 'creator_deactivated', updatedAt: now })
    .where(
      and(
        eq(schema.registry.automations.createdBy, targetUserId),
        eq(schema.registry.automations.isEnabled, true),
      ),
    )
    .returning({ id: schema.registry.automations.id });

  return {
    userId: updated.id,
    username: updated.username,
    at: now,
    revokedSessionIds,
    pausedAutomationIds: pausedAutomations.map((row) => row.id),
  };
}

/**
 * Runs post-commit effects after a user deactivation transaction commits.
 *
 * Cuts off in-flight JWTs, drops re-authentication grace entries, closes active WebSockets,
 * notifies `core` about every paused automation and records the audit entry.
 *
 * @param context - Lifecycle collaborators.
 * @param result - Result returned by {@link deactivateUserInTx}.
 * @param options - Attribution and deactivation source.
 */
export async function finalizeDeactivation(
  context: UserLifecycleContext,
  result: DeactivationResult,
  options: Omit<DeactivateUserOptions, 'guard'>,
): Promise<void> {
  const traceId = options.traceId ?? newTraceId();

  context.authenticator.rejectUserTokensIssuedBefore(result.userId, result.at);
  context.reauth.clearMany(result.revokedSessionIds);
  context.wsRegistry.closeUser(result.userId);

  const link = {
    bus: context.bus,
    traceId,
    timeoutMs: context.config.API_BUS_TIMEOUT_MS,
    logger: context.logger,
  };

  await Promise.all(
    result.pausedAutomationIds.map((automationId) => syncAutomationOnCore(link, automationId)),
  );

  await context.audit.record({
    action: options.by === 'admin' ? 'user.deactivate' : 'sso.user_deactivate',
    resourceType: 'user',
    resourceId: result.userId,
    result: 'success',
    ...(options.actor.identity === undefined ? {} : { identity: options.actor.identity }),
    ...(options.actor.isSystem === true ? { isSystem: true } : {}),
    ipAddress: options.ipAddress ?? null,
    traceId,
    details: {
      by: options.by,
      username: result.username,
      revokedSessions: result.revokedSessionIds.length,
      pausedAutomations: result.pausedAutomationIds.length,
    },
  });
}

/**
 * Deactivates a user atomically and applies all post-commit revocations and notifications.
 *
 * @param context - Lifecycle collaborators.
 * @param targetUserId - User to deactivate.
 * @param options - Source, actor, session revocation reason and optional transaction guard.
 * @returns Snapshot of revoked sessions and paused automations.
 * @throws {NotFoundError} When no living user has `targetUserId`.
 */
export async function deactivateUser(
  context: UserLifecycleContext,
  targetUserId: string,
  options: DeactivateUserOptions,
): Promise<DeactivationResult> {
  const now = context.now();
  const result = await context.db.transaction(async (tx) => {
    if (options.guard !== undefined) {
      await options.guard(tx);
    }

    return deactivateUserInTx(tx, targetUserId, options.by, options.revokedReason, now);
  });

  await finalizeDeactivation(context, result, options);

  return result;
}

/**
 * Performs all database mutations for reactivating a living user inside an existing transaction.
 *
 * Enforces the D9 rule that an admin cannot reactivate an account disabled by the directory while
 * an SSO provider is enabled. Paused automations are intentionally left paused.
 *
 * @param tx - Active database transaction.
 * @param targetUserId - User to reactivate.
 * @param by - Source of reactivation.
 * @param now - Timestamp applied to the user row.
 * @returns The reactivated user's id and username snapshot.
 * @throws {NotFoundError} When no living user has `targetUserId`.
 * @throws {ConflictError} When an admin tries to reactivate a directory-disabled user while SSO is on.
 */
export async function reactivateUserInTx(
  tx: LifecycleTransaction,
  targetUserId: string,
  by: ReactivateUserOptions['by'],
  now: Date,
): Promise<ReactivationResult> {
  const rows = await tx
    .select({
      id: schema.auth.users.id,
      username: schema.auth.users.username,
      deactivatedBy: schema.auth.users.deactivatedBy,
    })
    .from(schema.auth.users)
    .where(and(eq(schema.auth.users.id, targetUserId), isNull(schema.auth.users.deletedAt)))
    .limit(1);

  const current = rows[0];

  if (current === undefined) {
    throw new NotFoundError('No such user', { details: { userId: targetUserId } });
  }

  if (by === 'admin' && current.deactivatedBy === 'directory') {
    // Only while the directory still holds them: once unlinked, the directory has no say.
    const heldByDirectory = await tx
      .select({ id: schema.auth.ssoIdentities.id })
      .from(schema.auth.ssoIdentities)
      .innerJoin(
        schema.auth.ssoProviders,
        eq(schema.auth.ssoProviders.id, schema.auth.ssoIdentities.providerId),
      )
      .where(
        and(
          eq(schema.auth.ssoIdentities.userId, targetUserId),
          eq(schema.auth.ssoProviders.isEnabled, true),
          inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify', 'disabled', 'relink']),
        ),
      )
      .limit(1);

    if (heldByDirectory.length > 0) {
      throw new ConflictError(
        'Cannot reactivate an account disabled by the directory while SSO is enabled',
        { details: { reason: 'directory_disabled', userId: targetUserId } },
      );
    }
  }

  await tx
    .update(schema.auth.users)
    .set({ isActive: true, deactivatedBy: null, updatedAt: now })
    .where(and(eq(schema.auth.users.id, targetUserId), isNull(schema.auth.users.deletedAt)));

  return { userId: current.id, username: current.username };
}

/**
 * Records the audit entry after a user reactivation transaction commits.
 *
 * @param context - Lifecycle collaborators.
 * @param result - Result returned by {@link reactivateUserInTx}.
 * @param options - Attribution and reactivation source.
 */
export async function finalizeReactivation(
  context: UserLifecycleContext,
  result: ReactivationResult,
  options: Omit<ReactivateUserOptions, 'guard'>,
): Promise<void> {
  await context.audit.record({
    action: options.by === 'admin' ? 'user.reactivate' : 'sso.user_reactivate',
    resourceType: 'user',
    resourceId: result.userId,
    result: 'success',
    ...(options.actor.identity === undefined ? {} : { identity: options.actor.identity }),
    ...(options.actor.isSystem === true ? { isSystem: true } : {}),
    ipAddress: options.ipAddress ?? null,
    traceId: options.traceId ?? newTraceId(),
    details: { by: options.by, username: result.username },
  });
}

/**
 * Reactivates a user while leaving paused automations and revoked personal access tokens untouched.
 *
 * @param context - Lifecycle collaborators.
 * @param targetUserId - User to reactivate.
 * @param options - Source, actor and optional transaction guard.
 * @returns The reactivated user's id and username snapshot.
 * @throws {NotFoundError} When no living user has `targetUserId`.
 * @throws {ConflictError} When an admin tries to reactivate a directory-disabled user while SSO is on.
 */
export async function reactivateUser(
  context: UserLifecycleContext,
  targetUserId: string,
  options: ReactivateUserOptions,
): Promise<ReactivationResult> {
  const now = context.now();
  const result = await context.db.transaction(async (tx) => {
    if (options.guard !== undefined) {
      await options.guard(tx);
    }

    return reactivateUserInTx(tx, targetUserId, options.by, now);
  });

  await finalizeReactivation(context, result, options);

  return result;
}
