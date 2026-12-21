/**
 * After writing an archive to a location, it is noted in the catalog and older ones are removed
 * by its retention - but only when the new one arrived whole, never one the owner keeps, and
 * never by the backup taken before a restore. This machine's own copy is made first, and neither a
 * clean-up that fails nor a cancelled run says a location failed that did not.
 *
 * The database, the dump, the archive and the location are fakes.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import type { BackupKey } from '../key/backup-key.js';
import type { OpenDependencies } from '../transports/open-location.js';

import { takeBackup, type BackupJobContext } from './backup-job.js';

/** The location, as the fakes see it. */
const location = vi.hoisted(() => {
  const state: {
    writtenBytes: number;
    remove: (name: string) => void;
    names: string[];
    /** Called as an archive is written, with the signal the write was given. */
    onWrite: (signal: AbortSignal) => void;
  } = {
    writtenBytes: 10,
    remove: () => undefined,
    names: [],
    onWrite: () => undefined,
  };

  return state;
});

/** What the archive is: ten bytes. */
const ARCHIVE_TEXT = '0123456789';

/** The catalog, as the fakes see it. */
const store = vi.hoisted(() => ({
  kept: new Set<string>(),
  keptFails: false,
  upsertFails: false,
  upserted: [] as unknown[],
  deleted: [] as unknown[],
  spaces: [] as unknown[],
  locations: [] as unknown[],
  archives: [] as unknown[],
  lastVolumeBytes: 0,
  results: [] as { id: string; error: string | null }[],
}));

vi.mock('../persistence/backup-store.js', () => ({
  readLocations: async (): Promise<unknown[]> => Promise.resolve(store.locations),
  readArchives: async (): Promise<unknown[]> => Promise.resolve(store.archives),
  readBackupHistory: async (): Promise<unknown> =>
    Promise.resolve({ lastArchive: { sectionBytes: { volumes: store.lastVolumeBytes } } }),
  recordLocationResult: async (
    ...[, id, outcome]: [unknown, string, { error: string | null }]
  ): Promise<void> => {
    store.results.push({ id, error: outcome.error });

    return Promise.resolve();
  },
  readKeptNames: async (): Promise<Set<string>> =>
    store.keptFails
      ? Promise.reject(new Error('the database went away'))
      : Promise.resolve(new Set(store.kept)),
  upsertArchive: async (...[, row]: [unknown, unknown]): Promise<void> => {
    if (store.upsertFails) {
      throw new Error('the database went away');
    }

    store.upserted.push(row);

    return Promise.resolve();
  },
  deleteArchives: async (...[, locationId, names]: [unknown, string, string[]]): Promise<void> => {
    store.deleted.push({ locationId, names });

    return Promise.resolve();
  },
  writeLocationSpace: async (
    ...[, locationId, space]: [unknown, string, unknown]
  ): Promise<void> => {
    store.spaces.push({ locationId, space });

    return Promise.resolve();
  },
}));

vi.mock('../database/admin.js', () => ({
  connectAdmin: (): unknown => ({ end: async (): Promise<void> => Promise.resolve() }),
  databaseFacts: async (): Promise<unknown> =>
    Promise.resolve({
      postgresVersion: '16',
      timescaledbVersion: null,
      roles: [],
      schema: { version: 1, latestHash: 'abc' },
    }),
  historyExclusions: async (): Promise<string[]> => Promise.resolve([]),
}));

vi.mock('../database/pg-tools.js', async () => {
  const { mkdir } = await import('node:fs/promises');

  return {
    dumpJobs: (): number => 2,
    dumpDatabase: async (...[, options]: [unknown, { output: string }]): Promise<void> => {
      await mkdir(options.output);
    },
  };
});

vi.mock('../persistence/directory-size.js', () => ({
  directorySize: async (): Promise<number> => Promise.resolve(0),
}));

vi.mock('../archive/archive.js', async (importOriginal) => {
  const { writeFile } = await import('node:fs/promises');

  return {
    ...(await importOriginal<object>()),
    writeArchive: async (options: { output: string }): Promise<{ bytes: number }> => {
      await writeFile(options.output, ARCHIVE_TEXT);

      return { bytes: ARCHIVE_TEXT.length };
    },
  };
});

vi.mock('../transports/open-location.js', () => ({
  targetOf: (): unknown => ({}),
  openLocation: async (): Promise<unknown> =>
    Promise.resolve({
      write: async (...[, , signal]: [unknown, unknown, AbortSignal]): Promise<number> => {
        location.onWrite(signal);
        signal.throwIfAborted();

        return Promise.resolve(location.writtenBytes);
      },
      list: async (): Promise<unknown[]> =>
        Promise.resolve(location.names.map((name) => ({ name, bytes: 10 }))),
      remove: async (name: string): Promise<void> => {
        location.remove(name);

        return Promise.resolve();
      },
      freeBytes: async (): Promise<number> => Promise.resolve(500),
      totalBytes: async (): Promise<number> => Promise.resolve(1000),
      close: async (): Promise<void> => Promise.resolve(),
    }),
}));

/** A location on another machine, and this machine's own. */
const NAS = {
  id: 'location-1',
  name: 'NAS',
  kind: 'ftp',
  config: {},
  isEnabled: true,
  retention: { mode: 'count', value: 1 },
  scannedAt: null as Date | null,
};
const SYSTEM = { ...NAS, id: 'system', name: 'This machine', kind: 'system' };

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'nebula-backup-'));
  location.writtenBytes = ARCHIVE_TEXT.length;
  location.remove = vi.fn();
  location.onWrite = (): void => undefined;
  location.names = [
    'nebulahome-20260101T030000Z-aaaaaaaa.nhbk',
    'nebulahome-20260102T030000Z-bbbbbbbb.nhbk',
  ];
  store.kept = new Set();
  store.keptFails = false;
  store.upsertFails = false;
  store.upserted = [];
  store.deleted = [];
  store.spaces = [];
  store.locations = [NAS];
  store.archives = [];
  store.lastVolumeBytes = 0;
  store.results = [];
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * A backup's context, every collaborator a fake.
 *
 * @param signal - Stops the run; never, when absent.
 * @returns The context.
 */
function contextOf(signal: AbortSignal = new AbortController().signal): BackupJobContext {
  return {
    db: {} as unknown as Database,
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } as unknown as PlatformLogger,
    now: () => new Date('2026-11-11T03:00:00.000Z'),
    adminUrl: 'postgres://nebula:secret@localhost:5432/nebula',
    pgBinDir: undefined,
    dataDir: root,
    backupsDir: path.join(root, 'backups'),
    platformVersion: '0.0.0',
    key: { key: Buffer.alloc(32), keyId: '12'.repeat(16) } as unknown as BackupKey,
    secretsKey: Buffer.alloc(32),
    instanceKeys: { secretsKey: 'aa', totpKey: null },
    open: {} as unknown as OpenDependencies,
    measureOnDisk: async () =>
      Promise.resolve({
        database: { configuration: 0, history: 0 },
        files: { configuration: 0, packages: 0, containers: 0 },
      }),
    exportVolumes: vi.fn(),
    progress: () => undefined,
    signal,
  };
}

const RUN = { runId: '1a2b3c4d-0000-4000-8000-000000000000', sections: ['configuration'] } as const;

describe('takeBackup', () => {
  it('trims a location by its retention once the archive is there whole', async () => {
    const outcome = await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(outcome.status).toBe('success');
    expect(location.remove).toHaveBeenCalledWith('nebulahome-20260101T030000Z-aaaaaaaa.nhbk');
  });

  it('fails the location and trims nothing when the archive did not arrive whole', async () => {
    location.writtenBytes = 3;

    const outcome = await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(outcome.status).toBe('failure');
    expect(outcome.destinations[0]?.error).toContain('not written whole');
    // Nothing but what did arrive, which would pass for a backup.
    expect(vi.mocked(location.remove).mock.calls).toEqual([
      ['nebulahome-20261111T030000Z-1a2b3c4d.nhbk'],
    ]);
  });

  it('keeps the location a success when only the clean-up after fails', async () => {
    location.remove = vi.fn(() => {
      throw new Error('550 Permission denied');
    });

    const outcome = await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(outcome.status).toBe('success');
    expect(outcome.destinations[0]).toMatchObject({
      status: 'success',
      error: 'Older backups could not be removed: 550 Permission denied',
    });
  });

  it('trims nothing for the backup taken before a restore', async () => {
    const outcome = await takeBackup(contextOf(), { ...RUN, prunes: false });

    expect(outcome.status).toBe('success');
    expect(location.remove).not.toHaveBeenCalled();
  });

  it('notes the archive in the catalog, and the room the location has left', async () => {
    await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(store.upserted).toEqual([
      expect.objectContaining({
        locationId: 'location-1',
        name: 'nebulahome-20261111T030000Z-1a2b3c4d.nhbk',
        bytes: 10,
        madeAt: new Date('2026-11-11T03:00:00.000Z'),
        sections: ['configuration'],
        keyId: '12'.repeat(16),
        platformVersion: '0.0.0',
        schemaVersion: 1,
        schemaHash: 'abc',
        timescaledbVersion: null,
        isReadable: true,
        isKept: false,
      }),
    ]);
    expect(store.spaces).toEqual([
      { locationId: 'location-1', space: { freeBytes: 500, totalBytes: 1000 } },
    ]);
  });

  it('notes nothing when the archive did not arrive whole', async () => {
    location.writtenBytes = 3;

    await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(store.upserted).toEqual([]);
  });

  it('forgets in the catalog the archives it removes', async () => {
    await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(store.deleted).toEqual([
      { locationId: 'location-1', names: ['nebulahome-20260101T030000Z-aaaaaaaa.nhbk'] },
    ]);
  });

  it('leaves an archive the owner keeps, and does not count it', async () => {
    location.names.push('nebulahome-20260103T030000Z-cccccccc.nhbk');
    store.kept = new Set(['nebulahome-20260103T030000Z-cccccccc.nhbk']);

    await takeBackup(contextOf(), { ...RUN, prunes: true });

    // Keeping the last one counts the others only: the newest of them stays, the older one goes.
    expect(location.remove).toHaveBeenCalledTimes(1);
    expect(location.remove).toHaveBeenCalledWith('nebulahome-20260101T030000Z-aaaaaaaa.nhbk');
  });

  it('leaves an archive the owner keeps while the others are being removed', async () => {
    const third = 'nebulahome-20260103T030000Z-cccccccc.nhbk';

    location.names.push(third, 'nebulahome-20260104T030000Z-dddddddd.nhbk');
    location.remove = vi.fn(() => {
      store.kept.add(third);
    });

    await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(vi.mocked(location.remove).mock.calls.flat()).toEqual([
      'nebulahome-20260101T030000Z-aaaaaaaa.nhbk',
      'nebulahome-20260102T030000Z-bbbbbbbb.nhbk',
    ]);
  });

  it('removes nothing when it cannot tell which archives are kept', async () => {
    store.keptFails = true;

    const outcome = await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(outcome.status).toBe('success');
    expect(outcome.destinations[0]?.pruned).toBe(0);
    expect(location.remove).not.toHaveBeenCalled();
  });

  it('keeps the location a success when only the catalog could not be written', async () => {
    store.upsertFails = true;

    const outcome = await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(outcome.status).toBe('success');
    expect(outcome.destinations[0]?.error).toBeNull();
  });

  describe('on this machine and another', () => {
    const file = 'nebulahome-20261111T030000Z-1a2b3c4d.nhbk';

    beforeEach(() => {
      store.locations = [SYSTEM, NAS];
    });

    it("makes this machine's copy first, and the other reads it from there", async () => {
      let isHere = false;

      location.onWrite = (): void => {
        isHere = existsSync(path.join(root, 'backups', file));
      };

      const outcome = await takeBackup(contextOf(), { ...RUN, prunes: true });

      expect(outcome.status).toBe('success');
      expect(outcome.destinations.map((each) => each.name)).toEqual(['This machine', 'NAS']);
      expect(isHere).toBe(true);
    });

    it('says this machine took the backup when only the clean-up after failed', async () => {
      store.locations = [SYSTEM];
      location.remove = vi.fn(() => {
        throw new Error('EBUSY: resource busy or locked');
      });

      const outcome = await takeBackup(contextOf(), { ...RUN, prunes: true });

      expect(outcome).toMatchObject({ status: 'success', error: null });
      expect(outcome.destinations[0]).toMatchObject({
        status: 'success',
        error: 'Older backups could not be removed: EBUSY: resource busy or locked',
      });
      expect(store.results).toEqual([{ id: 'system', error: null }]);
    });

    it('is cancelled in the middle without a word against the locations', async () => {
      const abort = new AbortController();

      location.onWrite = (): void => {
        abort.abort();
      };
      store.locations = [SYSTEM, NAS, { ...NAS, id: 'location-2', name: 'USB' }];

      const outcome = await takeBackup(contextOf(abort.signal), { ...RUN, prunes: true });

      // What was written stays, and the run says so; the others are not said to have failed.
      expect(outcome).toMatchObject({ status: 'cancelled', archiveName: file });
      expect(outcome.destinations.map((each) => each.name)).toEqual(['This machine']);
      expect(store.results).toEqual([{ id: 'system', error: null }]);
      expect(existsSync(path.join(root, 'backups', file))).toBe(true);
    });
  });

  it("does not start without room for the containers' volumes, as large as last time", async () => {
    const context = contextOf();

    store.lastVolumeBytes = Number.MAX_SAFE_INTEGER;

    const outcome = await takeBackup(context, {
      ...RUN,
      sections: ['configuration', 'containers'],
      prunes: true,
    });

    expect(outcome).toMatchObject({
      status: 'failure',
      error: expect.stringContaining('Not enough room on the data volume') as string,
    });
    expect(context.exportVolumes).not.toHaveBeenCalled();
  });

  it('writes nothing to a disk that looks unplugged: empty, though it held backups', async () => {
    const write = vi.fn();

    store.locations = [{ ...NAS, kind: 'local', scannedAt: new Date('2026-11-10T03:00:00.000Z') }];
    store.archives = [{ name: 'nebulahome-20260101T030000Z-aaaaaaaa.nhbk' }];
    location.names = [];
    location.onWrite = write;

    const outcome = await takeBackup(contextOf(), { ...RUN, prunes: true });

    expect(outcome.destinations[0]).toMatchObject({
      status: 'failure',
      error: expect.stringContaining('is the disk connected?') as string,
    });
    expect(write).not.toHaveBeenCalled();
  });
});
