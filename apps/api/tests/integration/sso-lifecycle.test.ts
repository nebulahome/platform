/**
 * End-to-end SSO people lifecycle, conversion, merge, RBAC, and re-authentication integration tests
 * against real PostgreSQL and real Fastify routes.
 *
 * Covers Approvals queue pagination/filtering/bulk exclusion of conflicts, Declined/`Allow again`,
 * atomic Switch provider + Relink, single-user Unlink + `must_change_password` enforcement,
 * Turn-off conversion + re-enable reactivation, transactional Merge across every FK including
 * `system.firewall_rules.created_by`, owner management actions, strict RBAC/PAT refusal, and
 * 5-minute re-auth grace invalidation on logout.
 */
import { randomUUID } from 'node:crypto';

import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  SSO_CONVERSION_PASSWORD_LENGTH,
  SSO_REAUTH_GRACE_SECONDS,
  createAccessTokenResponseSchema,
  resetPasswordResponseSchema,
  ssoApprovalsPageSchema,
  ssoBulkApprovalsResponseSchema,
  ssoDeclinedListResponseSchema,
  ssoMergePreviewResponseSchema,
  ssoMergeResponseSchema,
  ssoRelinkPreviewResponseSchema,
  ssoTurnOffPreviewResponseSchema,
  ssoTurnOffResponseSchema,
  ssoUnlinkUserResponseSchema,
  transferAutomationsResponseSchema,
  userViewSchema,
} from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';

import { hashPassword } from '@/auth/password.js';
import { hashOpaqueToken } from '@/auth/tokens.js';
import { LDAP_PRESETS } from '@/services/sso/presets.js';

import {
  cleanupSso,
  cleanupTestUsers,
  createSsoTestHarness,
  createTestClock,
  createTestUser,
  roleIdByKey,
  type SsoTestHarness,
} from './sso-test-helpers.js';

const slug = randomUUID().slice(0, 8);
const OWNER_USER = `lc-own-${slug}`;
const OWNER_PASS = 'Owner-Lifecycle-Pass-9876!';
const ADMIN_USER = `lc-adm-${slug}`;
const ADMIN_PASS = 'Admin-Lifecycle-Pass-9876!';
const MEMBER_USER = `lc-mem-${slug}`;
const MEMBER_PASS = 'Member-Lifecycle-Pass-9876!';

const errorPayloadSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

let harness: SsoTestHarness;
let ownerId = '';
let ownerToken = '';
let ownerPat = '';
let adminId = '';
let adminToken = '';
let memberId = '';
let memberToken = '';
let memberRoleId = '';
let providerId = '';
const trackedUserIds: string[] = [];
const trackedAuditTraceIds: string[] = [];

const baseOidcConfig = {
  kind: 'oidc' as const,
  issuer: 'https://idp.example.test',
  clientId: 'nebula-lifecycle-client',
  clientSecret: 'lifecycle-client-secret-value',
};

const baseLdapConfig = {
  kind: 'ldap' as const,
  preset: 'openldap' as const,
  serverUrl: 'ldaps://ldap.example.test:636',
  security: 'ldaps' as const,
  bindDn: 'cn=svc,dc=example,dc=test',
  bindPassword: 'lifecycle-bind-password',
  baseDn: 'dc=example,dc=test',
  userFilter: LDAP_PRESETS.openldap.userFilter,
  groupFilter: LDAP_PRESETS.openldap.groupFilter,
  nestedGroups: false,
  attributes: LDAP_PRESETS.openldap.attributes,
};

/**
 * Ensures no generated one-time secret appears anywhere inside `system.audit_log`.
 *
 * @param secrets - Plaintext secrets that must never be audited.
 */
async function assertNotInAuditLog(secrets: readonly string[]): Promise<void> {
  const rows = await harness.db
    .select({
      actorLabel: schema.system.auditLog.actorLabel,
      details: schema.system.auditLog.details,
    })
    .from(schema.system.auditLog)
    .orderBy(schema.system.auditLog.time);

  const blob = JSON.stringify(rows);

  for (const secret of secrets) {
    expect(blob).not.toContain(secret);
  }
}

beforeAll(async () => {
  harness = await createSsoTestHarness({
    applicationName: 'api-sso-lifecycle-test',
    clock: createTestClock(),
  });
  await cleanupSso(harness.db);

  memberRoleId = await roleIdByKey(harness.db, 'member');
  ownerId = await createTestUser(harness.db, {
    username: OWNER_USER,
    displayName: 'Lifecycle Owner',
    email: `${OWNER_USER}@example.test`,
    password: OWNER_PASS,
    roleKey: 'owner',
  });
  adminId = await createTestUser(harness.db, {
    username: ADMIN_USER,
    displayName: 'Lifecycle Admin',
    email: `${ADMIN_USER}@example.test`,
    password: ADMIN_PASS,
    roleKey: 'admin',
  });
  memberId = await createTestUser(harness.db, {
    username: MEMBER_USER,
    displayName: 'Lifecycle Member',
    email: `${MEMBER_USER}@example.test`,
    password: MEMBER_PASS,
    roleKey: 'member',
  });
  trackedUserIds.push(ownerId, adminId, memberId);

  ownerToken = (await harness.login(OWNER_USER, OWNER_PASS)).tokens.accessToken;
  adminToken = (await harness.login(ADMIN_USER, ADMIN_PASS)).tokens.accessToken;
  memberToken = (await harness.login(MEMBER_USER, MEMBER_PASS)).tokens.accessToken;

  const patRes = await harness.request({
    method: 'POST',
    path: '/users/me/tokens',
    bearer: ownerToken,
    payload: {
      name: `Owner SSO PAT ${slug}`,
      permissions: [
        { key: 'settings:read', scope: '*' },
        { key: 'settings:write', scope: '*' },
        { key: 'user:manage', scope: '*' },
      ],
    },
  });
  expect(patRes.status).toBe(201);
  ownerPat = createAccessTokenResponseSchema.parse(patRes.body).secret;

  const activateRes = await harness.request({
    method: 'POST',
    path: '/sso/activate',
    bearer: ownerToken,
    payload: {
      label: 'Lifecycle OIDC',
      publicUrl: 'https://nebula.example.test',
      config: baseOidcConfig,
      defaultAccessPolicy: 'approve',
      groups: [{ groupName: 'family', policy: 'auto' }],
      defaultRoleId: memberRoleId,
      allowLocalCredentials: true,
      confirmPassword: OWNER_PASS,
    },
  });
  expect(activateRes.status).toBe(200);

  const [provider] = await harness.db
    .select({ id: schema.auth.ssoProviders.id })
    .from(schema.auth.ssoProviders)
    .limit(1);
  providerId = provider?.id ?? '';
});

afterAll(async () => {
  await cleanupSso(harness.db);
  await cleanupTestUsers(harness.db, trackedUserIds);
  await harness.close();
});

describe('SSO RBAC and 5-minute re-auth grace', () => {
  it('refuses admin, member, and owner PAT on all /sso/* endpoints', async () => {
    const routes: {
      readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
      readonly path: string;
      readonly payload?: Record<string, unknown>;
    }[] = [
      { method: 'GET', path: '/sso' },
      { method: 'GET', path: '/sso/connection' },
      { method: 'GET', path: '/sso/access' },
      { method: 'GET', path: '/sso/roles' },
      { method: 'GET', path: '/sso/approvals' },
      { method: 'GET', path: '/sso/declined' },
      { method: 'GET', path: '/sso/relink' },
      { method: 'GET', path: '/sso/activity' },
      { method: 'GET', path: '/sso/turn-off/preview' },
      { method: 'PUT', path: '/sso/hybrid', payload: { allowLocalCredentials: false } },
      { method: 'POST', path: '/sso/sync' },
      { method: 'POST', path: '/sso/turn-off', payload: { keepUserIds: [] } },
    ];

    for (const caller of [
      { name: 'admin', token: adminToken, expected: 403 },
      { name: 'member', token: memberToken, expected: 403 },
      { name: 'ownerPat', token: ownerPat, expected: 401 },
    ]) {
      for (const route of routes) {
        const res = await harness.request({
          method: route.method,
          path: route.path,
          bearer: caller.token,
          ...(route.payload === undefined ? {} : { payload: route.payload }),
        });
        expect(res.status, `${caller.name} ${route.method} ${route.path}`).toBe(caller.expected);
      }
    }
  });

  it('supports 5-minute re-auth grace and clears it on expiry and logout', async () => {
    const freshAuth = await harness.login(OWNER_USER, OWNER_PASS);
    const freshToken = freshAuth.tokens.accessToken;

    // Missing confirmPassword before grace returns password_confirmation_required.
    const noPw = await harness.request({
      method: 'PUT',
      path: '/sso/hybrid',
      bearer: freshToken,
      payload: { allowLocalCredentials: true },
    });
    expect(noPw.status).toBe(403);
    expect(errorPayloadSchema.parse(noPw.body).error.details?.['reason']).toBe(
      'password_confirmation_required',
    );

    // Confirming password warms the 5-minute grace window.
    const warmed = await harness.request({
      method: 'PUT',
      path: '/sso/hybrid',
      bearer: freshToken,
      payload: { allowLocalCredentials: true, confirmPassword: OWNER_PASS },
    });
    expect(warmed.status).toBe(200);

    // Immediate subsequent call succeeds without confirmPassword.
    const graced = await harness.request({
      method: 'PUT',
      path: '/sso/hybrid',
      bearer: freshToken,
      payload: { allowLocalCredentials: true },
    });
    expect(graced.status).toBe(200);

    // After >5 minutes grace expires.
    harness.clock.advanceMs((SSO_REAUTH_GRACE_SECONDS + 1) * 1_000);
    const expired = await harness.request({
      method: 'PUT',
      path: '/sso/hybrid',
      bearer: freshToken,
      payload: { allowLocalCredentials: true },
    });
    expect(expired.status).toBe(403);
    expect(errorPayloadSchema.parse(expired.body).error.details?.['reason']).toBe(
      'password_confirmation_required',
    );
    harness.clock.setMs(Date.now());

    // Re-warm and logout -> grace entry removed from ReauthStore.
    const rewarm = await harness.request({
      method: 'PUT',
      path: '/sso/hybrid',
      bearer: freshToken,
      payload: { allowLocalCredentials: true, confirmPassword: OWNER_PASS },
    });
    expect(rewarm.status).toBe(200);
    expect(harness.reauth.size).toBeGreaterThan(0);

    const logoutRes = await harness.request({
      method: 'POST',
      path: '/auth/logout',
      bearer: freshToken,
      payload: { refreshToken: freshAuth.tokens.refreshToken },
    });
    expect(logoutRes.status).toBe(204);

    const revokedSessions = await harness.db
      .select({
        id: schema.auth.sessions.id,
        revokedAt: schema.auth.sessions.revokedAt,
      })
      .from(schema.auth.sessions)
      .where(eq(schema.auth.sessions.userId, ownerId));
    const loggedOut = revokedSessions.filter((s) => s.revokedAt !== null);
    expect(loggedOut.length).toBeGreaterThan(0);
    expect(loggedOut.every((s) => !harness.reauth.isValid(s.id))).toBe(true);
  });
});

describe('Approvals queue, Declined list, Switch provider, and Relink', () => {
  it('supports cursor pagination, filters, conflicts-first sort, bulk skip of conflicts, approve, decline, Allow again, and DELETE user -> Declined', async () => {
    const now = harness.clock.now();
    const conflictTargetId = await createTestUser(harness.db, {
      username: `ap-loc-${slug}`,
      displayName: 'Conflict Target',
      email: `ap-loc-${slug}@example.test`,
      password: 'Local-Target-Pass-1234!',
      roleKey: 'member',
    });
    trackedUserIds.push(conflictTargetId);

    const pendingIds: string[] = [];
    const conflictIds: string[] = [];

    for (let i = 1; i <= 5; i += 1) {
      const id = randomUUID();
      pendingIds.push(id);
      await harness.db.insert(schema.auth.ssoIdentities).values({
        id,
        providerId,
        externalId: `q-pend-${slug}-${String(i)}`,
        externalUsername: `qpend${String(i)}-${slug}`,
        email: `qpend${String(i)}-${slug}@example.test`,
        displayName: `Pending ${String(i)}`,
        groups: i <= 2 ? ['family'] : ['guests'],
        status: 'pending',
        createdAt: new Date(now.getTime() - i * 1_000),
      });
    }

    for (let i = 1; i <= 2; i += 1) {
      const id = randomUUID();
      conflictIds.push(id);
      await harness.db.insert(schema.auth.ssoIdentities).values({
        id,
        providerId,
        externalId: `q-conf-${slug}-${String(i)}`,
        externalUsername: `qconf${String(i)}-${slug}`,
        email: i === 1 ? `ap-loc-${slug}@example.test` : `qconf${String(i)}-${slug}@example.test`,
        displayName: `Conflict ${String(i)}`,
        groups: ['family'],
        status: 'conflict',
        conflictUserId: conflictTargetId,
        createdAt: new Date(now.getTime() - (i + 10) * 1_000),
      });
    }

    // Cursor pagination walks all 7 items with conflicts ordered first.
    const seenIds: string[] = [];
    let cursor: string | undefined;
    let firstPageStatuses: string[] = [];

    for (let step = 0; step < 5; step += 1) {
      const query =
        cursor === undefined ? '?limit=2' : `?limit=2&cursor=${encodeURIComponent(cursor)}`;
      const pageRes = await harness.request({
        method: 'GET',
        path: `/sso/approvals${query}`,
        bearer: ownerToken,
      });
      expect(pageRes.status).toBe(200);
      const page = ssoApprovalsPageSchema.parse(pageRes.body);
      expect(page.counts).toEqual({ total: 7, ready: 5, conflicts: 2 });

      if (step === 0) {
        firstPageStatuses = page.items.map((item) => item.status);
      }

      for (const item of page.items) {
        seenIds.push(item.id);
      }

      cursor = page.nextCursor;
      if (cursor === undefined) {
        break;
      }
    }

    expect(firstPageStatuses).toEqual(['conflict', 'conflict']);
    expect(new Set(seenIds).size).toBe(7);

    // Filter by status=conflicts, group=guests, and q.
    const onlyConflicts = ssoApprovalsPageSchema.parse(
      (
        await harness.request({
          method: 'GET',
          path: '/sso/approvals?status=conflicts',
          bearer: ownerToken,
        })
      ).body,
    );
    expect(onlyConflicts.items).toHaveLength(2);

    const onlyGuests = ssoApprovalsPageSchema.parse(
      (
        await harness.request({
          method: 'GET',
          path: '/sso/approvals?group=guests',
          bearer: ownerToken,
        })
      ).body,
    );
    expect(onlyGuests.items).toHaveLength(3);

    const searchOne = ssoApprovalsPageSchema.parse(
      (
        await harness.request({
          method: 'GET',
          path: '/sso/approvals?q=Pending%204',
          bearer: ownerToken,
        })
      ).body,
    );
    expect(searchOne.items).toHaveLength(1);

    // Bulk approve skips conflict IDs while approving ready pending IDs.
    const bulkRes = await harness.request({
      method: 'POST',
      path: '/sso/approvals/bulk',
      bearer: ownerToken,
      payload: {
        action: 'approve',
        identityIds: [pendingIds[0], pendingIds[1], conflictIds[0]],
      },
    });
    expect(bulkRes.status).toBe(200);
    const bulk = ssoBulkApprovalsResponseSchema.parse(bulkRes.body);
    expect(bulk.processedIds.sort()).toEqual([pendingIds[0], pendingIds[1]].sort());
    expect(bulk.skipped).toEqual([
      { identityId: conflictIds[0], reason: 'conflict_requires_review' },
    ]);

    const approvedUsers = await harness.db
      .select({ userId: schema.auth.ssoIdentities.userId })
      .from(schema.auth.ssoIdentities)
      .where(inArray(schema.auth.ssoIdentities.id, [pendingIds[0] ?? '', pendingIds[1] ?? '']));
    const createdByBulk = approvedUsers
      .map((row) => row.userId)
      .filter((id): id is string => id !== null);
    trackedUserIds.push(...createdByBulk);
    expect(createdByBulk).toHaveLength(2);

    // Single approve creates a new account; conflict link requires confirmPassword / grace.
    const singleApprove = await harness.request({
      method: 'POST',
      path: `/sso/approvals/${pendingIds[2] ?? ''}/approve`,
      bearer: ownerToken,
      payload: {},
    });
    expect(singleApprove.status).toBe(200);
    const createdSingle = userViewSchema.parse(singleApprove.body);
    trackedUserIds.push(createdSingle.id);

    const freshOwner = await harness.login(OWNER_USER, OWNER_PASS);
    const conflictNoPw = await harness.request({
      method: 'POST',
      path: `/sso/approvals/${conflictIds[0] ?? ''}/approve`,
      bearer: freshOwner.tokens.accessToken,
      payload: { conflictResolution: 'link', linkUserId: conflictTargetId },
    });
    expect(conflictNoPw.status).toBe(403);

    const conflictLink = await harness.request({
      method: 'POST',
      path: `/sso/approvals/${conflictIds[0] ?? ''}/approve`,
      bearer: freshOwner.tokens.accessToken,
      payload: {
        conflictResolution: 'link',
        linkUserId: conflictTargetId,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(conflictLink.status).toBe(200);

    // Single decline moves identity to Declined; Allow again removes it.
    const declineRes = await harness.request({
      method: 'POST',
      path: `/sso/approvals/${pendingIds[3] ?? ''}/decline`,
      bearer: ownerToken,
    });
    expect(declineRes.status).toBe(204);

    const declinedBefore = ssoDeclinedListResponseSchema.parse(
      (await harness.request({ method: 'GET', path: '/sso/declined', bearer: ownerToken })).body,
    );
    expect(declinedBefore.items.some((item) => item.id === pendingIds[3])).toBe(true);

    const allowAgain = await harness.request({
      method: 'DELETE',
      path: `/sso/declined/${pendingIds[3] ?? ''}`,
      bearer: ownerToken,
    });
    expect(allowAgain.status).toBe(204);

    // Deleting a linked SSO user moves their identity to Declined (excluded_reason = 'deleted').
    const delUser = await harness.request({
      method: 'DELETE',
      path: `/users/${createdSingle.id}`,
      bearer: ownerToken,
    });
    expect(delUser.status).toBe(204);

    const declinedAfterDelete = ssoDeclinedListResponseSchema.parse(
      (await harness.request({ method: 'GET', path: '/sso/declined', bearer: ownerToken })).body,
    );
    expect(
      declinedAfterDelete.items.some(
        (item) => item.id === pendingIds[2] && item.excludedReason === 'deleted',
      ),
    ).toBe(true);
  });

  it('atomically switches providers, revokes SSO sessions with sso_relink, and bulk-relinks staged identities', async () => {
    const relinkHybridPass = 'Relink-Hybrid-Password-42!';
    const relinkUserId = await createTestUser(harness.db, {
      username: `relink-${slug}`,
      displayName: 'Relink User',
      email: `relink-${slug}@example.test`,
      password: relinkHybridPass,
      roleKey: 'member',
    });
    trackedUserIds.push(relinkUserId);

    const relinkIdentityId = randomUUID();
    await harness.db.insert(schema.auth.ssoIdentities).values({
      id: relinkIdentityId,
      providerId,
      userId: relinkUserId,
      externalId: `ext-relink-${slug}`,
      externalUsername: `relink-${slug}`,
      email: `relink-${slug}@example.test`,
      displayName: 'Relink User',
      status: 'linked',
    });

    const oldSsoSessionId = randomUUID();
    await harness.db.insert(schema.auth.sessions).values({
      id: oldSsoSessionId,
      userId: relinkUserId,
      expiresAt: new Date(Date.now() + 3_600_000),
      authMethod: 'oidc',
    });

    const switchRes = await harness.request({
      method: 'POST',
      path: '/sso/switch',
      bearer: ownerToken,
      payload: {
        label: 'Switched LDAP',
        publicUrl: null,
        config: baseLdapConfig,
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'family', policy: 'auto' }],
        defaultRoleId: memberRoleId,
        allowLocalCredentials: true,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(switchRes.status).toBe(200);

    // Old SSO session revoked with sso_relink; owner's local password session remains active.
    const [revokedSession] = await harness.db
      .select({ revokedReason: schema.auth.sessions.revokedReason })
      .from(schema.auth.sessions)
      .where(eq(schema.auth.sessions.id, oldSsoSessionId));
    expect(revokedSession?.revokedReason).toBe('sso_relink');
    expect(
      (await harness.request({ method: 'GET', path: '/sso', bearer: ownerToken })).status,
    ).toBe(200);

    // Hybrid non-owner users staged in `relink` are blocked locally both normally and during outage.
    const relinkNormalBlocked = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: `relink-${slug}`, password: relinkHybridPass },
    });
    expect(relinkNormalBlocked.status).toBe(401);
    expect(errorPayloadSchema.parse(relinkNormalBlocked.body).error.message).toBe(
      'Username or password is not correct',
    );

    await harness.db
      .update(schema.auth.ssoProviders)
      .set({ unreachableSince: new Date(Date.now() - 600_000) })
      .where(eq(schema.auth.ssoProviders.id, providerId));
    try {
      const relinkOutageBlocked = await harness.request({
        method: 'POST',
        path: '/auth/login',
        payload: { username: `relink-${slug}`, password: relinkHybridPass },
      });
      expect(relinkOutageBlocked.status).toBe(401);
      expect(errorPayloadSchema.parse(relinkOutageBlocked.body).error.details?.['reason']).toBe(
        'provider_unreachable',
      );
    } finally {
      await harness.db
        .update(schema.auth.ssoProviders)
        .set({ unreachableSince: null })
        .where(eq(schema.auth.ssoProviders.id, providerId));
    }

    const relinkPreview = ssoRelinkPreviewResponseSchema.parse(
      (await harness.request({ method: 'GET', path: '/sso/relink', bearer: ownerToken })).body,
    );
    const candidate = relinkPreview.items.find((item) => item.identityId === relinkIdentityId);
    expect(candidate?.matchedUser?.id).toBe(relinkUserId);

    const applyRelinkRes = await harness.request({
      method: 'POST',
      path: '/sso/relink',
      bearer: ownerToken,
      payload: {
        links: [{ identityId: relinkIdentityId, userId: relinkUserId }],
        keepProfile: true,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(applyRelinkRes.status).toBe(204);

    const [relinked] = await harness.db
      .select({ status: schema.auth.ssoIdentities.status })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.id, relinkIdentityId));
    expect(relinked?.status).toBe('linked');
  });
});

describe('Single-user Unlink, must_change_password, and Turn-off conversion', () => {
  it('unlinks hybrid user preserving password and SSO-only user with 24-char OTP + must_change_password gate', async () => {
    const hybridUserId = await createTestUser(harness.db, {
      username: `unl-hyb-${slug}`,
      displayName: 'Unlink Hybrid',
      password: 'Existing-Hybrid-Password-1!',
      roleKey: 'member',
    });
    const ssoOnlyUserId = await createTestUser(harness.db, {
      username: `unl-sso-${slug}`,
      displayName: 'Unlink SSO Only',
      password: '',
      roleKey: 'member',
    });
    trackedUserIds.push(hybridUserId, ssoOnlyUserId);

    await harness.db.insert(schema.auth.ssoIdentities).values([
      {
        providerId,
        userId: hybridUserId,
        externalId: `ext-unl-hyb-${slug}`,
        externalUsername: `unl-hyb-${slug}`,
        status: 'linked',
      },
      {
        providerId,
        userId: ssoOnlyUserId,
        externalId: `ext-unl-sso-${slug}`,
        externalUsername: `unl-sso-${slug}`,
        status: 'linked',
      },
    ]);

    const hybridUnlink = ssoUnlinkUserResponseSchema.parse(
      (
        await harness.request({
          method: 'POST',
          path: `/users/${hybridUserId}/unlink-sso`,
          bearer: ownerToken,
          payload: { confirmPassword: OWNER_PASS },
        })
      ).body,
    );
    expect(hybridUnlink.convertedWith).toBe('existing_hybrid_password');
    expect(hybridUnlink.oneTimePassword).toBeUndefined();

    const ssoUnlink = ssoUnlinkUserResponseSchema.parse(
      (
        await harness.request({
          method: 'POST',
          path: `/users/${ssoOnlyUserId}/unlink-sso`,
          bearer: ownerToken,
          payload: { confirmPassword: OWNER_PASS },
        })
      ).body,
    );
    expect(ssoUnlink.convertedWith).toBe('one_time_password');
    const otp = ssoUnlink.oneTimePassword ?? '';
    expect(otp).toHaveLength(SSO_CONVERSION_PASSWORD_LENGTH);
    await assertNotInAuditLog([otp]);

    // Identity rows deleted and NOT added to Declined.
    const declined = ssoDeclinedListResponseSchema.parse(
      (await harness.request({ method: 'GET', path: '/sso/declined', bearer: ownerToken })).body,
    );
    expect(declined.items.some((item) => item.externalId === `ext-unl-sso-${slug}`)).toBe(false);

    // Sign in with one-time password -> non-allow-listed routes blocked with 403 must_change_password.
    const otpAuth = await harness.login(`unl-sso-${slug}`, otp);
    expect(otpAuth.user.mustChangePassword).toBe(true);

    const sessionAllowed = await harness.request({
      method: 'GET',
      path: '/auth/session',
      bearer: otpAuth.tokens.accessToken,
    });
    expect(sessionAllowed.status).toBe(200);

    const tokensBlocked = await harness.request({
      method: 'GET',
      path: '/users/me/tokens',
      bearer: otpAuth.tokens.accessToken,
    });
    expect(tokensBlocked.status).toBe(403);
    expect(errorPayloadSchema.parse(tokensBlocked.body).error.details?.['reason']).toBe(
      'must_change_password',
    );

    // Changing password lifts restriction immediately.
    const newPassword = 'Chosen-Permanent-Password-42!';
    const changeRes = await harness.request({
      method: 'POST',
      path: '/users/me/password',
      bearer: otpAuth.tokens.accessToken,
      payload: { currentPassword: otp, newPassword },
    });
    expect(changeRes.status).toBe(204);

    const nextAuth = await harness.login(`unl-sso-${slug}`, newPassword);
    expect(nextAuth.user.mustChangePassword).toBe(false);
    expect(
      (
        await harness.request({
          method: 'GET',
          path: '/users/me/tokens',
          bearer: nextAuth.tokens.accessToken,
        })
      ).status,
    ).toBe(200);
  });

  it('previews and executes Turn off SSO preserving LDAP/hybrid hashes, generating OTPs, deactivating unselected users, and reactivating on re-enable', async () => {
    const dirUserId = await createTestUser(harness.db, {
      username: `off-dir-${slug}`,
      displayName: 'TurnOff LDAP',
      password: '',
      roleKey: 'member',
    });
    const hybUserId = await createTestUser(harness.db, {
      username: `off-hyb-${slug}`,
      displayName: 'TurnOff Hybrid',
      password: 'Keep-Hybrid-Password-55!',
      roleKey: 'member',
    });
    const otpUserId = await createTestUser(harness.db, {
      username: `off-otp-${slug}`,
      displayName: 'TurnOff OTP',
      password: '',
      roleKey: 'member',
    });
    const dropUserId = await createTestUser(harness.db, {
      username: `off-drp-${slug}`,
      displayName: 'TurnOff Dropped',
      password: '',
      roleKey: 'member',
    });
    trackedUserIds.push(dirUserId, hybUserId, otpUserId, dropUserId);

    const cachedDirPass = 'Cached-LDAP-Password-88!';
    await harness.db.insert(schema.auth.ssoIdentities).values([
      {
        providerId,
        userId: dirUserId,
        externalId: `ext-off-dir-${slug}`,
        externalUsername: `off-dir-${slug}`,
        status: 'linked',
        directoryPasswordHash: await hashPassword(cachedDirPass),
      },
      {
        providerId,
        userId: hybUserId,
        externalId: `ext-off-hyb-${slug}`,
        externalUsername: `off-hyb-${slug}`,
        status: 'linked',
      },
      {
        providerId,
        userId: otpUserId,
        externalId: `ext-off-otp-${slug}`,
        externalUsername: `off-otp-${slug}`,
        status: 'linked',
      },
      {
        providerId,
        userId: dropUserId,
        externalId: `ext-off-drp-${slug}`,
        externalUsername: `off-drp-${slug}`,
        status: 'linked',
      },
    ]);

    const preview = ssoTurnOffPreviewResponseSchema.parse(
      (await harness.request({ method: 'GET', path: '/sso/turn-off/preview', bearer: ownerToken }))
        .body,
    );
    expect(preview.users.find((u) => u.userId === dirUserId)?.conversionSource).toBe(
      'directory_password',
    );
    expect(preview.users.find((u) => u.userId === hybUserId)?.conversionSource).toBe(
      'existing_hybrid_password',
    );
    expect(preview.users.find((u) => u.userId === otpUserId)?.conversionSource).toBe(
      'one_time_password',
    );

    const turnOffRes = await harness.request({
      method: 'POST',
      path: '/sso/turn-off',
      bearer: ownerToken,
      payload: {
        keepUserIds: [dirUserId, hybUserId, otpUserId],
        confirmPassword: OWNER_PASS,
      },
    });
    expect(turnOffRes.status).toBe(200);
    const turnedOff = ssoTurnOffResponseSchema.parse(turnOffRes.body);
    expect(turnedOff.keptUserCount).toBe(3);
    expect(turnedOff.deactivatedUserCount).toBeGreaterThanOrEqual(1);
    const generatedOtp = turnedOff.oneTimePasswords.find((entry) => entry.userId === otpUserId);
    expect(generatedOtp?.password).toHaveLength(SSO_CONVERSION_PASSWORD_LENGTH);
    await assertNotInAuditLog([generatedOtp?.password ?? '']);

    const [droppedRow] = await harness.db
      .select({
        isActive: schema.auth.users.isActive,
        deactivatedBy: schema.auth.users.deactivatedBy,
      })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, dropUserId));
    expect(droppedRow).toEqual({ isActive: false, deactivatedBy: 'sso_off' });

    // Kept users can sign in locally with their converted credentials.
    expect((await harness.login(`off-dir-${slug}`, cachedDirPass)).user.id).toBe(dirUserId);
    expect((await harness.login(`off-hyb-${slug}`, 'Keep-Hybrid-Password-55!')).user.id).toBe(
      hybUserId,
    );
    expect(
      (await harness.login(`off-otp-${slug}`, generatedOtp?.password ?? '')).user
        .mustChangePassword,
    ).toBe(true);

    // Re-enabling same provider/realm reactivates sso_off users and clears converted non-owner local passwords when hybrid=false.
    const reenableRes = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Switched LDAP',
        publicUrl: null,
        config: baseLdapConfig,
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'family', policy: 'auto' }],
        defaultRoleId: memberRoleId,
        allowLocalCredentials: false,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(reenableRes.status).toBe(200);

    const [reactivatedDropped] = await harness.db
      .select({
        isActive: schema.auth.users.isActive,
        deactivatedBy: schema.auth.users.deactivatedBy,
      })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, dropUserId));
    expect(reactivatedDropped).toEqual({ isActive: true, deactivatedBy: null });
  });
});

describe('Transactional Merge and owner management actions', () => {
  it('merges every FK including firewall_rules.created_by, renames colliding PAT, preserves personal calendars, leaves audit_log untouched, and soft-deletes loser', async () => {
    const winnerId = await createTestUser(harness.db, {
      username: `mrg-win-${slug}`,
      displayName: 'Merge Winner',
      email: `mrg-win-${slug}@example.test`,
      password: '',
      roleKey: 'member',
    });
    const loserId = await createTestUser(harness.db, {
      username: `mrg-los-${slug}`,
      displayName: 'Merge Loser',
      email: `mrg-los-${slug}@example.test`,
      password: 'Loser-Password-1234!',
      roleKey: 'member',
    });
    trackedUserIds.push(winnerId, loserId);

    const [permRow] = await harness.db
      .select({ id: schema.auth.permissions.id })
      .from(schema.auth.permissions)
      .where(eq(schema.auth.permissions.key, 'scene:read'))
      .limit(1);
    const [otherPermRow] = await harness.db
      .select({ id: schema.auth.permissions.id })
      .from(schema.auth.permissions)
      .where(eq(schema.auth.permissions.key, 'dashboard:manage'))
      .limit(1);
    if (permRow === undefined || otherPermRow === undefined) {
      throw new Error('Expected seeded scene:read and dashboard:manage permissions');
    }
    const permId = permRow.id;
    const otherPermId = otherPermRow.id;

    await harness.db.insert(schema.auth.userPermissions).values([
      { userId: winnerId, permissionId: permId, scope: '*', effect: 'allow', grantedBy: ownerId },
      {
        userId: loserId,
        permissionId: otherPermId,
        scope: '*',
        effect: 'allow',
        grantedBy: ownerId,
      },
    ]);

    const [winnerCal] = await harness.db
      .insert(schema.registry.calendars)
      .values({
        kind: 'personal',
        name: `Win Cal ${slug}`,
        color: 'blue',
        ownerUserId: winnerId,
        createdBy: winnerId,
      })
      .returning({ id: schema.registry.calendars.id });
    const [loserCal] = await harness.db
      .insert(schema.registry.calendars)
      .values({
        kind: 'personal',
        name: `Los Cal ${slug}`,
        color: 'green',
        ownerUserId: loserId,
        createdBy: loserId,
      })
      .returning({ id: schema.registry.calendars.id });

    const [automation] = await harness.db
      .insert(schema.registry.automations)
      .values({
        key: `merge_auto_${slug}`,
        name: 'Loser Automation',
        definition: { triggers: [{ type: 'manual' }], then: [] },
        createdBy: loserId,
      })
      .returning({ id: schema.registry.automations.id });
    const [scene] = await harness.db
      .insert(schema.registry.scenes)
      .values({
        key: `merge_scene_${slug}`,
        name: 'Loser Scene',
        createdBy: loserId,
      })
      .returning({ id: schema.registry.scenes.id });
    const [dashboard] = await harness.db
      .insert(schema.registry.dashboards)
      .values({
        name: `Loser Dashboard ${slug}`,
        createdBy: loserId,
      })
      .returning({ id: schema.registry.dashboards.id });
    const [aliasEntity] = await harness.db
      .insert(schema.registry.entities)
      .values({
        entityId: `sensor.merge_alias_${slug}`,
        source: 'derived',
        name: 'Merge Alias Entity',
      })
      .returning({ id: schema.registry.entities.id });
    const [alias] = await harness.db
      .insert(schema.registry.aliases)
      .values({
        entityId: aliasEntity?.id ?? '',
        behavesAs: 'sensor_numeric',
        createdBy: loserId,
      })
      .returning({ id: schema.registry.aliases.id });
    const [fwRule] = await harness.db
      .insert(schema.system.firewallRules)
      .values({
        kind: 'block',
        target: '198.51.100.42/32',
        scope: 'nebula',
        note: `merge rule ${slug}`,
        createdBy: loserId,
      })
      .returning({ id: schema.system.firewallRules.id });

    // Colliding PAT name on both winner and loser.
    await harness.db.insert(schema.auth.accessTokens).values([
      {
        userId: winnerId,
        name: 'Home CLI',
        tokenHash: hashOpaqueToken(`win-pat-${slug}`),
        tokenPrefix: 'nbh_w',
      },
      {
        userId: loserId,
        name: 'Home CLI',
        tokenHash: hashOpaqueToken(`los-pat-${slug}`),
        tokenPrefix: 'nbh_l',
      },
    ]);

    const auditTraceId = `merge-audit-${slug}`;
    trackedAuditTraceIds.push(auditTraceId);
    await harness.db.insert(schema.system.auditLog).values({
      actorType: 'user',
      actorUserId: loserId,
      actorLabel: `mrg-los-${slug}`,
      action: 'scene.apply',
      result: 'success',
      traceId: auditTraceId,
      details: {},
    });

    const previewRes = await harness.request({
      method: 'POST',
      path: '/users/merge/preview',
      bearer: ownerToken,
      payload: { ssoUserId: winnerId, localUserId: loserId, winner: 'sso' },
    });
    expect(previewRes.status).toBe(200);
    const preview = ssoMergePreviewResponseSchema.parse(previewRes.body);
    expect(preview.deduplicatesPersonalCalendar).toBe(true);
    expect(preview.loserResources).toMatchObject({
      automations: 1,
      scenes: 1,
      aliases: 1,
      dashboards: 1,
      calendars: 1,
      accessTokens: 1,
      firewallRules: 1,
      renamedAccessTokens: ['Home CLI (2)'],
    });

    const mergeRes = await harness.request({
      method: 'POST',
      path: '/users/merge',
      bearer: ownerToken,
      payload: {
        ssoUserId: winnerId,
        localUserId: loserId,
        winner: 'sso',
        confirmPassword: OWNER_PASS,
      },
    });
    expect(mergeRes.status).toBe(200);
    const merged = ssoMergeResponseSchema.parse(mergeRes.body);
    expect(merged.winnerUserId).toBe(winnerId);
    expect(merged.loserUserId).toBe(loserId);

    // Every FK now points to winner.
    const [autoAfter] = await harness.db
      .select({ createdBy: schema.registry.automations.createdBy })
      .from(schema.registry.automations)
      .where(eq(schema.registry.automations.id, automation?.id ?? ''));
    expect(autoAfter?.createdBy).toBe(winnerId);

    const [sceneAfter] = await harness.db
      .select({ createdBy: schema.registry.scenes.createdBy })
      .from(schema.registry.scenes)
      .where(eq(schema.registry.scenes.id, scene?.id ?? ''));
    expect(sceneAfter?.createdBy).toBe(winnerId);

    const [dashAfter] = await harness.db
      .select({ createdBy: schema.registry.dashboards.createdBy })
      .from(schema.registry.dashboards)
      .where(eq(schema.registry.dashboards.id, dashboard?.id ?? ''));
    expect(dashAfter?.createdBy).toBe(winnerId);

    const [aliasAfter] = await harness.db
      .select({ createdBy: schema.registry.aliases.createdBy })
      .from(schema.registry.aliases)
      .where(eq(schema.registry.aliases.id, alias?.id ?? ''));
    expect(aliasAfter?.createdBy).toBe(winnerId);

    const [fwAfter] = await harness.db
      .select({ createdBy: schema.system.firewallRules.createdBy })
      .from(schema.system.firewallRules)
      .where(eq(schema.system.firewallRules.id, fwRule?.id ?? ''));
    expect(fwAfter?.createdBy).toBe(winnerId);

    // Winner's PAT stayed "Home CLI"; loser's moved and became "Home CLI (2)".
    const tokensAfter = await harness.db
      .select({ name: schema.auth.accessTokens.name, userId: schema.auth.accessTokens.userId })
      .from(schema.auth.accessTokens)
      .where(eq(schema.auth.accessTokens.userId, winnerId));
    expect(tokensAfter.map((row) => row.name).sort()).toEqual(['Home CLI', 'Home CLI (2)']);

    // Both personal calendars preserved (loser's converted to custom, owned by none, createdBy winner).
    const [winnerCalAfter] = await harness.db
      .select({
        kind: schema.registry.calendars.kind,
        ownerUserId: schema.registry.calendars.ownerUserId,
      })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.id, winnerCal?.id ?? ''));
    expect(winnerCalAfter).toEqual({ kind: 'personal', ownerUserId: winnerId });

    const [loserCalAfter] = await harness.db
      .select({
        kind: schema.registry.calendars.kind,
        ownerUserId: schema.registry.calendars.ownerUserId,
        createdBy: schema.registry.calendars.createdBy,
      })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.id, loserCal?.id ?? ''));
    expect(loserCalAfter).toEqual({ kind: 'custom', ownerUserId: null, createdBy: winnerId });

    // Winner user_permissions kept; loser's discarded.
    const loserPerms = await harness.db
      .select({ userId: schema.auth.userPermissions.userId })
      .from(schema.auth.userPermissions)
      .where(eq(schema.auth.userPermissions.userId, loserId));
    expect(loserPerms).toHaveLength(0);
    const winnerPerms = await harness.db
      .select({ permissionId: schema.auth.userPermissions.permissionId })
      .from(schema.auth.userPermissions)
      .where(eq(schema.auth.userPermissions.userId, winnerId));
    expect(winnerPerms).toEqual([{ permissionId: permId }]);

    // system.audit_log is NEVER rewritten.
    const [auditAfter] = await harness.db
      .select({ actorUserId: schema.system.auditLog.actorUserId })
      .from(schema.system.auditLog)
      .where(eq(schema.system.auditLog.traceId, auditTraceId));
    expect(auditAfter?.actorUserId).toBe(loserId);

    // Loser is soft-deleted with merged_into = winnerId and cleared password hash.
    const [loserAfter] = await harness.db
      .select({
        isActive: schema.auth.users.isActive,
        deletedAt: schema.auth.users.deletedAt,
        passwordHash: schema.auth.users.passwordHash,
        mergedInto: schema.auth.users.mergedInto,
      })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, loserId));
    expect(loserAfter?.isActive).toBe(false);
    expect(loserAfter?.deletedAt).not.toBeNull();
    expect(loserAfter?.passwordHash).toBe('');
    expect(loserAfter?.mergedInto).toBe(winnerId);
  });

  it('executes owner actions: Reset password, Reset 2FA, Sign out everywhere, and Transfer automations', async () => {
    const targetId = await createTestUser(harness.db, {
      username: `act-tgt-${slug}`,
      displayName: 'Action Target',
      password: 'Old-Target-Password-12!',
      roleKey: 'member',
    });
    const recipientId = await createTestUser(harness.db, {
      username: `act-rcv-${slug}`,
      displayName: 'Transfer Recipient',
      password: 'Recipient-Password-12!',
      roleKey: 'member',
    });
    trackedUserIds.push(targetId, recipientId);

    const targetAuth = await harness.login(`act-tgt-${slug}`, 'Old-Target-Password-12!');

    // Seed confirmed TOTP + recovery code.
    await harness.db.insert(schema.auth.totpSecrets).values({
      userId: targetId,
      secret: Buffer.from('encrypted-secret-bytes'),
      confirmedAt: harness.clock.now(),
    });
    await harness.db.insert(schema.auth.totpRecoveryCodes).values({
      userId: targetId,
      codeHash: hashOpaqueToken(`recovery-${slug}`),
    });

    // Seed a creator-paused automation.
    const [pausedAuto] = await harness.db
      .insert(schema.registry.automations)
      .values({
        key: `transfer_auto_${slug}`,
        name: 'Paused Transfer Automation',
        definition: { triggers: [{ type: 'manual' }], then: [] },
        isEnabled: false,
        pausedReason: 'creator_deactivated',
        createdBy: targetId,
      })
      .returning({ id: schema.registry.automations.id });

    // Sign out everywhere revokes sessions and cuts JWT immediately.
    const signOutRes = await harness.request({
      method: 'POST',
      path: `/users/${targetId}/sign-out`,
      bearer: ownerToken,
    });
    expect(signOutRes.status).toBe(204);
    expect(
      (
        await harness.request({
          method: 'GET',
          path: '/auth/session',
          bearer: targetAuth.tokens.accessToken,
        })
      ).status,
    ).toBe(401);

    // Reset 2FA clears totpSecrets and totpRecoveryCodes.
    const reset2faRes = await harness.request({
      method: 'DELETE',
      path: `/users/${targetId}/two-factor`,
      bearer: ownerToken,
      payload: { confirmPassword: OWNER_PASS },
    });
    expect(reset2faRes.status).toBe(204);
    expect(
      await harness.db
        .select({ userId: schema.auth.totpSecrets.userId })
        .from(schema.auth.totpSecrets)
        .where(eq(schema.auth.totpSecrets.userId, targetId)),
    ).toHaveLength(0);
    expect(
      await harness.db
        .select({ id: schema.auth.totpRecoveryCodes.id })
        .from(schema.auth.totpRecoveryCodes)
        .where(eq(schema.auth.totpRecoveryCodes.userId, targetId)),
    ).toHaveLength(0);

    // Reset password returns 24-char OTP, sets must_change_password = true, never audited.
    const resetPwRes = await harness.request({
      method: 'POST',
      path: `/users/${targetId}/reset-password`,
      bearer: ownerToken,
      payload: { confirmPassword: OWNER_PASS },
    });
    expect(resetPwRes.status).toBe(200);
    const resetPw = resetPasswordResponseSchema.parse(resetPwRes.body);
    expect(resetPw.oneTimePassword).toHaveLength(SSO_CONVERSION_PASSWORD_LENGTH);
    expect(resetPw.mustChangePassword).toBe(true);
    await assertNotInAuditLog([resetPw.oneTimePassword]);

    // Transfer paused automations moves ownership cleanly.
    const transferRes = await harness.request({
      method: 'POST',
      path: `/users/${targetId}/transfer-automations`,
      bearer: ownerToken,
      payload: { targetUserId: recipientId, scope: 'paused' },
    });
    expect(transferRes.status).toBe(200);
    const transferred = transferAutomationsResponseSchema.parse(transferRes.body);
    expect(transferred.transferredCount).toBe(1);
    expect(transferred.automationIds).toEqual([pausedAuto?.id]);

    const [afterTransfer] = await harness.db
      .select({ createdBy: schema.registry.automations.createdBy })
      .from(schema.registry.automations)
      .where(and(eq(schema.registry.automations.id, pausedAuto?.id ?? '')));
    expect(afterTransfer?.createdBy).toBe(recipientId);
  });
});

describe('Guards on roles, owners, local passwords and reactivation', () => {
  /**
   * Creates an SSO-only member linked to the test provider.
   *
   * @param label - Distinguishes the account.
   * @returns The user id.
   */
  async function linkedSsoOnlyUser(label: string): Promise<string> {
    const userId = await createTestUser(harness.db, {
      username: `guard-${label}-${slug}`,
      displayName: `Guard ${label}`,
      password: '',
      roleKey: 'member',
    });
    trackedUserIds.push(userId);
    await harness.db.insert(schema.auth.ssoIdentities).values({
      providerId,
      userId,
      externalId: `guard-${label}-${slug}`,
      status: 'linked',
    });

    return userId;
  }

  it('refuses an owner without a local password and keeps local accounts their password', async () => {
    const ssoOnlyId = await linkedSsoOnlyUser('owner');

    const promote = await harness.request({
      method: 'PATCH',
      path: `/users/${ssoOnlyId}`,
      bearer: ownerToken,
      payload: { role: 'owner' },
    });
    expect(promote.status).toBe(409);
    expect(errorPayloadSchema.parse(promote.body).error.details?.['reason']).toBe(
      'owner_needs_local_password',
    );

    const dropLocal = await harness.request({
      method: 'DELETE',
      path: `/users/${memberId}/local-password`,
      bearer: ownerToken,
      payload: { confirmPassword: OWNER_PASS },
    });
    expect(dropLocal.status).toBe(409);
    expect(errorPayloadSchema.parse(dropLocal.body).error.details?.['reason']).toBe(
      'not_sso_linked',
    );
    expect((await harness.login(MEMBER_USER, MEMBER_PASS)).user.id).toBe(memberId);
  });

  it('refuses to delete a role single sign-on gives out', async () => {
    const created = await harness.request({
      method: 'POST',
      path: '/roles',
      bearer: ownerToken,
      payload: { name: `Guard role ${slug}`, from: 'member' },
    });
    expect(created.status).toBe(201);
    const roleId = z.object({ id: z.uuid() }).parse(created.body).id;

    await harness.db
      .insert(schema.auth.ssoRoleMappings)
      .values({ providerId, groupName: `guard-${slug}`, roleId, sortOrder: 99 });

    const refused = await harness.request({
      method: 'DELETE',
      path: `/roles/${roleId}`,
      bearer: ownerToken,
    });
    expect(refused.status).toBe(409);
    expect(errorPayloadSchema.parse(refused.body).error.details?.['reason']).toBe(
      'role_used_by_sso',
    );

    await harness.db
      .delete(schema.auth.ssoRoleMappings)
      .where(eq(schema.auth.ssoRoleMappings.roleId, roleId));
    const deleted = await harness.request({
      method: 'DELETE',
      path: `/roles/${roleId}`,
      bearer: ownerToken,
    });
    expect(deleted.status).toBe(204);
  });

  it('keeps a directory block through off-then-on and lifts it once the account is unlinked', async () => {
    const userId = await linkedSsoOnlyUser('reactivate');

    await harness.db
      .update(schema.auth.users)
      .set({ isActive: false, deactivatedBy: 'directory' })
      .where(eq(schema.auth.users.id, userId));

    const turnOff = await harness.request({
      method: 'PATCH',
      path: `/users/${userId}`,
      bearer: ownerToken,
      payload: { isActive: false },
    });
    expect(turnOff.status).toBe(200);

    const blocked = await harness.request({
      method: 'PATCH',
      path: `/users/${userId}`,
      bearer: ownerToken,
      payload: { isActive: true },
    });
    expect(blocked.status).toBe(409);
    expect(errorPayloadSchema.parse(blocked.body).error.details?.['reason']).toBe(
      'directory_disabled',
    );

    await harness.db
      .update(schema.auth.ssoIdentities)
      .set({ status: 'excluded', userId: null })
      .where(eq(schema.auth.ssoIdentities.userId, userId));

    const lifted = await harness.request({
      method: 'PATCH',
      path: `/users/${userId}`,
      bearer: ownerToken,
      payload: { isActive: true },
    });
    expect(lifted.status).toBe(200);
  });

  it('refuses to activate over a live provider and relinks people when the directory changes', async () => {
    const activateAgain = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Second LDAP',
        publicUrl: null,
        config: baseLdapConfig,
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'family', policy: 'auto' }],
        defaultRoleId: memberRoleId,
        allowLocalCredentials: false,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(activateAgain.status).toBe(409);
    expect(errorPayloadSchema.parse(activateAgain.body).error.details?.['reason']).toBe(
      'already_active',
    );

    const userId = await linkedSsoOnlyUser('realm');
    const moved = await harness.request({
      method: 'PUT',
      path: '/sso/connection',
      bearer: ownerToken,
      payload: {
        config: { ...baseLdapConfig, baseDn: 'dc=moved,dc=test' },
        confirmPassword: OWNER_PASS,
      },
    });
    expect(moved.status).toBe(200);

    const [identity] = await harness.db
      .select({ status: schema.auth.ssoIdentities.status })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.userId, userId));
    expect(identity?.status).toBe('relink');
  });

  it('refuses a password reset that could not sign in while local passwords are off', async () => {
    const userId = await linkedSsoOnlyUser('reset');

    await harness.db
      .update(schema.auth.ssoProviders)
      .set({ allowLocalCredentials: false })
      .where(eq(schema.auth.ssoProviders.id, providerId));

    try {
      const reset = await harness.request({
        method: 'POST',
        path: `/users/${userId}/reset-password`,
        bearer: ownerToken,
        payload: { confirmPassword: OWNER_PASS },
      });
      expect(reset.status).toBe(409);
      expect(errorPayloadSchema.parse(reset.body).error.details?.['reason']).toBe(
        'local_credentials_disabled',
      );
    } finally {
      await harness.db
        .update(schema.auth.ssoProviders)
        .set({ allowLocalCredentials: true })
        .where(eq(schema.auth.ssoProviders.id, providerId));
    }
  });
});
