/**
 * End-to-end LDAP integration tests against real PostgreSQL, real Fastify routes, and a
 * deterministic injectable `ldapts` client factory (zero external LAN/network calls).
 *
 * Covers D2 activation enforcement, anti-enumeration unknown-user limiting, empty-password
 * rejection, argon2id directory password caching, LDAP lockout at 5 failures, directory sync
 * role mapping, owner protection, UserLifecycleService deactivation/automation pause, refused
 * manual reactivation, and directory reactivation keeping automations paused.
 */
import { randomUUID } from 'node:crypto';

import { eq, inArray } from 'drizzle-orm';
import { InvalidCredentialsError, type Entry, type SearchOptions, type SearchResult } from 'ldapts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  LDAP_FAILED_LOGIN_LIMIT,
  SSO_UNKNOWN_USER_LIMIT,
  automationViewSchema,
  createAccessTokenResponseSchema,
  ssoLastSyncResultSchema,
} from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';

import { verifyPassword } from '@/auth/password.js';
import type { LdapClientLike } from '@/services/sso/ldap.js';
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
const OWNER_USER = `ldap-own-${slug}`;
const OWNER_PASS = 'Owner-Ldap-Pass-9876!';
const AUTO_USER = `lauto-${slug}`;
const APPROVE_USER = `lappr-${slug}`;
const BLOCKED_USER = `lblk-${slug}`;
const USER_PASS = 'Directory-User-Pass-42!';

const errorPayloadSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

type FakeDirUser = {
  dn: string;
  externalId: string;
  username: string;
  email: string;
  displayName: string;
  password: string;
  groups: string[];
  isDisabled: boolean;
};

const directory = new Map<string, FakeDirUser>();
let ldapConnectionsOpened = 0;

/**
 * Converts a fake directory record into an `ldapts` `Entry` shaped for OpenLDAP.
 *
 * @param user - Fake directory user record.
 * @returns Entry object returned by mock `search`.
 */
function toLdapEntry(user: FakeDirUser): Entry {
  return {
    dn: user.dn,
    entryUUID: user.externalId,
    uid: user.username,
    mail: user.email,
    cn: user.displayName,
    memberOf: user.groups.map((group) => `cn=${group},ou=groups,dc=example,dc=local`),
    ...(user.isDisabled ? { pwdAccountLockedTime: '20261220120000Z' } : {}),
  };
}

/**
 * Creates a mock `ldapts` client backed by the in-memory `directory` map.
 *
 * @returns Minimal `LdapClientLike` implementation.
 */
function createMockLdapClient(): LdapClientLike {
  ldapConnectionsOpened += 1;

  return {
    /**
     * Simulates StartTLS upgrade (unused in LDAPS tests).
     *
     * @returns Resolved promise.
     */
    startTLS: (): Promise<void> => Promise.resolve(),

    /**
     * Verifies service-account bind or user-DN bind against the in-memory directory.
     *
     * @param dn - Distinguished name.
     * @param password - Submitted password.
     * @returns Resolved promise on success, rejected `InvalidCredentialsError` otherwise.
     */
    bind: (dn: string, password: string): Promise<void> => {
      if (dn === 'cn=svc-nebula,dc=example,dc=local' && password === 'service-bind-secret') {
        return Promise.resolve();
      }

      const match = [...directory.values()].find((user) => user.dn === dn);

      if (match?.password === password) {
        return Promise.resolve();
      }

      return Promise.reject(new InvalidCredentialsError('invalid credentials'));
    },

    /**
     * Answers user lookups and full directory sync queries using the in-memory `directory`.
     *
     * @param baseDn - Search base DN checked to be non-empty.
     * @param options - Search filter options.
     * @returns Matching LDAP entries.
     */
    search: (baseDn: string, options?: SearchOptions): Promise<SearchResult> => {
      if (baseDn.length === 0) {
        return Promise.resolve({ searchEntries: [], searchReferences: [] });
      }

      const filterText = options?.filter?.toString() ?? '';

      if (filterText.includes('uid=')) {
        const uidMatch = /\(uid=([^)]+)\)/u.exec(filterText);
        const wanted = uidMatch?.[1]?.toLowerCase() ?? '';
        const found = [...directory.values()].filter(
          (user) => user.username.toLowerCase() === wanted,
        );

        return Promise.resolve({
          searchEntries: found.map(toLdapEntry),
          searchReferences: [],
        });
      }

      if (filterText.includes('entryUUID=')) {
        const idMatch = /\(entryUUID=([^)]+)\)/u.exec(filterText);
        const wanted = idMatch?.[1] ?? '';
        const found = [...directory.values()].filter((user) => user.externalId === wanted);

        return Promise.resolve({
          searchEntries: found.map(toLdapEntry),
          searchReferences: [],
        });
      }

      return Promise.resolve({
        searchEntries: [...directory.values()].map(toLdapEntry),
        searchReferences: [],
      });
    },

    /**
     * Closes the mock connection cleanly.
     *
     * @returns Resolved promise.
     */
    unbind: (): Promise<void> => Promise.resolve(),
  };
}

let harness: SsoTestHarness;
let ownerId = '';
let ownerToken = '';
let adminRoleId = '';
let memberRoleId = '';
let createdUserIds: string[] = [];
let autoUserId = '';
let autoAutomationId = '';
let autoPatToken = '';

const baseLdapConfig = {
  kind: 'ldap' as const,
  preset: 'openldap' as const,
  serverUrl: 'ldaps://ldap.example.local:636',
  security: 'ldaps' as const,
  bindDn: 'cn=svc-nebula,dc=example,dc=local',
  bindPassword: 'service-bind-secret',
  baseDn: 'dc=example,dc=local',
  userFilter: LDAP_PRESETS.openldap.userFilter,
  groupFilter: LDAP_PRESETS.openldap.groupFilter,
  nestedGroups: false,
  attributes: LDAP_PRESETS.openldap.attributes,
};

beforeAll(async () => {
  directory.set(AUTO_USER, {
    dn: `uid=${AUTO_USER},ou=users,dc=example,dc=local`,
    externalId: `uuid-auto-${slug}`,
    username: AUTO_USER,
    email: `${AUTO_USER}@example.test`,
    displayName: 'LDAP Auto User',
    password: USER_PASS,
    groups: ['family'],
    isDisabled: false,
  });
  directory.set(APPROVE_USER, {
    dn: `uid=${APPROVE_USER},ou=users,dc=example,dc=local`,
    externalId: `uuid-appr-${slug}`,
    username: APPROVE_USER,
    email: `${APPROVE_USER}@example.test`,
    displayName: 'LDAP Approve User',
    password: USER_PASS,
    groups: ['guests'],
    isDisabled: false,
  });
  directory.set(BLOCKED_USER, {
    dn: `uid=${BLOCKED_USER},ou=users,dc=example,dc=local`,
    externalId: `uuid-blk-${slug}`,
    username: BLOCKED_USER,
    email: `${BLOCKED_USER}@example.test`,
    displayName: 'LDAP Blocked User',
    password: USER_PASS,
    groups: ['banned'],
    isDisabled: false,
  });

  harness = await createSsoTestHarness({
    applicationName: 'api-sso-ldap-test',
    ldapClientFactory: createMockLdapClient,
    clock: createTestClock(),
  });
  await cleanupSso(harness.db);

  adminRoleId = await roleIdByKey(harness.db, 'admin');
  memberRoleId = await roleIdByKey(harness.db, 'member');
  ownerId = await createTestUser(harness.db, {
    username: OWNER_USER,
    displayName: 'LDAP Owner',
    email: `${OWNER_USER}@example.test`,
    password: OWNER_PASS,
    roleKey: 'owner',
  });
  createdUserIds = [ownerId];

  const ownerAuth = await harness.login(OWNER_USER, OWNER_PASS);
  ownerToken = ownerAuth.tokens.accessToken;
});

afterAll(async () => {
  const rows = await harness.db
    .select({ id: schema.auth.users.id })
    .from(schema.auth.users)
    .where(
      inArray(schema.auth.users.username, [OWNER_USER, AUTO_USER, APPROVE_USER, BLOCKED_USER]),
    );

  for (const row of rows) {
    if (!createdUserIds.includes(row.id)) {
      createdUserIds.push(row.id);
    }
  }

  await cleanupSso(harness.db);
  await cleanupTestUsers(harness.db, createdUserIds);
  await harness.close();
});

describe('LDAP activation, sign-in, security limits, and directory sync', () => {
  it('enforces D2 LDAP activation rules (default blocked and at least one allowed group)', async () => {
    const approveDefault = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Corporate LDAP',
        publicUrl: null,
        config: baseLdapConfig,
        defaultAccessPolicy: 'approve',
        groups: [{ groupName: 'family', policy: 'auto' }],
        defaultRoleId: memberRoleId,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(approveDefault.status).toBe(400);

    const noAllowedGroups = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Corporate LDAP',
        publicUrl: null,
        config: baseLdapConfig,
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'banned', policy: 'blocked' }],
        defaultRoleId: memberRoleId,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(noAllowedGroups.status).toBe(400);

    const valid = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Corporate LDAP',
        publicUrl: null,
        config: baseLdapConfig,
        defaultAccessPolicy: 'blocked',
        groups: [
          { groupName: 'family', policy: 'auto' },
          { groupName: 'guests', policy: 'approve' },
          { groupName: 'banned', policy: 'blocked' },
        ],
        defaultRoleId: memberRoleId,
        roleMappings: [
          { groupName: 'admins', roleId: adminRoleId, sortOrder: 0 },
          { groupName: 'family', roleId: memberRoleId, sortOrder: 1 },
        ],
        confirmPassword: OWNER_PASS,
      },
    });
    expect(valid.status).toBe(200);
    expect(valid.text).not.toContain('service-bind-secret');
  });

  it('rejects empty passwords pre-bind, throttles unknown users uniformly, provisions auto users, and caches argon2id hashes', async () => {
    ldapConnectionsOpened = 0;

    // Empty password rejected by schema validation before any LDAP bind.
    const emptyPw = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: AUTO_USER, password: '' },
    });
    expect(emptyPw.status).toBe(400);
    expect(ldapConnectionsOpened).toBe(0);

    // Whitespace-only password rejected before opening any LDAP connection.
    const spacePw = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: AUTO_USER, password: '   \t ' },
    });
    expect(spacePw.status).toBe(401);
    expect(errorPayloadSchema.parse(spacePw.body).error.message).toBe(
      'Username or password is not correct',
    );
    expect(ldapConnectionsOpened).toBe(0);

    // Unknown user hits UnknownUsernameLimiter after 5 failures with uniform error message.
    const unknownName = `ghost-${slug}`;
    for (let attempt = 1; attempt <= SSO_UNKNOWN_USER_LIMIT; attempt += 1) {
      const res = await harness.request({
        method: 'POST',
        path: '/auth/login',
        payload: { username: unknownName, password: 'wrong-password-attempt' },
      });
      expect(res.status).toBe(401);
      expect(errorPayloadSchema.parse(res.body).error.message).toBe(
        'Username or password is not correct',
      );
    }

    const beforeBlocked = ldapConnectionsOpened;
    const throttledRes = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: unknownName, password: 'wrong-password-attempt' },
    });
    expect(throttledRes.status).toBe(401);
    expect(errorPayloadSchema.parse(throttledRes.body).error.message).toBe(
      'Username or password is not correct',
    );
    expect(ldapConnectionsOpened).toBe(beforeBlocked);

    // Valid bind provisions auto-group user, creates personal calendar, and caches argon2id hash.
    const auth = await harness.login(AUTO_USER, USER_PASS);
    expect(auth.user.authMethod).toBe('ldap');
    expect(auth.user.role).toBe('member');
    autoUserId = auth.user.id;
    createdUserIds.push(autoUserId);

    const calendars = await harness.db
      .select({ kind: schema.registry.calendars.kind })
      .from(schema.registry.calendars)
      .where(eq(schema.registry.calendars.ownerUserId, autoUserId));
    expect(calendars).toEqual([{ kind: 'personal' }]);

    const [identityRow] = await harness.db
      .select({ directoryPasswordHash: schema.auth.ssoIdentities.directoryPasswordHash })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.userId, autoUserId));
    expect(identityRow?.directoryPasswordHash).toMatch(/^\$argon2id\$/u);
    expect(await verifyPassword(identityRow?.directoryPasswordHash ?? '', USER_PASS)).toBe(true);

    // Wrong password for approve/blocked users must return uniform REJECTED.
    const wrongApprove = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: APPROVE_USER, password: 'wrong' },
    });
    expect(wrongApprove.status).toBe(401);
    expect(errorPayloadSchema.parse(wrongApprove.body).error.message).toBe(
      'Username or password is not correct',
    );

    // Valid bind reveals pending_approval / not_authorized only after credential verification.
    const okApprove = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: APPROVE_USER, password: USER_PASS },
    });
    expect(okApprove.status).toBe(401);
    expect(errorPayloadSchema.parse(okApprove.body).error.details?.['reason']).toBe(
      'pending_approval',
    );

    const okBlocked = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: BLOCKED_USER, password: USER_PASS },
    });
    expect(okBlocked.status).toBe(401);
    expect(errorPayloadSchema.parse(okBlocked.body).error.details?.['reason']).toBe(
      'not_authorized',
    );
  });

  /**
   * Provisions `AUTO_USER` via LDAP sign-in if an earlier test has not already created it.
   */
  async function ensureAutoUserProvisioned(): Promise<void> {
    if (autoUserId !== '') {
      return;
    }

    harness.sso.unknownUsers.reset(AUTO_USER);
    const auth = await harness.login(AUTO_USER, USER_PASS);
    autoUserId = auth.user.id;
    createdUserIds.push(autoUserId);
  }

  it('locks existing linked LDAP user after LDAP_FAILED_LOGIN_LIMIT consecutive bad passwords', async () => {
    await ensureAutoUserProvisioned();

    for (let attempt = 1; attempt <= LDAP_FAILED_LOGIN_LIMIT; attempt += 1) {
      const res = await harness.request({
        method: 'POST',
        path: '/auth/login',
        payload: { username: AUTO_USER, password: `bad-ldap-pw-${String(attempt)}` },
      });
      expect(res.status).toBe(401);
      expect(errorPayloadSchema.parse(res.body).error.message).toBe(
        'Username or password is not correct',
      );
    }

    const lockedAttempt = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: AUTO_USER, password: USER_PASS },
    });
    expect(lockedAttempt.status).toBe(401);
    expect(errorPayloadSchema.parse(lockedAttempt.body).error.message).toContain('locked');

    // Clear the lock so directory sync tests continue cleanly.
    await harness.db
      .update(schema.auth.users)
      .set({ failedLoginCount: 0, lockedUntil: null })
      .where(eq(schema.auth.users.id, autoUserId));
  });

  it('syncs groups and roles, deactivates disabled users with paused automations, blocks manual reactivation, and restores cleanly without auto-resuming automations', async () => {
    await ensureAutoUserProvisioned();
    const userAuth = await harness.login(AUTO_USER, USER_PASS);

    // Create a PAT and an enabled automation owned by autoUser.
    const patRes = await harness.request({
      method: 'POST',
      path: '/users/me/tokens',
      bearer: userAuth.tokens.accessToken,
      payload: {
        name: `Sync PAT ${slug}`,
        permissions: [{ key: 'automation:read', scope: '*' }],
      },
    });
    expect(patRes.status).toBe(201);
    autoPatToken = createAccessTokenResponseSchema.parse(patRes.body).secret;

    expect(
      (
        await harness.request({
          method: 'GET',
          path: '/automations',
          bearer: autoPatToken,
        })
      ).status,
    ).toBe(200);

    const autoRes = await harness.request({
      method: 'POST',
      path: '/automations',
      bearer: ownerToken,
      payload: {
        key: `ldap_auto_${slug}`,
        name: 'LDAP Creator Automation',
        isEnabled: true,
        definition: {
          triggers: [{ type: 'manual' }],
          then: [{ type: 'wait_duration', durationMs: 1000 }],
        },
      },
    });
    expect(autoRes.status).toBe(201);
    const createdAutomation = automationViewSchema.parse(autoRes.body);
    autoAutomationId = createdAutomation.id;
    await harness.db
      .update(schema.registry.automations)
      .set({ createdBy: autoUserId })
      .where(eq(schema.registry.automations.id, autoAutomationId));

    // Also link owner to an absent directory ID to verify sync never touches or deactivates owner.
    const [provider] = await harness.db
      .select({ id: schema.auth.ssoProviders.id })
      .from(schema.auth.ssoProviders)
      .limit(1);
    await harness.db.insert(schema.auth.ssoIdentities).values({
      providerId: provider?.id ?? '',
      userId: ownerId,
      externalId: `uuid-missing-owner-${slug}`,
      externalUsername: OWNER_USER,
      status: 'linked',
    });

    // Move user to `admins` group and run sync -> role promoted to admin, seen groups updated.
    const record = directory.get(AUTO_USER);
    if (record === undefined) {
      throw new Error('Missing mock directory user');
    }
    record.groups = ['family', 'admins'];

    const syncPromote = await harness.request({
      method: 'POST',
      path: '/sso/sync',
      bearer: ownerToken,
    });
    expect(syncPromote.status).toBe(200);
    const promoteSummary = ssoLastSyncResultSchema.parse(syncPromote.body);
    expect(promoteSummary.outcome).toBe('ok');
    expect(promoteSummary.groupsSeen).toBeGreaterThanOrEqual(3);

    const [promotedUser] = await harness.db
      .select({ roleId: schema.auth.users.roleId })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, autoUserId));
    expect(promotedUser?.roleId).toBe(adminRoleId);

    const [seenGroup] = await harness.db
      .select({ seenMemberCount: schema.auth.ssoAccessGroups.seenMemberCount })
      .from(schema.auth.ssoAccessGroups)
      .where(eq(schema.auth.ssoAccessGroups.groupName, 'family'));
    expect(seenGroup?.seenMemberCount).toBe(1);

    // Owner remains active with owner role despite not appearing in the directory.
    const [ownerRow] = await harness.db
      .select({
        isActive: schema.auth.users.isActive,
        roleKey: schema.auth.roles.key,
      })
      .from(schema.auth.users)
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(eq(schema.auth.users.id, ownerId));
    expect(ownerRow).toEqual({ isActive: true, roleKey: 'owner' });

    // Disable user in directory and sync -> deactivated by directory, sessions+PAT revoked, automation paused.
    record.isDisabled = true;
    const syncDisable = await harness.request({
      method: 'POST',
      path: '/sso/sync',
      bearer: ownerToken,
    });
    expect(syncDisable.status).toBe(200);
    expect(ssoLastSyncResultSchema.parse(syncDisable.body).usersDeactivated).toBe(1);

    const [deactivatedUser] = await harness.db
      .select({
        isActive: schema.auth.users.isActive,
        deactivatedBy: schema.auth.users.deactivatedBy,
      })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, autoUserId));
    expect(deactivatedUser).toEqual({ isActive: false, deactivatedBy: 'directory' });

    // In-flight JWT and PAT are immediately rejected.
    expect(
      (
        await harness.request({
          method: 'GET',
          path: '/auth/session',
          bearer: userAuth.tokens.accessToken,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await harness.request({
          method: 'GET',
          path: '/automations',
          bearer: autoPatToken,
        })
      ).status,
    ).toBe(401);

    // Automation is paused with creator_deactivated.
    const [pausedAuto] = await harness.db
      .select({
        isEnabled: schema.registry.automations.isEnabled,
        pausedReason: schema.registry.automations.pausedReason,
      })
      .from(schema.registry.automations)
      .where(eq(schema.registry.automations.id, autoAutomationId));
    expect(pausedAuto).toEqual({ isEnabled: false, pausedReason: 'creator_deactivated' });

    // Owner cannot manually reactivate a directory-deactivated user while SSO is enabled.
    const refusedReactivate = await harness.request({
      method: 'PATCH',
      path: `/users/${autoUserId}`,
      bearer: ownerToken,
      payload: { isActive: true },
    });
    expect(refusedReactivate.status).toBe(409);

    // Restoring user in directory reactivates account (PAT stays revoked, automation stays paused).
    record.isDisabled = false;
    const syncRestore = await harness.request({
      method: 'POST',
      path: '/sso/sync',
      bearer: ownerToken,
    });
    expect(syncRestore.status).toBe(200);

    const [restoredUser] = await harness.db
      .select({
        isActive: schema.auth.users.isActive,
        deactivatedBy: schema.auth.users.deactivatedBy,
      })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.id, autoUserId));
    expect(restoredUser).toEqual({ isActive: true, deactivatedBy: null });

    expect(
      (
        await harness.request({
          method: 'GET',
          path: '/automations',
          bearer: autoPatToken,
        })
      ).status,
    ).toBe(401);

    const [stillPaused] = await harness.db
      .select({
        isEnabled: schema.registry.automations.isEnabled,
        pausedReason: schema.registry.automations.pausedReason,
      })
      .from(schema.registry.automations)
      .where(eq(schema.registry.automations.id, autoAutomationId));
    expect(stillPaused).toEqual({ isEnabled: false, pausedReason: 'creator_deactivated' });

    // Re-enabling automation via PATCH clears paused_reason.
    const reEnableRes = await harness.request({
      method: 'PATCH',
      path: `/automations/${autoAutomationId}`,
      bearer: ownerToken,
      payload: { isEnabled: true },
    });
    expect(reEnableRes.status).toBe(200);
    const resumed = automationViewSchema.parse(reEnableRes.body);
    expect(resumed.isEnabled).toBe(true);
    expect(resumed.pausedReason).toBeNull();
  });

  it('creates new directory people in allowed groups and queues the ones that need approval', async () => {
    const newAuto = `lnew-auto-${slug}`;
    const newWait = `lnew-wait-${slug}`;

    for (const [username, groups] of [
      [newAuto, ['family']],
      [newWait, ['guests']],
    ] as const) {
      directory.set(username, {
        dn: `uid=${username},ou=users,dc=example,dc=local`,
        externalId: `uuid-${username}`,
        username,
        email: `${username}@example.test`,
        displayName: username,
        password: USER_PASS,
        groups: [...groups],
        isDisabled: false,
      });
    }

    const synced = await harness.request({ method: 'POST', path: '/sso/sync', bearer: ownerToken });
    expect(synced.status).toBe(200);
    const summary = ssoLastSyncResultSchema.parse(synced.body);
    expect(summary.usersCreated).toBe(1);
    expect(summary.usersPending).toBe(1);

    const [created] = await harness.db
      .select({ id: schema.auth.users.id, passwordHash: schema.auth.users.passwordHash })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.username, newAuto));
    expect(created?.passwordHash).toBe('');
    createdUserIds.push(created?.id ?? '');

    const [waiting] = await harness.db
      .select({ status: schema.auth.ssoIdentities.status })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.externalId, `uuid-${newWait}`));
    expect(waiting?.status).toBe('pending');

    // A second sync finds both rows and creates nothing again.
    const again = ssoLastSyncResultSchema.parse(
      (await harness.request({ method: 'POST', path: '/sso/sync', bearer: ownerToken })).body,
    );
    expect(again.usersCreated).toBe(0);
    expect(again.usersPending).toBe(0);
  });
});
