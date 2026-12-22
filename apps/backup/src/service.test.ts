/**
 * What the service answers about locations and their backups: trying a location (a password left
 * empty means the saved one - only for the server and user it was saved for - and the try says
 * which step failed), listing and scanning a location's archives, uploading one, deleting one,
 * keeping one, and staging one for download.
 *
 * The store and the location are fakes - a catalog in memory, a session that records what it is
 * asked - and so is the TCP connect: nothing here touches a network. The sealing, the files in a
 * temporary data directory and the archive headers are real.
 */
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BusClient } from '@nebulahome/bus';
import {
  backupTargetInputSchema,
  busSubjects,
  ConflictError,
  NotFoundError,
  ValidationError,
  type BackupLocationTest,
} from '@nebulahome/contracts';
import { openSecret, sealSecrets, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { createEncryptStream } from './archive/stream-cipher.js';
import type { BackupConfig } from './config.js';
import { keyFileOf, keyIdOf } from './key/backup-key.js';
import type { StoredArchive } from './persistence/backup-store.js';
import { BackupService } from './service.js';
import { RESTORED_SERVICES } from './services/s6-services.js';
import type { LocationTarget } from './transports/open-location.js';

const KEY = 'ab'.repeat(32);
const OTHER_KEY = 'cd'.repeat(32);
const BACKUP_KEY = randomBytes(32);
const BACKUP_KEY_ID = keyIdOf(BACKUP_KEY);
const LOCATION_ID = '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01';
const OTHER_LOCATION_ID = '7d1f5a77-2b53-4a53-8d2b-0c7a3f7a9e02';
const MADE = new Date('2026-12-01T03:00:00.000Z');
const NAME = 'nebulahome-20261201T030000Z-aaaaaaaa.nhbk';
const SCHEMA = { version: 28, latestHash: 'abc' };

/** What a fake location holds and was asked. */
type FakeSession = {
  files: { name: string; bytes: number }[];
  headers: Map<string, Buffer>;
  /** What reading a file fails with: the share went away in the middle. */
  readError: Error | null;
  /** Called as a file is read. */
  onRead: () => void;
  free: number | null;
  total: number | null;
  probeError: Error | null;
  writes: { name: string; content: Buffer }[];
  /** What `write` says it wrote, when not the length of what it was given. */
  writtenBytes: number | null;
  /** `write` waits for this: an upload that is still going. */
  writeGate: Promise<void> | null;
  removed: string[];
  closed: number;
};

/** What the fakes saw and hold. */
const fakes = vi.hoisted(() => {
  const state = {
    opened: [] as unknown[],
    openError: null as Error | null,
    reachError: null as Error | null,
    stored: null as unknown,
    catalog: new Map<string, unknown>(),
    origins: new Map<string, unknown>(),
    copies: new Map<string, unknown>(),
    runs: [] as { id: string; run: Record<string, unknown> }[],
    finished: [] as { id: string; outcome: Record<string, unknown> }[],
    spaces: [] as unknown[],
    cleared: [] as string[],
    scanned: [] as string[],
    deleted: [] as { locationId: string; names: string[] }[],
    missed: [] as string[],
    forgotten: [] as string[],
    kept: [] as string[],
    audited: [] as Record<string, unknown>[],
    session: null as unknown,
    /** The runs a process that is gone left running. */
    leftover: [] as { id: string; kind: string }[],
    /** What the restores asked for were given, and how they end. */
    restored: [] as Record<string, unknown>[],
    restoreOutcome: null as unknown,
    /** Whether the schedule is on, and when the last backup started: long ago is a missed one. */
    isScheduled: false,
    lastStartedAt: null as Date | null,
  };

  return state;
});

vi.mock('./persistence/backup-store.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readLocation: async (): Promise<unknown> => Promise.resolve(fakes.stored),
  readBackupSettings: async (): Promise<unknown> =>
    Promise.resolve({
      isEnabled: fakes.isScheduled,
      sections: { history: true, packages: true, containers: true },
      schedule: { mode: 'fixed', time: '03:00', timezone: 'UTC' },
      frequency: { mode: 'daily' },
    }),
  readBackupHistory: async (): Promise<unknown> =>
    Promise.resolve({ lastStartedAt: fakes.lastStartedAt, lastArchive: null }),
  interruptLeftoverRuns: async (): Promise<unknown> => Promise.resolve(fakes.leftover),
  startRun: async (...[, run]: [unknown, Record<string, unknown>]): Promise<string> => {
    const id = `00000000-0000-4000-8000-00000000000${String(fakes.runs.length + 1)}`;

    fakes.runs.push({ id, run });

    return Promise.resolve(id);
  },
  finishRun: async (
    ...[, id, outcome]: [unknown, string, Record<string, unknown>]
  ): Promise<void> => {
    fakes.finished.push({ id, outcome });

    return Promise.resolve();
  },
  clearLocationFailure: async (...[, id]: [unknown, string]): Promise<void> => {
    fakes.cleared.push(id);

    return Promise.resolve();
  },
  writeLocationSpace: async (...[, id, space]: [unknown, string, unknown]): Promise<void> => {
    fakes.spaces.push({ id, space });

    return Promise.resolve();
  },
  markScanned: async (...[, id]: [unknown, string]): Promise<void> => {
    fakes.scanned.push(id);

    return Promise.resolve();
  },
  readArchives: async (...[, locationId]: [unknown, string]): Promise<unknown[]> =>
    Promise.resolve(
      [...fakes.catalog.values()]
        .filter((row) => (row as StoredArchive).locationId === locationId)
        .sort(
          (a, b) => (b as StoredArchive).madeAt.getTime() - (a as StoredArchive).madeAt.getTime(),
        ),
    ),
  readCopies: async (): Promise<unknown> => Promise.resolve(fakes.copies),
  readOrigins: async (): Promise<unknown> => Promise.resolve(fakes.origins),
  upsertArchive: async (...[, row]: [unknown, StoredArchive]): Promise<void> => {
    fakes.catalog.set(`${row.locationId}/${row.name}`, row);

    return Promise.resolve();
  },
  deleteArchives: async (...[, locationId, names]: [unknown, string, string[]]): Promise<void> => {
    fakes.deleted.push({ locationId, names });

    for (const name of names) {
      fakes.catalog.delete(`${locationId}/${name}`);
    }

    return Promise.resolve();
  },
  missArchives: async (...[, locationId, names]: [unknown, string, string[]]): Promise<void> => {
    for (const name of names) {
      fakes.missed.push(name);
      fakes.catalog.delete(`${locationId}/${name}`);
    }

    return Promise.resolve();
  },
  forgetArchives: async (...[, locationId]: [unknown, string]): Promise<void> => {
    fakes.forgotten.push(locationId);

    return Promise.resolve();
  },
  setArchiveKept: async (
    ...[, locationId, name, isKept]: [unknown, string, string, boolean]
  ): Promise<boolean> => {
    if (isKept) {
      fakes.kept.push(name);
    }

    const row = fakes.catalog.get(`${locationId}/${name}`) as StoredArchive | undefined;

    if (row === undefined) {
      return Promise.resolve(false);
    }

    fakes.catalog.set(`${locationId}/${name}`, { ...row, isKept });

    return Promise.resolve(true);
  },
}));

vi.mock('@nebulahome/db', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readSchemaVersion: async (): Promise<unknown> =>
    Promise.resolve({ ...SCHEMA, appliedAt: new Date() }),
  readQuietTime: async (): Promise<null> => Promise.resolve(null),
}));

vi.mock('./database/admin.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connectAdmin: (): unknown => ({ end: async (): Promise<void> => Promise.resolve() }),
  canInstallTimescale: async (): Promise<boolean> => Promise.resolve(true),
}));

vi.mock('./services/restore-job.js', () => ({
  restoreArchive: async (...[, request]: [unknown, Record<string, unknown>]): Promise<unknown> => {
    fakes.restored.push(request);

    return Promise.resolve(fakes.restoreOutcome);
  },
  recordRestore: async (): Promise<void> => Promise.resolve(),
}));

vi.mock('./transports/reach.js', () => ({
  reachHost: async (): Promise<number> =>
    fakes.reachError === null ? Promise.resolve(4) : Promise.reject(fakes.reachError),
}));

vi.mock('./transports/open-location.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openLocation: async (target: unknown): Promise<unknown> => {
    fakes.opened.push(target);

    if (fakes.openError !== null) {
      throw fakes.openError;
    }

    const session = fakes.session as FakeSession;

    return Promise.resolve({
      probe: async (): Promise<void> =>
        session.probeError === null ? Promise.resolve() : Promise.reject(session.probeError),
      list: async (): Promise<unknown[]> => Promise.resolve(session.files),
      freeBytes: async (): Promise<number | null> => Promise.resolve(session.free),
      totalBytes: async (): Promise<number | null> => Promise.resolve(session.total),
      read: async (name: string, limit?: number): Promise<Readable> => {
        session.onRead();

        if (session.readError !== null) {
          throw session.readError;
        }

        const bytes = session.headers.get(name);

        if (bytes === undefined) {
          throw new Error('The file is not there');
        }

        return Promise.resolve(Readable.from([bytes.subarray(0, limit)]));
      },
      write: async (name: string, source: Readable): Promise<number> => {
        const content = await buffer(source);

        await session.writeGate;
        session.writes.push({ name, content });

        return session.writtenBytes ?? content.length;
      },
      remove: async (name: string): Promise<void> => {
        session.removed.push(name);

        return Promise.resolve();
      },
      close: async (): Promise<void> => {
        session.closed += 1;

        return Promise.resolve();
      },
    });
  },
}));

let root = '';
/** A run's announcement on the bus. */
type Announcement = { kind: string; phase: string | null; status: string };

let publish = vi.fn<(subject: string, event: Announcement) => void>();
let started: BackupService[] = [];

/**
 * A location that holds nothing and has room.
 *
 * @returns The session.
 */
function emptySession(): FakeSession {
  return {
    files: [],
    headers: new Map(),
    readError: null,
    onRead: (): void => undefined,
    free: 1000,
    total: 2000,
    probeError: null,
    writes: [],
    writtenBytes: null,
    writeGate: null,
    removed: [],
    closed: 0,
  };
}

/**
 * The service, every collaborator a fake, started: the key loaded, the staging folder made.
 *
 * @returns The service.
 */
async function serviceOf(): Promise<BackupService> {
  const service = new BackupService({
    config: {
      NEBULA_DATA_DIR: root,
      NEBULA_SECRETS_KEY: KEY,
      NEBULA_BACKUP_KEY: BACKUP_KEY.toString('hex'),
      NEBULA_VERSION: '2026.12.0',
      DATABASE_URL: 'postgres://nebula:secret@localhost:5432/nebula',
      BACKUP_SERVICE_DIR: path.join(root, 'service'),
      BACKUP_MOUNT_ROOT: path.join(root, 'mounts'),
      BACKUP_LOCATION_TIMEOUT_MS: 1000,
      BACKUP_CATCH_UP_DELAY_MS: 10,
    } as unknown as BackupConfig,
    db: {
      insert: () => ({
        values: async (row: Record<string, unknown>): Promise<void> => {
          fakes.audited.push(row);

          return Promise.resolve();
        },
      }),
    } as unknown as Database,
    client: { publish } as unknown as BusClient,
    logger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
    } as unknown as PlatformLogger,
    now: () => new Date('2026-12-21T10:00:00.000Z'),
  });

  await service.start(() => []);
  started.push(service);

  return service;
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
      {
        host: 'nas',
        share: 'b',
        path: '',
        username: 'robin',
        password: 's3cret',
        domain: '',
        version: 'auto',
      },
      ['password'],
      Buffer.from(key, 'hex'),
    ),
    isEnabled: true,
    retention: { mode: 'count', value: 7 },
    scannedAt: new Date('2026-12-20T10:00:00.000Z'),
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

/**
 * An archive's header and its first bytes of encrypted content.
 *
 * @param publicData - What the header says; the usual when absent.
 * @param keyId - The key it says it was made with.
 * @returns The archive.
 */
async function archiveSaying(
  publicData: Record<string, unknown> = {},
  keyId: string = BACKUP_KEY_ID,
): Promise<Buffer> {
  const encryptor = createEncryptStream(BACKUP_KEY, keyId, {
    createdAt: MADE.toISOString(),
    sections: ['configuration', 'history'],
    platformVersion: '2026.12.0',
    schema: SCHEMA,
    timescaledbVersion: null,
    ...publicData,
  });
  const [out] = await Promise.all([
    buffer(encryptor),
    pipeline(Readable.from([Buffer.from('the archive')]), encryptor),
  ]);

  return out;
}

/**
 * Puts a file where `api` leaves what it received.
 *
 * @param content - What it holds.
 * @returns Its name there.
 */
function received(content: Buffer): string {
  const tempName = '5b8f2d6e-7c1a-4e3b-9f0d-2a4c6e8b1d3f.nhbk';

  mkdirSync(path.join(root, 'cache/transfers/in'), { recursive: true });
  writeFileSync(path.join(root, 'cache/transfers/in', tempName), content);

  return tempName;
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'nebula-service-'));
  publish = vi.fn<(subject: string, event: Announcement) => void>();
  started = [];
  fakes.opened = [];
  fakes.openError = null;
  fakes.reachError = null;
  fakes.stored = storedWith(KEY);
  fakes.catalog = new Map();
  fakes.origins = new Map();
  fakes.copies = new Map();
  fakes.runs = [];
  fakes.finished = [];
  fakes.spaces = [];
  fakes.cleared = [];
  fakes.scanned = [];
  fakes.deleted = [];
  fakes.missed = [];
  fakes.forgotten = [];
  fakes.kept = [];
  fakes.audited = [];
  fakes.session = emptySession();
  fakes.restored = [];
  fakes.leftover = [];
  fakes.restoreOutcome = { outcome: 'restored', message: null, switchedAt: MADE };
  fakes.isScheduled = false;
  fakes.lastStartedAt = null;
});

afterEach(() => {
  for (const service of started) {
    service.stop();
  }

  rmSync(root, { recursive: true, force: true });
});

describe('testLocation', () => {
  it('uses the saved password when the field is left empty', async () => {
    const result = await (await serviceOf()).testLocation(testOf());

    expect(result.isReachable).toBe(true);
    expect((fakes.opened[0] as LocationTarget & { password?: string }).password).toBe('s3cret');
  });

  it('never sends the saved password to another server', async () => {
    await (await serviceOf()).testLocation(testOf({ host: 'elsewhere' }));

    expect((fakes.opened[0] as { password?: string }).password).toBeUndefined();
  });

  it('never sends it for another user', async () => {
    await (await serviceOf()).testLocation(testOf({ username: 'mallory' }));

    expect((fakes.opened[0] as { password?: string }).password).toBeUndefined();
  });

  it('says so when the saved password can no longer be read', async () => {
    fakes.stored = storedWith(OTHER_KEY);

    const result = await (await serviceOf()).testLocation(testOf());

    expect(result).toMatchObject({
      isReachable: false,
      message: expect.stringContaining('type it again') as string,
      totalBytes: null,
    });
    // Nothing was tried, and the sign-in is what failed.
    expect(result.steps).toEqual([
      { id: 'reach', status: 'skipped', detail: null, message: null },
      {
        id: 'authenticate',
        status: 'failed',
        detail: null,
        message: expect.stringContaining('type it again') as string,
      },
      { id: 'write', status: 'skipped', detail: null, message: null },
    ]);
    expect(fakes.opened).toEqual([]);
  });

  it('shows each step of a try that worked, and what the location says of itself', async () => {
    (fakes.session as FakeSession).files = [{ name: NAME, bytes: 10 }];

    const result = await (await serviceOf()).testLocation(testOf());

    expect(result).toEqual({
      isReachable: true,
      message: null,
      freeBytes: 1000,
      totalBytes: 2000,
      archiveCount: 1,
      steps: [
        { id: 'reach', status: 'ok', detail: '4 ms', message: null },
        { id: 'authenticate', status: 'ok', detail: null, message: null },
        { id: 'write', status: 'ok', detail: '/', message: null },
      ],
    });
    expect((fakes.session as FakeSession).closed).toBe(1);
  });

  it('stops at a server that cannot be reached, and tries nothing after', async () => {
    fakes.reachError = new Error('The server cannot be reached.');

    const result = await (await serviceOf()).testLocation(testOf());

    expect(result).toMatchObject({
      isReachable: false,
      message: 'The server cannot be reached.',
      freeBytes: null,
      totalBytes: null,
      archiveCount: null,
    });
    expect(result.steps).toEqual([
      { id: 'reach', status: 'failed', detail: null, message: 'The server cannot be reached.' },
      { id: 'authenticate', status: 'skipped', detail: null, message: null },
      { id: 'write', status: 'skipped', detail: null, message: null },
    ]);
    expect(fakes.opened).toEqual([]);
  });

  it('says the sign-in failed when the share could not be mounted', async () => {
    fakes.openError = new Error('The server turned down the user, password or domain.');

    const result = await (await serviceOf()).testLocation(testOf());

    expect(result.steps.map((step) => [step.id, step.status])).toEqual([
      ['reach', 'ok'],
      ['authenticate', 'failed'],
      ['write', 'skipped'],
    ]);
    expect(result.steps[1]?.message).toBe('The server turned down the user, password or domain.');
  });

  it('says the write failed when the location will not take a small file', async () => {
    (fakes.session as FakeSession).probeError = new Error('EACCES: permission denied');

    const result = await (await serviceOf()).testLocation(testOf());

    expect(result.steps.map((step) => [step.id, step.status])).toEqual([
      ['reach', 'ok'],
      ['authenticate', 'ok'],
      ['write', 'failed'],
    ]);
    expect(result.message).toBe('EACCES: permission denied');
    expect((fakes.session as FakeSession).closed).toBe(1);
  });

  it('says a folder that is nowhere is missing, with no sign-in to try', async () => {
    const result = await (
      await serviceOf()
    ).testLocation({
      target: backupTargetInputSchema.parse({ kind: 'local', path: '/nebula-test-nowhere/a/b' }),
    });

    expect(result.steps.map((step) => [step.id, step.status])).toEqual([
      ['reach', 'failed'],
      ['authenticate', 'skipped'],
      ['write', 'skipped'],
    ]);
    expect(fakes.opened).toEqual([]);
  });

  it('refuses a system folder before trying it', async () => {
    const result = await (
      await serviceOf()
    ).testLocation({
      target: backupTargetInputSchema.parse({ kind: 'local', path: '/etc/backups' }),
    });

    expect(result.steps[0]).toMatchObject({
      id: 'reach',
      status: 'failed',
      message: expect.stringContaining('system folder') as string,
    });
    expect(fakes.opened).toEqual([]);
  });

  describe('of a saved location that works', () => {
    it('clears its failure and notes its room', async () => {
      const result = await (await serviceOf()).testLocation(testOf());

      expect(result.isReachable).toBe(true);
      expect(fakes.cleared).toEqual([LOCATION_ID]);
      expect(fakes.spaces).toEqual([
        { id: LOCATION_ID, space: { freeBytes: 1000, totalBytes: 2000 } },
      ]);
    });

    it('leaves it as it was when the try failed', async () => {
      fakes.reachError = new Error('The server cannot be reached.');

      await (await serviceOf()).testLocation(testOf());

      expect(fakes.cleared).toEqual([]);
      expect(fakes.spaces).toEqual([]);
    });

    it('does not call an unplugged disk working: its folder is empty, and held backups', async () => {
      cataloged();

      const result = await (await serviceOf()).testLocation(testOf());

      expect(result.isReachable).toBe(false);
      expect(result.steps.at(-1)).toMatchObject({
        id: 'write',
        status: 'failed',
        message: expect.stringContaining('is the disk connected?') as string,
      });
      expect(fakes.cleared).toEqual([]);
    });

    it('leaves it as it was when what worked was another server', async () => {
      await (await serviceOf()).testLocation(testOf({ host: 'elsewhere', password: 'typed' }));

      expect(fakes.cleared).toEqual([]);
      expect(fakes.spaces).toEqual([]);
    });

    it('is not a saved location at all without its id', async () => {
      const { locationId: unused, ...unsaved } = testOf();

      expect(unused).toBe(LOCATION_ID);
      await (await serviceOf()).testLocation(unsaved);

      expect(fakes.cleared).toEqual([]);
    });
  });
});

/**
 * A catalog row of the location.
 *
 * @param change - What differs from a readable archive that is not kept.
 * @returns The row, noted in the catalog.
 */
function cataloged(change: Partial<StoredArchive> = {}): StoredArchive {
  const row: StoredArchive = {
    locationId: LOCATION_ID,
    name: NAME,
    bytes: 11,
    madeAt: MADE,
    sections: ['configuration'],
    keyId: BACKUP_KEY_ID,
    platformVersion: '2026.12.0',
    schemaVersion: 28,
    schemaHash: 'abc',
    timescaledbVersion: null,
    isReadable: true,
    isKept: false,
    ...change,
  };

  fakes.catalog.set(`${row.locationId}/${row.name}`, row);

  return row;
}

describe('locationArchives', () => {
  /**
   * Makes the location hold archives, with headers.
   *
   * @param archives - The archives.
   * @returns Once they are there.
   */
  async function holding(archives: readonly [string, Buffer][]): Promise<void> {
    const session = fakes.session as FakeSession;

    for (const [name, bytes] of archives) {
      session.files.push({ name, bytes: bytes.length });
      session.headers.set(name, bytes);
    }

    return Promise.resolve();
  }

  it('reads a location that was never read, once, and lists what the headers say', async () => {
    fakes.stored = { ...(storedWith(KEY) as object), scannedAt: null };

    const other = 'nebulahome-20261202T030000Z-bbbbbbbb.nhbk';
    const broken = 'nebulahome-20261203T030000Z-cccccccc.nhbk';

    await holding([
      [NAME, await archiveSaying()],
      [other, await archiveSaying({ createdAt: '2026-12-02T03:00:00.000Z' }, 'ee'.repeat(16))],
      [broken, Buffer.from('not an archive at all')],
    ]);

    const service = await serviceOf();
    const list = await service.locationArchives(LOCATION_ID);

    expect(list.problem).toBeNull();
    expect(list.scannedAt).toEqual(new Date('2026-12-21T10:00:00.000Z'));
    expect(fakes.scanned).toEqual([LOCATION_ID]);
    expect(fakes.spaces).toEqual([
      { id: LOCATION_ID, space: { freeBytes: 1000, totalBytes: 2000 } },
    ]);
    // Newest first; the key and the version tell whether each can be restored.
    expect(list.items.map((item) => [item.name, item.restorable])).toEqual([
      [broken, 'unreadable'],
      [other, 'needs-key'],
      [NAME, 'ok'],
    ]);
    expect(list.items[2]).toMatchObject({
      locationId: LOCATION_ID,
      madeAt: MADE,
      sections: ['configuration', 'history'],
      platformVersion: '2026.12.0',
      keyId: BACKUP_KEY_ID,
      isKept: false,
      origin: { kind: 'elsewhere' },
      copies: [],
    });
    // An archive whose header could not be read is dated by its name.
    expect(list.items[0]?.madeAt).toEqual(new Date('2026-12-03T03:00:00.000Z'));
  });

  it('lists from the catalog without opening the location once it was read', async () => {
    fakes.catalog.set(`${LOCATION_ID}/${NAME}`, {
      locationId: LOCATION_ID,
      name: NAME,
      bytes: 11,
      madeAt: MADE,
      sections: ['configuration'],
      keyId: BACKUP_KEY_ID,
      platformVersion: '2026.12.0',
      schemaVersion: 28,
      schemaHash: 'abc',
      timescaledbVersion: null,
      isReadable: true,
      isKept: true,
    } satisfies StoredArchive);
    fakes.copies.set(NAME, [{ locationId: OTHER_LOCATION_ID, locationName: 'USB' }]);
    fakes.origins.set(NAME, {
      kind: 'upload',
      requestedBy: { id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', username: 'robin' },
    });

    const list = await (await serviceOf()).locationArchives(LOCATION_ID);

    expect(fakes.opened).toEqual([]);
    expect(list.items).toEqual([
      expect.objectContaining({
        name: NAME,
        isKept: true,
        restorable: 'ok',
        copies: [{ locationId: OTHER_LOCATION_ID, locationName: 'USB' }],
        origin: {
          kind: 'upload',
          requestedBy: { id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', username: 'robin' },
        },
      }),
    ]);
  });

  it('says an archive of another schema cannot be restored here', async () => {
    fakes.catalog.set(`${LOCATION_ID}/${NAME}`, {
      locationId: LOCATION_ID,
      name: NAME,
      bytes: 11,
      madeAt: MADE,
      sections: ['configuration'],
      keyId: BACKUP_KEY_ID,
      platformVersion: '2027.1.0',
      schemaVersion: 29,
      schemaHash: 'def',
      timescaledbVersion: null,
      isReadable: true,
      isKept: false,
    } satisfies StoredArchive);

    const list = await (await serviceOf()).locationArchives(LOCATION_ID);

    expect(list.items[0]?.restorable).toBe('schema-mismatch');
  });

  it("looks again at the owner's word: new archives come in, gone ones go, met ones are not read", async () => {
    const gone = 'nebulahome-20261130T030000Z-dddddddd.nhbk';

    for (const name of [NAME, gone]) {
      fakes.catalog.set(`${LOCATION_ID}/${name}`, {
        locationId: LOCATION_ID,
        name,
        bytes: 1,
        madeAt: MADE,
        sections: [],
        keyId: BACKUP_KEY_ID,
        platformVersion: null,
        schemaVersion: 28,
        schemaHash: 'abc',
        timescaledbVersion: null,
        isReadable: true,
        isKept: name === gone,
      } satisfies StoredArchive);
    }

    const fresh = 'nebulahome-20261205T030000Z-eeeeeeee.nhbk';
    const bytes = await archiveSaying({ createdAt: '2026-12-05T03:00:00.000Z' });

    await holding([[fresh, bytes]]);
    (fakes.session as FakeSession).files.push({ name: NAME, bytes: 1 });

    const list = await (await serviceOf()).scanLocation(LOCATION_ID);

    expect(list.items.map((item) => [item.name, item.bytes])).toEqual([
      [fresh, bytes.length],
      [NAME, 1],
    ]);
    // Missing, not deleted: the store keeps the kept ones for when they are found again.
    expect(fakes.missed).toEqual([gone]);
    // Only the one it had not met was read: the other has no header to give.
    expect(list.problem).toBeNull();
  });

  it('returns the catalog as it is, and says why, when the location cannot be read', async () => {
    fakes.stored = { ...(storedWith(KEY) as object), scannedAt: null };
    fakes.openError = new Error('The server cannot be reached.');

    const list = await (await serviceOf()).locationArchives(LOCATION_ID);

    expect(list).toEqual({
      items: [],
      scannedAt: null,
      problem: 'The server cannot be reached.',
      isDisconnected: false,
    });
    expect(fakes.scanned).toEqual([]);
  });

  it('reads again an archive it met half copied, and one whose size changed', async () => {
    const other = 'nebulahome-20261202T030000Z-bbbbbbbb.nhbk';
    const whole = await archiveSaying();

    cataloged({ bytes: 40, isReadable: false, sections: [], keyId: null, isKept: true });
    cataloged({ name: other, bytes: 40, platformVersion: '2025.1.0' });
    await holding([
      [NAME, whole],
      [other, whole],
    ]);

    const list = await (await serviceOf()).scanLocation(LOCATION_ID);

    expect(list.items.find((item) => item.name === NAME)).toMatchObject({
      restorable: 'ok',
      bytes: whole.length,
      sections: ['configuration', 'history'],
    });
    expect(list.items.find((item) => item.name === other)?.platformVersion).toBe('2026.12.0');
  });

  it('never calls an archive unreadable because the share went away while reading it', async () => {
    fakes.stored = { ...(storedWith(KEY) as object), scannedAt: null };
    await holding([[NAME, await archiveSaying()]]);
    (fakes.session as FakeSession).readError = new Error('EIO: i/o error, read');

    const service = await serviceOf();
    const list = await service.locationArchives(LOCATION_ID);

    expect(list.items).toEqual([]);
    expect(list.problem).toBe('1 of the backups could not be read: EIO: i/o error, read');
    expect(fakes.catalog.size).toBe(0);

    // The next look has it.
    (fakes.session as FakeSession).readError = null;

    const again = await service.scanLocation(LOCATION_ID);

    expect(again.items.map((item) => item.restorable)).toEqual(['ok']);
    expect(again.problem).toBeNull();
  });

  it('believes no empty folder that held backups: the disk may be unplugged', async () => {
    cataloged({ isKept: true });

    const service = await serviceOf();
    const list = await service.scanLocation(LOCATION_ID);

    expect(list).toMatchObject({
      isDisconnected: true,
      problem: expect.stringContaining('is the disk connected?') as string,
      scannedAt: new Date('2026-12-20T10:00:00.000Z'),
    });
    expect(list.items.map((item) => [item.name, item.isKept])).toEqual([[NAME, true]]);
    expect(fakes.missed).toEqual([]);
    // Said again from the catalog, until a look finds the disk there.
    expect(await service.locationArchives(LOCATION_ID)).toMatchObject({ isDisconnected: true });
  });

  it("forgets them at the owner's word that the folder is empty", async () => {
    cataloged({ isKept: true });

    const list = await (await serviceOf()).scanLocation(LOCATION_ID, { isEmptied: true });

    expect(list).toMatchObject({ items: [], problem: null, isDisconnected: false });
    expect(fakes.forgotten).toEqual([LOCATION_ID]);
    expect(fakes.cleared).toEqual([LOCATION_ID]);
  });

  it('lists nothing of a location that moved until it is read where it is now', async () => {
    fakes.stored = { ...(storedWith(KEY) as object), scannedAt: null };
    cataloged();
    fakes.openError = new Error('The server cannot be reached.');

    const list = await (await serviceOf()).locationArchives(LOCATION_ID);

    expect(list.items).toEqual([]);
  });

  it('notes nothing of a location that moved while it was being read', async () => {
    fakes.stored = { ...(storedWith(KEY) as object), scannedAt: null };
    await holding([[NAME, await archiveSaying()]]);

    (fakes.session as FakeSession).onRead = (): void => {
      fakes.stored = { ...(storedWith(KEY) as object), config: { share: 'elsewhere' } };
    };

    const list = await (await serviceOf()).locationArchives(LOCATION_ID);

    expect(list.problem).toBe('The location was changed while it was being read');
    expect(fakes.catalog.size).toBe(0);
    expect(fakes.scanned).toEqual([]);
  });

  it('opens an archive made with a key this installation had before', async () => {
    const former = randomBytes(32);
    const file = keyFileOf(former, MADE);

    mkdirSync(path.join(root, 'secrets'), { recursive: true });
    writeFileSync(path.join(root, `secrets/backup-key-${file.keyId}.json`), JSON.stringify(file));
    cataloged({ keyId: file.keyId });

    const list = await (await serviceOf()).locationArchives(LOCATION_ID);

    expect(list.items[0]?.restorable).toBe('ok');
  });

  it('reads a location once for everybody who asks at the same time', async () => {
    fakes.stored = { ...(storedWith(KEY) as object), scannedAt: null };
    await holding([[NAME, await archiveSaying()]]);

    const service = await serviceOf();

    await Promise.all([
      service.locationArchives(LOCATION_ID),
      service.locationArchives(LOCATION_ID),
      service.scanLocation(LOCATION_ID),
    ]);

    expect(fakes.opened).toHaveLength(1);
  });

  it('knows no such location', async () => {
    fakes.stored = null;

    await expect((await serviceOf()).locationArchives(LOCATION_ID)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('keepArchive', () => {
  it('keeps an archive, and lets it go again', async () => {
    fakes.catalog.set(`${LOCATION_ID}/${NAME}`, {
      locationId: LOCATION_ID,
      name: NAME,
      bytes: 11,
      madeAt: MADE,
      sections: ['configuration'],
      keyId: BACKUP_KEY_ID,
      platformVersion: null,
      schemaVersion: 28,
      schemaHash: 'abc',
      timescaledbVersion: null,
      isReadable: true,
      isKept: false,
    } satisfies StoredArchive);

    const service = await serviceOf();

    expect(
      await service.keepArchive({ locationId: LOCATION_ID, archiveName: NAME, isKept: true }),
    ).toMatchObject({ name: NAME, isKept: true });
    expect(
      await service.keepArchive({ locationId: LOCATION_ID, archiveName: NAME, isKept: false }),
    ).toMatchObject({ name: NAME, isKept: false });
  });

  it('is not held up by a run: it asks the location for nothing', async () => {
    const service = await serviceOf();

    await expect(
      service.keepArchive({ locationId: LOCATION_ID, archiveName: NAME, isKept: true }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(fakes.opened).toEqual([]);
  });

  it('knows no such location', async () => {
    fakes.stored = null;

    await expect(
      (await serviceOf()).keepArchive({ locationId: LOCATION_ID, archiveName: NAME, isKept: true }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('deleteArchive', () => {
  const request = { locationId: LOCATION_ID, archiveName: NAME, requestedBy: null };

  it('removes the archive from the location and the catalog, and says what it freed', async () => {
    const session = fakes.session as FakeSession;

    session.files = [{ name: NAME, bytes: 4096 }];

    const service = await serviceOf();

    expect(await service.deleteArchive(request)).toEqual({ freedBytes: 4096 });
    expect(session.removed).toEqual([NAME]);
    expect(fakes.deleted).toEqual([{ locationId: LOCATION_ID, names: [NAME] }]);
    expect(fakes.spaces).toEqual([
      { id: LOCATION_ID, space: { freeBytes: 1000, totalBytes: 2000 } },
    ]);
    expect(session.closed).toBe(1);
  });

  it('forgets an archive the location no longer has, and says there is none', async () => {
    const service = await serviceOf();

    await expect(service.deleteArchive(request)).rejects.toBeInstanceOf(NotFoundError);
    expect(fakes.deleted).toEqual([{ locationId: LOCATION_ID, names: [NAME] }]);
  });

  it('knows nothing that is not named like an archive', async () => {
    const service = await serviceOf();

    await expect(
      service.deleteArchive({ ...request, archiveName: '../../etc/passwd' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(fakes.opened).toEqual([]);
  });

  it('waits for a run to end: an upload may be writing to the same location', async () => {
    const session = fakes.session as FakeSession;
    let release = (): void => undefined;

    session.writeGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    session.files = [{ name: 'nebulahome-20261130T030000Z-dddddddd.nhbk', bytes: 1 }];

    const service = await serviceOf();
    const upload = service.ingestUpload({
      locationId: LOCATION_ID,
      fileName: 'mine.nhbk',
      tempName: received(await archiveSaying()),
      isReplacing: false,
      requestedBy: null,
    });

    // Until the upload is in the middle of its write, which is when the lock is certainly taken.
    await vi.waitFor(() => {
      expect(fakes.runs).toHaveLength(1);
      expect(fakes.opened).toHaveLength(1);
    });

    await expect(service.deleteArchive(request)).rejects.toMatchObject({
      constructor: ConflictError,
      details: { reason: 'busy' },
    });

    release();
    await upload;
  });
});

describe('ingestUpload', () => {
  /**
   * An upload of an archive that says what is given.
   *
   * @param content - The file's bytes.
   * @param fileName - Its name on the owner's computer.
   * @returns What to ask the service.
   */
  function uploadOf(
    content: Buffer,
    fileName = NAME,
  ): Parameters<BackupService['ingestUpload']>[0] {
    return {
      locationId: LOCATION_ID,
      fileName,
      tempName: received(content),
      isReplacing: false,
      requestedBy: { id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', username: 'robin' },
    };
  }

  it('writes the archive to the location under its own name, kept, and records the run', async () => {
    const content = await archiveSaying();
    const request = uploadOf(content);
    const service = await serviceOf();
    const archive = await service.ingestUpload(request);
    const session = fakes.session as FakeSession;

    expect(session.writes).toEqual([{ name: NAME, content }]);
    expect(archive).toMatchObject({
      locationId: LOCATION_ID,
      name: NAME,
      bytes: content.length,
      madeAt: MADE,
      isKept: true,
      restorable: 'ok',
      sections: ['configuration', 'history'],
    });
    expect(fakes.catalog.get(`${LOCATION_ID}/${NAME}`)).toMatchObject({ isKept: true });
    // Said on its own too: a scan that met the file first noted it as any other.
    expect(fakes.kept).toEqual([NAME]);
    expect(fakes.spaces).toHaveLength(1);

    // The run is the owner's, an upload, and ends with the archive and its one destination.
    expect(fakes.runs[0]?.run).toMatchObject({
      kind: 'upload',
      trigger: 'manual',
      requestedBy: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
      source: { requestedByName: 'robin' },
    });
    expect(fakes.finished[0]?.outcome).toMatchObject({
      status: 'success',
      archiveName: NAME,
      archiveBytes: content.length,
      sections: ['configuration', 'history'],
      destinations: [expect.objectContaining({ locationId: LOCATION_ID, status: 'success' })],
    });
    expect(publish.mock.calls.map(([, event]) => [event.kind, event.phase, event.status])).toEqual([
      ['upload', 'verifying', 'running'],
      ['upload', 'uploading', 'running'],
      ['upload', null, 'success'],
    ]);
    // The file is `api`'s to remove.
    expect(existsSync(path.join(root, 'cache/transfers/in', request.tempName))).toBe(true);
  });

  it("moves it into this machine's own folder, which has no room for a second copy", async () => {
    const content = await archiveSaying();
    const request = uploadOf(content);

    fakes.stored = { ...(storedWith(KEY) as object), kind: 'system', config: {} };
    (fakes.session as FakeSession).free = 5;
    mkdirSync(path.join(root, 'backups'), { recursive: true });

    await expect((await serviceOf()).ingestUpload(request)).resolves.toMatchObject({
      isKept: true,
      bytes: content.length,
    });
    expect(readFileSync(path.join(root, 'backups', NAME)).equals(content)).toBe(true);
    expect(existsSync(path.join(root, 'cache/transfers/in', request.tempName))).toBe(false);
    expect((fakes.session as FakeSession).writes).toEqual([]);
  });

  it('names an archive whose file name is not one of ours from when it was made', async () => {
    await (await serviceOf()).ingestUpload(uploadOf(await archiveSaying(), 'my backup (1).nhbk'));

    const name = (fakes.session as FakeSession).writes[0]?.name;

    expect(name).toMatch(/^nebulahome-20261201T030000Z-[0-9a-f]{8}\.nhbk$/u);
  });

  it('refuses a file that is not a backup, and says the run failed', async () => {
    const request = uploadOf(Buffer.from('just some text, not a backup at all'));

    await expect((await serviceOf()).ingestUpload(request)).rejects.toMatchObject({
      constructor: ValidationError,
      details: { reason: 'not-a-backup' },
    });
    expect(fakes.finished[0]?.outcome).toMatchObject({ status: 'failure' });
    expect(fakes.opened).toEqual([]);
    expect(publish.mock.calls.at(-1)?.[1]).toMatchObject({ phase: null, status: 'failure' });
  });

  it('refuses a backup cut short before its header ends', async () => {
    const whole = await archiveSaying();

    await expect(
      (await serviceOf()).ingestUpload(uploadOf(whole.subarray(0, 30))),
    ).rejects.toMatchObject({ constructor: ValidationError, details: { reason: 'unreadable' } });
    expect((fakes.session as FakeSession).writes).toEqual([]);
  });

  it('refuses a backup cut short after its header, before writing any of it', async () => {
    const whole = await archiveSaying();

    await expect(
      (await serviceOf()).ingestUpload(uploadOf(whole.subarray(0, whole.length - 5))),
    ).rejects.toMatchObject({ constructor: ValidationError, details: { reason: 'unreadable' } });
    expect((fakes.session as FakeSession).writes).toEqual([]);
  });

  it("takes in another installation's backup, which only its key could check", async () => {
    const theirs = await archiveSaying({}, 'ee'.repeat(16));

    await expect((await serviceOf()).ingestUpload(uploadOf(theirs))).resolves.toMatchObject({
      restorable: 'needs-key',
      isKept: true,
    });
  });

  it('writes nothing to a disk that looks unplugged', async () => {
    cataloged({ name: 'nebulahome-20261130T030000Z-dddddddd.nhbk' });

    await expect(
      (await serviceOf()).ingestUpload(uploadOf(await archiveSaying())),
    ).rejects.toMatchObject({ constructor: ConflictError, details: { reason: 'disconnected' } });
    expect((fakes.session as FakeSession).writes).toEqual([]);
  });

  it('refuses a name that is not a file in the transfers folder', async () => {
    const request = { ...uploadOf(await archiveSaying()), tempName: '../../secrets/key.nhbk' };

    await expect((await serviceOf()).ingestUpload(request)).rejects.toMatchObject({
      constructor: ValidationError,
      details: { reason: 'unreadable' },
    });
  });

  it('will not write what the location has already', async () => {
    (fakes.session as FakeSession).files = [{ name: NAME, bytes: 10 }];

    await expect(
      (await serviceOf()).ingestUpload(uploadOf(await archiveSaying())),
    ).rejects.toMatchObject({ constructor: ConflictError, details: { reason: 'exists' } });
    expect((fakes.session as FakeSession).writes).toEqual([]);
  });

  it('takes the place of one of its name when told to: that one may have come cut short', async () => {
    (fakes.session as FakeSession).files = [{ name: NAME, bytes: 10 }];

    const archive = await (
      await serviceOf()
    ).ingestUpload({
      ...uploadOf(await archiveSaying()),
      isReplacing: true,
    });

    expect(archive.name).toBe(NAME);
    expect((fakes.session as FakeSession).writes).toHaveLength(1);
  });

  it('will not write what the catalog has already', async () => {
    fakes.catalog.set(`${LOCATION_ID}/${NAME}`, {
      locationId: LOCATION_ID,
      name: NAME,
      bytes: 10,
      madeAt: MADE,
      sections: [],
      keyId: null,
      platformVersion: null,
      schemaVersion: null,
      schemaHash: null,
      timescaledbVersion: null,
      isReadable: false,
      isKept: false,
    } satisfies StoredArchive);

    await expect(
      (await serviceOf()).ingestUpload(uploadOf(await archiveSaying())),
    ).rejects.toMatchObject({ constructor: ConflictError, details: { reason: 'exists' } });
  });

  it('will not write what does not fit', async () => {
    (fakes.session as FakeSession).free = 5;

    await expect(
      (await serviceOf()).ingestUpload(uploadOf(await archiveSaying())),
    ).rejects.toMatchObject({ constructor: ConflictError, details: { reason: 'no-room' } });
    expect((fakes.session as FakeSession).writes).toEqual([]);
    expect(fakes.finished[0]?.outcome).toMatchObject({ status: 'failure' });
  });

  it('writes to a location that cannot say how much room it has', async () => {
    (fakes.session as FakeSession).free = null;

    await expect(
      (await serviceOf()).ingestUpload(uploadOf(await archiveSaying())),
    ).resolves.toMatchObject({ isKept: true });
  });

  it('removes what it wrote when the location holds less than it was given', async () => {
    const session = fakes.session as FakeSession;

    session.writtenBytes = 3;

    await expect((await serviceOf()).ingestUpload(uploadOf(await archiveSaying()))).rejects.toThrow(
      /not written whole/u,
    );
    expect(session.removed).toEqual([NAME]);
    expect(fakes.catalog.size).toBe(0);
    expect(fakes.finished[0]?.outcome).toMatchObject({ status: 'failure' });
  });

  it('is refused while another run is going, and takes nothing from it', async () => {
    const session = fakes.session as FakeSession;
    let release = (): void => undefined;

    session.writeGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const service = await serviceOf();
    const first = service.ingestUpload(uploadOf(await archiveSaying()));

    await vi.waitFor(() => {
      expect(fakes.opened).toHaveLength(1);
    });

    await expect(
      service.ingestUpload(uploadOf(await archiveSaying({}, BACKUP_KEY_ID))),
    ).rejects.toMatchObject({ constructor: ConflictError, details: { reason: 'busy' } });

    release();
    await first;

    // The lock is let go once it ends.
    await expect(service.ingestUpload(uploadOf(await archiveSaying()))).rejects.toMatchObject({
      details: { reason: 'exists' },
    });
    expect(fakes.runs).toHaveLength(2);
  });
});

describe('one run at a time', () => {
  it('lets one of two backups asked for in the same moment start', async () => {
    const service = await serviceOf();
    const both = await Promise.allSettled([service.run(null), service.run(null)]);

    expect(both.map((each) => each.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(both.find((each) => each.status === 'rejected')?.reason).toMatchObject({
      constructor: ConflictError,
      details: { reason: 'busy' },
    });
    expect(fakes.runs).toHaveLength(1);
  });

  it('starts no backup while an archive is being deleted', async () => {
    (fakes.session as FakeSession).files = [{ name: NAME, bytes: 1 }];

    const service = await serviceOf();
    const deleted = service.deleteArchive({
      locationId: LOCATION_ID,
      archiveName: NAME,
      requestedBy: null,
    });

    await expect(service.run(null)).rejects.toMatchObject({ details: { reason: 'busy' } });
    await expect(deleted).resolves.toEqual({ freedBytes: 1 });
  });

  it('leaves no missed backup due when backups are turned off while the schedule is read', async () => {
    fakes.lastStartedAt = new Date('2026-01-01T00:00:00.000Z');

    const service = await serviceOf();

    fakes.isScheduled = true;

    const first = service.reload();

    fakes.isScheduled = false;
    await Promise.all([first, service.reload()]);
    await new Promise((resolve) => {
      setTimeout(resolve, 60);
    });

    expect(fakes.runs).toEqual([]);
  });

  it('takes the scheduled backup an upload kept from starting, soon after it', async () => {
    fakes.isScheduled = true;
    fakes.lastStartedAt = new Date();

    const service = await serviceOf();

    // Its time comes while the upload has the lock.
    fakes.lastStartedAt = new Date('2026-01-01T00:00:00.000Z');
    await service.ingestUpload({
      locationId: LOCATION_ID,
      fileName: NAME,
      tempName: received(await archiveSaying()),
      isReplacing: false,
      requestedBy: null,
    });

    await vi.waitFor(() => {
      expect(fakes.runs.map(({ run }) => run['trigger'])).toContain('catch_up');
    });

    // Nobody asked for it: Nebula writes it down itself.
    await vi.waitFor(() => {
      expect(fakes.audited).toContainEqual(
        expect.objectContaining({ actorType: 'system', action: 'backup.run' }),
      );
    });
  });
});

describe('downloads', () => {
  /**
   * An archive of the system location, as a file of this machine.
   *
   * @returns Its path.
   */
  function systemArchive(): string {
    const file = path.join(root, 'backups', NAME);

    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'sealed');

    return file;
  }

  it('stages an archive of the system location for api, and takes it away when released', async () => {
    systemArchive();
    (fakes.session as FakeSession).headers.set(NAME, Buffer.from('sealed'));
    fakes.stored = {
      id: LOCATION_ID,
      name: 'This machine',
      kind: 'system',
      config: {},
      isEnabled: true,
      retention: { mode: 'count', value: 7 },
      scannedAt: null,
    };
    (fakes.session as FakeSession).files = [{ name: NAME, bytes: 6 }];

    const service = await serviceOf();
    const staged = await service.prepareDownload({ locationId: LOCATION_ID, archiveName: NAME });

    expect(staged).toMatchObject({ fileName: NAME, bytes: 6 });
    expect(readdirSync(path.join(root, 'cache/transfers/out', staged.token))).toEqual([NAME]);

    await service.releaseDownload(staged.token);

    expect(readdirSync(path.join(root, 'cache/transfers/out'))).toEqual([]);
  });

  it('stages nothing this machine has no room for', async () => {
    (fakes.session as FakeSession).files = [{ name: NAME, bytes: Number.MAX_SAFE_INTEGER }];

    await expect(
      (await serviceOf()).prepareDownload({ locationId: LOCATION_ID, archiveName: NAME }),
    ).rejects.toMatchObject({ constructor: ConflictError, details: { reason: 'no-room-here' } });
    expect(readdirSync(path.join(root, 'cache/transfers/out'))).toEqual([]);
  });

  it('knows no archive the location does not list', async () => {
    await expect(
      (await serviceOf()).prepareDownload({ locationId: LOCATION_ID, archiveName: NAME }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('knows nothing that is not named like an archive', async () => {
    await expect(
      (await serviceOf()).prepareDownload({ locationId: LOCATION_ID, archiveName: '../x' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(fakes.opened).toEqual([]);
  });

  it('empties what an earlier start staged, and the sweep stops with the service', async () => {
    mkdirSync(path.join(root, 'cache/transfers/out/left-over'), { recursive: true });

    const service = await serviceOf();

    expect(readdirSync(path.join(root, 'cache/transfers/out'))).toEqual([]);
    expect(() => {
      service.stop();
    }).not.toThrow();
  });
});

/**
 * Restores an archive of a saved location, and waits for it to end.
 *
 * @param service - The service.
 * @param request - What differs from the usual request.
 */
async function restoreWith(
  service: BackupService,
  request: Partial<Parameters<BackupService['restore']>[0]> = {},
): Promise<void> {
  for (const name of RESTORED_SERVICES) {
    mkdirSync(path.join(root, 'service', name), { recursive: true });
  }

  await service.restore({
    locationId: LOCATION_ID,
    archiveName: NAME,
    takeSafetyBackup: false,
    isFirstRun: false,
    requestedBy: null,
    ...request,
  });
  await vi.waitFor(() => {
    expect(publish).toHaveBeenCalledWith(
      busSubjects.maintenanceEvent(),
      expect.objectContaining({ outcome: expect.any(String) as string }),
    );
  });
}

describe('inspecting a file', () => {
  it('says what it is from its first bytes, and that another machine made it', async () => {
    const service = await serviceOf();
    const theirs = 'cd'.repeat(16);
    const head = (await archiveSaying({ platformVersion: '2026.11.0' }, theirs)).toString('base64');

    expect(await service.inspect(head)).toEqual({
      madeAt: MADE,
      sections: ['configuration', 'history'],
      platformVersion: '2026.11.0',
      keyId: theirs,
      restorable: 'needs-key',
    });
  });

  it('says another build made it, whatever key it has', async () => {
    const service = await serviceOf();
    const head = await archiveSaying({ schema: { version: 27, latestHash: 'old' } });

    expect(await service.inspect(head.toString('base64'))).toMatchObject({
      restorable: 'schema-mismatch',
    });
  });

  it('tells a file that is no backup from one cut short', async () => {
    const service = await serviceOf();
    const whole = await archiveSaying();

    await expect(service.inspect(Buffer.from('PK a zip').toString('base64'))).rejects.toMatchObject(
      { details: { reason: 'not-a-backup' } },
    );
    await expect(service.inspect(whole.subarray(0, 40).toString('base64'))).rejects.toMatchObject({
      details: { reason: 'unreadable' },
    });
  });
});

describe('a restore cut by a restart', () => {
  const RUN = '1a2b3c4d-0000-4000-8000-000000000000';

  it('is said to have ended, and whether anything was changed', async () => {
    fakes.leftover = [{ id: RUN, kind: 'restore' }];
    await serviceOf();

    expect(publish).toHaveBeenLastCalledWith(
      busSubjects.maintenanceEvent(),
      expect.objectContaining({ state: 'normal', runId: RUN, outcome: 'failed' }),
    );

    // The folders it had begun to replace are still there: it was past the switch.
    mkdirSync(path.join(root, 'backups/.staging', `restore-${RUN}`, 'previous'), {
      recursive: true,
    });
    await serviceOf();

    expect(publish).toHaveBeenLastCalledWith(
      busSubjects.maintenanceEvent(),
      expect.objectContaining({ runId: RUN, outcome: 'manual' }),
    );
  });

  it('says nothing of a backup cut the same way', async () => {
    fakes.leftover = [{ id: RUN, kind: 'backup' }];
    await serviceOf();

    expect(publish).not.toHaveBeenCalledWith(busSubjects.maintenanceEvent(), expect.anything());
  });
});

describe('after a restore', () => {
  it('says what it is doing before the database is touched, without closing the door', async () => {
    const service = await serviceOf();

    await restoreWith(service, { isFirstRun: true });

    expect(fakes.restored).toEqual([expect.objectContaining({ isFirstRun: true })]);
    expect(publish).toHaveBeenCalledWith(
      busSubjects.maintenanceEvent(),
      expect.objectContaining({ state: 'normal', phase: 'downloading', outcome: null }),
    );
  });

  it("goes on with the archive's keys, as the services it started again", async () => {
    const service = await serviceOf();

    fakes.restoreOutcome = {
      outcome: 'restored',
      message: null,
      switchedAt: MADE,
      instanceKeys: { secretsKey: OTHER_KEY, totpKey: null },
    };
    fakes.stored = storedWith(OTHER_KEY);
    await restoreWith(service);

    expect(
      JSON.parse(openSecret({ $sealed: service.sealedKeyFile() }, Buffer.from(OTHER_KEY, 'hex'))),
    ).toMatchObject({ keyId: BACKUP_KEY_ID });
    await service.testLocation(testOf());
    expect(fakes.opened).toContainEqual(expect.objectContaining({ password: 's3cret' }));
  });

  it('keeps its own keys when everything was put back', async () => {
    const service = await serviceOf();

    fakes.restoreOutcome = { outcome: 'rolled_back', message: 'No', switchedAt: null };
    await restoreWith(service);
    await service.testLocation(testOf());

    expect(fakes.opened).toContainEqual(expect.objectContaining({ password: 's3cret' }));
  });
});
