/**
 * Owner step-up password confirmation, role gating and bounded grace-window cache behavior.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  ACCOUNT_LOCK_SECONDS,
  AuthenticationError,
  FAILED_LOGIN_LIMIT,
  PermissionError,
  SSO_REAUTH_GRACE_SECONDS,
  ValidationError,
  type Identity,
} from '@nebulahome/contracts';

import type { ApiContext } from '../context.js';
import type { AuditEntry } from '../services/audit.js';
import { databaseAnswering } from '../testing/hub-harness.js';

import { hashPassword } from './password.js';
import { ReauthStore, confirmPassword, requireOwner, type ReauthAttempt } from './reauth.js';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION_ID = '00000000-0000-4000-8000-000000000002';

const ATTEMPT: ReauthAttempt = {
  action: 'sso.update',
  resourceType: 'sso_provider',
  ipAddress: '127.0.0.1',
  traceId: 'trace-reauth-1',
};

/**
 * Builds a caller identity for re-auth tests.
 *
 * @param overrides - Fields differing from a standard owner session.
 * @returns The identity.
 */
function makeIdentity(overrides: Partial<Identity> = {}): Identity {
  return {
    userId: USER_ID,
    username: 'owner',
    role: 'owner',
    permissions: [],
    credential: 'session',
    sessionId: SESSION_ID,
    ...overrides,
  };
}

/**
 * Builds an audit spy capturing every emitted entry.
 *
 * @returns The audit stub and captured entries.
 */
function makeAudit(): {
  audit: { record: (entry: AuditEntry) => Promise<void> };
  entries: AuditEntry[];
} {
  const entries: AuditEntry[] = [];

  return {
    audit: {
      record: vi.fn((entry: AuditEntry) => {
        entries.push(entry);

        return Promise.resolve();
      }),
    },
    entries,
  };
}

describe('ReauthStore', () => {
  it('tracks validity across the configured grace window and expires cleanly', () => {
    let now = 1_000_000;
    const store = new ReauthStore(() => now);
    const graceMs = SSO_REAUTH_GRACE_SECONDS * 1_000;

    expect(store.isValid(SESSION_ID)).toBe(false);
    expect(store.validUntil(SESSION_ID)).toBeNull();

    store.markConfirmed(SESSION_ID);

    expect(store.isValid(SESSION_ID)).toBe(true);
    expect(store.validUntil(SESSION_ID)?.getTime()).toBe(now + graceMs);

    now += graceMs - 1;
    expect(store.isValid(SESSION_ID)).toBe(true);

    now += 1;
    expect(store.isValid(SESSION_ID)).toBe(false);
    expect(store.validUntil(SESSION_ID)).toBeNull();
    expect(store.size).toBe(0);
  });

  it('clears individual and batched sessions and prunes expired entries', () => {
    let now = 10_000;
    const store = new ReauthStore(() => now);

    store.markConfirmed('s1');
    store.markConfirmed('s2');
    store.markConfirmed('s3');
    store.markConfirmed('s4');

    store.clear('s1');
    expect(store.isValid('s1')).toBe(false);

    store.clearMany(['s2', 's3']);
    expect(store.isValid('s2')).toBe(false);
    expect(store.isValid('s3')).toBe(false);
    expect(store.isValid('s4')).toBe(true);

    now += SSO_REAUTH_GRACE_SECONDS * 1_000;
    expect(store.prune()).toBe(1);
    expect(store.size).toBe(0);
  });

  it('evicts the oldest session once the bounded capacity is reached', () => {
    let now = 10_000;
    const store = new ReauthStore(() => now);

    for (let index = 0; index < 2_000; index += 1) {
      now += 1;
      store.markConfirmed(`session-${String(index)}`);
    }

    // Re-confirming session-0 moves it to the newest slot so session-1 becomes the oldest.
    now += 1;
    store.markConfirmed('session-0');

    now += 1;
    store.markConfirmed('session-2000');

    expect(store.size).toBe(2_000);
    expect(store.isValid('session-0')).toBe(true);
    expect(store.isValid('session-1')).toBe(false);
    expect(store.isValid('session-2000')).toBe(true);
  });
});

describe('requireOwner', () => {
  it('permits only the owner role', () => {
    expect(() => {
      requireOwner(makeIdentity({ role: 'owner' }));
    }).not.toThrow();

    for (const role of ['admin', 'member', 'guest', 'service']) {
      expect(() => {
        requireOwner(makeIdentity({ role }));
      }).toThrow(PermissionError);
    }
  });
});

describe('confirmPassword', () => {
  it('refuses personal access tokens and audits the failure', async () => {
    const { audit, entries } = makeAudit();
    const reauth = new ReauthStore();
    const pat: Identity = {
      userId: USER_ID,
      username: 'owner',
      role: 'owner',
      permissions: [],
      credential: 'access_token',
      accessTokenId: SESSION_ID,
    };

    await expect(
      confirmPassword(
        { db: databaseAnswering(), audit, reauth },
        pat,
        'correct-horse-battery',
        ATTEMPT,
        { allowGrace: true },
      ),
    ).rejects.toBeInstanceOf(AuthenticationError);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: ATTEMPT.action, result: 'failure' });
  });

  it('requires password confirmation when grace is absent, expired or disabled', async () => {
    const now = 50_000;
    const reauth = new ReauthStore(() => now);
    const { audit, entries } = makeAudit();
    const identity = makeIdentity();

    await expect(
      confirmPassword({ db: databaseAnswering(), audit, reauth }, identity, undefined, ATTEMPT, {
        allowGrace: true,
      }),
    ).rejects.toMatchObject({
      details: { reason: 'password_confirmation_required' },
    });

    reauth.markConfirmed(SESSION_ID);

    // Grace allowed: omitted password succeeds without querying the database.
    await expect(
      confirmPassword({ db: databaseAnswering(), audit, reauth }, identity, undefined, ATTEMPT, {
        allowGrace: true,
      }),
    ).resolves.toBeUndefined();

    // Grace disabled (e.g. backup routes): omitted password is still refused.
    await expect(
      confirmPassword({ db: databaseAnswering(), audit, reauth }, identity, undefined, ATTEMPT, {
        allowGrace: false,
      }),
    ).rejects.toMatchObject({
      details: { reason: 'password_confirmation_required' },
    });

    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.result === 'failure')).toBe(true);
  });

  it('rejects a wrong password and records a validation error plus audit failure', async () => {
    const passwordHash = await hashPassword('actual-owner-password');
    const reauth = new ReauthStore();
    const { audit, entries } = makeAudit();

    await expect(
      confirmPassword(
        { db: databaseAnswering([{ passwordHash }]), audit, reauth },
        makeIdentity(),
        'wrong-password',
        ATTEMPT,
        { allowGrace: true },
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(reauth.isValid(SESSION_ID)).toBe(false);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ result: 'failure' });
  });

  it('marks the session confirmed when the password matches', async () => {
    const passwordHash = await hashPassword('actual-owner-password');
    const reauth = new ReauthStore(() => 100_000);
    const { audit, entries } = makeAudit();

    await confirmPassword(
      { db: databaseAnswering([{ passwordHash }]), audit, reauth },
      makeIdentity(),
      'actual-owner-password',
      ATTEMPT,
      { allowGrace: false },
    );

    expect(reauth.isValid(SESSION_ID)).toBe(true);
    expect(entries).toHaveLength(0);
  });

  it('refuses a locked account, locks after repeated wrong passwords, and clears failures on success', async () => {
    const passwordHash = await hashPassword('actual-owner-password');
    let nowMs = Date.parse('2026-12-20T12:00:00Z');
    const state: {
      id: string;
      passwordHash: string;
      failedLoginCount: number;
      lockedUntil: Date | null;
    } = {
      id: USER_ID,
      passwordHash,
      failedLoginCount: 0,
      lockedUntil: null,
    };
    const updateCalls: Record<string, unknown>[] = [];
    const makeSelectChain = (): Record<string, unknown> => {
      const chain: Record<string, unknown> = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => chain,
        limit: () => Promise.resolve([{ ...state }]),
      };

      return chain;
    };
    const db = {
      select: () => makeSelectChain(),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          updateCalls.push(values);
          const isReset = values['failedLoginCount'] === 0 && values['lockedUntil'] === null;

          if (isReset) {
            state.failedLoginCount = 0;
            state.lockedUntil = null;
          } else {
            state.failedLoginCount += 1;

            if (state.failedLoginCount >= FAILED_LOGIN_LIMIT) {
              state.lockedUntil = new Date(nowMs + ACCOUNT_LOCK_SECONDS * 1_000);
            }
          }

          const chain: Record<string, unknown> = {
            where: () => chain,
            returning: () =>
              Promise.resolve([
                { failedLoginCount: state.failedLoginCount, lockedUntil: state.lockedUntil },
              ]),
            then: (resolve: (value: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
          };

          return chain;
        },
      }),
    } as unknown as ApiContext['db'];

    const reauth = new ReauthStore(() => nowMs);
    const { audit, entries } = makeAudit();
    const context = { db, audit, reauth, now: () => new Date(nowMs) };

    for (let attempt = 0; attempt < FAILED_LOGIN_LIMIT; attempt += 1) {
      await expect(
        confirmPassword(context, makeIdentity(), 'wrong-password', ATTEMPT, { allowGrace: false }),
      ).rejects.toBeInstanceOf(ValidationError);
    }

    expect(state.failedLoginCount).toBe(FAILED_LOGIN_LIMIT);
    expect(state.lockedUntil).not.toBeNull();
    expect(reauth.isValid(SESSION_ID)).toBe(false);

    // Even the right password is refused while locked.
    await expect(
      confirmPassword(context, makeIdentity(), 'actual-owner-password', ATTEMPT, {
        allowGrace: false,
      }),
    ).rejects.toBeInstanceOf(AuthenticationError);
    expect(reauth.isValid(SESSION_ID)).toBe(false);

    // Once the lock expires, the right password succeeds and clears failure counters.
    nowMs += ACCOUNT_LOCK_SECONDS * 1_000 + 1;
    await expect(
      confirmPassword(context, makeIdentity(), 'actual-owner-password', ATTEMPT, {
        allowGrace: false,
      }),
    ).resolves.toBeUndefined();

    expect(state.failedLoginCount).toBe(0);
    expect(state.lockedUntil).toBeNull();
    expect(reauth.isValid(SESSION_ID)).toBe(true);
    expect(updateCalls.at(-1)).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
    expect(entries).toHaveLength(FAILED_LOGIN_LIMIT + 1);
  });
});
