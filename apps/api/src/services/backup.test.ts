/**
 * Changing where a location writes: what was known of the old place - its archives, its room, its
 * last failure - is not said of the new one, while a password typed again changes nothing else.
 *
 * The database is a fake that answers with the stored row and writes down what is set.
 */
import { describe, expect, it } from 'vitest';

import { backupTargetInputSchema, type BackupTargetInput } from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';

import { updateBackupLocation, uploadTimeoutMs } from './backup.js';

const ID = '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01';
const SCANNED = new Date('2026-12-20T10:00:00.000Z');
const STORED = {
  id: ID,
  name: 'NAS',
  kind: 'smb',
  config: {
    host: 'nas',
    share: 'b',
    path: '',
    username: 'robin',
    domain: '',
    version: 'auto',
    password: { $sealed: 'v1:sealed' },
  },
  isEnabled: true,
  retentionMode: 'count',
  retentionValue: 7,
  lastResult: 'failure',
  lastError: 'The server cannot be reached.',
  lastSuccessAt: null,
  freeBytes: 500,
  totalBytes: 1000,
  spaceCheckedAt: SCANNED,
  scannedAt: SCANNED,
  createdBy: null,
  createdAt: SCANNED,
  updatedAt: SCANNED,
};

/**
 * Changes the location's target.
 *
 * @param change - What differs from the stored target.
 * @returns What was written, and the location as it is shown after.
 */
async function moved(change: Partial<Extract<BackupTargetInput, { kind: 'smb' }>>): Promise<{
  readonly set: Record<string, unknown>;
  readonly view: Awaited<ReturnType<typeof updateBackupLocation>>;
}> {
  let set: Record<string, unknown> = {};
  const db = {
    select: (columns?: unknown) => ({
      from: () => ({
        where: () =>
          columns === undefined
            ? Promise.resolve([STORED])
            : {
                groupBy: async () =>
                  Promise.resolve([
                    { locationId: ID, archiveCount: 3, archiveBytes: 300, keptBytes: 100 },
                  ]),
              },
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        set = values;

        return {
          where: () => ({ returning: async () => Promise.resolve([{ ...STORED, ...set }]) }),
        };
      },
    }),
  } as unknown as Database;
  const target = backupTargetInputSchema.parse({
    kind: 'smb',
    host: 'nas',
    share: 'b',
    username: 'robin',
    ...change,
  });
  const view = await updateBackupLocation(
    db,
    ID,
    { target },
    { secretsKey: Buffer.alloc(32), dataDir: '/data' },
  );

  return { set, view };
}

describe('updateBackupLocation', () => {
  it('knows nothing of a place it moved to until it is read', async () => {
    const { set, view } = await moved({ share: 'elsewhere' });

    expect(set).toMatchObject({
      scannedAt: null,
      freeBytes: null,
      totalBytes: null,
      spaceCheckedAt: null,
      lastResult: null,
      lastError: null,
    });
    // The catalog still has the old place's archives: they are not counted as this one's.
    expect(view).toMatchObject({ archiveCount: 0, archiveBytes: 0, keptBytes: 0, scannedAt: null });
  });

  it('keeps what it knows when only the password is typed again', async () => {
    const { set, view } = await moved({ password: 'typed again' });

    expect(set).not.toHaveProperty('scannedAt');
    expect(set).toMatchObject({ lastResult: null, lastError: null });
    expect(view).toMatchObject({ archiveCount: 3, scannedAt: SCANNED });
  });
});

describe('uploadTimeoutMs', () => {
  it('waits longer for a larger backup, as slow a share needs', () => {
    expect(uploadTimeoutMs(1)).toBeGreaterThanOrEqual(30 * 60_000);
    // 20 GB at a megabyte a second is over five hours.
    expect(uploadTimeoutMs(20_000_000_000)).toBeGreaterThan(5 * 60 * 60_000);
  });
});
