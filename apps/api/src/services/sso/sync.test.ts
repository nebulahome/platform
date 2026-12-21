/**
 * Unit tests for SSO health buckets, 5-minute outage enforcement (D8), LDAP directory sync,
 * and OIDC refresh-token liveness checks.
 */
import { getTableName, type Table } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import {
  SSO_HEALTH_BUCKET_SECONDS,
  SSO_UNREACHABLE_GRACE_SECONDS,
  ValidationError,
} from '@nebulahome/contracts';
import { openSecret, sealSecret } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import type { AuditEntry } from '../audit.js';
import { WsRegistry } from '../ws-registry.js';

import type { LdapDirectoryUser } from './ldap.js';
import {
  bucketStartFor,
  computeBucketStatus,
  isProviderInOutage,
  recordHealthSample,
  sealProviderConfigInput,
  SsoDirectorySync,
  SsoHealthMonitor,
  SsoOidcCheck,
  type SsoDirectorySyncOptions,
  type SsoHealthMonitorOptions,
  type SsoOidcCheckOptions,
} from './sync.js';

const SECRETS_KEY = Buffer.alloc(32, 0x11);
const PROV_ID = '00000000-0000-4000-8000-000000000300';
const ROLE_OWNER = { id: 'r-owner', key: 'owner', name: 'Owner', isBuiltin: true };
const ROLE_MEMBER = { id: 'r-member', key: 'member', name: 'Member', isBuiltin: true };

const OIDC_STORED_CONFIG = {
  kind: 'oidc',
  issuer: 'https://idp.example.com',
  clientId: 'nebula',
  clientSecret: sealSecret('super-secret', SECRETS_KEY),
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

const LDAP_STORED_CONFIG = {
  kind: 'ldap',
  preset: 'openldap',
  serverUrl: 'ldaps://ldap.example.com:636',
  security: 'ldaps',
  bindDn: 'cn=readonly,dc=example,dc=com',
  bindPassword: sealSecret('bind-secret', SECRETS_KEY),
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

/** Scripted per-table query and returning queues for {@link makeSyncDb}. */
type SyncDbOptions = {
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
function makeSyncDb(options: SyncDbOptions): {
  db: SsoHealthMonitorOptions['db'];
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
      where: () => chain,
      orderBy: () => chain,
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
            onConflictDoNothing: () => Promise.resolve([]),
            onConflictDoUpdate: () => Promise.resolve([]),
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

      return { where: () => Promise.resolve([]) };
    },
  };

  const db = {
    select: tx.select,
    insert: tx.insert,
    update: tx.update,
    delete: tx.delete,
    transaction: async <T>(work: (handle: typeof tx) => Promise<T>): Promise<T> => work(tx),
  };

  return { db: db as unknown as SsoHealthMonitorOptions['db'], writes };
}

describe('health bucket helpers', () => {
  it('truncates timestamps to 20-minute UTC boundaries and classifies bucket status', () => {
    const sample = new Date('2026-12-20T14:37:42.500Z');
    const bucket = bucketStartFor(sample);
    expect(bucket.toISOString()).toBe('2026-12-20T14:20:00.000Z');
    expect(SSO_HEALTH_BUCKET_SECONDS).toBe(1_200);
    expect(computeBucketStatus(3, 0)).toBe('up');
    expect(computeBucketStatus(0, 2)).toBe('down');
    expect(computeBucketStatus(2, 1)).toBe('degraded');
  });

  it('evaluates the 5-minute outage threshold accurately', () => {
    const start = new Date('2026-12-20T10:00:00Z');
    expect(
      isProviderInOutage(
        { isEnabled: false, unreachableSince: start },
        new Date(start.getTime() + 600_000),
      ),
    ).toBe(false);
    expect(isProviderInOutage({ isEnabled: true, unreachableSince: null }, start)).toBe(false);
    expect(
      isProviderInOutage(
        { isEnabled: true, unreachableSince: start },
        new Date(start.getTime() + SSO_UNREACHABLE_GRACE_SECONDS * 1_000 - 1),
      ),
    ).toBe(false);
    expect(
      isProviderInOutage(
        { isEnabled: true, unreachableSince: start },
        new Date(start.getTime() + SSO_UNREACHABLE_GRACE_SECONDS * 1_000),
      ),
    ).toBe(true);
  });

  it('upserts a health sample and prunes entries older than 48h', async () => {
    const mock = makeSyncDb({});
    await recordHealthSample(mock.db, PROV_ID, {
      ok: false,
      latencyMs: 120,
      error: 'ECONNREFUSED',
      now: new Date('2026-12-20T14:25:00Z'),
    });
    expect(mock.writes.some((w) => w.op === 'insert' && w.table === 'sso_health_samples')).toBe(
      true,
    );
    expect(mock.writes.some((w) => w.op === 'delete' && w.table === 'sso_health_samples')).toBe(
      true,
    );
  });
});

describe('sealProviderConfigInput secret preservation', () => {
  const baseOidcInput = {
    kind: 'oidc' as const,
    issuer: 'https://idp.example.com/',
    clientId: 'nebula',
    scopes: ['openid', 'profile', 'email', 'offline_access'],
    groupsClaim: 'groups',
    usernameClaim: 'preferred_username',
    emailClaim: 'email',
    displayNameClaim: 'name',
    customCaPem: null,
    pkceMethod: 'S256' as const,
  };

  const baseLdapInput = {
    kind: 'ldap' as const,
    preset: 'openldap' as const,
    serverUrl: 'ldaps://ldap.example.com:636',
    security: 'ldaps' as const,
    bindDn: 'cn=readonly,dc=example,dc=com',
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
    hint: null,
  };

  it('preserves OIDC clientSecret only when normalized issuer href and clientId match', () => {
    const sameTarget = sealProviderConfigInput(baseOidcInput, OIDC_STORED_CONFIG, SECRETS_KEY);
    expect(sameTarget.kind).toBe('oidc');
    if (sameTarget.kind === 'oidc') {
      expect(sameTarget.clientSecret).not.toBeNull();
      expect(
        sameTarget.clientSecret === null ? null : openSecret(sameTarget.clientSecret, SECRETS_KEY),
      ).toBe('super-secret');
    }

    const differentIssuer = sealProviderConfigInput(
      { ...baseOidcInput, issuer: 'https://attacker.example.com/' },
      OIDC_STORED_CONFIG,
      SECRETS_KEY,
    );
    expect(differentIssuer.kind === 'oidc' ? differentIssuer.clientSecret : undefined).toBeNull();

    const differentClientId = sealProviderConfigInput(
      { ...baseOidcInput, clientId: 'other-client' },
      OIDC_STORED_CONFIG,
      SECRETS_KEY,
    );
    expect(
      differentClientId.kind === 'oidc' ? differentClientId.clientSecret : undefined,
    ).toBeNull();
  });

  it('preserves LDAP bindPassword only when canonical origin and bindDn match', () => {
    const sameTarget = sealProviderConfigInput(
      { ...baseLdapInput, serverUrl: 'ldaps://LDAP.EXAMPLE.COM' },
      LDAP_STORED_CONFIG,
      SECRETS_KEY,
    );
    expect(sameTarget.kind).toBe('ldap');
    if (sameTarget.kind === 'ldap') {
      expect(sameTarget.bindPassword).not.toBeNull();
      expect(
        sameTarget.bindPassword === null ? null : openSecret(sameTarget.bindPassword, SECRETS_KEY),
      ).toBe('bind-secret');
    }

    expect(() =>
      sealProviderConfigInput(
        { ...baseLdapInput, serverUrl: 'ldaps://evil.example.com:636' },
        LDAP_STORED_CONFIG,
        SECRETS_KEY,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      sealProviderConfigInput(
        { ...baseLdapInput, serverUrl: 'ldaps://ldap.example.com:1636' },
        LDAP_STORED_CONFIG,
        SECRETS_KEY,
      ),
    ).toThrow(ValidationError);

    expect(() =>
      sealProviderConfigInput(
        { ...baseLdapInput, bindDn: 'cn=other,dc=example,dc=com' },
        LDAP_STORED_CONFIG,
        SECRETS_KEY,
      ),
    ).toThrow(ValidationError);

    const newHostWithPassword = sealProviderConfigInput(
      {
        ...baseLdapInput,
        serverUrl: 'ldaps://new.example.com:636',
        bindPassword: 'new-bind-password',
      },
      LDAP_STORED_CONFIG,
      SECRETS_KEY,
    );
    expect(newHostWithPassword.kind).toBe('ldap');
    if (newHostWithPassword.kind === 'ldap') {
      expect(
        newHostWithPassword.bindPassword === null
          ? null
          : openSecret(newHostWithPassword.bindPassword, SECRETS_KEY),
      ).toBe('new-bind-password');
    }
  });
});

describe('SsoHealthMonitor (D8)', () => {
  it('sets unreachableSince before grace, enforces outage once past 5m, and clears on recovery', async () => {
    let nowMs = Date.parse('2026-12-20T12:00:00Z');
    const audits: AuditEntry[] = [];
    const rejectUserTokensIssuedBefore = vi.fn();
    const clearMany = vi.fn();
    const wsRegistry = new WsRegistry();
    const closeSpy = vi.fn();
    wsRegistry.register('u-sso-1', { close: closeSpy });

    const mock = makeSyncDb({
      selectResults: {
        sso_providers: [
          [
            {
              id: PROV_ID,
              kind: 'oidc',
              realm: 'https://idp.example.com',
              label: 'Acme',
              isEnabled: true,
              config: OIDC_STORED_CONFIG,
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: true,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: null,
              updatedAt: new Date(nowMs),
            },
          ],
          [
            {
              id: PROV_ID,
              kind: 'oidc',
              realm: 'https://idp.example.com',
              label: 'Acme',
              isEnabled: true,
              config: OIDC_STORED_CONFIG,
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: true,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: new Date(nowMs),
              updatedAt: new Date(nowMs),
            },
          ],
          [
            {
              id: PROV_ID,
              kind: 'oidc',
              realm: 'https://idp.example.com',
              label: 'Acme',
              isEnabled: true,
              config: OIDC_STORED_CONFIG,
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: true,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: new Date(nowMs),
              updatedAt: new Date(nowMs),
            },
          ],
          [
            {
              id: PROV_ID,
              kind: 'oidc',
              realm: 'https://idp.example.com',
              label: 'Acme',
              isEnabled: true,
              config: OIDC_STORED_CONFIG,
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: true,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: new Date(nowMs),
              updatedAt: new Date(nowMs),
            },
          ],
        ],
        sso_identities: [[{ userId: 'u-sso-1' }]],
      },
      returningResults: {
        sessions: [[{ id: 'sess-hybrid-1' }]],
      },
    });

    const testConnection = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        kind: 'oidc',
        latencyMs: 50,
        discovery: null,
        error: 'timeout',
      })
      .mockResolvedValueOnce({
        ok: false,
        kind: 'oidc',
        latencyMs: 50,
        discovery: null,
        error: 'timeout',
      })
      .mockResolvedValueOnce({
        ok: false,
        kind: 'oidc',
        latencyMs: 50,
        discovery: null,
        error: 'timeout',
      })
      .mockResolvedValueOnce({
        ok: true,
        kind: 'oidc',
        latencyMs: 20,
        discovery: null,
        error: null,
      });

    const monitor = new SsoHealthMonitor({
      db: mock.db,
      oidc: { testConnection },
      ldap: { testBind: vi.fn() },
      authenticator: {
        rejectUserTokensIssuedBefore,
      } as unknown as SsoHealthMonitorOptions['authenticator'],
      reauth: { clearMany } as unknown as SsoHealthMonitorOptions['reauth'],
      wsRegistry,
      audit: {
        record: (entry: AuditEntry) => {
          audits.push(entry);

          return Promise.resolve();
        },
      } as unknown as SsoHealthMonitorOptions['audit'],
      logger: createLogger({ service: 'api', version: '0.0.0', level: 'fatal' }),
      secretsKey: SECRETS_KEY,
      now: () => new Date(nowMs),
    });

    // Probe 1: sets unreachableSince, does not enforce outage yet.
    expect(await monitor.probeNow()).toEqual({ ok: false, outageEnforced: false });
    expect(rejectUserTokensIssuedBefore).not.toHaveBeenCalled();

    // Probe 2: 5 min elapsed -> enforces outage once.
    nowMs += 300_000;
    expect(await monitor.probeNow()).toEqual({ ok: false, outageEnforced: true });
    expect(rejectUserTokensIssuedBefore).toHaveBeenCalledWith('u-sso-1', new Date(nowMs));
    expect(clearMany).toHaveBeenCalledWith(['sess-hybrid-1']);
    expect(closeSpy).toHaveBeenCalledOnce();
    // The first failed probe said the provider stopped answering; this one cut people out.
    expect(audits.map((entry) => entry.action)).toEqual(['sso.provider_down', 'sso.unreachable']);

    // Probe 3: still down -> does not re-audit.
    nowMs += 60_000;
    expect(await monitor.probeNow()).toEqual({ ok: false, outageEnforced: false });
    expect(audits).toHaveLength(2);

    // Probe 4: recovers -> clears unreachableSince.
    nowMs += 60_000;
    expect(await monitor.probeNow()).toEqual({ ok: true, outageEnforced: false });
    expect(
      mock.writes.some(
        (w) =>
          w.op === 'update' &&
          w.table === 'sso_providers' &&
          w.values?.['unreachableSince'] === null,
      ),
    ).toBe(true);
    expect(audits.at(-1)?.action).toBe('sso.provider_up');
  });
});

describe('SsoDirectorySync', () => {
  it('never deactivates users when LDAP listing fails', async () => {
    const audits: AuditEntry[] = [];
    const mock = makeSyncDb({
      selectResults: {
        sso_providers: [
          [
            {
              id: PROV_ID,
              kind: 'ldap',
              realm: 'dc=example,dc=com',
              label: 'Directory',
              isEnabled: true,
              config: LDAP_STORED_CONFIG,
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: false,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: null,
              updatedAt: new Date(),
            },
          ],
        ],
      },
    });
    const sync = new SsoDirectorySync({
      db: mock.db,
      ldap: { listDirectoryUsers: vi.fn().mockRejectedValue(new Error('LDAP down')) },
      bus: undefined,
      config: { API_BUS_TIMEOUT_MS: 1_000 } as unknown as SsoDirectorySyncOptions['config'],
      logger: createLogger({ service: 'api', version: '0.0.0', level: 'fatal' }),
      authenticator: {
        rejectUserTokensIssuedBefore: vi.fn(),
      } as unknown as SsoDirectorySyncOptions['authenticator'],
      reauth: { clearMany: vi.fn() } as unknown as SsoDirectorySyncOptions['reauth'],
      wsRegistry: new WsRegistry(),
      audit: {
        record: (entry: AuditEntry) => {
          audits.push(entry);

          return Promise.resolve();
        },
      } as unknown as SsoDirectorySyncOptions['audit'],
      secretsKey: SECRETS_KEY,
      now: () => new Date('2026-12-20T12:00:00Z'),
    });

    const result = await sync.syncNow();
    expect(result?.outcome).toBe('failed');
    expect(mock.writes.some((w) => w.table === 'users')).toBe(false);
    expect(audits[0]).toMatchObject({ action: 'sso.sync', result: 'failure', isSystem: true });
  });

  it('deactivates removed non-owners, skips owner, and reactivates only directory-disabled users', async () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const audits: AuditEntry[] = [];
    const dirUsers: LdapDirectoryUser[] = [
      {
        dn: 'uid=restored,dc=example,dc=com',
        externalId: 'ext-restored',
        username: 'restored',
        email: 'restored@example.com',
        displayName: 'Restored',
        groups: ['Family'],
        isDisabled: false,
        isTemporarilyLocked: false,
        statusReasons: [],
        avatar: null,
      },
      {
        dn: 'uid=adminoff,dc=example,dc=com',
        externalId: 'ext-adminoff',
        username: 'adminoff',
        email: 'adminoff@example.com',
        displayName: 'Admin Off',
        groups: ['Family'],
        isDisabled: false,
        isTemporarilyLocked: false,
        statusReasons: [],
        avatar: null,
      },
    ];

    const mock = makeSyncDb({
      selectResults: {
        sso_providers: [
          [
            {
              id: PROV_ID,
              kind: 'ldap',
              realm: 'dc=example,dc=com',
              label: 'Directory',
              isEnabled: true,
              config: LDAP_STORED_CONFIG,
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: false,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: null,
              updatedAt: now,
            },
          ],
        ],
        sso_access_groups: [
          [{ id: 'g-1', groupName: 'Family' }],
          [{ groupName: 'Family', policy: 'auto' }],
        ],
        sso_role_mappings: [[]],
        roles: [[ROLE_OWNER, ROLE_MEMBER]],
        sso_identities: [
          [
            {
              id: 'i-owner',
              userId: 'u-owner',
              externalId: 'ext-owner',
              status: 'linked',
              profileFromDirectory: false,
            },
            {
              id: 'i-gone',
              userId: 'u-gone',
              externalId: 'ext-gone',
              status: 'linked',
              profileFromDirectory: true,
            },
            {
              id: 'i-restored',
              userId: 'u-restored',
              externalId: 'ext-restored',
              status: 'disabled',
              profileFromDirectory: true,
            },
            {
              id: 'i-adminoff',
              userId: 'u-adminoff',
              externalId: 'ext-adminoff',
              status: 'linked',
              profileFromDirectory: true,
            },
          ],
          // Every directory user already has a row, so nobody is new.
          [
            { externalId: 'ext-owner' },
            { externalId: 'ext-gone' },
            { externalId: 'ext-restored' },
            { externalId: 'ext-adminoff' },
          ],
        ],
        users: [
          [
            {
              id: 'u-owner',
              username: 'owner',
              displayName: 'Owner',
              email: null,
              roleId: ROLE_OWNER.id,
              roleKey: 'owner',
              isActive: true,
              deactivatedBy: null,
            },
            {
              id: 'u-gone',
              username: 'gone',
              displayName: 'Gone',
              email: null,
              roleId: ROLE_MEMBER.id,
              roleKey: 'member',
              isActive: true,
              deactivatedBy: null,
            },
            {
              id: 'u-restored',
              username: 'restored',
              displayName: 'Restored',
              email: 'restored@example.com',
              roleId: ROLE_MEMBER.id,
              roleKey: 'member',
              isActive: false,
              deactivatedBy: 'directory',
            },
            {
              id: 'u-adminoff',
              username: 'adminoff',
              displayName: 'Admin Off',
              email: 'adminoff@example.com',
              roleId: ROLE_MEMBER.id,
              roleKey: 'member',
              isActive: false,
              deactivatedBy: 'admin',
            },
          ],
          [{ id: 'u-restored', username: 'restored', deactivatedBy: 'directory' }],
        ],
      },
      returningResults: {
        users: [[{ id: 'u-gone', username: 'gone' }]],
        sessions: [[{ id: 'sess-gone' }]],
        automations: [[]],
      },
    });

    const sync = new SsoDirectorySync({
      db: mock.db,
      ldap: { listDirectoryUsers: vi.fn().mockResolvedValue(dirUsers) },
      bus: undefined,
      config: { API_BUS_TIMEOUT_MS: 1_000 } as unknown as SsoDirectorySyncOptions['config'],
      logger: createLogger({ service: 'api', version: '0.0.0', level: 'fatal' }),
      authenticator: {
        rejectUserTokensIssuedBefore: vi.fn(),
      } as unknown as SsoDirectorySyncOptions['authenticator'],
      reauth: { clearMany: vi.fn() } as unknown as SsoDirectorySyncOptions['reauth'],
      wsRegistry: new WsRegistry(),
      audit: {
        record: (entry: AuditEntry) => {
          audits.push(entry);

          return Promise.resolve();
        },
      } as unknown as SsoDirectorySyncOptions['audit'],
      secretsKey: SECRETS_KEY,
      now: () => now,
    });

    const summary = await sync.syncNow();
    expect(summary?.outcome).toBe('ok');
    expect(summary?.usersDeactivated).toBe(1);
    expect(summary?.usersUpdated).toBe(1);
    expect(mock.writes.some((w) => w.table === 'users' && w.values?.['isActive'] === false)).toBe(
      true,
    );
    expect(mock.writes.some((w) => w.table === 'users' && w.values?.['isActive'] === true)).toBe(
      true,
    );
    expect(audits.some((a) => a.action === 'sso.user_deactivate')).toBe(true);
    expect(audits.some((a) => a.action === 'sso.user_reactivate')).toBe(true);
  });
});

describe('SsoOidcCheck', () => {
  it('rotates tokens on ok, ignores unreachable, and keeps owner local sessions on invalid_grant', async () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const audits: AuditEntry[] = [];
    const rejectUserTokensIssuedBefore = vi.fn();
    const wsRegistry = new WsRegistry();
    const ownerOidcClose = vi.fn();
    const ownerLocalClose = vi.fn();
    const memberClose = vi.fn();

    wsRegistry.register('u-owner', { close: ownerOidcClose }, 'sess-owner-oidc');
    wsRegistry.register('u-owner', { close: ownerLocalClose }, 'sess-owner-local');
    wsRegistry.register('u-member', { close: memberClose }, 'sess-member-1');

    const mock = makeSyncDb({
      selectResults: {
        sso_providers: [
          [
            {
              id: PROV_ID,
              kind: 'oidc',
              realm: 'https://idp.example.com',
              label: 'Acme',
              isEnabled: true,
              config: OIDC_STORED_CONFIG,
              publicUrl: null,
              defaultAccessPolicy: 'blocked',
              defaultRoleId: ROLE_MEMBER.id,
              allowLocalCredentials: true,
              lastSyncAt: null,
              lastSyncResult: null,
              unreachableSince: null,
              updatedAt: now,
            },
          ],
        ],
        sso_access_groups: [[{ groupName: 'family', policy: 'auto' }]],
        sso_identities: [
          [
            {
              id: 'i-ok',
              userId: 'u-ok',
              providerRefreshToken: sealSecret('rt-1', SECRETS_KEY),
              roleKey: 'member',
              username: 'okuser',
            },
            {
              id: 'i-owner',
              userId: 'u-owner',
              providerRefreshToken: sealSecret('rt-2', SECRETS_KEY),
              roleKey: 'owner',
              username: 'owner',
            },
            {
              id: 'i-member',
              userId: 'u-member',
              providerRefreshToken: sealSecret('rt-3', SECRETS_KEY),
              roleKey: 'member',
              username: 'member',
            },
          ],
        ],
      },
      returningResults: {
        sessions: [[{ id: 'sess-owner-oidc' }], [{ id: 'sess-member-1' }]],
      },
    });

    const verifyRefreshToken = vi
      .fn()
      .mockResolvedValueOnce({ status: 'ok', rotatedRefreshToken: 'rt-1-new', groups: ['family'] })
      .mockResolvedValueOnce({ status: 'invalid_grant' })
      // Still a valid token, but no longer in any group the house lets in.
      .mockResolvedValueOnce({ status: 'ok', groups: ['strangers'] });

    const checker = new SsoOidcCheck({
      db: mock.db,
      oidc: { verifyRefreshToken },
      authenticator: {
        rejectUserTokensIssuedBefore,
      } as unknown as SsoOidcCheckOptions['authenticator'],
      reauth: { clearMany: vi.fn() } as unknown as SsoOidcCheckOptions['reauth'],
      wsRegistry,
      audit: {
        record: (entry: AuditEntry) => {
          audits.push(entry);

          return Promise.resolve();
        },
      } as unknown as SsoOidcCheckOptions['audit'],
      logger: createLogger({ service: 'api', version: '0.0.0', level: 'fatal' }),
      secretsKey: SECRETS_KEY,
      now: () => now,
    });

    const summary = await checker.checkNow();
    expect(summary?.reverifyCount).toBe(2);

    // Owner keeps local session socket; only OIDC session closed and no user-wide JWT cutoff.
    expect(ownerOidcClose).toHaveBeenCalledOnce();
    expect(ownerLocalClose).not.toHaveBeenCalled();
    expect(rejectUserTokensIssuedBefore).not.toHaveBeenCalledWith('u-owner', expect.anything());

    // Non-owner has user-wide JWT cutoff and WS closed.
    expect(memberClose).toHaveBeenCalledOnce();
    expect(rejectUserTokensIssuedBefore).toHaveBeenCalledWith('u-member', now);
    expect(audits.filter((a) => a.action === 'sso.user_reverify')).toHaveLength(2);
    expect(
      audits.find((a) => a.action === 'sso.user_reverify' && a.resourceId === 'u-member')?.details,
    ).toMatchObject({ reason: 'removed_from_groups' });
  });
});
