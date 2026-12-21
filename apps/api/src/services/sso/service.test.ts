/**
 * Unit tests for high-level SSO management operations: overview rollup, connection updates,
 * atomic provider switching (D6), hybrid toggle, turn-off conversion (D11), single-user unlink
 * (D4), manual linking, and activity log scrubbing.
 */
import { getTableName, type Table } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { ConflictError } from '@nebulahome/contracts';
import { sealSecret } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import type { AuditEntry } from '../audit.js';
import { WsRegistry } from '../ws-registry.js';

import {
  executeTurnOff,
  getSsoActivity,
  getSsoConnection,
  getSsoOverview,
  previewLocalMatches,
  previewTurnOff,
  setHybridCredentials,
  switchSsoProvider,
  unlinkSsoUser,
  updateSsoConnection,
  type SsoServiceContext,
} from './service.js';

const SECRETS_KEY = Buffer.alloc(32, 0x33);
const NOW = new Date('2026-12-20T18:00:00Z');
const PROV_ID = '00000000-0000-4000-8000-000000000400';
const ROLE_OWNER = {
  id: '00000000-0000-4000-8000-000000000501',
  key: 'owner',
  name: 'Owner',
  isBuiltin: true,
};
const ROLE_MEMBER = {
  id: '00000000-0000-4000-8000-000000000502',
  key: 'member',
  name: 'Member',
  isBuiltin: true,
};

const SEALED_OIDC = {
  kind: 'oidc',
  issuer: 'https://idp.example.com',
  clientId: 'nebula',
  clientSecret: sealSecret('top-secret-client', SECRETS_KEY),
  scopes: ['openid', 'profile', 'email', 'offline_access'],
  groupsClaim: 'groups',
  usernameClaim: 'preferred_username',
  emailClaim: 'email',
  displayNameClaim: 'name',
  customCaPem: null,
  customCaInfo: null,
  isGoogleProvider: false,
  pkceMethod: 'S256',
};

type WriteRecord = {
  readonly op: 'insert' | 'update' | 'delete';
  readonly table: string;
  readonly values?: Record<string, unknown>;
};

/**
 * Type guard distinguishing batch insert arrays from single-row insert objects.
 *
 * @param value - Value passed to `insert().values(...)`.
 * @returns True when `value` is a row array.
 */
function isRowArray(
  value: Record<string, unknown> | readonly Record<string, unknown>[],
): value is readonly Record<string, unknown>[] {
  return Array.isArray(value);
}

/** Scripted per-table query and returning queues for {@link makeServiceDb}. */
type ServiceDbOptions = {
  readonly selectResults?: Readonly<
    Record<string, readonly (readonly Record<string, unknown>[])[]>
  >;
  readonly returningResults?: Readonly<
    Record<string, readonly (readonly Record<string, unknown>[])[]>
  >;
};

/**
 * Builds a table-aware mock DB capturing writes and returning scripted query results.
 *
 * @param options - Per-table select and returning queues.
 * @returns Mock DB handle and captured writes.
 */
function makeServiceDb(options: ServiceDbOptions): {
  db: SsoServiceContext['db'];
  writes: WriteRecord[];
} {
  const writes: WriteRecord[] = [];
  const selectCursors = new Map<string, number>();
  const returnCursors = new Map<string, number>();

  const nextSelect = (tableName: string): readonly Record<string, unknown>[] => {
    const queue = options.selectResults?.[tableName] ?? [];
    const idx = selectCursors.get(tableName) ?? 0;
    selectCursors.set(tableName, idx + 1);

    return queue[idx] ?? [];
  };

  const nextReturning = (tableName: string): readonly Record<string, unknown>[] => {
    const queue = options.returningResults?.[tableName] ?? [];
    const idx = returnCursors.get(tableName) ?? 0;
    returnCursors.set(tableName, idx + 1);

    return queue[idx] ?? [];
  };

  const makeSelect = () => {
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
      groupBy: () => chain,
      limit: () => Promise.resolve(nextSelect(tableName)),
      then: (
        resolve: (v: readonly Record<string, unknown>[]) => unknown,
        reject?: (e: unknown) => unknown,
      ) => Promise.resolve(nextSelect(tableName)).then(resolve, reject),
    };

    return chain;
  };

  const tx = {
    select: makeSelect,
    insert: (table: Table) => {
      const tableName = getTableName(table);

      return {
        values: (vals: Record<string, unknown> | readonly Record<string, unknown>[]) => {
          if (isRowArray(vals)) {
            for (const row of vals) {
              writes.push({ op: 'insert', table: tableName, values: row });
            }
          } else {
            writes.push({ op: 'insert', table: tableName, values: vals });
          }

          return {
            returning: () => Promise.resolve(nextReturning(tableName)),
            then: (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
              Promise.resolve([]).then(resolve, reject),
          };
        },
      };
    },
    update: (table: Table) => {
      const tableName = getTableName(table);

      return {
        set: (vals: Record<string, unknown>) => {
          writes.push({ op: 'update', table: tableName, values: vals });
          const chain: Record<string, unknown> = {
            where: () => chain,
            returning: () => Promise.resolve(nextReturning(tableName)),
            then: (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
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
        then: (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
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

  return { db: db as unknown as SsoServiceContext['db'], writes };
}

function makeContext(db: SsoServiceContext['db']) {
  const audits: AuditEntry[] = [];
  const rejectUserTokensIssuedBefore = vi.fn();
  const rejectSession = vi.fn();
  const clearMany = vi.fn();
  const wsRegistry = new WsRegistry();

  return {
    context: {
      db,
      bus: undefined,
      config: { API_BUS_TIMEOUT_MS: 1_000 } as unknown as SsoServiceContext['config'],
      logger: createLogger({ service: 'api', version: '0.0.0', level: 'fatal' }),
      authenticator: {
        rejectUserTokensIssuedBefore,
        rejectSession,
      } as unknown as SsoServiceContext['authenticator'],
      reauth: { clearMany } as unknown as SsoServiceContext['reauth'],
      wsRegistry,
      audit: {
        record: (entry: AuditEntry) => {
          audits.push(entry);

          return Promise.resolve();
        },
      } as unknown as SsoServiceContext['audit'],
      secretsKey: SECRETS_KEY,
      now: () => NOW,
    },
    audits,
    rejectUserTokensIssuedBefore,
    rejectSession,
    clearMany,
    wsRegistry,
  };
}

describe('overview & connection management', () => {
  it('masks secrets, rolls up 72 buckets into 18 bars, and computes 24h uptime percentage', async () => {
    const buckets: {
      bucketAt: Date;
      status: string;
      okCount: number;
      failCount: number;
      latencyMs: number;
      lastError: string | null;
    }[] = [];

    for (let idx = 0; idx < 72; idx += 1) {
      buckets.push({
        bucketAt: new Date(NOW.getTime() - (72 - idx) * 1_200_000),
        status: idx === 0 ? 'down' : 'up',
        okCount: idx === 0 ? 0 : 1,
        failCount: idx === 0 ? 1 : 0,
        latencyMs: 30,
        lastError: idx === 0 ? 'timeout' : null,
      });
    }

    const mock = makeServiceDb({
      selectResults: {
        sso_providers: [
          [
            {
              id: PROV_ID,
              kind: 'oidc',
              realm: 'https://idp.example.com',
              label: 'Acme SSO',
              isEnabled: true,
              config: SEALED_OIDC,
              publicUrl: 'https://home.example.com/',
              defaultAccessPolicy: 'approve',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: true,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: new Date(NOW.getTime() - 360_000),
              updatedAt: NOW,
            },
          ],
        ],
        sso_identities: [
          [
            { status: 'linked' },
            { status: 'pending' },
            { status: 'conflict' },
            { status: 'excluded' },
            { status: 'relink' },
          ],
        ],
        sso_health_samples: [buckets],
      },
    });

    const overview = await getSsoOverview(mock.db, NOW);
    expect(overview.isInOutage).toBe(true);
    expect(overview.counts).toEqual({
      linked: 1,
      pending: 1,
      conflicts: 1,
      declined: 1,
      relink: 1,
    });
    expect(overview.provider?.health.buckets).toHaveLength(18);
    expect(overview.provider?.health.uptimePercent24h).toBeCloseTo(98.6, 1);
    expect(
      overview.provider?.config.kind === 'oidc' && overview.provider.config.clientSecret,
    ).toEqual({
      $sealed: true,
    });
    expect(JSON.stringify(overview)).not.toContain('top-secret-client');
  });

  it('refuses changing protocol via updateSsoConnection and builds OIDC redirect URI', async () => {
    const providerRow = {
      id: PROV_ID,
      kind: 'oidc',
      realm: 'https://idp.example.com',
      label: 'Acme SSO',
      isEnabled: true,
      config: SEALED_OIDC,
      publicUrl: 'https://home.example.com/',
      defaultAccessPolicy: 'approve',
      defaultRoleId: ROLE_MEMBER.id,
      allowLocalCredentials: false,
      lastSyncAt: null,
      lastSyncResult: null,
      unreachableSince: null,
      updatedAt: NOW,
    };
    const connDb = makeServiceDb({ selectResults: { sso_providers: [[providerRow]] } });
    const conn = await getSsoConnection(connDb.db);
    expect(conn?.redirectUri).toBe('https://home.example.com/api/v1/auth/sso/callback');

    const switchDb = makeServiceDb({ selectResults: { sso_providers: [[providerRow]] } });
    const { context } = makeContext(switchDb.db);
    await expect(
      updateSsoConnection(context, {
        config: {
          kind: 'ldap',
          preset: 'openldap',
          serverUrl: 'ldaps://ldap.example.com:636',
          security: 'ldaps',
          bindDn: 'cn=ro,dc=example,dc=com',
          bindPassword: 'pw',
          baseDn: 'dc=example,dc=com',
          userFilter: '(objectClass=person)',
          groupFilter: '(objectClass=group)',
          attributes: {
            externalId: 'uid',
            username: 'uid',
            email: 'mail',
            displayName: 'cn',
            groups: 'memberOf',
            avatar: null,
          },
        },
      }),
    ).rejects.toThrow(ConflictError);
  });
});

describe('switchSsoProvider (D6)', () => {
  it('revokes non-owner sessions, preserves owner local session, and moves prior links to relink', async () => {
    const mock = makeServiceDb({
      selectResults: {
        sso_providers: [
          [
            {
              id: PROV_ID,
              kind: 'oidc',
              realm: 'https://old.example.com',
              label: 'Old SSO',
              isEnabled: true,
              config: SEALED_OIDC,
              publicUrl: 'https://home.example.com',
              defaultAccessPolicy: 'approve',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: true,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: null,
              updatedAt: NOW,
            },
          ],
          [
            {
              id: PROV_ID,
              kind: 'ldap',
              realm: 'dc=example,dc=com',
              label: 'New LDAP',
              isEnabled: true,
              config: {
                kind: 'ldap',
                preset: 'openldap',
                serverUrl: 'ldaps://ldap.example.com:636',
                security: 'ldaps',
                bindDn: 'cn=ro,dc=example,dc=com',
                bindPassword: sealSecret('pw', SECRETS_KEY),
                baseDn: 'dc=example,dc=com',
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
                hint: null,
              },
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: false,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: null,
              updatedAt: NOW,
            },
          ],
          [
            {
              id: PROV_ID,
              kind: 'ldap',
              realm: 'dc=example,dc=com',
              label: 'New LDAP',
              isEnabled: true,
              config: {
                kind: 'ldap',
                preset: 'openldap',
                serverUrl: 'ldaps://ldap.example.com:636',
                security: 'ldaps',
                bindDn: 'cn=ro,dc=example,dc=com',
                bindPassword: sealSecret('pw', SECRETS_KEY),
                baseDn: 'dc=example,dc=com',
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
                hint: null,
              },
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: false,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: null,
              updatedAt: NOW,
            },
          ],
        ],
        roles: [[ROLE_OWNER, ROLE_MEMBER]],
        sso_identities: [
          [
            { id: 'id-owner', userId: 'u-owner', roleKey: 'owner' },
            { id: 'id-member', userId: 'u-member', roleKey: 'member' },
          ],
          [{ status: 'relink' }, { status: 'relink' }],
        ],
        sso_health_samples: [[]],
      },
      returningResults: {
        sessions: [[{ id: 'sess-member' }], [{ id: 'sess-owner-oidc' }]],
      },
    });

    const { context, audits, rejectUserTokensIssuedBefore, wsRegistry } = makeContext(mock.db);
    const ownerLocalClose = vi.fn();
    const ownerOidcClose = vi.fn();
    const memberClose = vi.fn();
    wsRegistry.register('u-owner', { close: ownerLocalClose }, 'sess-owner-local');
    wsRegistry.register('u-owner', { close: ownerOidcClose }, 'sess-owner-oidc');
    wsRegistry.register('u-member', { close: memberClose }, 'sess-member');

    const result = await switchSsoProvider(context, {
      label: 'New LDAP',
      publicUrl: null,
      config: {
        kind: 'ldap',
        preset: 'openldap',
        serverUrl: 'ldaps://ldap.example.com:636',
        security: 'ldaps',
        bindDn: 'cn=ro,dc=example,dc=com',
        bindPassword: 'new-bind-password',
        baseDn: 'dc=example,dc=com',
        userFilter: '(objectClass=inetOrgPerson)',
        groupFilter: '(objectClass=groupOfNames)',
        attributes: {
          externalId: 'entryUUID',
          username: 'uid',
          email: 'mail',
          displayName: 'cn',
          groups: 'memberOf',
          avatar: null,
        },
      },
      defaultAccessPolicy: 'blocked',
      groups: [{ groupName: 'Family', policy: 'auto' }],
      defaultRoleId: ROLE_MEMBER.id,
      roleMappings: [],
      allowLocalCredentials: false,
    });

    expect(result.provider?.kind).toBe('ldap');
    // Hybrid was on and the switch turns it off, so local passwords are cleared as with the toggle.
    expect(audits.some((a) => a.action === 'sso.hybrid_update')).toBe(true);
    expect(rejectUserTokensIssuedBefore).toHaveBeenCalledWith('u-member', NOW);
    expect(rejectUserTokensIssuedBefore).not.toHaveBeenCalledWith('u-owner', expect.anything());
    expect(ownerOidcClose).toHaveBeenCalledOnce();
    expect(ownerLocalClose).not.toHaveBeenCalled();
    expect(memberClose).toHaveBeenCalledOnce();
    expect(
      mock.writes.some(
        (w) =>
          w.op === 'update' &&
          w.table === 'sso_identities' &&
          w.values?.['status'] === 'relink' &&
          w.values['providerRefreshToken'] === null,
      ),
    ).toBe(true);
    expect(audits[0]?.action).toBe('sso.provider_update');
    expect(JSON.stringify(audits[0]?.details)).not.toContain('new-bind-password');
  });
});

describe('hybrid toggle, turn-off conversion, and unlink (D4, D11)', () => {
  it('clears non-owner local passwords and revokes password sessions when hybrid is disabled', async () => {
    const mock = makeServiceDb({
      selectResults: {
        sso_providers: [
          [
            {
              id: PROV_ID,
              kind: 'oidc',
              realm: 'https://idp.example.com',
              label: 'Acme',
              isEnabled: true,
              config: SEALED_OIDC,
              publicUrl: null,
              defaultAccessPolicy: 'approve',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: true,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: null,
              updatedAt: NOW,
            },
          ],
        ],
        sso_identities: [[{ userId: 'u-member' }]],
      },
      returningResults: {
        sessions: [[{ id: 'sess-pw-1' }]],
      },
    });
    const { context, clearMany, rejectSession, audits } = makeContext(mock.db);

    const res = await setHybridCredentials(context, false);
    expect(res).toEqual({ allowLocalCredentials: false, clearedUsers: 1, revokedSessions: 1 });
    expect(clearMany).toHaveBeenCalledWith(['sess-pw-1']);
    expect(rejectSession).toHaveBeenCalledWith('sess-pw-1', NOW);
    expect(
      mock.writes.some(
        (w) => w.op === 'update' && w.table === 'users' && w.values?.['passwordHash'] === '',
      ),
    ).toBe(true);
    expect(audits[0]?.action).toBe('sso.hybrid_update');
  });

  it('previews and executes turn-off conversion without logging one-time passwords', async () => {
    const linkedUsers = [
      {
        identityId: 'i-dir',
        userId: 'u-dir',
        username: 'diruser',
        displayName: 'Dir User',
        email: 'dir@example.com',
        role: 'member',
        roleKey: 'member',
        isActive: true,
        passwordHash: '',
        directoryPasswordHash: '$argon2id$dirhash',
      },
      {
        identityId: 'i-otp',
        userId: 'u-otp',
        username: 'otpuser',
        displayName: 'OTP User',
        email: 'otp@example.com',
        role: 'member',
        roleKey: 'member',
        isActive: true,
        passwordHash: '',
        directoryPasswordHash: null,
      },
      {
        identityId: 'i-drop',
        userId: 'u-drop',
        username: 'dropuser',
        displayName: 'Drop User',
        email: 'drop@example.com',
        role: 'member',
        roleKey: 'member',
        isActive: true,
        passwordHash: '',
        directoryPasswordHash: null,
      },
    ];

    const ldapProvider = {
      id: PROV_ID,
      kind: 'ldap',
      realm: 'dc=example,dc=com',
      label: 'LDAP',
      isEnabled: true,
      config: {},
      publicUrl: null,
      defaultAccessPolicy: 'blocked',
      defaultRoleId: ROLE_MEMBER.id,
      allowLocalCredentials: false,
      lastSyncAt: null,
      lastSyncResult: null,
      unreachableSince: null,
      updatedAt: NOW,
    };

    const previewDb = makeServiceDb({
      selectResults: {
        sso_providers: [[ldapProvider]],
        sso_identities: [linkedUsers],
      },
    });
    const preview = await previewTurnOff(previewDb.db);
    expect(preview.counts).toEqual({
      total: 3,
      directoryPassword: 1,
      existingHybridPassword: 0,
      oneTimePassword: 2,
    });

    const execDb = makeServiceDb({
      selectResults: {
        sso_providers: [[ldapProvider], [ldapProvider]],
        sso_identities: [linkedUsers, linkedUsers],
      },
      returningResults: {
        users: [[{ id: 'u-drop', username: 'dropuser' }]],
        sessions: [[{ id: 'sess-sso-1' }], [{ id: 'sess-drop-1' }]],
        automations: [[]],
      },
    });
    const { context, audits, rejectSession } = makeContext(execDb.db);
    const result = await executeTurnOff(context, { convertUserIds: ['u-dir', 'u-otp'] });

    expect(result.keptUserCount).toBe(2);
    // The revoked SSO sessions' access tokens stop working now, not when they expire.
    expect(rejectSession).toHaveBeenCalledWith('sess-sso-1', NOW);
    expect(result.deactivatedUserCount).toBe(1);
    expect(result.oneTimePasswords).toHaveLength(1);
    const generated = result.oneTimePasswords[0]?.password ?? '';
    expect(generated.length).toBeGreaterThanOrEqual(20);
    expect(JSON.stringify(audits)).not.toContain(generated);
    expect(
      execDb.writes.some(
        (w) =>
          w.op === 'update' && w.table === 'sso_providers' && w.values?.['isEnabled'] === false,
      ),
    ).toBe(true);
  });

  it('unlinks a single user generating a one-time password when no local hash exists', async () => {
    const mock = makeServiceDb({
      selectResults: {
        users: [
          [{ id: 'u-1', username: 'alice', passwordHash: '' }],
          [{ id: 'u-1', username: 'alice', passwordHash: '' }],
        ],
      },
      returningResults: {
        sso_identities: [[{ id: 'id-1', providerId: PROV_ID }]],
        sessions: [[{ id: 'sess-oidc-1' }]],
      },
    });
    const { context, rejectSession, audits } = makeContext(mock.db);
    const res = await unlinkSsoUser(context, 'u-1');

    expect(res.convertedWith).toBe('one_time_password');
    expect((res.oneTimePassword ?? '').length).toBeGreaterThanOrEqual(20);
    expect(rejectSession).toHaveBeenCalledWith('sess-oidc-1', NOW);
    expect(mock.writes.some((w) => w.op === 'delete' && w.table === 'sso_identities')).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(res.oneTimePassword ?? '___');
  });
});

describe('previewLocalMatches & getSsoActivity', () => {
  it('matches candidates without auto-linking and counts new and already-linked users', async () => {
    const mock = makeServiceDb({
      selectResults: {
        users: [
          [
            {
              id: 'u-1',
              username: 'alice',
              displayName: 'Alice',
              email: 'alice@example.com',
              roleKey: 'member',
            },
            {
              id: 'u-2',
              username: 'bob',
              displayName: 'Bob',
              email: 'bob@example.com',
              roleKey: 'member',
            },
          ],
        ],
        sso_identities: [[{ userId: 'u-2' }]],
      },
    });

    const preview = await previewLocalMatches(mock.db, [
      {
        externalId: 'e1',
        externalUsername: 'alice',
        email: 'alice@example.com',
        displayName: 'Alice',
      },
      { externalId: 'e2', externalUsername: 'bob', email: 'bob@example.com', displayName: 'Bob' },
      {
        externalId: 'e3',
        externalUsername: 'charlie',
        email: 'charlie@example.com',
        displayName: 'Charlie',
      },
    ]);

    expect(preview.matches).toHaveLength(1);
    expect(preview.matches[0]?.matchedUserId).toBe('u-1');
    expect(preview.existingSsoUsersCount).toBe(1);
    expect(preview.newUsersCount).toBe(1);
  });

  it('scrubs sensitive keys from activity log details', async () => {
    const mock = makeServiceDb({
      selectResults: {
        sso_providers: [[]],
        settings: [[{ value: 'Europe/Rome' }]],
        audit_log: [
          // Sign-ins per day: two yesterday, one refused today.
          [
            { day: '2026-12-19', succeeded: 2, failed: 0 },
            { day: '2026-12-20', succeeded: 0, failed: 1 },
          ],
          [
            {
              id: '00000000-0000-4000-8000-000000000801',
              time: NOW,
              actorLabel: 'owner',
              action: 'sso.provider_update',
              result: 'success',
              details: {
                label: 'Acme',
                clientSecret: 'leaked-secret',
                bindPassword: 'leaked-password',
                oneTimePassword: 'leaked-otp',
                code: 'leaked-code',
                state: 'leaked-state',
              },
            },
          ],
        ],
      },
    });

    const activity = await getSsoActivity(mock.db, { limit: 20, filter: 'all' }, NOW);
    expect(activity.items).toHaveLength(1);
    expect(activity.items[0]?.details).toEqual({ label: 'Acme' });
    expect(activity.signIns).toHaveLength(7);
    expect(activity.signIns.at(-1)?.day).toBe(
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(NOW),
    );
    expect(activity.signIns.find((day) => day.day === '2026-12-19')?.succeeded).toBe(2);
    expect(
      activity.signIns.filter((day) => day.succeeded + day.failed === 0).length,
    ).toBeGreaterThanOrEqual(4);
  });
});
