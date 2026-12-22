/**
 * Owner step-up password confirmation and role gate.
 *
 * Sensitive configuration changes require a signed-in session (never a personal access token)
 * and proof that the caller knows their current password. A bounded in-memory grace window lets
 * SSO management workflows run consecutive edits for {@link SSO_REAUTH_GRACE_SECONDS} without
 * prompting on every save, while backup key export and restore always pass `allowGrace: false`
 * so the password must be re-entered every time.
 *
 * Grace entries are cleared on sign-out, session revocation and user deactivation so a revoked
 * session never retains step-up confirmation state.
 */
import { eq } from 'drizzle-orm';

import {
  ACCOUNT_LOCK_SECONDS,
  AuthenticationError,
  FAILED_LOGIN_LIMIT,
  PermissionError,
  SSO_REAUTH_GRACE_SECONDS,
  ValidationError,
  type AuditAction,
  type Identity,
} from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';

import type { ApiContext } from '../context.js';
import { requireSession } from '../http/guard.js';

import { verifyPassword } from './password.js';
import { findUserById, recordLoginFailure } from './repository.js';

/** Maximum number of sessions remembered in the re-authentication grace cache. */
const MAX_ENTRIES = 2_000;

/** Lifetime of a password confirmation grace entry, in milliseconds. */
const GRACE_TTL_MS = SSO_REAUTH_GRACE_SECONDS * 1_000;

/** Audit metadata recorded when password confirmation is refused. */
export type ReauthAttempt = {
  /** The audit action being attempted. */
  readonly action: AuditAction;

  /** The resource type the action targets. */
  readonly resourceType: string;

  /** Optional identifier of the targeted resource. */
  readonly resourceId?: string | null;

  /** Where the request came from. */
  readonly ipAddress: string;

  /** The request's trace id. */
  readonly traceId: string;
};

/** Options controlling whether a recent password confirmation satisfies the check. */
export type ConfirmPasswordOptions = {
  /** Allow an omitted password when the session confirmed within the grace window. */
  readonly allowGrace?: boolean;
};

/** Minimal context collaborators required to confirm a user's password. */
export type ReauthContext = Pick<ApiContext, 'db' | 'reauth'> & {
  /** Audit writer used to record refused confirmations. */
  readonly audit: Pick<ApiContext['audit'], 'record'>;

  /** Optional clock override returning the current time. */
  readonly now?: () => Date;
};

/** Bounded in-memory cache of session password-confirmation timestamps. */
export class ReauthStore {
  /** Maps `sessionId` to the epoch millisecond timestamp of the last confirmed password check. */
  readonly #confirmedAt = new Map<string, number>();

  /** Clock function, injectable for deterministic tests. */
  readonly #now: () => number;

  /**
   * Creates the store.
   *
   * @param now - Clock returning epoch milliseconds.
   */
  public constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  /**
   * Records that a session just passed password confirmation.
   *
   * @param sessionId - The authenticated session id.
   */
  public markConfirmed(sessionId: string): void {
    this.prune();
    // Refresh insertion order so eviction always drops the oldest confirmation.
    this.#confirmedAt.delete(sessionId);

    if (this.#confirmedAt.size >= MAX_ENTRIES) {
      const oldest = this.#confirmedAt.keys().next();

      if (!oldest.done) {
        this.#confirmedAt.delete(oldest.value);
      }
    }

    this.#confirmedAt.set(sessionId, this.#now());
  }

  /**
   * Says whether a session still has a valid password confirmation grace window.
   *
   * @param sessionId - The authenticated session id.
   * @returns True while within {@link SSO_REAUTH_GRACE_SECONDS} of the last confirmation.
   */
  public isValid(sessionId: string): boolean {
    return this.validUntil(sessionId) !== null;
  }

  /**
   * Returns when a session's password confirmation grace window expires.
   *
   * @param sessionId - The authenticated session id.
   * @returns The expiry timestamp, or null when missing or expired.
   */
  public validUntil(sessionId: string): Date | null {
    const confirmedAt = this.#confirmedAt.get(sessionId);

    if (confirmedAt === undefined) {
      return null;
    }

    const expiresAt = confirmedAt + GRACE_TTL_MS;

    if (this.#now() >= expiresAt) {
      this.#confirmedAt.delete(sessionId);

      return null;
    }

    return new Date(expiresAt);
  }

  /**
   * Removes the grace entry for a single session.
   *
   * @param sessionId - The session id to clear.
   */
  public clear(sessionId: string): void {
    this.#confirmedAt.delete(sessionId);
  }

  /**
   * Removes grace entries for multiple sessions at once.
   *
   * @param sessionIds - The session ids to clear.
   */
  public clearMany(sessionIds: readonly string[]): void {
    for (const sessionId of sessionIds) {
      this.#confirmedAt.delete(sessionId);
    }
  }

  /**
   * Drops every entry whose grace window has elapsed.
   *
   * @returns How many expired entries were removed.
   */
  public prune(): number {
    const cutoff = this.#now() - GRACE_TTL_MS;
    let removed = 0;

    for (const [sessionId, confirmedAt] of this.#confirmedAt) {
      if (confirmedAt <= cutoff) {
        this.#confirmedAt.delete(sessionId);
        removed += 1;
      }
    }

    return removed;
  }

  /**
   * Number of sessions currently tracked in memory.
   *
   * @returns Entry count before pruning.
   */
  public get size(): number {
    return this.#confirmedAt.size;
  }
}

/**
 * Ensures the caller holds the built-in `owner` role.
 *
 * @param identity - The verified caller identity.
 * @throws {PermissionError} When the caller is not an owner.
 */
export function requireOwner(identity: Identity): void {
  if (identity.role !== 'owner') {
    throw new PermissionError('Only the owner can perform this action', {
      details: { role: 'owner' },
    });
  }
}

/**
 * Verifies that the caller holds a signed-in session and has confirmed their password.
 *
 * Personal access tokens are always refused. When `options.allowGrace` is true and `password` is
 * omitted, a recent confirmation in {@link ReauthStore} satisfies the check; otherwise a
 * structured `password_confirmation_required` refusal is returned so clients can prompt inline.
 * Every refusal is recorded in the audit log.
 *
 * @param context - Database, audit log and re-authentication grace store.
 * @param identity - Who is asking.
 * @param password - The supplied password, or undefined when relying on grace.
 * @param attempt - Action metadata attached to any failure audit entry.
 * @param options - Controls whether the 5-minute grace window may satisfy the check.
 * @throws {AuthenticationError} With a personal access token, a session without a session id, or a locked account.
 * @throws {PermissionError} When password is omitted and grace is disabled, absent or expired.
 * @throws {ValidationError} When the supplied password does not match the caller's hash.
 */
export async function confirmPassword(
  context: ReauthContext,
  identity: Identity,
  password: string | undefined,
  attempt: ReauthAttempt,
  options?: ConfirmPasswordOptions,
): Promise<void> {
  try {
    requireSession(identity);

    const sessionId = identity.sessionId;

    if (sessionId === undefined) {
      throw new AuthenticationError('This needs a signed-in session, not an access token');
    }

    if (password === undefined) {
      if (options?.allowGrace === true && context.reauth.isValid(sessionId)) {
        return;
      }

      throw new PermissionError('Password confirmation is required', {
        details: { reason: 'password_confirmation_required' },
      });
    }

    const now = context.now?.() ?? new Date();
    const user = await findUserById(context.db, identity.userId);

    if (user !== undefined && (user.lockedUntil?.getTime() ?? 0) > now.getTime()) {
      throw new AuthenticationError('This account is temporarily locked');
    }

    if (user === undefined || !(await verifyPassword(user.passwordHash, password))) {
      if (user !== undefined) {
        await recordLoginFailure(context.db, user.id, now, {
          limit: FAILED_LOGIN_LIMIT,
          lockSeconds: ACCOUNT_LOCK_SECONDS,
        });
      }

      throw new ValidationError('The password is not correct', {
        details: { issues: [{ path: 'password', message: 'The password is not correct' }] },
      });
    }

    if (user.failedLoginCount > 0 || user.lockedUntil !== null) {
      await context.db
        .update(schema.auth.users)
        .set({ failedLoginCount: 0, lockedUntil: null, updatedAt: now })
        .where(eq(schema.auth.users.id, user.id));
    }

    context.reauth.markConfirmed(sessionId);
  } catch (error: unknown) {
    await context.audit.record({ ...attempt, result: 'failure', identity });

    throw error;
  }
}
