/**
 * Unit tests for SSO identity provisioning, local-conflict detection, approvals queue pagination,
 * conflict-safe bulk actions, declined list recovery, and relink pairing.
 */
import { getTableName, type Table } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { ConflictError, NotFoundError, ValidationError } from '@nebulahome/contracts';

import type { AuditEntry } from '../audit.js';

import type { RoleSummary } from './access.js';
import {
  allowDeclinedAgain,
  applyRelink,
  approveIdentity,
  bulkApprovals,
  declineIdentity,
  findLocalConflict,
  getRelinkPreview,
  listApprovalsPage,
  listDeclined,
  provisionOrQueueIdentity,
  type ProvisionContext,
  type SsoProviderRecord,
} from './provisioning.js';

const SECRETS_KEY = Buffer.alloc(32, 0x42);
const NOW = new Date('2026-12-20T18:00:00Z');
const PROV_ID = '00000000-0000-4000-8000-000000000100';
const ROLE_OWNER: RoleSummary = {
  id: '00000000-0000-4000-8000-000000000201',
  key: 'owner',
  name: 'Owner',
  isBuiltin: true,
};
const ROLE_MEMBER: RoleSummary = {
  id: '00000000-0000-4000-8000-000000000202',
  key: 'member',
  name: 'Member',
  isBuiltin: true,
};
const ROLE_ADMIN: RoleSummary = {
  id: '00000000-0000-4000-8000-000000000203',
  key: 'admin',
  name: 'Admin',
  isBuiltin: true,
};
const ROLE_SERVICE: RoleSummary = {
  id: '00000000-0000-4000-8000-000000000204',
  key: 'service',
  name: 'Service',
  isBuiltin: true,
};

const ROLES_BY_ID = new Map<string, RoleSummary>([
  [ROLE_OWNER.id, ROLE_OWNER],
  [ROLE_MEMBER.id, ROLE_MEMBER],
  [ROLE_ADMIN.id, ROLE_ADMIN],
  [ROLE_SERVICE.id, ROLE_SERVICE],
]);

const BASE_PROVIDER: SsoProviderRecord = {
  id: PROV_ID,
  kind: 'oidc',
  realm: 'https://idp.example.com',
  label: 'Acme SSO',
  isEnabled: true,
  config: {},
  publicUrl: 'https://home.example.com',
  defaultAccessPolicy: 'blocked',
  defaultRoleId: ROLE_MEMBER.id,
  allowLocalCredentials: false,
  lastSyncAt: null,
  lastSyncResult: null,
  unreachableSince: null,
  updatedAt: NOW,
};

type RecordedWrite = {
  readonly op: 'insert' | 'update' | 'delete';
  readonly table: string;
  readonly values?: unknown;
};

/** Scripted per-table query and returning queues for {@link makeProvisionDb}. */
type ProvisionDbOptions = {
  readonly selectResults?: Readonly<
    Record<string, readonly (readonly Record<string, unknown>[])[]>
  >;
  readonly returningResults?: Readonly<
    Record<string, readonly (readonly Record<string, unknown>[])[]>
  >;
};

/**
 * Creates a table-aware mock DB capturing writes and serving scripted query results.
 *
 * @param options - Per-table select and returning queues.
 * @returns Mock DB handle and recorded write operations.
 */
function makeProvisionDb(options: ProvisionDbOptions): {
  db: ProvisionContext['db'];
  writes: RecordedWrite[];
} {
  const writes: RecordedWrite[] = [];
  const selectCursors = new Map<string, number>();
  const returnCursors = new Map<string, number>();

  const nextSelect = (tableName: string): readonly Record<string, unknown>[] => {
    const queue = options.selectResults?.[tableName] ?? [];
    const index = selectCursors.get(tableName) ?? 0;
    selectCursors.set(tableName, index + 1);

    return queue[index] ?? [];
  };

  const nextReturning = (tableName: string): readonly Record<string, unknown>[] => {
    const queue = options.returningResults?.[tableName] ?? [];
    const index = returnCursors.get(tableName) ?? 0;
    returnCursors.set(tableName, index + 1);

    return queue[index] ?? [];
  };

  const makeSelectChain = () => {
    let tableName = '';
    const chain: Record<string, unknown> = {
      from: (table: Table) => {
        tableName = getTableName(table);

        return chain;
      },
      innerJoin: () => chain,
      leftJoin: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      for: () => chain,
      then: (
        resolve: (value: readonly Record<string, unknown>[]) => unknown,
        reject?: (error: unknown) => unknown,
      ) => Promise.resolve(nextSelect(tableName)).then(resolve, reject),
    };

    return chain;
  };

  const tx = {
    execute: () => Promise.resolve([]),
    select: () => makeSelectChain(),
    insert: (table: Table) => {
      const tableName = getTableName(table);

      return {
        values: (vals: unknown) => {
          writes.push({ op: 'insert', table: tableName, values: vals });
          const chain: Record<string, unknown> = {
            onConflictDoNothing: () => chain,
            onConflictDoUpdate: () => Promise.resolve([]),
            returning: () => Promise.resolve(nextReturning(tableName)),
            then: (resolve: (value: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
              Promise.resolve([]).then(resolve, reject),
          };

          return chain;
        },
      };
    },
    update: (table: Table) => {
      const tableName = getTableName(table);

      return {
        set: (vals: unknown) => {
          writes.push({ op: 'update', table: tableName, values: vals });
          const chain: Record<string, unknown> = {
            where: () => chain,
            returning: () => Promise.resolve(nextReturning(tableName)),
            then: (resolve: (value: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
              Promise.resolve([]).then(resolve, reject),
          };

          return chain;
        },
      };
    },
    delete: (table: Table) => {
      const tableName = getTableName(table);
      writes.push({ op: 'delete', table: tableName });
      const chain: Record<string, unknown> = {
        where: () => chain,
        returning: () => Promise.resolve(nextReturning(tableName)),
        then: (resolve: (value: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
          Promise.resolve([]).then(resolve, reject),
      };

      return chain;
    },
  };

  const db = {
    select: tx.select,
    insert: tx.insert,
    update: tx.update,
    delete: tx.delete,
    transaction: async <T>(work: (handle: typeof tx) => Promise<T>): Promise<T> => work(tx),
  };

  return { db: db as unknown as ProvisionContext['db'], writes };
}

function makeContext(db: ProvisionContext['db']) {
  const audits: AuditEntry[] = [];

  return {
    context: {
      db,
      audit: {
        record: (entry: AuditEntry) => {
          audits.push(entry);

          return Promise.resolve();
        },
      } as unknown as ProvisionContext['audit'],
      secretsKey: SECRETS_KEY,
      now: () => NOW,
    },
    audits,
  };
}

describe('findLocalConflict', () => {
  it('returns email conflict first and username conflict second without auto-linking', async () => {
    const emailDb = makeProvisionDb({
      selectResults: {
        users: [
          [
            {
              id: 'u-1',
              username: 'alice',
              displayName: 'Alice',
              email: 'Alice@Example.com',
              roleId: ROLE_MEMBER.id,
              roleKey: 'member',
              isActive: true,
            },
          ],
        ],
      },
    });
    const emailConflict = await findLocalConflict(emailDb.db, {
      usernameCandidate: 'other',
      email: 'alice@example.com',
    });
    expect(emailConflict?.reason).toBe('email');

    const userDb = makeProvisionDb({
      selectResults: {
        users: [
          [],
          [
            {
              id: 'u-2',
              username: 'bob',
              displayName: 'Bob',
              email: null,
              roleId: ROLE_MEMBER.id,
              roleKey: 'member',
              isActive: true,
            },
          ],
        ],
      },
    });
    const usernameConflict = await findLocalConflict(userDb.db, {
      usernameCandidate: 'ACME\\Bob',
      email: 'bob.new@example.com',
    });
    expect(usernameConflict?.reason).toBe('username');
  });
});

describe('provisionOrQueueIdentity', () => {
  it('refuses excluded and disabled identities and blocks relink identities', async () => {
    const excludedDb = makeProvisionDb({
      selectResults: {
        sso_identities: [
          [{ id: 'id-1', userId: null, status: 'excluded', profileFromDirectory: true }],
        ],
      },
    });
    const excludedCtx = makeContext(excludedDb.db);
    const excludedRes = await provisionOrQueueIdentity(excludedCtx.context, {
      provider: BASE_PROVIDER,
      profile: {
        externalId: 'sub-1',
        externalUsername: 'eve',
        email: 'eve@example.com',
        emailVerified: true,
        displayName: 'Eve',
        groups: ['Family'],
      },
      accessGroups: [{ groupName: 'Family', policy: 'auto' }],
      roleMappings: [],
      rolesById: ROLES_BY_ID,
    });
    expect(excludedRes).toEqual({ outcome: 'not_authorized' });

    const relinkDb = makeProvisionDb({
      selectResults: {
        sso_identities: [
          [{ id: 'id-2', userId: 'u-old', status: 'relink', profileFromDirectory: true }],
        ],
      },
    });
    const relinkCtx = makeContext(relinkDb.db);
    const relinkRes = await provisionOrQueueIdentity(relinkCtx.context, {
      provider: BASE_PROVIDER,
      profile: {
        externalId: 'sub-2',
        externalUsername: 'alice',
        email: 'alice@example.com',
        emailVerified: true,
        displayName: 'Alice',
        groups: ['Family'],
      },
      accessGroups: [{ groupName: 'Family', policy: 'auto' }],
      roleMappings: [],
      rolesById: ROLES_BY_ID,
    });
    expect(relinkRes).toEqual({
      outcome: 'pending_approval',
      identityId: 'id-2',
      isConflict: true,
    });
  });

  it('queues conflicting new identities even under auto-create policy (never auto-links)', async () => {
    const mock = makeProvisionDb({
      selectResults: {
        sso_identities: [[]],
        users: [
          [
            {
              id: 'u-existing',
              username: 'alice',
              displayName: 'Alice Local',
              email: 'alice@example.com',
              roleId: ROLE_MEMBER.id,
              roleKey: 'member',
              isActive: true,
            },
          ],
        ],
      },
      returningResults: {
        sso_identities: [[{ id: 'queued-conflict-1' }]],
      },
    });
    const { context } = makeContext(mock.db);

    const outcome = await provisionOrQueueIdentity(context, {
      provider: BASE_PROVIDER,
      profile: {
        externalId: 'sub-alice',
        externalUsername: 'alice',
        email: 'ALICE@example.com',
        emailVerified: true,
        displayName: 'Alice SSO',
        groups: ['Family'],
      },
      accessGroups: [{ groupName: 'Family', policy: 'auto' }],
      roleMappings: [],
      rolesById: ROLES_BY_ID,
    });

    expect(outcome).toEqual({
      outcome: 'pending_approval',
      identityId: 'queued-conflict-1',
      isConflict: true,
    });
    expect(
      mock.writes.some(
        (w) =>
          w.op === 'insert' &&
          w.table === 'sso_identities' &&
          (w.values as Record<string, unknown>)['status'] === 'conflict' &&
          (w.values as Record<string, unknown>)['conflictUserId'] === 'u-existing',
      ),
    ).toBe(true);
  });

  it('auto-creates a new user with empty passwordHash, personal calendar, LDAP avatar, and audit', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const mock = makeProvisionDb({
      selectResults: {
        sso_identities: [[]],
        users: [[], [], []],
        calendars: [[{ total: 1 }], [{ position: 2 }], [{ id: 'cal-house' }]],
      },
      returningResults: {
        users: [[{ id: 'u-new', username: 'mario' }]],
        calendars: [[{ id: 'cal-mario' }]],
      },
    });
    const { context, audits } = makeContext(mock.db);

    const outcome = await provisionOrQueueIdentity(context, {
      provider: { ...BASE_PROVIDER, kind: 'ldap' },
      profile: {
        externalId: 'guid-mario',
        externalUsername: 'mario',
        email: 'mario@example.com',
        emailVerified: true,
        displayName: 'Mario Rossi',
        groups: ['Family'],
        avatar: { image: pngBytes, mime: 'image/png' },
      },
      accessGroups: [{ groupName: 'Family', policy: 'auto' }],
      roleMappings: [{ groupName: 'Family', roleId: ROLE_MEMBER.id, sortOrder: 0 }],
      rolesById: ROLES_BY_ID,
      directoryPasswordHash: '$argon2id$cached',
    });

    expect(outcome).toEqual({ outcome: 'authenticated', userId: 'u-new', created: true });
    expect(
      mock.writes.some(
        (w) =>
          w.op === 'insert' &&
          w.table === 'users' &&
          (w.values as Record<string, unknown>)['passwordHash'] === '' &&
          (w.values as Record<string, unknown>)['mustChangePassword'] === false,
      ),
    ).toBe(true);
    expect(mock.writes.some((w) => w.op === 'insert' && w.table === 'calendars')).toBe(true);
    expect(mock.writes.some((w) => w.op === 'insert' && w.table === 'user_avatars')).toBe(true);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('sso.user_create');
    expect(JSON.stringify(audits[0]?.details)).not.toContain('argon2id');
  });

  it('clears reverify to linked and never blocks or demotes an owner', async () => {
    const mock = makeProvisionDb({
      selectResults: {
        sso_identities: [
          [{ id: 'id-owner', userId: 'u-owner', status: 'reverify', profileFromDirectory: false }],
        ],
        users: [
          [
            {
              id: 'u-owner',
              username: 'owner',
              displayName: 'Owner',
              email: 'owner@example.com',
              roleId: ROLE_OWNER.id,
              roleKey: 'owner',
              isActive: true,
            },
          ],
        ],
      },
    });
    const { context } = makeContext(mock.db);

    const outcome = await provisionOrQueueIdentity(context, {
      provider: BASE_PROVIDER,
      profile: {
        externalId: 'sub-owner',
        externalUsername: 'owner',
        email: 'owner@example.com',
        emailVerified: true,
        displayName: 'New Name',
        groups: [],
      },
      accessGroups: [],
      roleMappings: [{ groupName: 'Guests', roleId: ROLE_MEMBER.id, sortOrder: 0 }],
      rolesById: ROLES_BY_ID,
      refreshToken: 'plain-rt-secret',
    });

    expect(outcome).toEqual({ outcome: 'authenticated', userId: 'u-owner', created: false });
    expect(mock.writes.some((w) => w.op === 'update' && w.table === 'users')).toBe(false);
    const idUpdate = mock.writes.find((w) => w.op === 'update' && w.table === 'sso_identities');
    const values = idUpdate?.values as Record<string, unknown>;
    expect(values['status']).toBe('linked');
    const sealed = values['providerRefreshToken'];
    expect(
      typeof sealed === 'object' &&
        sealed !== null &&
        '$sealed' in sealed &&
        typeof sealed.$sealed === 'string' &&
        sealed.$sealed.startsWith('v1:'),
    ).toBe(true);
  });

  it('keeps the role the owner gave when no group mappings exist', async () => {
    const mock = makeProvisionDb({
      selectResults: {
        sso_identities: [
          [{ id: 'id-admin', userId: 'u-admin', status: 'linked', profileFromDirectory: false }],
        ],
        users: [
          [
            {
              id: 'u-admin',
              username: 'anna',
              displayName: 'Anna',
              email: 'anna@example.com',
              roleId: ROLE_ADMIN.id,
              roleKey: 'admin',
              isActive: true,
            },
          ],
        ],
      },
    });
    const { context } = makeContext(mock.db);

    const outcome = await provisionOrQueueIdentity(context, {
      provider: BASE_PROVIDER,
      profile: {
        externalId: 'sub-anna',
        externalUsername: 'anna',
        email: 'anna@example.com',
        emailVerified: true,
        displayName: 'Anna',
        groups: ['family'],
      },
      accessGroups: [{ groupName: 'family', policy: 'auto' }],
      roleMappings: [],
      rolesById: ROLES_BY_ID,
    });

    expect(outcome).toEqual({ outcome: 'authenticated', userId: 'u-admin', created: false });
    const roleWrite = mock.writes.find(
      (w) =>
        w.op === 'update' &&
        w.table === 'users' &&
        typeof w.values === 'object' &&
        w.values !== null &&
        'roleId' in w.values,
    );
    expect(roleWrite).toBeUndefined();
  });
});

describe('approvals, declined, and relink operations', () => {
  it('pages approvals conflicts-first with live counts and distinct groups', async () => {
    const t1 = new Date('2026-12-20T12:00:00Z');
    const mock = makeProvisionDb({
      selectResults: {
        sso_providers: [
          [
            {
              ...BASE_PROVIDER,
              kind: 'oidc',
              defaultAccessPolicy: 'approve',
            },
          ],
        ],
        sso_role_mappings: [[]],
        roles: [[ROLE_OWNER, ROLE_MEMBER, ROLE_ADMIN, ROLE_SERVICE]],
        sso_identities: [
          [
            { status: 'conflict', groups: ['Admins', 'Family'] },
            { status: 'pending', groups: ['Family'] },
          ],
          [
            {
              id: '00000000-0000-4000-8000-000000000901',
              providerId: PROV_ID,
              userId: null,
              externalId: 'sub-c',
              externalUsername: 'alice',
              email: 'alice@example.com',
              emailVerified: true,
              displayName: 'Alice',
              groups: ['Admins', 'Family'],
              status: 'conflict',
              conflictUserId: 'u-alice',
              profileFromDirectory: true,
              lastVerifiedAt: null,
              lastSeenAt: t1,
              createdAt: t1,
            },
            {
              id: '00000000-0000-4000-8000-000000000902',
              providerId: PROV_ID,
              userId: null,
              externalId: 'sub-p',
              externalUsername: 'bob',
              email: 'bob@example.com',
              emailVerified: true,
              displayName: 'Bob',
              groups: ['Family'],
              status: 'pending',
              conflictUserId: null,
              profileFromDirectory: true,
              lastVerifiedAt: null,
              lastSeenAt: t1,
              createdAt: t1,
            },
          ],
        ],
        users: [
          [
            {
              id: 'u-alice',
              username: 'alice',
              displayName: 'Alice Local',
              email: 'alice@example.com',
              role: 'member',
            },
          ],
        ],
      },
    });

    const page = await listApprovalsPage(mock.db, PROV_ID, { limit: 1, status: 'all' });

    expect(page.counts).toEqual({ total: 2, ready: 1, conflicts: 1 });
    expect(page.groups).toEqual(['Admins', 'Family']);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.status).toBe('conflict');
    expect(page.items[0]?.conflictUser?.matchedBy).toBe('email');
    expect(page.nextCursor).toBeDefined();
  });

  it('requires explicit conflictResolution on conflict approval and supports create_new with email collision cleared', async () => {
    const conflictDb = makeProvisionDb({
      selectResults: {
        sso_identities: [
          [
            {
              id: 'id-c',
              providerId: PROV_ID,
              externalUsername: 'alice',
              email: 'alice@example.com',
              displayName: 'Alice SSO',
              groups: ['Family'],
              status: 'conflict',
              conflictUserId: 'u-local',
            },
          ],
        ],
        sso_providers: [[BASE_PROVIDER]],
        sso_role_mappings: [[]],
        roles: [[ROLE_OWNER, ROLE_MEMBER, ROLE_ADMIN, ROLE_SERVICE]],
      },
    });
    const conflictCtx = makeContext(conflictDb.db);
    await expect(approveIdentity(conflictCtx.context, 'id-c', {})).rejects.toThrow(ConflictError);

    const createDb = makeProvisionDb({
      selectResults: {
        sso_identities: [
          [
            {
              id: 'id-c',
              providerId: PROV_ID,
              externalUsername: 'alice-sso',
              email: 'alice@example.com',
              displayName: 'Alice SSO',
              groups: ['Family'],
              status: 'conflict',
              conflictUserId: 'u-local',
            },
          ],
        ],
        sso_providers: [[BASE_PROVIDER]],
        sso_role_mappings: [[]],
        roles: [[ROLE_OWNER, ROLE_MEMBER, ROLE_ADMIN, ROLE_SERVICE]],
        users: [[], [{ id: 'u-local' }]],
        calendars: [[{ total: 0 }], [{ position: 1 }], []],
      },
      returningResults: {
        users: [[{ id: 'u-new-alice', username: 'alice-sso' }]],
        calendars: [[{ id: 'cal-new' }]],
      },
    });
    const createCtx = makeContext(createDb.db);
    const result = await approveIdentity(createCtx.context, 'id-c', {
      conflictResolution: 'create_new',
    });

    expect(result).toEqual({ identityId: 'id-c', userId: 'u-new-alice', mode: 'create' });
    expect(
      createDb.writes.some(
        (w) =>
          w.op === 'insert' &&
          w.table === 'users' &&
          (w.values as Record<string, unknown>)['email'] === null,
      ),
    ).toBe(true);
  });

  it('skips conflicts on bulk approve and audits decline/allow-again', async () => {
    const bulkDb = makeProvisionDb({
      selectResults: {
        sso_identities: [
          [
            {
              id: 'id-conflict',
              status: 'conflict',
              externalUsername: 'alice',
              email: 'a@example.com',
              displayName: 'Alice',
            },
            {
              id: 'id-live-conflict',
              status: 'pending',
              externalUsername: 'bob',
              email: 'b@example.com',
              displayName: 'Bob',
            },
          ],
        ],
        users: [
          [
            {
              id: 'u-bob',
              username: 'bob',
              displayName: 'Bob Local',
              email: 'b@example.com',
              roleId: ROLE_MEMBER.id,
              roleKey: 'member',
              isActive: true,
            },
          ],
        ],
      },
    });
    const bulkCtx = makeContext(bulkDb.db);
    const bulkRes = await bulkApprovals(bulkCtx.context, {
      action: 'approve',
      identityIds: ['id-conflict', 'id-live-conflict'],
    });
    expect(bulkRes.processedIds).toEqual([]);
    expect(bulkRes.skipped).toEqual([
      { identityId: 'id-conflict', reason: 'conflict_requires_review' },
      { identityId: 'id-live-conflict', reason: 'conflict_requires_review' },
    ]);

    const declinedDb = makeProvisionDb({
      selectResults: {
        sso_identities: [
          [
            {
              id: 'id-dec',
              externalId: 'sub-d',
              externalUsername: 'dave',
              email: 'dave@example.com',
              displayName: 'Dave',
              groups: [],
              excludedReason: 'rejected',
              excludedBy: 'u-owner',
              updatedAt: NOW,
            },
          ],
        ],
        users: [[{ id: 'u-owner', username: 'owner', displayName: 'Owner' }]],
      },
      returningResults: {
        sso_identities: [
          [{ id: 'id-dec', providerId: PROV_ID, externalUsername: 'dave', displayName: 'Dave' }],
          [{ id: 'id-dec', providerId: PROV_ID, externalUsername: 'dave', displayName: 'Dave' }],
        ],
      },
    });
    const decCtx = makeContext(declinedDb.db);
    const list = await listDeclined(decCtx.context.db, PROV_ID);
    expect(list.items).toHaveLength(1);

    await declineIdentity(decCtx.context, 'id-dec');
    await allowDeclinedAgain(decCtx.context, 'id-dec');
    expect(decCtx.audits.map((a) => a.action)).toEqual([
      'sso.identity_exclude',
      'sso.identity_include',
    ]);
  });

  it('rejects duplicate targets and supports swapping hints in applyRelink', async () => {
    const mock = makeProvisionDb({
      selectResults: {
        sso_providers: [[BASE_PROVIDER]],
        sso_identities: [
          [
            {
              id: 'rel-1',
              userId: 'u-1',
              externalId: 'sub-1',
              externalUsername: 'u1',
              email: 'u1@example.com',
              displayName: 'User 1',
              groups: [],
            },
          ],
          [],
          [
            { id: 'rel-1', status: 'relink' },
            { id: 'rel-2', status: 'relink' },
          ],
          [],
        ],
        users: [
          [
            {
              id: 'u-1',
              username: 'u1',
              displayName: 'User 1',
              email: 'u1@example.com',
              role: 'member',
            },
          ],
          [
            { id: 'u-1', roleKey: 'member' },
            { id: 'u-2', roleKey: 'member' },
          ],
        ],
      },
    });
    const { context, audits } = makeContext(mock.db);

    const preview = await getRelinkPreview(context.db, PROV_ID);
    expect(preview.items[0]?.matchBy).toBe('previous_link');

    await expect(
      applyRelink(context, {
        links: [
          { identityId: 'rel-1', userId: 'u-1' },
          { identityId: 'rel-2', userId: 'u-1' },
        ],
        keepProfile: true,
      }),
    ).rejects.toThrow(ValidationError);

    const applied = await applyRelink(context, {
      links: [
        { identityId: 'rel-1', userId: 'u-2' },
        { identityId: 'rel-2', userId: 'u-1' },
      ],
      keepProfile: true,
    });
    expect(applied).toEqual({ relinkedCount: 2 });
    expect(audits[0]?.action).toBe('sso.relink');
    expect(
      mock.writes.some(
        (w) =>
          w.op === 'update' &&
          w.table === 'sso_identities' &&
          (w.values as Record<string, unknown>)['userId'] === null,
      ),
    ).toBe(true);

    const missingDb = makeProvisionDb({
      selectResults: { sso_providers: [[]] },
    });
    const missingCtx = makeContext(missingDb.db);
    await expect(
      applyRelink(missingCtx.context, {
        links: [{ identityId: 'rel-1', userId: 'u-1' }],
        keepProfile: true,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});
