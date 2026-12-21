/**
 * End-to-end OIDC integration tests against real PostgreSQL, real Fastify routes, and an
 * ephemeral `127.0.0.1` HTTPS mock identity provider signed by a pure-Node Root CA.
 *
 * Needs the development stack: `pnpm infra:up` and `pnpm db:migrate`. Every row created for the
 * run is cleaned up afterwards.
 */
import { randomUUID } from 'node:crypto';

import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  SSO_FRESH_LOGIN_SECONDS,
  SSO_UNREACHABLE_GRACE_SECONDS,
  authMethodsResponseSchema,
  authenticatedResponseSchema,
  ssoActivityResponseSchema,
  ssoCompleteResponseSchema,
  ssoStartResponseSchema,
  ssoTestSignInResultSchema,
  ssoTestSignInStartResponseSchema,
} from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';

import { randomToken, sha256Hex } from '@/services/sso/crypto.js';

import {
  cleanupSso,
  cleanupTestUsers,
  createSsoTestHarness,
  createTestClock,
  createTestUser,
  roleIdByKey,
  startMockOidcServer,
  type MockOidcProfile,
  type MockOidcServer,
  type SsoTestHarness,
} from './sso-test-helpers.js';

const slug = randomUUID().slice(0, 8);
const OWNER_USER = `oidc-own-${slug}`;
const OWNER_PASS = 'Owner-Local-Pass-9876!';
const LOCAL_CONFLICT_EMAIL = `conflict-${slug}@example.test`;
const PUBLIC_URL = 'https://nebula.example.test';

const errorPayloadSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

let oidcServer: MockOidcServer;
let harness: SsoTestHarness;
let ownerId = '';
let ownerToken = '';
let localConflictUserId = '';
let createdUserIds: string[] = [];
let adminRoleId = '';
let memberRoleId = '';
let ownerRoleId = '';

/**
 * Executes a full browser-style OIDC login (`start` -> `callback` -> `complete`).
 *
 * @param profile - Claims issued by the mock IdP for this sign-in.
 * @param returnTo - Optional post-login path.
 * @returns Start flow id, callback redirect location, browser token, and completion response.
 */
async function runOidcLogin(
  profile: MockOidcProfile,
  returnTo = '/dashboards',
): Promise<{
  readonly flowId: string;
  readonly state: string;
  readonly callbackLocation: string;
  readonly browserToken: string;
  readonly status: number;
  readonly body: unknown;
}> {
  oidcServer.setNextProfile(profile);
  const browserToken = randomToken(32);
  const startRes = await harness.request({
    method: 'POST',
    path: '/auth/sso/start',
    payload: { browserTokenHash: sha256Hex(browserToken), returnTo },
  });

  expect(startRes.status).toBe(200);
  const started = ssoStartResponseSchema.parse(startRes.body);
  const authUrl = new URL(started.authorizationUrl);
  const state = authUrl.searchParams.get('state') ?? '';
  const nonce = authUrl.searchParams.get('nonce') ?? '';

  expect(state.length).toBeGreaterThan(20);
  expect(nonce.length).toBeGreaterThan(20);
  oidcServer.recordNonce(nonce);

  const callbackRes = await harness.server.inject({
    method: 'GET',
    url: `/api/v1/auth/sso/callback?code=auth-code-${slug}&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(oidcServer.issuer)}`,
    headers: { 'x-forwarded-for': harness.nextIp() },
  });

  expect(callbackRes.statusCode).toBe(302);
  const callbackLocation = callbackRes.headers.location ?? '';
  const redirectUrl = new URL(callbackLocation, PUBLIC_URL);
  const flowId = redirectUrl.searchParams.get('flow') ?? '';

  expect(flowId).toBe(started.flowId);
  expect(callbackLocation).not.toContain('access_token');
  expect(callbackLocation).not.toContain('id_token');
  expect(callbackLocation).not.toContain('refresh_token');

  const completeRes = await harness.request({
    method: 'POST',
    path: '/auth/sso/complete',
    payload: { flowId, browserToken },
  });

  return {
    flowId,
    state,
    callbackLocation,
    browserToken,
    status: completeRes.status,
    body: completeRes.body,
  };
}

beforeAll(async () => {
  oidcServer = await startMockOidcServer();
  harness = await createSsoTestHarness({
    applicationName: 'api-sso-oidc-test',
    clock: createTestClock(),
  });
  await cleanupSso(harness.db);

  adminRoleId = await roleIdByKey(harness.db, 'admin');
  memberRoleId = await roleIdByKey(harness.db, 'member');
  ownerRoleId = await roleIdByKey(harness.db, 'owner');

  ownerId = await createTestUser(harness.db, {
    username: OWNER_USER,
    displayName: 'OIDC Owner',
    email: `owner-${slug}@example.test`,
    password: OWNER_PASS,
    roleKey: 'owner',
  });
  localConflictUserId = await createTestUser(harness.db, {
    username: `loc-conf-${slug}`,
    displayName: 'Local Conflict',
    email: LOCAL_CONFLICT_EMAIL,
    password: 'Local-Conflict-Pass-1234!',
    roleKey: 'member',
  });
  createdUserIds = [ownerId, localConflictUserId];

  const ownerAuth = await harness.login(OWNER_USER, OWNER_PASS);
  ownerToken = ownerAuth.tokens.accessToken;
});

afterAll(async () => {
  const ssoUsers = await harness.db
    .select({ id: schema.auth.users.id })
    .from(schema.auth.users)
    .where(
      inArray(schema.auth.users.username, [
        `auto-${slug}`,
        `pend-${slug}`,
        `blk-${slug}`,
        `conf-${slug}`,
        `loc-conf-${slug}`,
        OWNER_USER,
      ]),
    );

  for (const row of ssoUsers) {
    if (!createdUserIds.includes(row.id)) {
      createdUserIds.push(row.id);
    }
  }

  await cleanupSso(harness.db);
  await cleanupTestUsers(harness.db, createdUserIds);
  await harness.close();
  await oidcServer.close();
});

describe('OIDC end-to-end flows', () => {
  it('activates OIDC with a custom Root CA, enforces role rules, and exposes secret-free auth methods', async () => {
    const forbiddenRoleRes = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Test IdP',
        publicUrl: PUBLIC_URL,
        config: {
          kind: 'oidc',
          issuer: oidcServer.issuer,
          clientId: oidcServer.clientId,
          clientSecret: oidcServer.clientSecret,
          customCaPem: oidcServer.caPem,
        },
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'family', policy: 'auto' }],
        defaultRoleId: adminRoleId,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(forbiddenRoleRes.status).toBe(400);

    const ownerMapRes = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Test IdP',
        publicUrl: PUBLIC_URL,
        config: {
          kind: 'oidc',
          issuer: oidcServer.issuer,
          clientId: oidcServer.clientId,
          clientSecret: oidcServer.clientSecret,
          customCaPem: oidcServer.caPem,
        },
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'family', policy: 'auto' }],
        defaultRoleId: memberRoleId,
        roleMappings: [{ groupName: 'family', roleId: ownerRoleId, sortOrder: 0 }],
        confirmPassword: OWNER_PASS,
      },
    });
    expect(ownerMapRes.status).toBe(400);

    const activateRes = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Household IdP',
        publicUrl: PUBLIC_URL,
        config: {
          kind: 'oidc',
          issuer: oidcServer.issuer,
          clientId: oidcServer.clientId,
          clientSecret: oidcServer.clientSecret,
          customCaPem: oidcServer.caPem,
        },
        defaultAccessPolicy: 'blocked',
        groups: [
          { groupName: 'auto-group', policy: 'auto' },
          { groupName: 'admins', policy: 'auto' },
          { groupName: 'approve-group', policy: 'approve' },
          { groupName: 'blocked-group', policy: 'blocked' },
        ],
        defaultRoleId: memberRoleId,
        roleMappings: [
          { groupName: 'admins', roleId: adminRoleId, sortOrder: 0 },
          { groupName: 'auto-group', roleId: memberRoleId, sortOrder: 1 },
        ],
        allowLocalCredentials: false,
        confirmPassword: OWNER_PASS,
      },
    });

    expect(activateRes.status).toBe(200);
    expect(activateRes.text).not.toContain(oidcServer.clientSecret);

    const methodsRes = await harness.request({ method: 'GET', path: '/auth/methods' });
    expect(methodsRes.status).toBe(200);
    const methods = authMethodsResponseSchema.parse(methodsRes.body);
    expect(methods).toEqual({
      local: true,
      sso: {
        kind: 'oidc',
        label: 'Household IdP',
        isReachable: true,
        buttonVisible: true,
      },
    });
    expect(methodsRes.text).not.toContain(oidcServer.clientSecret);
    expect(methodsRes.text).not.toContain(oidcServer.issuer);
  });

  it('completes browser-bound OIDC login, rejects wrong browserToken and replays, creates personal calendar, and applies role precedence', async () => {
    oidcServer.resetPictureFetched();

    // First verify wrong browserToken and state/flow replay are rejected.
    oidcServer.setNextProfile({
      sub: `sub-auto-${slug}`,
      email: `auto-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: `auto-${slug}`,
      name: 'Auto Member',
      groups: ['auto-group', 'admins'],
      picture: `${oidcServer.issuer}/never-fetch-picture.png`,
    });
    const browserToken = randomToken(32);
    const startRes = await harness.request({
      method: 'POST',
      path: '/auth/sso/start',
      payload: { browserTokenHash: sha256Hex(browserToken), returnTo: '/home' },
    });
    expect(startRes.status).toBe(200);
    const started = ssoStartResponseSchema.parse(startRes.body);
    const authUrl = new URL(started.authorizationUrl);
    const state = authUrl.searchParams.get('state') ?? '';
    oidcServer.recordNonce(authUrl.searchParams.get('nonce') ?? '');

    const cbRes = await harness.server.inject({
      method: 'GET',
      url: `/api/v1/auth/sso/callback?code=c1&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(oidcServer.issuer)}`,
      headers: { 'x-forwarded-for': harness.nextIp() },
    });
    expect(cbRes.statusCode).toBe(302);
    expect(oidcServer.wasPictureFetched()).toBe(false);

    // State replay must redirect to generic error.
    const replayCb = await harness.server.inject({
      method: 'GET',
      url: `/api/v1/auth/sso/callback?code=c1&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(oidcServer.issuer)}`,
      headers: { 'x-forwarded-for': harness.nextIp() },
    });
    expect(replayCb.statusCode).toBe(302);
    expect(replayCb.headers.location ?? '').toContain('error=sso_error');

    // Wrong browserToken cannot redeem the flow; redeeming consumes the flow once.
    const stolenRes = await harness.request({
      method: 'POST',
      path: '/auth/sso/complete',
      payload: { flowId: started.flowId, browserToken: randomToken(32) },
    });
    expect(stolenRes.status).toBe(401);

    // Re-run cleanly with the valid browserToken.
    const valid = await runOidcLogin({
      sub: `sub-auto-${slug}`,
      email: `auto-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: `auto-${slug}`,
      name: 'Auto Member',
      groups: ['auto-group', 'admins'],
      picture: `${oidcServer.issuer}/never-fetch-picture.png`,
    });
    expect(valid.status).toBe(200);
    const completed = ssoCompleteResponseSchema.parse(valid.body);
    expect(completed.status).toBe('authenticated');

    if (completed.status !== 'authenticated') {
      throw new Error('Expected authenticated OIDC outcome');
    }

    // Role precedence: `admins` (sortOrder 0) beats `auto-group` (sortOrder 1).
    expect(completed.user.role).toBe('admin');
    expect(completed.user.authMethod).toBe('oidc');
    expect(completed.user.hasLocalPassword).toBe(false);
    // The answer the interface keeps right after signing in says the account is SSO-only.
    expect(completed.user.sso).toMatchObject({ kind: 'oidc', status: 'linked' });
    expect(completed.user.sso?.allowLocalCredentials).toBe(false);
    expect(completed.returnTo).toBe('/dashboards');
    createdUserIds.push(completed.user.id);

    const refreshed = await harness.request({
      method: 'POST',
      path: '/auth/refresh',
      payload: { refreshToken: completed.tokens.refreshToken },
    });
    expect(refreshed.status).toBe(200);
    expect(authenticatedResponseSchema.parse(refreshed.body).user.sso).toMatchObject({
      kind: 'oidc',
      status: 'linked',
    });

    // Personal calendar was created on provisioning.
    const calendars = await harness.db
      .select({ kind: schema.registry.calendars.kind })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.ownerUserId, completed.user.id));
    expect(calendars).toEqual([{ kind: 'personal' }]);

    // Flow replay must be rejected.
    const replayComplete = await harness.request({
      method: 'POST',
      path: '/auth/sso/complete',
      payload: { flowId: valid.flowId, browserToken: valid.browserToken },
    });
    expect(replayComplete.status).toBe(401);
    expect(oidcServer.wasPictureFetched()).toBe(false);
  });

  it('queues approve-group users, refuses blocked-group users, and queues email collisions as conflict without auto-linking', async () => {
    const pendingRes = await runOidcLogin({
      sub: `sub-pend-${slug}`,
      email: `pend-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: `pend-${slug}`,
      name: 'Pending Person',
      groups: ['approve-group'],
    });
    expect(pendingRes.status).toBe(200);
    expect(ssoCompleteResponseSchema.parse(pendingRes.body)).toEqual({
      status: 'outcome',
      reason: 'pending_approval',
    });

    const blockedRes = await runOidcLogin({
      sub: `sub-blk-${slug}`,
      email: `blk-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: `blk-${slug}`,
      name: 'Blocked Person',
      groups: ['blocked-group'],
    });
    expect(blockedRes.status).toBe(200);
    expect(ssoCompleteResponseSchema.parse(blockedRes.body)).toEqual({
      status: 'outcome',
      reason: 'not_authorized',
    });

    // Matching email against an existing local account MUST queue as conflict and never auto-link.
    const conflictRes = await runOidcLogin({
      sub: `sub-conf-${slug}`,
      email: LOCAL_CONFLICT_EMAIL,
      emailVerified: true,
      preferredUsername: `conf-${slug}`,
      name: 'Conflict Person',
      groups: ['auto-group'],
    });
    expect(conflictRes.status).toBe(200);
    expect(ssoCompleteResponseSchema.parse(conflictRes.body)).toEqual({
      status: 'outcome',
      reason: 'pending_approval',
    });

    const [conflictRow] = await harness.db
      .select({
        status: schema.auth.ssoIdentities.status,
        userId: schema.auth.ssoIdentities.userId,
        conflictUserId: schema.auth.ssoIdentities.conflictUserId,
      })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.externalId, `sub-conf-${slug}`));

    expect(conflictRow).toEqual({
      status: 'conflict',
      userId: null,
      conflictUserId: localConflictUserId,
    });
  });

  it('supports owner dry-run test sign-in diagnostics without creating an account', async () => {
    const startRes = await harness.request({
      method: 'POST',
      path: '/sso/test-sign-in/start',
      bearer: ownerToken,
    });
    expect(startRes.status).toBe(200);
    const started = ssoTestSignInStartResponseSchema.parse(startRes.body);
    const authUrl = new URL(started.authorizationUrl);
    const state = authUrl.searchParams.get('state') ?? '';
    oidcServer.recordNonce(authUrl.searchParams.get('nonce') ?? '');
    oidcServer.setNextProfile({
      sub: `sub-dryrun-${slug}`,
      email: `dryrun-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: `dryrun-${slug}`,
      name: 'Dry Run User',
      groups: ['auto-group'],
    });

    const cbRes = await harness.server.inject({
      method: 'GET',
      url: `/api/v1/auth/sso/callback?code=dry&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(oidcServer.issuer)}`,
      headers: { 'x-forwarded-for': harness.nextIp() },
    });
    expect(cbRes.statusCode).toBe(302);
    expect(cbRes.headers.location ?? '').toContain(
      `testFlow=${encodeURIComponent(started.flowId)}`,
    );

    const diagRes = await harness.request({
      method: 'GET',
      path: `/sso/test-sign-in/${encodeURIComponent(started.flowId)}`,
      bearer: ownerToken,
    });
    expect(diagRes.status).toBe(200);
    const diag = ssoTestSignInResultSchema.parse(diagRes.body);
    expect(diag.status).toBe('passed');
    expect(diag.sub).toBe(`sub-dryrun-${slug}`);
    expect(diag.hasRefreshToken).toBe(true);
    expect(diag.signingAlg).toBe('RS256');
    expect(diag.kid).toBe('rsa-key-1');

    const rows = await harness.db
      .select({ id: schema.auth.ssoIdentities.id })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.externalId, `sub-dryrun-${slug}`));
    expect(rows).toHaveLength(0);
  });

  it('enforces hybrid local password freshness, fast refresh check, and disabling hybrid', async () => {
    const hybridEnable = await harness.request({
      method: 'PUT',
      path: '/sso/hybrid',
      bearer: ownerToken,
      payload: { allowLocalCredentials: true, confirmPassword: OWNER_PASS },
    });
    expect(hybridEnable.status).toBe(200);

    const freshLogin = await runOidcLogin({
      sub: `sub-auto-${slug}`,
      email: `auto-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: `auto-${slug}`,
      name: 'Auto Member',
      groups: ['auto-group'],
    });
    const freshAuth = ssoCompleteResponseSchema.parse(freshLogin.body);
    if (freshAuth.status !== 'authenticated') {
      throw new Error('Expected authenticated OIDC session');
    }
    const ssoUserId = freshAuth.user.id;
    const ssoAccessToken = freshAuth.tokens.accessToken;

    // Fresh SSO login (<10m) succeeds.
    const hybridPassword = 'Backup-Local-Password-42!';
    const setOk = await harness.request({
      method: 'POST',
      path: '/users/me/local-password',
      bearer: ssoAccessToken,
      payload: { newPassword: hybridPassword },
    });
    expect(setOk.status).toBe(204);

    // Hybrid login runs fast refresh-token check (and rotates stored refresh token).
    oidcServer.setRefreshMode({ kind: 'ok', rotatedRefreshToken: 'rotated-rt-hybrid' });
    const hybridSession = await harness.login(`auto-${slug}`, hybridPassword);
    expect(hybridSession.user.authMethod).toBe('password');

    // Password session cannot set/reset hybrid local password.
    const fromPwSession = await harness.request({
      method: 'POST',
      path: '/users/me/local-password',
      bearer: hybridSession.tokens.accessToken,
      payload: { newPassword: 'Another-Backup-Password-99!' },
    });
    expect(fromPwSession.status).toBe(403);
    expect(errorPayloadSchema.parse(fromPwSession.body).error.details?.['reason']).toBe(
      'fresh_sso_login_required',
    );

    // After >10 minutes, setting hybrid local password fails with fresh_sso_login_required.
    harness.clock.advanceMs((SSO_FRESH_LOGIN_SECONDS + 30) * 1_000);
    const staleRes = await harness.request({
      method: 'POST',
      path: '/users/me/local-password',
      bearer: ssoAccessToken,
      payload: { newPassword: 'Stale-Backup-Password-99!' },
    });
    expect(staleRes.status).toBe(403);
    expect(errorPayloadSchema.parse(staleRes.body).error.details?.['reason']).toBe(
      'fresh_sso_login_required',
    );
    harness.clock.setMs(Date.now());

    // Disabling hybrid clears non-owner local passwords and revokes password sessions.
    const hybridOff = await harness.request({
      method: 'PUT',
      path: '/sso/hybrid',
      bearer: ownerToken,
      payload: { allowLocalCredentials: false, confirmPassword: OWNER_PASS },
    });
    expect(hybridOff.status).toBe(200);

    const [userRow] = await harness.db
      .select({ passwordHash: schema.auth.users.passwordHash })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, ssoUserId));
    expect(userRow?.passwordHash).toBe('');

    const [ownerRow] = await harness.db
      .select({ passwordHash: schema.auth.users.passwordHash })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, ownerId));
    expect(ownerRow?.passwordHash.length).toBeGreaterThan(0);

    const revokedSessions = await harness.db
      .select({
        authMethod: schema.auth.sessions.authMethod,
        revokedReason: schema.auth.sessions.revokedReason,
      })
      .from(schema.auth.sessions)
      .where(
        and(
          eq(schema.auth.sessions.userId, ssoUserId),
          eq(schema.auth.sessions.authMethod, 'password'),
        ),
      );
    expect(revokedSessions.length).toBeGreaterThan(0);
    expect(revokedSessions.every((row) => row.revokedReason === 'sso_off')).toBe(true);
  });

  it('marks identity reverify on invalid_grant and keeps owner local password session alive', async () => {
    // Link owner to an OIDC identity and open both an OIDC session and keep owner's password session.
    const [provider] = await harness.db
      .select({ id: schema.auth.ssoProviders.id })
      .from(schema.auth.ssoProviders)
      .limit(1);
    const providerId = provider?.id ?? '';

    const ownerIdentityLogin = await runOidcLogin({
      sub: `sub-auto-${slug}`,
      email: `auto-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: `auto-${slug}`,
      name: 'Auto Member',
      groups: ['auto-group'],
    });
    const memberAuth = ssoCompleteResponseSchema.parse(ownerIdentityLogin.body);
    if (memberAuth.status !== 'authenticated') {
      throw new Error('Expected member OIDC session');
    }

    // Also link owner manually via DB so we can verify owner's local password session survives.
    const ownerOidcSub = `sub-owner-${slug}`;
    await harness.db.insert(schema.auth.ssoIdentities).values({
      providerId,
      userId: ownerId,
      externalId: ownerOidcSub,
      externalUsername: OWNER_USER,
      email: `owner-${slug}@example.test`,
      status: 'linked',
    });
    const ownerOidcLogin = await runOidcLogin({
      sub: ownerOidcSub,
      email: `owner-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: OWNER_USER,
      name: 'OIDC Owner',
      groups: ['auto-group'],
    });
    const ownerOidcAuth = ssoCompleteResponseSchema.parse(ownerOidcLogin.body);
    if (ownerOidcAuth.status !== 'authenticated') {
      throw new Error('Expected owner OIDC session');
    }

    oidcServer.setRefreshMode({ kind: 'invalid_grant' });
    const checkRes = await harness.sso.oidcCheck.checkNow();
    expect(checkRes?.reverifyCount).toBe(2);

    // Identities marked reverify and refresh tokens cleared.
    const identities = await harness.db
      .select({
        externalId: schema.auth.ssoIdentities.externalId,
        status: schema.auth.ssoIdentities.status,
        providerRefreshToken: schema.auth.ssoIdentities.providerRefreshToken,
      })
      .from(schema.auth.ssoIdentities)
      .where(inArray(schema.auth.ssoIdentities.externalId, [`sub-auto-${slug}`, ownerOidcSub]));
    expect(identities.every((row) => row.status === 'reverify')).toBe(true);
    expect(identities.every((row) => row.providerRefreshToken === null)).toBe(true);

    // Member's OIDC JWT is cut immediately.
    const memberMe = await harness.request({
      method: 'GET',
      path: '/auth/session',
      bearer: memberAuth.tokens.accessToken,
    });
    expect(memberMe.status).toBe(401);

    // Owner's OIDC session row is revoked while owner's local password session stays alive.
    const ownerSessions = await harness.db
      .select({
        authMethod: schema.auth.sessions.authMethod,
        revokedAt: schema.auth.sessions.revokedAt,
      })
      .from(schema.auth.sessions)
      .where(eq(schema.auth.sessions.userId, ownerId));
    expect(
      ownerSessions.filter((s) => s.authMethod === 'oidc').every((s) => s.revokedAt !== null),
    ).toBe(true);
    expect(
      ownerSessions.filter((s) => s.authMethod === 'password').some((s) => s.revokedAt === null),
    ).toBe(true);

    const ownerStillWorks = await harness.request({
      method: 'GET',
      path: '/sso',
      bearer: ownerToken,
    });
    expect(ownerStillWorks.status).toBe(200);

    oidcServer.setRefreshMode({ kind: 'ok' });
  });

  it('enforces 5-minute outage grace, revokes non-owner SSO and hybrid sessions, keeps owner local login, and records 24h health samples on recovery', async () => {
    // Re-enable hybrid and create both an OIDC session and a hybrid password session for auto user.
    const hybridOn = await harness.request({
      method: 'PUT',
      path: '/sso/hybrid',
      bearer: ownerToken,
      payload: { allowLocalCredentials: true, confirmPassword: OWNER_PASS },
    });
    expect(hybridOn.status).toBe(200);

    const ssoLogin = await runOidcLogin({
      sub: `sub-auto-${slug}`,
      email: `auto-${slug}@example.test`,
      emailVerified: true,
      preferredUsername: `auto-${slug}`,
      name: 'Auto Member',
      groups: ['auto-group'],
    });
    const ssoAuth = ssoCompleteResponseSchema.parse(ssoLogin.body);
    if (ssoAuth.status !== 'authenticated') {
      throw new Error('Expected authenticated OIDC outcome');
    }

    const hybridPassword = 'Outage-Test-Backup-Pw-77!';
    const setPw = await harness.request({
      method: 'POST',
      path: '/users/me/local-password',
      bearer: ssoAuth.tokens.accessToken,
      payload: { newPassword: hybridPassword },
    });
    expect(setPw.status).toBe(204);

    const hybridAuth = await harness.login(`auto-${slug}`, hybridPassword);

    // First failing probe starts the grace window without cutting sessions.
    oidcServer.setAvailable(false);
    const probe1 = await harness.sso.health.probeNow();
    expect(probe1).toEqual({ ok: false, outageEnforced: false });

    const stillAllowed = await harness.request({
      method: 'GET',
      path: '/auth/session',
      bearer: ssoAuth.tokens.accessToken,
    });
    expect(stillAllowed.status).toBe(200);

    // Advance past the 5-minute outage grace period: refresh refuses and revokes immediately even before probe2.
    harness.clock.advanceMs((SSO_UNREACHABLE_GRACE_SECONDS + 5) * 1_000);
    const blockedRefresh = await harness.request({
      method: 'POST',
      path: '/auth/refresh',
      payload: { refreshToken: ssoAuth.tokens.refreshToken },
    });
    expect(blockedRefresh.status).toBe(401);
    expect(errorPayloadSchema.parse(blockedRefresh.body).error.details?.['reason']).toBe(
      'provider_unreachable',
    );
    const cutByRefresh = await harness.request({
      method: 'GET',
      path: '/auth/session',
      bearer: ssoAuth.tokens.accessToken,
    });
    expect(cutByRefresh.status).toBe(401);

    const probe2 = await harness.sso.health.probeNow();
    expect(probe2).toEqual({ ok: false, outageEnforced: true });

    // Both OIDC and hybrid password sessions are revoked with sso_unreachable and cut immediately.
    const cutSso = await harness.request({
      method: 'GET',
      path: '/auth/session',
      bearer: ssoAuth.tokens.accessToken,
    });
    expect(cutSso.status).toBe(401);

    const cutHybrid = await harness.request({
      method: 'GET',
      path: '/auth/session',
      bearer: hybridAuth.tokens.accessToken,
    });
    expect(cutHybrid.status).toBe(401);

    const dbSessions = await harness.db
      .select({
        authMethod: schema.auth.sessions.authMethod,
        revokedReason: schema.auth.sessions.revokedReason,
      })
      .from(schema.auth.sessions)
      .where(
        and(
          eq(schema.auth.sessions.userId, ssoAuth.user.id),
          eq(schema.auth.sessions.revokedReason, 'sso_unreachable'),
        ),
      );
    expect(dbSessions.some((s) => s.authMethod === 'oidc')).toBe(true);
    expect(dbSessions.some((s) => s.authMethod === 'password')).toBe(true);

    // Hybrid login and SSO start are blocked with provider_unreachable.
    const blockedHybridLogin = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: `auto-${slug}`, password: hybridPassword },
    });
    expect(blockedHybridLogin.status).toBe(401);
    expect(errorPayloadSchema.parse(blockedHybridLogin.body).error.details?.['reason']).toBe(
      'provider_unreachable',
    );

    const blockedStart = await harness.request({
      method: 'POST',
      path: '/auth/sso/start',
      payload: { browserTokenHash: sha256Hex(randomToken(32)) },
    });
    expect(blockedStart.status).toBe(401);
    expect(errorPayloadSchema.parse(blockedStart.body).error.details?.['reason']).toBe(
      'provider_unreachable',
    );

    const downMethods = authMethodsResponseSchema.parse(
      (await harness.request({ method: 'GET', path: '/auth/methods' })).body,
    );
    expect(downMethods.sso?.isReachable).toBe(false);

    // Owner can still sign in locally during full IdP outage.
    const ownerDuringOutage = await harness.login(OWNER_USER, OWNER_PASS);
    expect(ownerDuringOutage.user.id).toBe(ownerId);

    // Recovery clears unreachable_since and writes persisted health samples visible via /sso/activity.
    oidcServer.setAvailable(true);
    const probeRecovery = await harness.sso.health.probeNow();
    expect(probeRecovery).toEqual({ ok: true, outageEnforced: false });

    const [recoveredProvider] = await harness.db
      .select({ unreachableSince: schema.auth.ssoProviders.unreachableSince })
      .from(schema.auth.ssoProviders)
      .limit(1);
    expect(recoveredProvider?.unreachableSince).toBeNull();

    const activityRes = await harness.request({
      method: 'GET',
      path: '/sso/activity?filter=problems',
      bearer: ownerDuringOutage.tokens.accessToken,
    });
    expect(activityRes.status).toBe(200);
    const activity = ssoActivityResponseSchema.parse(activityRes.body);
    expect(activity.unreachableSince).toBeNull();
    expect(activity.buckets.length).toBeGreaterThanOrEqual(1);
    expect(activity.uptimePercent24h).not.toBeNull();
    expect(activity.items.some((entry) => entry.action === 'sso.unreachable')).toBe(true);
    // This suite signed people in through the provider: they count on one of the last 7 days.
    expect(activity.signIns).toHaveLength(7);
    expect(activity.signIns.reduce((sum, day) => sum + day.succeeded, 0)).toBeGreaterThan(0);
  });
});
