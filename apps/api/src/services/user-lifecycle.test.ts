/**
 * Unified user deactivation and reactivation lifecycle rules.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  CORE_SERVICE,
  CORE_SYNC_AUTOMATION_METHOD,
  ConflictError,
  NotFoundError,
  busSubjects,
  type GrantedPermission,
  type Identity,
} from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';

import { Authenticator } from '../auth/authenticator.js';
import { ReauthStore } from '../auth/reauth.js';
import { signAccessToken } from '../auth/tokens.js';
import { apiEnvSchema } from '../config.js';
import { ENVIRONMENT } from '../testing/hub-harness.js';

import type { AuditEntry } from './audit.js';
import { deactivateUser, reactivateUser, type UserLifecycleContext } from './user-lifecycle.js';
import { WsRegistry } from './ws-registry.js';

const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const SESSION_1 = '00000000-0000-4000-8000-0000000000b1';
const SESSION_2 = '00000000-0000-4000-8000-0000000000b2';
const AUTO_1 = '00000000-0000-4000-8000-0000000000f1';
const AUTO_2 = '00000000-0000-4000-8000-0000000000f2';
const SECRET = new TextEncoder().encode('lifecycle-unit-test-secret-32-bytes');

const OWNER: Identity = {
  userId: '00000000-0000-4000-8000-000000000001',
  username: 'owner',
  role: 'owner',
  permissions: [{ key: 'user:manage', scope: '*', effect: 'allow' }],
  credential: 'session',
  sessionId: '00000000-0000-4000-8000-000000000002',
};

/**
 * Builds a minimal mock transaction/database returning queued rows in query order.
 *
 * @param answers - Rows returned sequentially by `returning()` or awaited `select()`/`update()`.
 * @returns The mock DB and captured `set()` payloads.
 */
function mockLifecycleDb(answers: readonly (readonly unknown[])[]): {
  db: UserLifecycleContext['db'];
  updates: Record<string, unknown>[];
} {
  let cursor = 0;
  const updates: Record<string, unknown>[] = [];
  const next = (): readonly unknown[] => {
    const answer = answers[cursor] ?? [];
    cursor += 1;

    return answer;
  };

  const makeChain = (): Record<string, unknown> => {
    const chain: Record<string, unknown> = {
      from: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      limit: () => Promise.resolve(next()),
      set: (values: Record<string, unknown>) => {
        updates.push(values);

        return chain;
      },
      returning: () => Promise.resolve(next()),
      then: (resolve: (value: readonly unknown[]) => unknown, reject?: (err: unknown) => unknown) =>
        Promise.resolve(next()).then(resolve, reject),
    };

    return chain;
  };

  const tx = {
    select: () => makeChain(),
    update: () => makeChain(),
  };

  const db = {
    transaction: async <T>(work: (handle: typeof tx) => Promise<T>): Promise<T> => work(tx),
  };

  return {
    db: db as unknown as UserLifecycleContext['db'],
    updates,
  };
}

/**
 * Builds lifecycle collaborators for unit tests.
 *
 * @param db - Mock database handle.
 * @param nowMs - Fixed clock in epoch milliseconds.
 * @returns Context plus inspection spies.
 */
function makeContext(
  db: UserLifecycleContext['db'],
  nowMs: number,
): {
  context: UserLifecycleContext;
  audits: AuditEntry[];
  syncCalls: string[];
  socketClose: ReturnType<typeof vi.fn>;
} {
  const audits: AuditEntry[] = [];
  const syncCalls: string[] = [];
  const socketClose = vi.fn();
  const wsRegistry = new WsRegistry();
  const reauth = new ReauthStore(() => nowMs);
  const authenticator = new Authenticator({
    db,
    secret: SECRET,
    now: () => new Date(nowMs),
  });

  reauth.markConfirmed(SESSION_1);
  reauth.markConfirmed(SESSION_2);
  wsRegistry.register(USER_ID, { close: socketClose }, SESSION_1);

  const bus = {
    request: vi.fn((subject: string, payload: { automationId: string }) => {
      syncCalls.push(`${subject}:${payload.automationId}`);

      return Promise.resolve({ problems: [] });
    }),
  };

  const context: UserLifecycleContext = {
    db,
    bus: bus as unknown as UserLifecycleContext['bus'],
    config: apiEnvSchema.parse(ENVIRONMENT),
    logger: createLogger({ service: 'api', version: '0.0.0', level: 'fatal' }),
    authenticator,
    reauth,
    wsRegistry,
    audit: {
      record: vi.fn((entry: AuditEntry) => {
        audits.push(entry);

        return Promise.resolve();
      }),
    } as unknown as UserLifecycleContext['audit'],
    now: () => new Date(nowMs),
  };

  return { context, audits, syncCalls, socketClose };
}

describe('deactivateUser', () => {
  it('revokes credentials, cuts JWTs, closes sockets, pauses automations and audits', async () => {
    const nowMs = Date.now();
    const { db, updates } = mockLifecycleDb([
      // auth.users update ... returning
      [{ id: USER_ID, username: 'alice' }],
      // auth.sessions update ... returning
      [{ id: SESSION_1 }, { id: SESSION_2 }],
      // auth.refresh_tokens update (awaited directly)
      [],
      // auth.access_tokens update (awaited directly)
      [],
      // registry.automations update ... returning
      [{ id: AUTO_1 }, { id: AUTO_2 }],
    ]);
    const { context, audits, syncCalls, socketClose } = makeContext(db, nowMs);
    const tokenBefore = await signAccessToken(
      {
        userId: USER_ID,
        sessionId: SESSION_1,
        username: 'alice',
        role: 'member',
        permissions: [] as GrantedPermission[],
      },
      SECRET,
      () => new Date(nowMs - 5_000),
    );

    const result = await deactivateUser(context, USER_ID, {
      by: 'admin',
      actor: { identity: OWNER },
      revokedReason: 'admin',
      ipAddress: '127.0.0.1',
      traceId: 'trace-deactivate',
    });

    expect(result.revokedSessionIds).toEqual([SESSION_1, SESSION_2]);
    expect(result.pausedAutomationIds).toEqual([AUTO_1, AUTO_2]);

    // Verify user update, session revocation, PAT revocation and automation pause payloads.
    // Who turned it off is a CASE that keeps the first reason (checked against Postgres).
    expect(updates[0]).toMatchObject({ isActive: false });
    expect(updates[0]).toHaveProperty('deactivatedBy');
    expect(updates[1]).toMatchObject({ revokedReason: 'admin' });
    expect(updates[3]).toHaveProperty('revokedAt');
    expect(updates[4]).toMatchObject({ isEnabled: false, pausedReason: 'creator_deactivated' });

    expect(context.reauth.isValid(SESSION_1)).toBe(false);
    expect(context.reauth.isValid(SESSION_2)).toBe(false);
    expect(socketClose).toHaveBeenCalledTimes(1);
    const syncSubject = busSubjects.service(CORE_SERVICE, CORE_SYNC_AUTOMATION_METHOD);
    expect(syncCalls).toEqual([`${syncSubject}:${AUTO_1}`, `${syncSubject}:${AUTO_2}`]);

    await expect(context.authenticator.authenticate(tokenBefore)).rejects.toThrow();

    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'user.deactivate',
      resourceType: 'user',
      resourceId: USER_ID,
      result: 'success',
      details: {
        by: 'admin',
        username: 'alice',
        revokedSessions: 2,
        pausedAutomations: 2,
      },
    });
  });

  it('uses sso.user_deactivate and system actor for directory deactivation', async () => {
    const nowMs = Date.now();
    const { db } = mockLifecycleDb([[{ id: USER_ID, username: 'alice' }], [], [], []]);
    const { context, audits } = makeContext(db, nowMs);

    await deactivateUser(context, USER_ID, {
      by: 'directory',
      actor: { isSystem: true },
      revokedReason: 'sso_disabled',
      traceId: 'trace-sync',
    });

    expect(audits[0]).toMatchObject({
      action: 'sso.user_deactivate',
      isSystem: true,
      details: { by: 'directory', revokedSessions: 0, pausedAutomations: 0 },
    });
  });

  it('aborts without post-commit side effects when the user is missing or guard throws', async () => {
    const nowMs = Date.now();
    const missing = mockLifecycleDb([[]]);
    const missingCtx = makeContext(missing.db, nowMs);

    await expect(
      deactivateUser(missingCtx.context, USER_ID, {
        by: 'admin',
        actor: { identity: OWNER },
        revokedReason: 'admin',
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(missingCtx.socketClose).not.toHaveBeenCalled();
    expect(missingCtx.audits).toHaveLength(0);

    const guarded = mockLifecycleDb([]);
    const guardedCtx = makeContext(guarded.db, nowMs);

    await expect(
      deactivateUser(guardedCtx.context, USER_ID, {
        by: 'admin',
        actor: { identity: OWNER },
        revokedReason: 'admin',
        guard: () => Promise.reject(new ConflictError('last owner')),
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(guardedCtx.socketClose).not.toHaveBeenCalled();
    expect(guardedCtx.audits).toHaveLength(0);
  });
});

describe('reactivateUser', () => {
  it('refuses admin reactivation of a directory-disabled user the provider still holds', async () => {
    const nowMs = Date.now();
    const { db, updates } = mockLifecycleDb([
      [{ id: USER_ID, username: 'alice', deactivatedBy: 'directory' }],
      [{ id: 'provider-1' }],
    ]);
    const { context, audits } = makeContext(db, nowMs);

    await expect(
      reactivateUser(context, USER_ID, {
        by: 'admin',
        actor: { identity: OWNER },
        traceId: 'trace-reactivate-blocked',
      }),
    ).rejects.toMatchObject({
      details: { reason: 'directory_disabled', userId: USER_ID },
    });

    expect(updates).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('allows admin reactivation once no provider holds them and never re-enables automations', async () => {
    const nowMs = Date.now();
    const { db, updates } = mockLifecycleDb([
      [{ id: USER_ID, username: 'alice', deactivatedBy: 'directory' }],
      [],
      [],
    ]);
    const { context, audits, syncCalls } = makeContext(db, nowMs);

    await reactivateUser(context, USER_ID, {
      by: 'admin',
      actor: { identity: OWNER },
      traceId: 'trace-reactivate-ok',
    });

    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ isActive: true, deactivatedBy: null });
    expect(syncCalls).toEqual([]);
    expect(audits[0]).toMatchObject({ action: 'user.reactivate', result: 'success' });
  });

  it('allows directory reactivation even when SSO is enabled and logs sso.user_reactivate', async () => {
    const nowMs = Date.now();
    const { db, updates } = mockLifecycleDb([
      [{ id: USER_ID, username: 'alice', deactivatedBy: 'directory' }],
      [],
    ]);
    const { context, audits } = makeContext(db, nowMs);

    await reactivateUser(context, USER_ID, {
      by: 'directory',
      actor: { isSystem: true },
      traceId: 'trace-dir-reactivate',
    });

    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ isActive: true, deactivatedBy: null });
    expect(audits[0]).toMatchObject({
      action: 'sso.user_reactivate',
      isSystem: true,
      details: { by: 'directory', username: 'alice' },
    });
  });
});
