/**
 * Unit tests for post-hoc account merge validation, resource preview, duplicate-name suffixing,
 * and full FK reassignment including `system.firewall_rules.created_by`.
 */
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import { ConflictError, NotFoundError, ValidationError } from '@nebulahome/contracts';

import type { AuditEntry } from '../audit.js';
import { WsRegistry } from '../ws-registry.js';

import {
  allocateMergedName,
  executeUserMerge,
  previewUserMerge,
  type MergeContext,
} from './merge.js';

const WINNER_ID = '00000000-0000-4000-8000-000000000010';
const LOSER_ID = '00000000-0000-4000-8000-000000000020';
const NOW = new Date('2026-12-20T18:00:00Z');

type RecordedOp = {
  readonly op: 'insert' | 'update' | 'delete';
  readonly table: string;
  readonly set?: Record<string, unknown>;
  readonly where?: SQL | undefined;
};

/** Options controlling scripted responses in {@link makeMergeDb}. */
type MergeDbOptions = {
  readonly winnerUser?: Record<string, unknown> | undefined;
  readonly loserUser?: Record<string, unknown> | undefined;
  readonly selectResults?: Readonly<
    Record<string, readonly (readonly Record<string, unknown>[])[]>
  >;
  readonly returningResults?: Readonly<
    Record<string, readonly (readonly Record<string, unknown>[])[]>
  >;
};

/**
 * Builds a table-aware mock DB recording every mutation and returning scripted query results.
 *
 * @param options - Optional user fixtures and per-table query/returning queues.
 * @returns Mock DB handle, recorded mutation list, and captured transaction isolation reader.
 */
function makeMergeDb(options: MergeDbOptions): {
  db: MergeContext['db'];
  ops: RecordedOp[];
  getIsolation: () => string | undefined;
} {
  const ops: RecordedOp[] = [];
  const selectCursors = new Map<string, number>();
  const returnCursors = new Map<string, number>();
  let userLookupCount = 0;

  const nextSelect = (tableName: string): readonly Record<string, unknown>[] => {
    if (tableName === 'users') {
      userLookupCount += 1;

      if (userLookupCount === 1) {
        return options.winnerUser === undefined ? [] : [options.winnerUser];
      }

      if (userLookupCount === 2) {
        return options.loserUser === undefined ? [] : [options.loserUser];
      }
    }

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

  const tx = {
    select: () => {
      let tableName = '';
      const chain: Record<string, unknown> = {
        from: (table: Table) => {
          tableName = getTableName(table);

          return chain;
        },
        innerJoin: () => chain,
        where: () => chain,
        limit: () => Promise.resolve(nextSelect(tableName)),
        then: (
          resolve: (value: readonly Record<string, unknown>[]) => unknown,
          reject?: (error: unknown) => unknown,
        ) => Promise.resolve(nextSelect(tableName)).then(resolve, reject),
      };

      return chain;
    },
    update: (table: Table) => {
      const tableName = getTableName(table);
      let recorded: {
        op: 'update';
        table: string;
        set?: Record<string, unknown>;
        where?: SQL | undefined;
      } = { op: 'update', table: tableName };
      const chain: Record<string, unknown> = {
        set: (values: Record<string, unknown>) => {
          recorded = { op: 'update', table: tableName, set: values };
          ops.push(recorded);

          return chain;
        },
        where: (condition: SQL | undefined) => {
          recorded.where = condition;

          return chain;
        },
        returning: () => Promise.resolve(nextReturning(tableName)),
        then: (resolve: (value: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
          Promise.resolve([]).then(resolve, reject),
      };

      return chain;
    },
    delete: (table: Table) => {
      const tableName = getTableName(table);
      ops.push({ op: 'delete', table: tableName });
      const chain: Record<string, unknown> = {
        where: () => Promise.resolve([]),
      };

      return chain;
    },
  };

  let capturedIsolation: string | undefined;
  const db = {
    select: tx.select,
    transaction: async <T>(
      work: (handle: typeof tx) => Promise<T>,
      config?: { isolationLevel?: string },
    ): Promise<T> => {
      capturedIsolation = config?.isolationLevel;

      return work(tx);
    },
  };

  return {
    db: db as unknown as MergeContext['db'],
    ops,
    getIsolation: () => capturedIsolation,
  };
}

describe('allocateMergedName', () => {
  it('appends incrementing (2), (3) suffixes and respects maxLength', () => {
    const taken = new Set(['CLI Token', 'CLI Token (2)']);
    expect(allocateMergedName('CLI Token', taken)).toBe('CLI Token (3)');

    const calTaken = new Set(['A very long personal calendar name here!']);
    const nextCal = allocateMergedName('A very long personal calendar name here!', calTaken, 40);
    expect(nextCal.length).toBeLessThanOrEqual(40);
    expect(nextCal.endsWith(' (2)')).toBe(true);
  });
});

describe('previewUserMerge', () => {
  it('rejects self-merge, missing user, service user, and losing owner', async () => {
    const empty = makeMergeDb({});
    await expect(
      previewUserMerge(empty.db, { winnerUserId: WINNER_ID, loserUserId: WINNER_ID }),
    ).rejects.toThrow(ValidationError);

    await expect(
      previewUserMerge(empty.db, { winnerUserId: WINNER_ID, loserUserId: LOSER_ID }),
    ).rejects.toThrow(NotFoundError);

    const servicePair = makeMergeDb({
      winnerUser: {
        id: WINNER_ID,
        username: 'alice',
        displayName: 'Alice',
        email: 'a@example.com',
        roleKey: 'member',
        isActive: true,
        passwordHash: '',
      },
      loserUser: {
        id: LOSER_ID,
        username: 'bot',
        displayName: 'Bot',
        email: null,
        roleKey: 'service',
        isActive: true,
        passwordHash: '',
      },
    });
    await expect(
      previewUserMerge(servicePair.db, { winnerUserId: WINNER_ID, loserUserId: LOSER_ID }),
    ).rejects.toThrow(ConflictError);

    const ownerLoser = makeMergeDb({
      winnerUser: {
        id: WINNER_ID,
        username: 'alice',
        displayName: 'Alice',
        email: 'a@example.com',
        roleKey: 'member',
        isActive: true,
        passwordHash: '',
      },
      loserUser: {
        id: LOSER_ID,
        username: 'owner',
        displayName: 'Owner',
        email: 'o@example.com',
        roleKey: 'owner',
        isActive: true,
        passwordHash: 'hash',
      },
    });
    await expect(
      previewUserMerge(ownerLoser.db, { winnerUserId: WINNER_ID, loserUserId: LOSER_ID }),
    ).rejects.toThrow(ConflictError);
  });

  it('counts all transferable resources and detects colliding token and calendar names', async () => {
    const mock = makeMergeDb({
      winnerUser: {
        id: WINNER_ID,
        username: 'alice',
        displayName: 'Alice',
        email: 'alice@example.com',
        roleKey: 'member',
        isActive: true,
        passwordHash: '',
      },
      loserUser: {
        id: LOSER_ID,
        username: 'alice.local',
        displayName: 'Alice Local',
        email: 'alice.old@example.com',
        roleKey: 'member',
        isActive: true,
        passwordHash: 'argon-hash',
      },
      selectResults: {
        sso_identities: [[{ id: 'sso-1' }], []],
        automations: [[{ total: 2 }]],
        scenes: [[{ total: 1 }]],
        aliases: [[{ total: 3 }]],
        dashboards: [[{ total: 1 }]],
        dashboard_users: [[{ total: 2 }]],
        calendars: [
          [{ id: 'cal-w', name: 'Alice' }],
          [{ id: 'cal-l', name: 'Alice' }],
          [{ total: 1 }],
          [{ name: 'Alice' }, { name: 'House' }],
        ],
        calendar_events: [[{ total: 4 }]],
        access_tokens: [
          [{ total: 2 }],
          [{ name: 'Home CLI' }],
          [{ name: 'Home CLI' }, { name: 'Tablet' }],
        ],
        firewall_rules: [[{ total: 5 }]],
        packages: [[{ total: 1 }]],
        backup_locations: [[{ total: 1 }]],
        backup_runs: [[{ total: 2 }]],
      },
    });

    const preview = await previewUserMerge(mock.db, {
      winnerUserId: WINNER_ID,
      loserUserId: LOSER_ID,
    });

    expect(preview.winnerUser.hasSsoIdentity).toBe(true);
    expect(preview.loserUser.hasLocalPassword).toBe(true);
    expect(preview.deduplicatesPersonalCalendar).toBe(true);
    expect(preview.loserResources).toEqual({
      automations: 2,
      scenes: 1,
      aliases: 3,
      dashboards: 1,
      dashboardShares: 2,
      calendars: 1,
      calendarEvents: 4,
      accessTokens: 2,
      firewallRules: 5,
      packages: 1,
      backups: 3,
      renamedCalendars: ['Alice (2)'],
      renamedAccessTokens: ['Home CLI (2)'],
    });
  });
});

describe('executeUserMerge (D12)', () => {
  it('reassigns every FK including firewall_rules, deduplicates calendars/tokens, never rewrites audit_log, and soft-deletes loser in a serializable transaction', async () => {
    const audits: AuditEntry[] = [];
    const rejectUserTokensIssuedBefore = vi.fn();
    const clearMany = vi.fn();
    const wsRegistry = new WsRegistry();
    const closeSpy = vi.fn();
    wsRegistry.register(LOSER_ID, { close: closeSpy });

    const mock = makeMergeDb({
      winnerUser: {
        id: WINNER_ID,
        username: 'alice',
        displayName: 'Alice',
        email: 'alice@example.com',
        roleKey: 'member',
        isActive: true,
        passwordHash: '',
      },
      loserUser: {
        id: LOSER_ID,
        username: 'alice.local',
        displayName: 'Alice Local',
        email: null,
        roleKey: 'member',
        isActive: true,
        passwordHash: 'secret-hash',
      },
      selectResults: {
        access_tokens: [[{ name: 'CLI' }], [{ id: 'tok-1', name: 'CLI' }]],
        dashboard_users: [
          [{ dashboardId: 'dash-shared' }],
          [{ dashboardId: 'dash-shared' }, { dashboardId: 'dash-only-loser' }],
        ],
        calendar_editors: [
          [{ calendarId: 'cal-house' }],
          [{ calendarId: 'cal-house' }, { calendarId: 'cal-waste' }],
        ],
        calendars: [
          [{ id: 'cal-w' }],
          [{ id: 'cal-l', name: 'Alice' }],
          [
            { id: 'cal-w', name: 'Alice' },
            { id: 'cal-l', name: 'Alice' },
          ],
        ],
        sso_identities: [[], [{ id: 'sso-loser', providerId: 'prov-1' }]],
      },
      returningResults: {
        aliases: [[{ id: 'al-1' }]],
        scenes: [[{ id: 'sc-1' }]],
        automations: [[{ id: 'au-1' }]],
        dashboards: [[{ id: 'da-1' }]],
        calendars: [[]],
        calendar_events: [[{ id: 'ev-1' }]],
        packages: [[{ id: 'pkg-1' }]],
        backup_locations: [[{ id: 'bl-1' }]],
        backup_runs: [[{ id: 'br-1' }]],
        firewall_rules: [[{ id: 'fw-1' }]],
        sessions: [[{ id: 'sess-loser-1' }]],
      },
    });

    const context: MergeContext = {
      db: mock.db,
      authenticator: { rejectUserTokensIssuedBefore } as unknown as MergeContext['authenticator'],
      reauth: { clearMany } as unknown as MergeContext['reauth'],
      wsRegistry,
      audit: {
        record: (entry: AuditEntry) => {
          audits.push(entry);

          return Promise.resolve();
        },
      } as unknown as MergeContext['audit'],
      now: () => NOW,
    };

    const result = await executeUserMerge(context, {
      winnerUserId: WINNER_ID,
      loserUserId: LOSER_ID,
    });

    expect(mock.getIsolation()).toBe('serializable');
    expect(result.winnerUserId).toBe(WINNER_ID);
    expect(result.loserUserId).toBe(LOSER_ID);
    expect(result.movedResources.firewallRules).toBe(1);
    expect(result.movedResources.accessTokens).toBe(1);
    expect(result.movedResources.renamedAccessTokens).toEqual(['CLI (2)']);
    expect(result.movedResources.renamedCalendars).toEqual(['Alice (2)']);
    expect(result.movedResources.calendars).toBe(1);
    expect(result.movedResources.backups).toBe(2);

    // Every FK table touched and audit_log never mutated.
    expect(mock.ops.some((op) => op.table === 'audit_log')).toBe(false);
    expect(
      mock.ops.some((op) => op.table === 'firewall_rules' && op.set?.['createdBy'] === WINNER_ID),
    ).toBe(true);
    expect(mock.ops.some((op) => op.table === 'user_permissions' && op.op === 'delete')).toBe(true);
    expect(
      mock.ops.some((op) => op.table === 'user_permissions' && op.set?.['grantedBy'] === WINNER_ID),
    ).toBe(true);
    expect(mock.ops.some((op) => op.table === 'dashboard_users' && op.op === 'delete')).toBe(true);
    expect(mock.ops.some((op) => op.table === 'calendar_editors' && op.op === 'delete')).toBe(true);
    expect(
      mock.ops.some(
        (op) =>
          op.table === 'calendars' &&
          op.set?.['kind'] === 'custom' &&
          op.set['ownerUserId'] === null &&
          op.set['name'] === 'Alice (2)',
      ),
    ).toBe(true);
    expect(
      mock.ops.some(
        (op) =>
          op.table === 'sso_identities' &&
          op.set?.['userId'] === WINNER_ID &&
          op.set['profileFromDirectory'] === false,
      ),
    ).toBe(true);
    const conflictRepoint = mock.ops.find(
      (op) => op.table === 'sso_identities' && op.set?.['conflictUserId'] === WINNER_ID,
    );
    expect(conflictRepoint?.where).toBeDefined();
    if (conflictRepoint?.where === undefined) {
      throw new Error('Expected conflictUserId repoint update with WHERE clause');
    }
    const compiledWhere = new PgDialect().sqlToQuery(conflictRepoint.where);
    expect(compiledWhere.sql).toContain('"user_id" is null or');
    expect(compiledWhere.sql).toContain('"user_id" <>');
    expect(compiledWhere.params).toEqual([LOSER_ID, WINNER_ID]);
    expect(mock.ops.some((op) => op.table === 'totp_secrets' && op.op === 'delete')).toBe(true);
    expect(mock.ops.some((op) => op.table === 'totp_recovery_codes' && op.op === 'delete')).toBe(
      true,
    );
    expect(
      mock.ops.some((op) => op.table === 'sessions' && op.set?.['revokedReason'] === 'merged'),
    ).toBe(true);
    expect(
      mock.ops.some(
        (op) =>
          op.table === 'users' &&
          op.set?.['mergedInto'] === WINNER_ID &&
          op.set['isActive'] === false &&
          op.set['passwordHash'] === '' &&
          op.set['deletedAt'] === NOW,
      ),
    ).toBe(true);

    expect(rejectUserTokensIssuedBefore).toHaveBeenCalledWith(LOSER_ID, NOW);
    expect(clearMany).toHaveBeenCalledWith(['sess-loser-1']);
    expect(closeSpy).toHaveBeenCalledOnce();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('user.merge');
  });
});
