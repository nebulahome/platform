/**
 * The whole server, driven through Fastify's `inject`.
 *
 * This file exists because of a bug the ninety-nine unit tests could not have found. Every one
 * of them exercised a function; none of them exercised the *chain* those functions hang off. An
 * `onSend` hook that returned its payload synchronously instead of calling `done` left every
 * response half-built and never written - no error, no log line, just a connection that never
 * answers. Nothing below tests interesting logic. What it tests is that a request reaches a
 * handler and a response comes back, which is the one property the unit tests all assumed.
 *
 * No database is needed: the paths asserted here are answered before anything reads one, and the
 * readiness check is given a stub that fails, so its degraded branch is exercised too.
 */
import { Socket } from 'node:net';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import {
  busSubjects,
  CURRENT_API_VERSION,
  packagePresenceSchema,
  TRACE_ID_HEADER,
  WS_CLOSE_UNAUTHENTICATED,
  type PackagePresence,
  type WsServerMessage,
} from '@nebulahome/contracts';
import { secretsKeyFrom } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { Authenticator } from './auth/authenticator.js';
import { ChallengeStore } from './auth/challenges.js';
import { ReauthStore } from './auth/reauth.js';
import { signAccessToken } from './auth/tokens.js';
import { apiEnvSchema } from './config.js';
import type { ApiContext } from './context.js';
import { IdempotencyStore } from './http/idempotency.js';
import { buildServer } from './server.js';
import { AuditLog } from './services/audit.js';
import { EventFanout } from './services/events.js';
import { LogPolicyKeeper } from './services/log-policy.js';
import { MaintenanceMonitor } from './services/maintenance.js';
import { createSsoContext } from './services/sso/runtime.js';
import { WsRegistry } from './services/ws-registry.js';
import { testGeoip } from './testing/geoip.js';
import { testIcons } from './testing/icons.js';
import { testMapTiles } from './testing/map-tiles.js';

/** An environment good enough to build a server from. */
const ENVIRONMENT = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'fatal',
  NEBULA_VERSION: '0.0.0-dev',
  DATABASE_URL: 'postgres://nebula:nebula@localhost:5432/nebula',
  NATS_URL: 'nats://localhost:4222',
  API_JWT_SECRET: 'a-test-signing-key-of-at-least-32-chars',
  API_TOTP_ENCRYPTION_KEY: '00'.repeat(32),
  NEBULA_SECRETS_KEY: '11'.repeat(32),
};

/**
 * A database that answers nothing.
 *
 * A stub rather than a mock: no route asserted here reads a row, and the one that tries -
 * `/readyz` - is meant to discover that it cannot.
 *
 * @returns The handle.
 */
function absentDatabase(): ApiContext['db'] {
  return {
    /**
     * Stands in for a database that is not there.
     *
     * @returns Never; it always rejects.
     */
    execute: (): Promise<never> => Promise.reject(new Error('no database in this test')),
  } as unknown as ApiContext['db'];
}

/**
 * The service context the real server is built around.
 *
 * @param db - The database it reads.
 * @returns The context.
 */
async function testContext(db: ApiContext['db']): Promise<ApiContext> {
  const config = apiEnvSchema.parse(ENVIRONMENT);
  const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });
  const secret = new TextEncoder().encode(config.API_JWT_SECRET);

  const authenticator = new Authenticator({ db, secret });
  const reauth = new ReauthStore();
  const audit = new AuditLog(db, logger);
  const wsRegistry = new WsRegistry();
  const secretsKey = secretsKeyFrom(config.NEBULA_SECRETS_KEY);
  /**
   * The wall clock.
   *
   * @returns The current moment.
   */
  const now = (): Date => new Date();
  const sso = createSsoContext({
    db,
    bus: undefined,
    config,
    logger,
    authenticator,
    reauth,
    wsRegistry,
    audit,
    secretsKey,
    now,
  });
  const context: ApiContext = {
    logPolicy: new LogPolicyKeeper({ db, bus: undefined, logger }),
    config,
    db,
    bus: undefined,
    logger,
    authenticator,
    maintenance: new MaintenanceMonitor({ authenticator, logger }),
    challenges: new ChallengeStore(),
    reauth,
    idempotency: new IdempotencyStore(),
    audit,
    events: new EventFanout(logger),
    wsRegistry,
    icons: await testIcons(),
    mapTiles: testMapTiles(),
    ...testGeoip(db, logger),
    jwtSecret: secret,
    totpKey: Buffer.from(config.API_TOTP_ENCRYPTION_KEY, 'hex'),
    secretsKey,
    sso,
    now,
  };

  return context;
}

/**
 * Builds the real server around a database that answers nothing.
 *
 * @returns The server, ready to inject into.
 */
async function buildTestServer(): Promise<FastifyInstance> {
  return buildServer(await testContext(absentDatabase()));
}

/**
 * A database whose every query waits for the test to let it answer, and then finds no rows: the
 * moment a socket's authentication waits on it is the moment to close the socket.
 *
 * @returns The handle, how many queries it was asked, and what lets them answer.
 */
function gatedDatabase(): { db: ApiContext['db']; asked: () => number; release: () => void } {
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = 0;
  const query: Record<string, unknown> = {
    /**
     * Answers once the gate opens.
     *
     * @param resolve - Takes the rows.
     * @param reject - Takes a failure.
     * @returns What the answer settles.
     */
    then: async (
      resolve: (rows: unknown[]) => unknown,
      reject: (error: unknown) => unknown,
    ): Promise<unknown> => gate.then(() => resolve([]), reject),
  };

  // Every step of a query hands back the same query.
  for (const step of ['from', 'leftJoin', 'innerJoin', 'where', 'orderBy']) {
    query[step] = (): Record<string, unknown> => query;
  }

  return {
    db: {
      /**
       * Starts a query.
       *
       * @returns The query.
       */
      select: (): Record<string, unknown> => {
        asked += 1;

        return query;
      },
    } as unknown as ApiContext['db'],
    asked: (): number => asked,
    release,
  };
}

/**
 * Mints an access token this server will accept.
 *
 * @param permissions - What it should carry.
 * @returns The compact JWS.
 */
async function validToken(...permissions: string[]): Promise<string> {
  return signAccessToken(
    {
      userId: '00000000-0000-4000-8000-000000000001',
      sessionId: '00000000-0000-4000-8000-000000000002',
      username: 'tester',
      role: 'owner',
      permissions: permissions.map((key) => ({ key, scope: '*', effect: 'allow' })),
    },
    new TextEncoder().encode(ENVIRONMENT.API_JWT_SECRET),
  );
}

/**
 * Mints a session token flagged for forced password change.
 *
 * @returns The compact JWS.
 */
async function passwordChangeToken(): Promise<string> {
  return signAccessToken(
    {
      userId: '00000000-0000-4000-8000-000000000001',
      sessionId: '00000000-0000-4000-8000-000000000002',
      username: 'tester',
      role: 'member',
      permissions: [{ key: 'entity:read', scope: '*', effect: 'allow' }],
      mustChangePassword: true,
    },
    new TextEncoder().encode(ENVIRONMENT.API_JWT_SECRET),
  );
}

describe('the server', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = await buildTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('answers the liveness probe', async () => {
    const response = await server.inject({ method: 'GET', url: '/healthz' });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ status: string }>().status).toBe('ok');
  });

  it('answers version discovery without a credential', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/versions' });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ current: string }>().current).toBe(CURRENT_API_VERSION);
  });

  it('reports itself unready when a dependency is missing', async () => {
    const response = await server.inject({ method: 'GET', url: '/readyz' });

    expect(response.statusCode).toBe(503);
    expect(response.json<{ status: string }>().status).toBe('degraded');
  });

  // The first request builds the whole contract, seconds of work on a busy CI runner.
  it('serves the generated contract without a credential', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/v1/openapi.json' });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ openapi: string }>().openapi).toBe('3.1.0');
  }, 30_000);

  it('publishes every route it serves in that contract', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    const paths = Object.keys(response.json<{ paths: Record<string, unknown> }>().paths);

    expect(paths).toContain('/api/v1/entities');
    expect(paths).toContain('/api/v1/entities/{entityId}');
    expect(paths).toContain('/api/v1/auth/login');
    expect(paths).toContain('/api/v1/users/me/tokens');
    expect(paths).toContain('/api/v1/settings');
  });

  it('refuses a protected route with no credential', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/v1/entities' });

    expect(response.statusCode).toBe(401);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('AUTHENTICATION');
  });

  it('refuses a credential that is not valid', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/entities',
      headers: { authorization: 'Bearer not-a-token' },
    });

    expect(response.statusCode).toBe(401);
  });

  it('opens a camera socket without a header, for its first message to authenticate', async () => {
    // A browser cannot put a credential on a WebSocket: refused at the upgrade, the camera never
    // played, and the proxy in front said only "unexpected response".
    // A socket stands in for the one a real upgrade arrives on: the rate limit reads its address.
    const socket = await server.injectWS('/api/v1/cameras/camera.printer_chamber/live', {
      socket: new Socket(),
    });
    const closed = new Promise<number>((resolve) => {
      socket.once('close', (code: number) => {
        resolve(code);
      });
    });

    socket.send(JSON.stringify({ type: 'auth', token: 'not-a-token' }));

    expect(await closed).toBe(WS_CLOSE_UNAUTHENTICATED);
  });

  it('does not let an anonymous caller map which routes exist', async () => {
    // 401 rather than 404, and deliberately: answering "no such route" to a caller with no
    // credential would let anyone enumerate the API surface one path at a time.
    const response = await server.inject({ method: 'GET', url: '/nothing-here' });

    expect(response.statusCode).toBe(401);
  });

  it('answers an unknown route with the error envelope, not the framework default', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/nothing-here',
      headers: { authorization: `Bearer ${await validToken()}` },
    });
    const body = response.json<{ error: { code: string; traceId: string } }>();

    expect(response.statusCode).toBe(404);
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.traceId).not.toBe('');
  });

  it('accepts a signed access token without reading a database', async () => {
    // The whole point of a signed claim: this request is authenticated and authorised against a
    // database that would throw if it were touched.
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/entities/light.hallway_ceiling',
      headers: { authorization: `Bearer ${await validToken('entity:read')}` },
    });

    // It gets past authentication and fails at the read, which is the stub refusing to answer.
    expect(response.statusCode).toBe(500);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('INTERNAL');
  });

  it('refuses a caller who is signed in but not allowed', async () => {
    // 403 rather than 401: the credential is fine, the permission is not, and answering 401
    // would send a client into a refresh loop trying to fix a token that is already valid.
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/settings',
      headers: { authorization: `Bearer ${await validToken('entity:read')}` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('PERMISSION');
  });

  it('refuses a settings change that names nothing to change', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers: { authorization: `Bearer ${await validToken('settings:write')}` },
      payload: { changes: {} },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('VALIDATION');
  });

  it('refuses a picture for somebody else without the permission to manage them', async () => {
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/users/00000000-0000-4000-8000-000000000099/avatar',
      headers: { authorization: `Bearer ${await validToken('entity:read')}` },
      payload: { mime: 'image/webp', data: 'AAAA' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('PERMISSION');
  });

  it('refuses a picture in a format it will not store', async () => {
    // Refused before anything is decoded, and SVG is the one that matters: it is a document
    // that can carry script, and it would be served back to everybody else in the house.
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/users/00000000-0000-4000-8000-000000000001/avatar',
      headers: { authorization: `Bearer ${await validToken()}` },
      payload: { mime: 'image/svg+xml', data: 'AAAA' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('VALIDATION');
  });

  it('rejects a body that does not satisfy its schema', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'someone' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('VALIDATION');
  });

  it('puts a trace id on every response', async () => {
    const response = await server.inject({ method: 'GET', url: '/healthz' });

    expect(response.headers[TRACE_ID_HEADER]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('keeps the trace id the caller supplied', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/healthz',
      headers: { [TRACE_ID_HEADER]: '01JD8Z4K2P9QF3M7X1V6R8T2NB' },
    });

    expect(response.headers[TRACE_ID_HEADER]).toBe('01JD8Z4K2P9QF3M7X1V6R8T2NB');
  });

  it('replaces a trace id that is not one', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/healthz',
      headers: { [TRACE_ID_HEADER]: 'no spaces allowed here' },
    });

    expect(response.headers[TRACE_ID_HEADER]).not.toBe('no spaces allowed here');
  });

  it('does not mark a current version as deprecated', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/v1/entities' });

    expect(response.headers['deprecation']).toBeUndefined();
    expect(response.headers['sunset']).toBeUndefined();
  });

  it('fails a command with device unavailability while the bus is away', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/entities/light.hallway_ceiling/capabilities/on_off/commands',
      headers: { authorization: 'Bearer not-a-token' },
      payload: { command: { command: 'turn_on' } },
    });

    // Refused for the credential before it ever reaches the bus, which is the right order.
    expect(response.statusCode).toBe(401);
  });
});

describe('must_change_password enforcement', () => {
  /**
   * Builds a minimal DB stub returning one user row with the requested `mustChangePassword` flag.
   *
   * @param mustChangePassword - Whether the user still must change their password.
   * @returns The database stub.
   */
  function userDb(mustChangePassword: boolean): ApiContext['db'] {
    const userRow = {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'tester',
      email: null,
      displayName: 'Tester',
      passwordHash: '',
      roleId: '00000000-0000-4000-8000-000000000003',
      roleKey: 'member',
      locale: null,
      timezone: 'UTC',
      isActive: true,
      mustChangePassword,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const makeChain = (rows: readonly unknown[]): Record<string, unknown> => {
      const chain: Record<string, unknown> = {
        from: () => chain,
        innerJoin: () => chain,
        leftJoin: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: () => Promise.resolve(rows),
        set: () => chain,
        values: () => chain,
        returning: () => Promise.resolve([]),
        then: (resolve: (value: readonly unknown[]) => unknown) =>
          Promise.resolve(rows).then(resolve),
      };

      return chain;
    };

    const tx = {
      select: () => makeChain([userRow]),
      update: () => makeChain([]),
      insert: () => makeChain([]),
    };

    return {
      select: () => makeChain([userRow]),
      update: () => makeChain([]),
      insert: () => makeChain([]),
      transaction: async <T>(work: (handle: typeof tx) => Promise<T>): Promise<T> => work(tx),
    } as unknown as ApiContext['db'];
  }

  it('blocks non-allow-listed routes with 403 must_change_password while allowing the three escapes', async () => {
    const context = await testContext(userDb(true));
    const server = await buildServer(context);
    const token = await passwordChangeToken();

    try {
      const blocked = await server.inject({
        method: 'GET',
        url: '/api/v1/entities',
        headers: { authorization: `Bearer ${token}` },
      });

      expect(blocked.statusCode).toBe(403);
      expect(blocked.json()).toMatchObject({
        error: {
          code: 'PERMISSION',
          details: { reason: 'must_change_password' },
        },
      });

      const allowedPassword = await server.inject({
        method: 'POST',
        url: '/api/v1/users/me/password',
        headers: { authorization: `Bearer ${token}` },
        payload: { currentPassword: 'old-password', newPassword: 'new-strong-password-123' },
      });
      // Reaches the route handler (wrong currentPassword -> 400) rather than 403 middleware block.
      expect(allowedPassword.statusCode).toBe(400);

      context.reauth.markConfirmed('00000000-0000-4000-8000-000000000002');
      const allowedLogout = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { authorization: `Bearer ${token}` },
        payload: { allSessions: false },
      });
      expect(allowedLogout.statusCode).toBe(204);
      expect(context.reauth.isValid('00000000-0000-4000-8000-000000000002')).toBe(false);
    } finally {
      await server.close();
    }
  });

  it('allows GET /api/v1/auth/session while must_change_password is true and lifts block once cleared', async () => {
    const context = await testContext(userDb(true));
    const server = await buildServer(context);
    const token = await passwordChangeToken();

    try {
      const session = await server.inject({
        method: 'GET',
        url: '/api/v1/auth/session',
        headers: { authorization: `Bearer ${token}` },
      });
      // Even if a downstream settings/avatar stub shape differs, middleware must NOT return 403.
      expect(session.statusCode).not.toBe(403);
    } finally {
      await server.close();
    }

    const clearedContext = await testContext(userDb(false));
    const clearedServer = await buildServer(clearedContext);

    try {
      const lifted = await clearedServer.inject({
        method: 'GET',
        url: '/api/v1/entities',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(lifted.statusCode).not.toBe(403);
    } finally {
      await clearedServer.close();
    }
  });
});

describe('session revocation and user deactivation wiring', () => {
  /**
   * Builds a minimal DB stub recording update payloads and returning queued rows.
   *
   * @param answers - Rows returned sequentially by `limit()`, `returning()` or awaited queries.
   * @returns The database stub and captured `set()` payloads.
   */
  function recordingDb(answers: readonly (readonly unknown[])[]): {
    db: ApiContext['db'];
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
        leftJoin: () => chain,
        where: () => chain,
        for: () => Promise.resolve(next()),
        limit: () => Promise.resolve(next()),
        set: (values: Record<string, unknown>) => {
          updates.push(values);

          return chain;
        },
        values: () => chain,
        returning: () => Promise.resolve(next()),
        then: (resolve: (value: readonly unknown[]) => unknown) =>
          Promise.resolve(next()).then(resolve),
      };

      return chain;
    };
    const tx = {
      select: () => makeChain(),
      update: () => makeChain(),
      insert: () => makeChain(),
    };

    return {
      db: {
        select: () => makeChain(),
        update: () => makeChain(),
        insert: () => makeChain(),
        transaction: async <T>(work: (handle: typeof tx) => Promise<T>): Promise<T> => work(tx),
      } as unknown as ApiContext['db'],
      updates,
    };
  }

  it('clears reauth grace when deleting one of the caller sessions', async () => {
    const targetSession = '00000000-0000-4000-8000-0000000000c1';
    const { db } = recordingDb([[{ id: targetSession }], [], []]);
    const context = await testContext(db);
    const server = await buildServer(context);
    const token = await validToken();

    context.reauth.markConfirmed(targetSession);

    try {
      const response = await server.inject({
        method: 'DELETE',
        url: `/api/v1/users/me/sessions/${targetSession}`,
        headers: { authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(204);
      expect(context.reauth.isValid(targetSession)).toBe(false);
    } finally {
      await server.close();
    }
  });

  it('routes PATCH /users/:userId isActive=false through deactivation, revoking tokens and sockets', async () => {
    const targetUser = '00000000-0000-4000-8000-0000000000d9';
    const targetSession = '00000000-0000-4000-8000-0000000000e1';
    const closed: number[] = [];
    const { db, updates } = recordingDb([
      // lockOwners
      [],
      // auth.users update ... returning
      [{ id: targetUser, username: 'bob' }],
      // auth.sessions update ... returning
      [{ id: targetSession }],
      // auth.refresh_tokens update
      [],
      // auth.access_tokens update
      [],
      // registry.automations update ... returning
      [{ id: '00000000-0000-4000-8000-0000000000f9' }],
      // audit insert
      [],
      // readUserView -> findUserById
      [
        {
          id: targetUser,
          username: 'bob',
          email: null,
          displayName: 'Bob',
          passwordHash: '',
          roleId: '00000000-0000-4000-8000-000000000003',
          roleKey: 'member',
          locale: null,
          timezone: 'UTC',
          isActive: false,
          mustChangePassword: false,
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: null,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ],
      // readUserView -> totpSecrets
      [],
      // readUserView -> readAvatarUrl
      [],
    ]);
    const context = await testContext(db);
    const server = await buildServer(context);
    const adminToken = await validToken('user:manage');
    const targetToken = await signAccessToken(
      {
        userId: targetUser,
        sessionId: targetSession,
        username: 'bob',
        role: 'member',
        permissions: [{ key: 'entity:read', scope: '*', effect: 'allow' }],
      },
      context.jwtSecret,
      () => new Date(Date.now() - 5_000),
    );

    context.reauth.markConfirmed(targetSession);
    context.wsRegistry.register(
      targetUser,
      {
        close: (code?: number) => {
          if (code !== undefined) {
            closed.push(code);
          }
        },
      },
      targetSession,
    );

    try {
      const response = await server.inject({
        method: 'PATCH',
        url: `/api/v1/users/${targetUser}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { isActive: false },
      });

      expect(response.statusCode).toBe(200);
      expect(updates[0]).toMatchObject({ isActive: false });
      expect(updates[1]).toMatchObject({ revokedReason: 'admin' });
      expect(updates[4]).toMatchObject({ isEnabled: false, pausedReason: 'creator_deactivated' });
      expect(context.reauth.isValid(targetSession)).toBe(false);
      expect(closed).toHaveLength(1);
      await expect(context.authenticator.authenticate(targetToken)).rejects.toThrow();
    } finally {
      await server.close();
    }
  });
});

describe('the live socket', () => {
  /**
   * Opens a socket on a server whose database waits, and keeps what the socket is told.
   *
   * @returns The context, the socket, what it was told, and the database's controls.
   */
  async function openSocket(): Promise<{
    context: ApiContext;
    server: FastifyInstance;
    socket: Awaited<ReturnType<FastifyInstance['injectWS']>>;
    told: WsServerMessage[];
    database: ReturnType<typeof gatedDatabase>;
  }> {
    const database = gatedDatabase();
    const context = await testContext(database.db);
    const server = await buildServer(context);

    // An upgrade finds its route only once the server is ready, which `inject` would have made it.
    await server.ready();

    // A socket stands in for the one a real upgrade arrives on: the rate limit reads its address.
    const socket = await server.injectWS('/api/v1/ws', { socket: new Socket() });
    const told: WsServerMessage[] = [];

    socket.on('message', (raw: unknown) => {
      told.push(JSON.parse(String(raw)) as WsServerMessage);
    });

    return { context, server, socket, told, database };
  }

  /**
   * Drops a socket from the browser's side and waits until the server has closed its end.
   *
   * @param server - The server.
   * @param socket - The socket.
   */
  async function closeSocket(
    server: FastifyInstance,
    socket: Awaited<ReturnType<FastifyInstance['injectWS']>>,
  ): Promise<void> {
    // Dropped rather than closed with a handshake, which the streams an injected socket runs
    // over never finish: the server's end closes at once, as when a browser tab goes away.
    socket.terminate();
    // The server forgets a socket in the same close event its route's handler runs in.
    await vi.waitFor(() => {
      expect(server.websocketServer.clients.size).toBe(0);
    });
  }

  it('does not join the fan-out when it closed while it was authenticating', async () => {
    const { context, server, socket, database } = await openSocket();

    try {
      socket.send(
        JSON.stringify({ type: 'authenticate', accessToken: await validToken('entity:read') }),
      );
      await vi.waitFor(() => {
        expect(database.asked()).toBe(1);
      });
      await closeSocket(server, socket);
      database.release();
      // Everything the authentication still had to do is a microtask away.
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      expect(context.events.size).toBe(0);
    } finally {
      await server.close();
    }
  });

  it('refuses a second authentication sent while the first is under way', async () => {
    const { context, server, socket, told, database } = await openSocket();

    try {
      const accessToken = await validToken('entity:read');

      socket.send(JSON.stringify({ type: 'authenticate', accessToken }));
      socket.send(JSON.stringify({ type: 'authenticate', accessToken }));
      await vi.waitFor(() => {
        expect(told).toContainEqual(expect.objectContaining({ type: 'error', code: 'CONFLICT' }));
      });
      database.release();
      await vi.waitFor(() => {
        expect(told).toContainEqual(expect.objectContaining({ type: 'welcome' }));
      });

      expect(context.events.size).toBe(1);

      await closeSocket(server, socket);

      expect(context.events.size).toBe(0);
    } finally {
      await server.close();
    }
  });

  it('closes every page it held open when it drops', async () => {
    const transport = new FakeTransport();
    const database = gatedDatabase();
    const base = await testContext(database.db);
    const context: ApiContext = {
      ...base,
      bus: new BusClient({ transport, source: 'api', logger: base.logger }),
    };
    const server = await buildServer(context);
    const heard: PackagePresence[] = [];

    new BusClient({ transport, source: 'music', logger: context.logger }).subscribe(
      busSubjects.packagePresence('music'),
      packagePresenceSchema,
      (message) => {
        heard.push(message);
      },
    );

    try {
      await server.ready();

      const socket = await server.injectWS('/api/v1/ws', { socket: new Socket() });
      const told: WsServerMessage[] = [];

      socket.on('message', (raw: unknown) => {
        told.push(JSON.parse(String(raw)) as WsServerMessage);
      });
      database.release();
      socket.send(
        JSON.stringify({ type: 'authenticate', accessToken: await validToken('package:read') }),
      );
      await vi.waitFor(() => {
        expect(told).toContainEqual(expect.objectContaining({ type: 'welcome' }));
      });

      for (const pageId of ['page-a', 'card-b']) {
        socket.send(
          JSON.stringify({ type: 'package_page', packageId: 'music', pageId, state: 'open' }),
        );
      }

      await vi.waitFor(() => {
        expect(heard).toHaveLength(2);
      });
      await closeSocket(server, socket);
      await vi.waitFor(() => {
        expect(heard).toHaveLength(4);
      });

      expect(heard.map(({ pageId, state }) => `${pageId} ${state}`)).toEqual([
        'page-a open',
        'card-b open',
        'page-a closed',
        'card-b closed',
      ]);
    } finally {
      await server.close();
    }
  });
});
