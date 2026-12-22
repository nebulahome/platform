/**
 * The audit entry a route writes around an action, however the action ends.
 */
import { describe, expect, it, vi } from 'vitest';

import { ConflictError } from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import {
  audited,
  AuditLog,
  sanitizeAuditDetails,
  type AuditEntry,
  type AuditRoute,
} from './audit.js';

/** Who asked, and from where. */
const route: AuditRoute = {
  identity: undefined,
  request: { ip: '192.168.1.20', traceId: 'trace-1' },
};

/** What is done, to what. */
const entry = { action: 'package.install', resourceType: 'package', resourceId: 'music' } as const;

/**
 * An audit log that keeps what it is handed.
 *
 * @returns The log and the entries it got.
 */
function createAudit(): {
  audit: { record: (entry: AuditEntry) => Promise<void> };
  entries: AuditEntry[];
} {
  const entries: AuditEntry[] = [];

  const record = vi.fn((each: AuditEntry) => {
    entries.push(each);

    return Promise.resolve();
  });

  return { audit: { record }, entries };
}

describe('audited', () => {
  it('records a success with the details of its result, or none', async () => {
    const { audit, entries } = createAudit();

    await audited(
      audit,
      route,
      entry,
      () => Promise.resolve('done'),
      (result) => ({ result }),
    );
    await audited(audit, route, entry, () => Promise.resolve('done'));

    expect(entries).toEqual([
      {
        ...entry,
        result: 'success',
        identity: route.identity,
        ipAddress: '192.168.1.20',
        traceId: 'trace-1',
        details: { result: 'done' },
      },
      {
        ...entry,
        result: 'success',
        identity: route.identity,
        ipAddress: '192.168.1.20',
        traceId: 'trace-1',
      },
    ]);
    expect(entries[1]).not.toHaveProperty('details');
  });

  it('records a conflict as denied, anything else as a failure, and throws on', async () => {
    const { audit, entries } = createAudit();

    await expect(
      audited(audit, route, entry, () => Promise.reject(new ConflictError('busy'))),
    ).rejects.toThrow('busy');
    await expect(
      audited(audit, route, entry, () => Promise.reject(new Error('broken'))),
    ).rejects.toThrow('broken');

    expect(entries.map((each) => each.result)).toEqual(['denied', 'failure']);
  });
});

describe('what an entry never holds', () => {
  const details = {
    capability: 'lock',
    command: { command: 'unlock', code: '1234' },
    list: [{ accessToken: 't-1', name: 'kept' }],
  };

  it('is taken out however deep, before it is served', () => {
    expect(
      sanitizeAuditDetails({
        code: 'one-time',
        state: 'xyz',
        after: {
          code: ['def on():', '    return True'],
          parts: { lock_state: { code: { required: true } } },
          headers: [
            { name: 'authorization', value: { $sealed: 'v1:abc' } },
            { name: 'Accept', value: 'text/plain' },
          ],
        },
      }),
    ).toEqual({
      after: {
        code: ['def on():', '    return True'],
        parts: { lock_state: { code: { required: true } } },
        headers: [
          { name: 'authorization', value: '[hidden]' },
          { name: 'Accept', value: 'text/plain' },
        ],
      },
    });
    expect(sanitizeAuditDetails(details)).toEqual({
      capability: 'lock',
      command: { command: 'unlock' },
      list: [{ name: 'kept' }],
    });
  });

  it('is taken out before it is written, so no search finds it either', async () => {
    const written: unknown[] = [];
    const db = {
      insert: () => ({
        values: async (row: unknown) => {
          written.push(row);
          await Promise.resolve();
        },
      }),
    };
    const audit = new AuditLog(
      db as unknown as Database,
      createLogger({ service: 'api', version: '1', level: 'fatal' }),
    );

    await audit.record({
      action: 'entity.command',
      resourceType: 'entity',
      result: 'success',
      identity: undefined,
      traceId: 't',
      details,
    });
    expect(JSON.stringify(written)).not.toContain('1234');
    expect(JSON.stringify(written)).not.toContain('t-1');
  });
});
