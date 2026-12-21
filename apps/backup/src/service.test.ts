/**
 * Trying a location: a password left empty means the saved one, but only for the server and the
 * user it was saved for, and a saved password that no longer opens says so instead of failing.
 *
 * The store and the location are fakes; the sealing is real.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BusClient } from '@nebulahome/bus';
import { backupTargetInputSchema, type BackupLocationTest } from '@nebulahome/contracts';
import { sealSecrets, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import type { BackupConfig } from './config.js';
import { BackupService } from './service.js';
import type { LocationTarget } from './transports/open-location.js';

const KEY = 'ab'.repeat(32);
const OTHER_KEY = 'cd'.repeat(32);
const LOCATION_ID = '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01';

/** What the fakes saw and hold. */
const fakes = vi.hoisted(() => {
  const state: { opened: unknown[]; stored: unknown } = { opened: [], stored: null };

  return state;
});

vi.mock('./persistence/backup-store.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readLocation: async (): Promise<unknown> => Promise.resolve(fakes.stored),
}));

vi.mock('./transports/open-location.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openLocation: async (target: unknown): Promise<unknown> => {
    fakes.opened.push(target);

    return Promise.resolve({
      probe: async (): Promise<void> => Promise.resolve(),
      list: async (): Promise<unknown[]> => Promise.resolve([]),
      freeBytes: async (): Promise<number> => Promise.resolve(1000),
      close: async (): Promise<void> => Promise.resolve(),
    });
  },
}));

/**
 * The service, every collaborator a fake.
 *
 * @returns The service.
 */
function serviceOf(): BackupService {
  return new BackupService({
    config: {
      NEBULA_DATA_DIR: '/data',
      NEBULA_SECRETS_KEY: KEY,
      BACKUP_SERVICE_DIR: '/run/service',
      BACKUP_MOUNT_ROOT: '/run/mounts',
      BACKUP_LOCATION_TIMEOUT_MS: 1000,
    } as unknown as BackupConfig,
    db: {} as unknown as Database,
    client: {} as unknown as BusClient,
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } as unknown as PlatformLogger,
  });
}

/**
 * A saved SMB location, its password sealed with a key.
 *
 * @param key - The key it was sealed with.
 * @returns The stored row.
 */
function storedWith(key: string): unknown {
  return {
    id: LOCATION_ID,
    name: 'NAS',
    kind: 'smb',
    config: sealSecrets(
      { host: 'nas', share: 'b', path: '', username: 'robin', password: 's3cret', domain: '' },
      ['password'],
      Buffer.from(key, 'hex'),
    ),
    isEnabled: true,
    retention: { mode: 'count', value: 7 },
  };
}

/**
 * A test of the saved location, as the dialog sends it: the password field left empty.
 *
 * @param change - What differs from the saved settings.
 * @returns The request.
 */
function testOf(change: Record<string, string> = {}): BackupLocationTest {
  return {
    locationId: LOCATION_ID,
    target: backupTargetInputSchema.parse({
      kind: 'smb',
      host: 'nas',
      share: 'b',
      username: 'robin',
      ...change,
    }),
  };
}

beforeEach(() => {
  fakes.opened = [];
  fakes.stored = storedWith(KEY);
});

describe('testLocation', () => {
  it('uses the saved password when the field is left empty', async () => {
    const result = await serviceOf().testLocation(testOf());

    expect(result.isReachable).toBe(true);
    expect((fakes.opened[0] as LocationTarget & { password?: string }).password).toBe('s3cret');
  });

  it('never sends the saved password to another server', async () => {
    await serviceOf().testLocation(testOf({ host: 'elsewhere' }));

    expect((fakes.opened[0] as { password?: string }).password).toBeUndefined();
  });

  it('never sends it for another user', async () => {
    await serviceOf().testLocation(testOf({ username: 'mallory' }));

    expect((fakes.opened[0] as { password?: string }).password).toBeUndefined();
  });

  it('says so when the saved password can no longer be read', async () => {
    fakes.stored = storedWith(OTHER_KEY);

    const result = await serviceOf().testLocation(testOf());

    expect(result).toMatchObject({
      isReachable: false,
      message: expect.stringContaining('type it again') as string,
    });
    expect(fakes.opened).toEqual([]);
  });
});
