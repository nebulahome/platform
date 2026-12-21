/**
 * LDAP single sign-on against a real directory: LLDAP in Docker, spoken to over LDAPS with a
 * certificate signed by a CA made for the run (PLAN_SSO F9, HANDOFF §6.2 and §9.1). The other LDAP
 * suite talks to a fake `ldapts` client; this one runs the real client, the real TLS handshake and
 * a real directory's answers.
 *
 * It starts its own container on loopback ports, pinned to one LLDAP release, and removes it at the
 * end. Without Docker the suite skips itself.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ssoLastSyncResultSchema, ssoTestConnectionResponseSchema } from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';

import { LDAP_PRESETS } from '@/services/sso/presets.js';

import {
  cleanupSso,
  cleanupTestUsers,
  createSsoTestHarness,
  createTestClock,
  createTestUser,
  generateTestCaAndLeaf,
  roleIdByKey,
  type SsoTestHarness,
} from './sso-test-helpers.js';

/** The LLDAP release the suite was written against. */
const IMAGE = 'lldap/lldap:v0.6.2';

const CONTAINER = `nebula-sso-lldap-live-${String(process.pid)}`;
const LDAPS_PORT = 16_360;
const HTTP_PORT = 17_171;
const BASE_DN = 'dc=example,dc=local';
const ADMIN_PASS = 'live-lldap-admin-password';
const USER_PASS = 'Live-Directory-Password-7';
const slug = String(process.pid);
const OWNER_USER = `llive-owner-${slug}`;
const OWNER_PASS = 'Live-Owner-Password-31!';
const ALICE = `alice${slug}`;
const BOB = `bob${slug}`;

/**
 * Runs a Docker command.
 *
 * @param args - Its arguments.
 * @returns What it printed.
 */
function docker(args: readonly string[]): string {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/**
 * Tells whether a Docker engine answers.
 *
 * @returns True when one does.
 */
function hasDocker(): boolean {
  try {
    docker(['version', '--format', '{{.Server.Version}}']);

    return true;
  } catch {
    return false;
  }
}

/**
 * Waits until a loopback port takes connections.
 *
 * @param port - The port.
 * @param timeoutMs - How long to keep trying.
 */
async function waitForPort(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const isOpen = await new Promise<boolean>((resolve) => {
      const socket = connect({ host: '127.0.0.1', port });

      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => {
        resolve(false);
      });
    });

    if (isOpen) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Port ${String(port)} did not open in time`);
}

/**
 * Waits until LLDAP answers its health check: Docker's port opens before LLDAP listens behind it.
 *
 * @param timeoutMs - How long to keep trying.
 */
async function waitForLldap(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${String(HTTP_PORT)}/health`);

      if (response.ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error('LLDAP did not become healthy in time');
}

/** The admin token for LLDAP's GraphQL API. */
let lldapToken = '';

/**
 * Asks LLDAP's GraphQL API, as its admin.
 *
 * @param query - The query or mutation.
 * @param variables - Its variables.
 * @returns The answer's data.
 */
async function graphql(query: string, variables: Record<string, unknown> = {}): Promise<unknown> {
  const response = await fetch(`http://127.0.0.1:${String(HTTP_PORT)}/api/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${lldapToken}` },
    body: JSON.stringify({ query, variables }),
  });
  const body = z
    .object({ data: z.unknown().optional(), errors: z.array(z.unknown()).optional() })
    .parse(await response.json());

  if (body.errors !== undefined) {
    throw new Error(`LLDAP refused: ${JSON.stringify(body.errors)}`);
  }

  return body.data;
}

/**
 * Creates a directory user with a password, in the given groups.
 *
 * @param id - Their uid.
 * @param groupIds - LLDAP group ids to add them to.
 */
async function addDirectoryUser(id: string, groupIds: readonly number[]): Promise<void> {
  await graphql('mutation($user: CreateUserInput!) { createUser(user: $user) { id } }', {
    user: { id, email: `${id}@example.local`, displayName: id },
  });
  // Passwords travel over OPAQUE, which only LLDAP's own tool speaks.
  docker([
    'exec',
    CONTAINER,
    '/app/lldap_set_password',
    '--base-url',
    'http://localhost:17170',
    '--admin-username',
    'admin',
    '--admin-password',
    ADMIN_PASS,
    '--username',
    id,
    '--password',
    USER_PASS,
  ]);

  for (const groupId of groupIds) {
    await graphql(
      'mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }',
      {
        u: id,
        g: groupId,
      },
    );
  }
}

const isDockerHere = hasDocker();
let harness: SsoTestHarness;
// Set once the harness is open, so a failed container start still cleans up.
let isHarnessOpen = false;
let workDir = '';
let caPem = '';
let familyGroupId = 0;
let ownerToken = '';
let memberRoleId = '';
const createdUserIds: string[] = [];

/**
 * The provider settings for the container, with or without the run's CA.
 *
 * @param withCa - Whether to trust the run's CA.
 * @returns The LDAP configuration.
 */
function liveConfig(withCa: boolean) {
  return {
    kind: 'ldap' as const,
    preset: 'lldap' as const,
    serverUrl: `ldaps://127.0.0.1:${String(LDAPS_PORT)}`,
    security: 'ldaps' as const,
    bindDn: `uid=admin,ou=people,${BASE_DN}`,
    bindPassword: ADMIN_PASS,
    baseDn: BASE_DN,
    userFilter: LDAP_PRESETS.lldap.userFilter,
    groupFilter: LDAP_PRESETS.lldap.groupFilter,
    nestedGroups: false,
    attributes: LDAP_PRESETS.lldap.attributes,
    customCaPem: withCa ? caPem : null,
  };
}

beforeAll(async () => {
  if (!isDockerHere) {
    return;
  }

  const tls = generateTestCaAndLeaf();
  caPem = tls.caPem;
  workDir = mkdtempSync(join(tmpdir(), 'nebula-lldap-'));
  writeFileSync(join(workDir, 'cert.pem'), tls.leafCertPem, { mode: 0o644 });
  writeFileSync(join(workDir, 'key.pem'), tls.leafKeyPem, { mode: 0o644 });

  docker([
    'create',
    '--name',
    CONTAINER,
    '-p',
    `127.0.0.1:${String(LDAPS_PORT)}:6360`,
    '-p',
    `127.0.0.1:${String(HTTP_PORT)}:17170`,
    '-e',
    'LLDAP_JWT_SECRET=live-test-jwt-secret-only-for-this-run',
    '-e',
    'LLDAP_KEY_SEED=live-test-key-seed-only-for-this-run',
    '-e',
    `LLDAP_LDAP_USER_PASS=${ADMIN_PASS}`,
    '-e',
    `LLDAP_LDAP_BASE_DN=${BASE_DN}`,
    '-e',
    'LLDAP_LDAPS_OPTIONS__ENABLED=true',
    '-e',
    'LLDAP_LDAPS_OPTIONS__PORT=6360',
    '-e',
    'LLDAP_LDAPS_OPTIONS__CERT_FILE=/data/cert.pem',
    '-e',
    'LLDAP_LDAPS_OPTIONS__KEY_FILE=/data/key.pem',
    IMAGE,
  ]);
  // Copied in rather than mounted, so the run works the same on every host's file sharing.
  docker(['cp', join(workDir, 'cert.pem'), `${CONTAINER}:/data/cert.pem`]);
  docker(['cp', join(workDir, 'key.pem'), `${CONTAINER}:/data/key.pem`]);
  docker(['start', CONTAINER]);
  await waitForLldap(90_000);
  await waitForPort(LDAPS_PORT, 30_000);

  const login = await fetch(`http://127.0.0.1:${String(HTTP_PORT)}/auth/simple/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: ADMIN_PASS }),
  });
  lldapToken = z.object({ token: z.string() }).parse(await login.json()).token;

  const created = z
    .object({ createGroup: z.object({ id: z.int() }) })
    .parse(await graphql('mutation { createGroup(name: "family") { id } }'));
  familyGroupId = created.createGroup.id;
  await addDirectoryUser(ALICE, [familyGroupId]);

  harness = await createSsoTestHarness({
    applicationName: 'api-sso-ldap-live-test',
    clock: createTestClock(),
  });
  isHarnessOpen = true;
  await cleanupSso(harness.db);
  memberRoleId = await roleIdByKey(harness.db, 'member');
  createdUserIds.push(
    await createTestUser(harness.db, {
      username: OWNER_USER,
      displayName: 'Live LDAP Owner',
      password: OWNER_PASS,
      roleKey: 'owner',
    }),
  );
  ownerToken = (await harness.login(OWNER_USER, OWNER_PASS)).tokens.accessToken;
}, 180_000);

afterAll(async () => {
  if (!isDockerHere) {
    return;
  }

  try {
    docker(['rm', '-f', CONTAINER]);
  } catch {
    // Already gone.
  }

  rmSync(workDir, { recursive: true, force: true });

  if (isHarnessOpen) {
    const rows = await harness.db
      .select({ id: schema.auth.users.id, username: schema.auth.users.username })
      .from(schema.auth.users);
    createdUserIds.push(
      ...rows.filter((row) => row.username === ALICE || row.username === BOB).map((row) => row.id),
    );
    await cleanupSso(harness.db);
    await cleanupTestUsers(harness.db, createdUserIds);
    await harness.close();
  }
});

describe.skipIf(!isDockerHere)('LDAP over TLS against a real directory', () => {
  it('refuses the directory’s certificate without the house CA and trusts it with it', async () => {
    const untrusted = await harness.request({
      method: 'POST',
      path: '/sso/test-connection',
      bearer: ownerToken,
      payload: { config: liveConfig(false) },
    });
    expect(untrusted.status).toBe(200);
    expect(ssoTestConnectionResponseSchema.parse(untrusted.body).ok).toBe(false);

    const trusted = await harness.request({
      method: 'POST',
      path: '/sso/test-connection',
      bearer: ownerToken,
      payload: { config: liveConfig(true) },
    });
    expect(trusted.status).toBe(200);
    expect(ssoTestConnectionResponseSchema.parse(trusted.body).ok).toBe(true);
  });

  it('signs a directory user in over LDAPS and follows the directory on sync', async () => {
    const activated = await harness.request({
      method: 'POST',
      path: '/sso/activate',
      bearer: ownerToken,
      payload: {
        label: 'Live LLDAP',
        publicUrl: null,
        config: liveConfig(true),
        defaultAccessPolicy: 'blocked',
        groups: [{ groupName: 'family', policy: 'auto' }],
        defaultRoleId: memberRoleId,
        confirmPassword: OWNER_PASS,
      },
    });
    expect(activated.status).toBe(200);

    const wrong = await harness.request({
      method: 'POST',
      path: '/auth/login',
      payload: { username: ALICE, password: 'not-her-password' },
    });
    expect(wrong.status).toBe(401);

    const signedIn = await harness.login(ALICE, USER_PASS);
    expect(signedIn.user.authMethod).toBe('ldap');
    expect(signedIn.user.sso).toMatchObject({ kind: 'ldap', status: 'linked' });

    // Bob joins the family in the directory: the next sync lets him in before he ever signs in.
    await addDirectoryUser(BOB, [familyGroupId]);
    const first = ssoLastSyncResultSchema.parse(
      (await harness.request({ method: 'POST', path: '/sso/sync', bearer: ownerToken })).body,
    );
    expect(first.outcome).toBe('ok');
    expect(first.usersCreated).toBe(1);

    // Alice leaves the family: the next sync turns her off.
    await graphql(
      'mutation($u: String!, $g: Int!) { removeUserFromGroup(userId: $u, groupId: $g) { ok } }',
      { u: ALICE, g: familyGroupId },
    );
    const second = ssoLastSyncResultSchema.parse(
      (await harness.request({ method: 'POST', path: '/sso/sync', bearer: ownerToken })).body,
    );
    expect(second.usersDeactivated).toBe(1);

    const [alice] = await harness.db
      .select({ isActive: schema.auth.users.isActive })
      .from(schema.auth.users)
      .where(eq(schema.auth.users.username, ALICE));
    expect(alice?.isActive).toBe(false);
  });
});
