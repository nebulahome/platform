/**
 * Tests for owner-only SSO admin route RBAC, PAT rejection, re-authentication grace handling,
 * routine approval exemption from password prompts, and OpenAPI publication.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { secretsKeyFrom, sealSecret } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { Authenticator } from '../auth/authenticator.js';
import { ChallengeStore } from '../auth/challenges.js';
import { hashPassword } from '../auth/password.js';
import { ReauthStore } from '../auth/reauth.js';
import { signAccessToken } from '../auth/tokens.js';
import { apiEnvSchema } from '../config.js';
import type { ApiContext } from '../context.js';
import { IdempotencyStore } from '../http/idempotency.js';
import { buildServer } from '../server.js';
import { AuditLog } from '../services/audit.js';
import { EventFanout } from '../services/events.js';
import { MaintenanceMonitor } from '../services/maintenance.js';
import { createSsoContext } from '../services/sso/runtime.js';
import { WsRegistry } from '../services/ws-registry.js';
import { testGeoip } from '../testing/geoip.js';
import { ENVIRONMENT } from '../testing/hub-harness.js';
import { testIcons } from '../testing/icons.js';
import { testMapTiles } from '../testing/map-tiles.js';

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const OWNER_SESSION_ID = '00000000-0000-4000-8000-000000000002';
const PROVIDER_ID = '00000000-0000-4000-8000-000000000201';
const ROLE_MEMBER_ID = '00000000-0000-4000-8000-000000000202';
const IDENTITY_ID = '00000000-0000-4000-8000-000000000203';
const SECRETS_KEY = secretsKeyFrom(ENVIRONMENT.NEBULA_SECRETS_KEY);

/**
 * Builds an active OIDC provider record matching `loadSsoProvider`.
 *
 * @param overrides - Fields to override.
 * @returns Mock provider row.
 */
function providerRow(overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: PROVIDER_ID,
    kind: 'oidc',
    realm: 'https://idp.example.test',
    label: 'Authelia',
    isEnabled: true,
    config: {
      kind: 'oidc',
      issuer: 'https://idp.example.test',
      clientId: 'nebula-oidc',
      clientSecret: sealSecret('client-secret', SECRETS_KEY),
      scopes: ['openid', 'profile', 'email', 'offline_access'],
      groupsClaim: 'groups',
      usernameClaim: 'preferred_username',
      emailClaim: 'email',
      displayNameClaim: 'name',
      customCaPem: null,
      customCaInfo: null,
      isGoogleProvider: false,
      pkceMethod: 'S256',
    },
    publicUrl: 'https://home.example.test',
    defaultAccessPolicy: 'approve',
    defaultRoleId: ROLE_MEMBER_ID,
    allowLocalCredentials: false,
    lastSyncAt: null,
    lastSyncResult: null,
    unreachableSince: null,
    updatedAt: new Date('2026-12-20T10:00:00Z'),
    ...overrides,
  };
}

/**
 * Creates a sequential DB stub.
 *
 * @param answers - Rows returned per awaited query in order.
 * @returns Database stub.
 */
function sequentialDb(answers: readonly (readonly unknown[])[]): ApiContext['db'] {
  let cursor = 0;
  const next = (): readonly unknown[] => {
    const rows = answers[cursor] ?? [];
    cursor += 1;

    return rows;
  };
  const makeChain = (): Record<string, unknown> => {
    const chain: Record<string, unknown> = {
      from: () => chain,
      innerJoin: () => chain,
      leftJoin: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => Promise.resolve(next()),
      set: () => chain,
      values: () => chain,
      returning: () => Promise.resolve(next()),
      then: (resolve: (value: readonly unknown[]) => unknown) =>
        Promise.resolve(next()).then(resolve),
    };

    return chain;
  };
  const tx = {
    select: () => makeChain(),
    insert: () => makeChain(),
    update: () => makeChain(),
    delete: () => makeChain(),
  };

  return {
    select: () => makeChain(),
    insert: () => makeChain(),
    update: () => makeChain(),
    delete: () => makeChain(),
    transaction: async <T>(work: (handle: typeof tx) => Promise<T>): Promise<T> => work(tx),
  } as unknown as ApiContext['db'];
}

/**
 * Mints a signed session token for a specific role.
 *
 * @param role - Role key (`owner`, `admin`, `member`, etc.).
 * @param permissions - Granted permission keys.
 * @returns Authorization header value.
 */
async function roleBearer(role: string, ...permissions: string[]): Promise<string> {
  const token = await signAccessToken(
    {
      userId: OWNER_ID,
      sessionId: OWNER_SESSION_ID,
      username: role,
      role,
      permissions: permissions.map((key) => ({ key, scope: '*', effect: 'allow' })),
    },
    new TextEncoder().encode(ENVIRONMENT.API_JWT_SECRET),
  );

  return `Bearer ${token}`;
}

let activeServer: FastifyInstance | undefined;

/**
 * Builds a Fastify server wired with the SSO context and stub DB.
 *
 * @param db - Database stub.
 * @returns Server and context handles.
 */
async function createApp(
  db: ApiContext['db'],
): Promise<{ readonly server: FastifyInstance; readonly context: ApiContext }> {
  const config = apiEnvSchema.parse(ENVIRONMENT);
  const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });
  const jwtSecret = new TextEncoder().encode(config.API_JWT_SECRET);
  const authenticator = new Authenticator({ db, secret: jwtSecret });
  const reauth = new ReauthStore();
  const wsRegistry = new WsRegistry();
  const audit = new AuditLog(db, logger);
  const now = (): Date => new Date('2026-12-20T12:00:00Z');
  const sso = createSsoContext({
    db,
    bus: undefined,
    config,
    logger,
    authenticator,
    reauth,
    wsRegistry,
    audit,
    secretsKey: SECRETS_KEY,
    now,
  });
  const context: ApiContext = {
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
    jwtSecret,
    totpKey: Buffer.from(config.API_TOTP_ENCRYPTION_KEY, 'hex'),
    secretsKey: SECRETS_KEY,
    sso,
    now,
  };
  const server = await buildServer(context);
  activeServer = server;

  return { server, context };
}

afterEach(async () => {
  await activeServer?.close();
  activeServer = undefined;
});

describe('SSO admin route guards and contracts', () => {
  it('rejects admin and member roles even when they hold settings:read and settings:write', async () => {
    const { server } = await createApp(sequentialDb([]));
    const adminHeader = await roleBearer('admin', 'settings:read', 'settings:write');
    const memberHeader = await roleBearer('member', 'settings:read', 'settings:write');

    for (const authHeader of [adminHeader, memberHeader]) {
      const overview = await server.inject({
        method: 'GET',
        url: '/api/v1/sso',
        headers: { authorization: authHeader },
      });
      const updateHybrid = await server.inject({
        method: 'PUT',
        url: '/api/v1/sso/hybrid',
        headers: { authorization: authHeader },
        payload: { allowLocalCredentials: true },
      });
      const approve = await server.inject({
        method: 'POST',
        url: `/api/v1/sso/approvals/${IDENTITY_ID}/decline`,
        headers: { authorization: authHeader },
      });

      expect(overview.statusCode).toBe(403);
      expect(updateHybrid.statusCode).toBe(403);
      expect(approve.statusCode).toBe(403);
    }
  });

  it('rejects an owner personal access token with 401', async () => {
    const db = sequentialDb([
      [
        {
          id: '00000000-0000-4000-8000-0000000000cc',
          userId: OWNER_ID,
          name: 'Owner CLI',
          expiresAt: null,
          revokedAt: null,
        },
      ],
      [
        {
          id: OWNER_ID,
          username: 'owner',
          email: null,
          displayName: 'Owner',
          passwordHash: 'hash',
          roleId: '00000000-0000-4000-8000-000000000009',
          roleKey: 'owner',
          locale: null,
          timezone: 'UTC',
          isActive: true,
          deactivatedBy: null,
          mustChangePassword: false,
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: null,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ],
      [{ key: 'settings:read', scope: '*' }],
      [],
    ]);
    const { server } = await createApp(db);
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/sso',
      headers: { authorization: 'Bearer nbh_owner-personal-access-token' },
    });

    expect(response.statusCode).toBe(401);
  });

  it('returns password_confirmation_required without confirmPassword or grace, then succeeds within grace', async () => {
    const ownerHash = await hashPassword('owner-secret-password');
    const ownerRow = {
      id: OWNER_ID,
      username: 'owner',
      email: null,
      displayName: 'Owner',
      passwordHash: ownerHash,
      roleId: '00000000-0000-4000-8000-000000000009',
      roleKey: 'owner',
      locale: null,
      timezone: 'UTC',
      isActive: true,
      deactivatedBy: null,
      mustChangePassword: false,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const db = sequentialDb([
      [], // audit refusal
      [ownerRow], // confirmPassword -> findUserById
      [providerRow()], // setHybridCredentials(true) -> requireSsoProvider
      [], // update sso_providers
      [], // audit sso.hybrid_update
      [providerRow({ allowLocalCredentials: true })], // getSsoOverview -> loadSsoProvider
      [], // readIdentityCounts
      [], // readHealthBuckets24h
      [providerRow({ allowLocalCredentials: true })], // withinGrace -> setHybridCredentials(false) -> requireSsoProvider
      [], // update sso_providers
      [], // select linkedNonOwners
      [], // audit sso.hybrid_update
      [providerRow({ allowLocalCredentials: false })], // getSsoOverview -> loadSsoProvider
      [], // readIdentityCounts
      [], // readHealthBuckets24h
    ]);
    const { server } = await createApp(db);
    const authHeader = await roleBearer('owner', 'settings:read', 'settings:write');

    const refused = await server.inject({
      method: 'PUT',
      url: '/api/v1/sso/hybrid',
      headers: { authorization: authHeader },
      payload: { allowLocalCredentials: true },
    });

    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({
      error: {
        code: 'PERMISSION',
        details: { reason: 'password_confirmation_required' },
      },
    });

    const confirmed = await server.inject({
      method: 'PUT',
      url: '/api/v1/sso/hybrid',
      headers: { authorization: authHeader },
      payload: { allowLocalCredentials: true, confirmPassword: 'owner-secret-password' },
    });

    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json()).toMatchObject({ allowLocalCredentials: true });

    const withinGrace = await server.inject({
      method: 'PUT',
      url: '/api/v1/sso/hybrid',
      headers: { authorization: authHeader },
      payload: { allowLocalCredentials: false },
    });

    expect(withinGrace.statusCode).toBe(200);
    expect(withinGrace.json()).toMatchObject({ allowLocalCredentials: false });
  });

  it('allows routine decline without confirmPassword and requires confirmPassword for conflict link', async () => {
    const db = sequentialDb([
      [
        {
          id: IDENTITY_ID,
          providerId: PROVIDER_ID,
          externalUsername: 'dana',
          displayName: 'Dana',
        },
      ], // declineIdentity update returning
      [], // audit sso.identity_exclude
      [], // confirmPassword refusal audit
    ]);
    const { server } = await createApp(db);
    const authHeader = await roleBearer('owner', 'settings:read', 'settings:write');

    const declined = await server.inject({
      method: 'POST',
      url: `/api/v1/sso/approvals/${IDENTITY_ID}/decline`,
      headers: { authorization: authHeader },
    });

    expect(declined.statusCode).toBe(204);

    const conflictLink = await server.inject({
      method: 'POST',
      url: `/api/v1/sso/approvals/${IDENTITY_ID}/approve`,
      headers: { authorization: authHeader },
      payload: { conflictResolution: 'link', linkUserId: '00000000-0000-4000-8000-000000000255' },
    });

    expect(conflictLink.statusCode).toBe(403);
    expect(conflictLink.json()).toMatchObject({
      error: {
        code: 'PERMISSION',
        details: { reason: 'password_confirmation_required' },
      },
    });
  });

  it('publishes all public and admin SSO routes in OpenAPI', async () => {
    const { server } = await createApp(sequentialDb([]));
    const response = await server.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    const paths = Object.keys(response.json<{ paths: Record<string, unknown> }>().paths);

    expect(response.statusCode).toBe(200);
    for (const expectedPath of [
      '/api/v1/auth/methods',
      '/api/v1/auth/sso/start',
      '/api/v1/auth/sso/callback',
      '/api/v1/auth/sso/complete',
      '/api/v1/sso',
      '/api/v1/sso/connection',
      '/api/v1/sso/test-connection',
      '/api/v1/sso/test-sign-in/start',
      '/api/v1/sso/test-sign-in/{flowId}',
      '/api/v1/sso/ldap/preview',
      '/api/v1/sso/match-preview',
      '/api/v1/sso/activate',
      '/api/v1/sso/switch',
      '/api/v1/sso/access',
      '/api/v1/sso/roles',
      '/api/v1/sso/hybrid',
      '/api/v1/sso/sync',
      '/api/v1/sso/activity',
      '/api/v1/sso/turn-off/preview',
      '/api/v1/sso/turn-off',
      '/api/v1/sso/approvals',
      '/api/v1/sso/approvals/{identityId}/approve',
      '/api/v1/sso/approvals/{identityId}/decline',
      '/api/v1/sso/approvals/bulk',
      '/api/v1/sso/declined',
      '/api/v1/sso/declined/{identityId}',
      '/api/v1/sso/relink',
      '/api/v1/users/me/local-password',
      '/api/v1/users/merge/preview',
      '/api/v1/users/merge',
      '/api/v1/users/{userId}/link-sso',
      '/api/v1/users/{userId}/unlink-sso',
      '/api/v1/users/{userId}/local-password',
      '/api/v1/users/{userId}/reset-password',
      '/api/v1/users/{userId}/two-factor',
      '/api/v1/users/{userId}/sign-out',
      '/api/v1/users/{userId}/transfer-automations',
    ]) {
      expect(paths).toContain(expectedPath);
    }
  }, 30_000);
});
