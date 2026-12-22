/**
 * Tests for public SSO discovery, OIDC redirect/callback scrubbing, browser-bound completion,
 * outage blocking, and LDAP/anti-enumeration login behavior.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { secretsKeyFrom, sealSecret } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { Authenticator } from '../auth/authenticator.js';
import { ChallengeStore } from '../auth/challenges.js';
import { hashPassword } from '../auth/password.js';
import type * as PasswordModule from '../auth/password.js';
import { ReauthStore } from '../auth/reauth.js';
import { signAccessToken } from '../auth/tokens.js';
import { apiEnvSchema } from '../config.js';
import type { ApiContext } from '../context.js';
import { loggedPath } from '../http/errors.js';
import { IdempotencyStore } from '../http/idempotency.js';
import { buildServer } from '../server.js';
import { AuditLog } from '../services/audit.js';
import { EventFanout } from '../services/events.js';
import { LogPolicyKeeper } from '../services/log-policy.js';
import { MaintenanceMonitor } from '../services/maintenance.js';
import { sha256Hex } from '../services/sso/crypto.js';
import { createSsoContext } from '../services/sso/runtime.js';
import { WsRegistry } from '../services/ws-registry.js';
import { testGeoip } from '../testing/geoip.js';
import { ENVIRONMENT } from '../testing/hub-harness.js';
import { testIcons } from '../testing/icons.js';
import { testMapTiles } from '../testing/map-tiles.js';

vi.mock('../auth/password.js', async (importOriginal) => ({
  ...(await importOriginal<typeof PasswordModule>()),
  verifyAgainstDecoy: () => Promise.resolve(false),
}));

const PROVIDER_ID = '00000000-0000-4000-8000-000000000101';
const ROLE_MEMBER_ID = '00000000-0000-4000-8000-000000000102';
const USER_ID = '00000000-0000-4000-8000-000000000103';
const SECRETS_KEY = secretsKeyFrom(ENVIRONMENT.NEBULA_SECRETS_KEY);

/**
 * Builds an active OIDC provider row matching `loadSsoProvider`.
 *
 * @param overrides - Fields to override.
 * @returns Mock provider row.
 */
function oidcProviderRow(
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: PROVIDER_ID,
    kind: 'oidc',
    realm: 'https://idp.example.test',
    label: 'Authelia',
    isEnabled: true,
    config: {
      kind: 'oidc',
      issuer: 'https://idp.example.test',
      clientId: 'nebula-client',
      clientSecret: sealSecret('super-secret-value', SECRETS_KEY),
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
 * Builds an active LDAP provider row matching `loadSsoProvider`.
 *
 * @param overrides - Fields to override.
 * @returns Mock provider row.
 */
function ldapProviderRow(
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: PROVIDER_ID,
    kind: 'ldap',
    realm: 'dc=example,dc=test',
    label: 'Family LDAP',
    isEnabled: true,
    config: {
      kind: 'ldap',
      preset: 'openldap',
      serverUrl: 'ldaps://ldap.example.test:636',
      security: 'ldaps',
      bindDn: 'cn=readonly,dc=example,dc=test',
      bindPassword: sealSecret('bind-secret-value', SECRETS_KEY),
      baseDn: 'dc=example,dc=test',
      userSearchBase: null,
      groupSearchBase: null,
      userFilter: '(objectClass=inetOrgPerson)',
      groupFilter: '(objectClass=groupOfNames)',
      nestedGroups: false,
      attributes: {
        externalId: 'entryUUID',
        username: 'uid',
        email: 'mail',
        displayName: 'cn',
        groups: 'memberOf',
        avatar: null,
      },
      customCaPem: null,
      customCaInfo: null,
      hint: 'Use your family directory username',
    },
    publicUrl: null,
    defaultAccessPolicy: 'blocked',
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
 * Builds a sequential DB stub supporting `select`, `insert`, `update`, and `transaction`.
 *
 * @param answers - Rows returned sequentially for each awaited query.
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

let activeServer: FastifyInstance | undefined;

/**
 * Stands up a Fastify server wired with a controllable clock and DB stub.
 *
 * @param db - Stub database handle.
 * @param nowDate - Fixed clock timestamp.
 * @returns Server and context references.
 */
async function createTestApp(
  db: ApiContext['db'],
  nowDate = new Date('2026-12-20T12:00:00Z'),
): Promise<{ readonly server: FastifyInstance; readonly context: ApiContext }> {
  const config = apiEnvSchema.parse(ENVIRONMENT);
  const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });
  const jwtSecret = new TextEncoder().encode(config.API_JWT_SECRET);
  const authenticator = new Authenticator({ db, secret: jwtSecret });
  const reauth = new ReauthStore(() => nowDate.getTime());
  const wsRegistry = new WsRegistry();
  const audit = new AuditLog(db, logger);
  const now = (): Date => nowDate;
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
    logPolicy: new LogPolicyKeeper({ db, bus: undefined, logger }),
    config,
    db,
    bus: undefined,
    logger,
    authenticator,
    maintenance: new MaintenanceMonitor({ authenticator, logger }),
    challenges: new ChallengeStore(() => nowDate.getTime()),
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

describe('public SSO routes', () => {
  it('GET /auth/methods returns local-only when SSO is not configured', async () => {
    const { server } = await createTestApp(sequentialDb([[]]));
    const response = await server.inject({ method: 'GET', url: '/api/v1/auth/methods' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ local: true, sso: null });
  });

  it('GET /auth/methods returns public OIDC button metadata without secrets', async () => {
    const { server } = await createTestApp(sequentialDb([[oidcProviderRow()]]));
    const response = await server.inject({ method: 'GET', url: '/api/v1/auth/methods' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      local: true,
      sso: {
        kind: 'oidc',
        label: 'Authelia',
        isReachable: true,
        buttonVisible: true,
      },
    });
    expect(response.body).not.toContain('super-secret-value');
    expect(response.body).not.toContain('nebula-client');
  });

  it('GET /auth/methods returns ldapHint and hides button for LDAP', async () => {
    const { server } = await createTestApp(sequentialDb([[ldapProviderRow()]]));
    const response = await server.inject({ method: 'GET', url: '/api/v1/auth/methods' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      local: true,
      sso: {
        kind: 'ldap',
        label: 'Family LDAP',
        isReachable: true,
        buttonVisible: false,
      },
      ldapHint: 'Use your family directory username',
    });
    expect(response.body).not.toContain('bind-secret-value');
  });

  it('POST /auth/sso/start refuses when provider is in outage past 5-minute grace', async () => {
    const now = new Date('2026-12-20T12:10:00Z');
    const outageSince = new Date('2026-12-20T12:00:00Z');
    const { server } = await createTestApp(
      sequentialDb([[oidcProviderRow({ unreachableSince: outageSince })]]),
      now,
    );
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/sso/start',
      payload: {
        browserTokenHash: sha256Hex('a'.repeat(40)),
        returnTo: '/settings',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: 'AUTHENTICATION',
        details: { reason: 'provider_unreachable' },
      },
    });
  });

  it('GET /auth/sso/callback scrubs query secrets and redirects with generic error on bad state', async () => {
    const { server } = await createTestApp(sequentialDb([[oidcProviderRow()]]));
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/sso/callback?code=secret-auth-code&state=invalid-state&iss=https://idp.example.test',
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('/sign-in/sso?error=sso_error');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(loggedPath('/api/v1/auth/sso/callback?code=secret-auth-code&state=xyz')).toBe(
      '/api/v1/auth/sso/callback',
    );
  });

  it('POST /auth/sso/complete rejects invalid browserToken with 401 and does not consume flow', async () => {
    const db = sequentialDb([
      [], // audit failure for invalid browserToken
      [oidcProviderRow()], // loadSsoProvider for valid flow
      [], // audit sso.login_failure for provider error outcome
    ]);
    const { server, context } = await createTestApp(db);
    const realToken = 'b'.repeat(48);
    context.sso.flows.saveCompleted({
      flowId: 'flow-abc',
      mode: 'login',
      browserTokenHash: sha256Hex(realToken),
      returnTo: '/settings',
      error: { reason: 'sso_error', message: 'Denied by provider' },
    });

    const wrong = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/sso/complete',
      payload: { flowId: 'flow-abc', browserToken: 'c'.repeat(48) },
    });

    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toMatchObject({
      error: { code: 'AUTHENTICATION', details: { reason: 'sso_error' } },
    });

    const valid = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/sso/complete',
      payload: { flowId: 'flow-abc', browserToken: realToken },
    });

    expect(valid.statusCode).toBe(200);
    expect(valid.json()).toEqual({
      status: 'outcome',
      reason: 'sso_error',
      message: 'Denied by provider',
    });
  });

  it('POST /auth/login returns uniform error (never "Use SSO instead") for SSO-only user', async () => {
    const userRow = {
      id: USER_ID,
      username: 'alice',
      email: 'alice@example.test',
      displayName: 'Alice',
      passwordHash: '',
      roleId: ROLE_MEMBER_ID,
      roleKey: 'member',
      locale: null,
      timezone: 'UTC',
      isActive: true,
      deactivatedBy: null,
      mustChangePassword: false,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
    };
    const identityRow = {
      id: '00000000-0000-4000-8000-000000000199',
      externalId: 'sub-alice',
      status: 'linked',
      providerRefreshToken: null,
    };
    const db = sequentialDb([
      [userRow], // findUserByUsername
      [oidcProviderRow()], // loadSsoProvider
      [identityRow], // findUserSsoIdentityForProvider
      [{ failedLoginCount: 1, lockedUntil: null }], // recordLoginFailure
      [], // audit insert
    ]);
    const { server } = await createTestApp(db);

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'alice', password: 'wrong-password' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.body.toLowerCase()).not.toContain('use sso');
    expect(response.json()).toMatchObject({
      error: {
        code: 'AUTHENTICATION',
        message: 'Username or password is not correct',
      },
    });
  });

  it('POST /auth/login refuses SSO-linked non-owner with provider_unreachable during outage', async () => {
    const now = new Date('2026-12-20T12:10:00Z');
    const outageSince = new Date('2026-12-20T12:00:00Z');
    const userRow = {
      id: USER_ID,
      username: 'bob',
      email: 'bob@example.test',
      displayName: 'Bob',
      passwordHash: '$argon2id$dummy',
      roleId: ROLE_MEMBER_ID,
      roleKey: 'member',
      locale: null,
      timezone: 'UTC',
      isActive: true,
      deactivatedBy: null,
      mustChangePassword: false,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
    };
    const identityRow = {
      id: '00000000-0000-4000-8000-000000000198',
      externalId: 'sub-bob',
      status: 'linked',
      providerRefreshToken: null,
    };
    const db = sequentialDb([
      [userRow],
      [oidcProviderRow({ unreachableSince: outageSince, allowLocalCredentials: true })],
      [identityRow],
      [],
    ]);
    const { server } = await createTestApp(db, now);

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'bob', password: 'correct-hybrid-password' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: 'AUTHENTICATION',
        details: { reason: 'provider_unreachable' },
      },
    });
  });

  it('registers all public SSO routes and enforces login rate limiting', async () => {
    const { server } = await createTestApp(sequentialDb(Array.from({ length: 12 }, () => [])));
    const statuses: number[] = [];

    for (let i = 0; i < 11; i += 1) {
      const response = await server.inject({ method: 'GET', url: '/api/v1/auth/methods' });
      statuses.push(response.statusCode);
    }

    expect(statuses.slice(0, 10).every((status) => status === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('POST /auth/sso/start ignores spoofed X-Forwarded-Host and X-Forwarded-Proto from untrusted peers', async () => {
    const db = sequentialDb([[oidcProviderRow({ publicUrl: null })]]);
    const { server, context } = await createTestApp(db);
    const authUrlSpy = vi.spyOn(context.sso.oidc, 'createAuthorizationUrl').mockResolvedValue({
      authorizationUrl: 'https://idp.example.test/authorize',
      flowId: 'flow-test-1',
      expiresAt: new Date('2026-12-20T12:10:00Z'),
    });

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/sso/start',
      remoteAddress: '203.0.113.10',
      headers: {
        host: 'home.local:8080',
        'x-forwarded-host': 'evil.example.test',
        'x-forwarded-proto': 'https',
      },
      payload: {
        browserTokenHash: sha256Hex('d'.repeat(40)),
        returnTo: '/settings',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(authUrlSpy).toHaveBeenCalledOnce();
    expect(authUrlSpy.mock.calls[0]?.[1].redirectUri).toBe(
      'http://home.local:8080/api/v1/auth/sso/callback',
    );
  });

  it('POST /auth/login blocks non-owner relink hybrid users normally and during outage', async () => {
    const now = new Date('2026-12-20T12:10:00Z');
    const outageSince = new Date('2026-12-20T12:00:00Z');
    const hybridUserRow = {
      id: USER_ID,
      username: 'carol',
      email: 'carol@example.test',
      displayName: 'Carol',
      passwordHash: await hashPassword('valid-hybrid-password'),
      roleId: ROLE_MEMBER_ID,
      roleKey: 'member',
      locale: null,
      timezone: 'UTC',
      isActive: true,
      deactivatedBy: null,
      mustChangePassword: false,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
    };
    const relinkIdentity = {
      id: '00000000-0000-4000-8000-000000000197',
      externalId: 'sub-carol',
      status: 'relink',
      providerRefreshToken: null,
    };

    const normalDb = sequentialDb([
      [hybridUserRow],
      [oidcProviderRow({ allowLocalCredentials: true })],
      [relinkIdentity],
      [{ failedLoginCount: 1, lockedUntil: null }],
      [],
    ]);
    const normalApp = await createTestApp(normalDb, now);
    const normalRes = await normalApp.server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'carol', password: 'valid-hybrid-password' },
    });
    expect(normalRes.statusCode).toBe(401);
    expect(normalRes.json()).toMatchObject({
      error: {
        code: 'AUTHENTICATION',
        message: 'Username or password is not correct',
      },
    });
    await normalApp.server.close();
    activeServer = undefined;

    const outageDb = sequentialDb([
      [hybridUserRow],
      [oidcProviderRow({ allowLocalCredentials: true, unreachableSince: outageSince })],
      [relinkIdentity],
      [],
    ]);
    const outageApp = await createTestApp(outageDb, now);
    const outageRes = await outageApp.server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'carol', password: 'valid-hybrid-password' },
    });
    expect(outageRes.statusCode).toBe(401);
    expect(outageRes.json()).toMatchObject({
      error: {
        code: 'AUTHENTICATION',
        details: { reason: 'provider_unreachable' },
      },
    });
  });

  it('POST /auth/login hybrid LDAP fallback uses targeted lookup and returns 401 provider_unreachable on failure', async () => {
    const now = new Date('2026-12-20T12:10:00Z');
    const hybridPassword = 'valid-ldap-hybrid-password';
    const userRow = {
      id: USER_ID,
      username: 'dave',
      email: 'dave@example.test',
      displayName: 'Dave',
      passwordHash: await hashPassword(hybridPassword),
      roleId: ROLE_MEMBER_ID,
      roleKey: 'member',
      locale: null,
      timezone: 'UTC',
      isActive: true,
      deactivatedBy: null,
      mustChangePassword: false,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
    };
    const identityRow = {
      id: '00000000-0000-4000-8000-000000000196',
      externalId: 'ext-dave',
      status: 'linked',
      providerRefreshToken: null,
    };
    const db = sequentialDb([
      [userRow],
      [ldapProviderRow({ allowLocalCredentials: true })],
      [identityRow],
      [], // access groups
      [], // audit
    ]);
    const { server, context } = await createTestApp(db, now);
    vi.spyOn(context.sso.ldap, 'verifyUserCredentials').mockResolvedValue({
      ok: false,
      reason: 'invalid_credentials',
    });
    const listSpy = vi.spyOn(context.sso.ldap, 'listDirectoryUsers');
    const lookupSpy = vi
      .spyOn(context.sso.ldap, 'lookupDirectoryUserByExternalId')
      .mockRejectedValue(new Error('LDAP timeout'));

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'dave', password: hybridPassword },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: 'AUTHENTICATION',
        details: { reason: 'provider_unreachable' },
      },
    });
    expect(lookupSpy).toHaveBeenCalledOnce();
    expect(listSpy).not.toHaveBeenCalled();
  });

  it('POST /auth/refresh revokes non-owner SSO session during outage and rejects its access token immediately', async () => {
    const now = new Date('2026-12-20T12:10:00Z');
    const outageSince = new Date('2026-12-20T12:00:00Z');
    const sessionId = '00000000-0000-4000-8000-000000000188';
    const refreshRow = {
      id: '00000000-0000-4000-8000-000000000189',
      sessionId,
      userId: USER_ID,
      issuedAt: new Date('2026-12-20T11:50:00Z'),
      expiresAt: new Date('2026-12-21T12:00:00Z'),
      usedAt: null,
      revokedAt: null,
      sessionRevokedAt: null,
      sessionExpiresAt: new Date('2026-12-21T12:00:00Z'),
      authMethod: 'oidc',
    };
    const userRow = {
      id: USER_ID,
      username: 'eve',
      email: 'eve@example.test',
      displayName: 'Eve',
      passwordHash: '',
      roleId: ROLE_MEMBER_ID,
      roleKey: 'member',
      locale: null,
      timezone: 'UTC',
      isActive: true,
      deactivatedBy: null,
      mustChangePassword: false,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
    };
    const identityRow = {
      id: '00000000-0000-4000-8000-000000000195',
      externalId: 'sub-eve',
      status: 'linked',
      providerRefreshToken: null,
    };
    const db = sequentialDb([
      [refreshRow], // findRefreshToken
      [userRow], // findUserById
      [oidcProviderRow({ unreachableSince: outageSince })], // loadSsoProvider
      [identityRow], // findUserSsoIdentityForProvider
      [], // revokeSession update sessions
      [], // revokeSession update refresh_tokens
    ]);
    const { server, context } = await createTestApp(db, now);
    const closeSpy = vi.fn();
    context.wsRegistry.register(USER_ID, { close: closeSpy }, sessionId);
    context.reauth.markConfirmed(sessionId);

    const token = await signAccessToken(
      {
        userId: USER_ID,
        sessionId,
        username: 'eve',
        role: 'member',
        permissions: [],
      },
      context.jwtSecret,
      () => now,
    );

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: 'r'.repeat(40) },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: 'AUTHENTICATION',
        details: { reason: 'provider_unreachable' },
      },
    });
    expect(context.reauth.isValid(sessionId)).toBe(false);
    expect(closeSpy).toHaveBeenCalledOnce();
    await expect(context.authenticator.authenticate(token)).rejects.toThrow();
  });
});
