/**
 * A restore that goes wrong at the switch, or after it: the services come back, the databases are
 * renamed back only when they were renamed, the backup key and the replaced folders are not lost.
 *
 * The database, the location, the archive and `s6` are fakes: what is checked is the order of
 * things, not PostgreSQL.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BackupKeyFile } from '@nebulahome/contracts';
import { openSecrets, sealSecrets, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { createEncryptStream } from '../archive/stream-cipher.js';
import { keyFileOf, keyIdOf, loadFormerKeys, type BackupKey } from '../key/backup-key.js';
import type { StoredLocation } from '../persistence/backup-store.js';
import type { OpenDependencies } from '../transports/open-location.js';

import { restoreArchive, type RestoreJobContext } from './restore-job.js';
import type { S6Services } from './s6-services.js';

/** What the fake database is asked, and how it answers. */
const database = vi.hoisted(() => {
  const state: {
    asked: string[];
    /** The rows handed to `sql.json`, in order: what an insert is given. */
    json: unknown[];
    answer: (query: string) => unknown[] | Error;
    isApiReady: boolean;
  } = { asked: [], json: [], answer: () => [], isApiReady: true };

  return state;
});

/** What the archive says: its key, and what it takes once opened and restored. */
const archive = vi.hoisted(() => ({
  keyId: '',
  unpackedBytes: 1,
  tableBytes: 1,
  secretsKey: 'aa',
}));

/**
 * The archive's first bytes, as its location gives them.
 *
 * @returns Its header.
 */
function archiveHead(): Buffer {
  const encryptor = createEncryptStream(Buffer.alloc(32), archive.keyId, {
    createdAt: '2026-11-01T03:00:00.000Z',
    unpackedBytes: archive.unpackedBytes,
  });

  encryptor.end();

  return encryptor.read() as Buffer;
}

/**
 * A connection that writes down every query, with identifiers and values in place.
 *
 * @returns The connection.
 */
function fakeSql(): unknown {
  const sql = Object.assign(
    (first: unknown, ...values: unknown[]): unknown => {
      if (!Array.isArray(first)) {
        return { identifier: first };
      }

      const query = (first as readonly string[])
        .map((part, index) => {
          const value = values[index - 1];
          const shown =
            typeof value === 'object' && value !== null && 'identifier' in value
              ? String(value.identifier)
              : String(value);

          return index === 0 ? part : `${shown}${part}`;
        })
        .join('')
        .replaceAll(/\s+/gu, ' ')
        .trim();
      const answer = database.answer(query);

      database.asked.push(query);

      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
    {
      unsafe: async (text: string): Promise<unknown[]> => {
        database.asked.push(text);

        return Promise.resolve([]);
      },
      json: (value: unknown): unknown => {
        database.json.push(value);

        return value;
      },
      begin: async (body: (transaction: unknown) => Promise<unknown>): Promise<unknown> =>
        body(sql),
      end: async (): Promise<void> => Promise.resolve(),
    },
  );

  return sql;
}

vi.mock('../database/admin.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connectAdmin: (): unknown => fakeSql(),
  databaseFacts: async (): Promise<unknown> =>
    Promise.resolve({
      postgresVersion: '16',
      timescaledbVersion: null,
      roles: [],
      schema: { version: 1, latestHash: 'abc' },
    }),
  canInstallTimescale: async (): Promise<boolean> => Promise.resolve(true),
}));

vi.mock('../database/pg-tools.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  restoreDatabase: async (): Promise<void> => Promise.resolve(),
}));

vi.mock('../transports/open-location.js', () => ({
  targetOf: (): unknown => ({}),
  openLocation: async (): Promise<unknown> =>
    Promise.resolve({
      read: async (): Promise<Readable> => Promise.resolve(Readable.from([archiveHead()])),
      close: async (): Promise<void> => Promise.resolve(),
    }),
}));

vi.mock('../archive/archive.js', async (importOriginal) => {
  const fs = await import('node:fs');
  const { default: paths } = await import('node:path');

  return {
    ...(await importOriginal<object>()),
    extractArchive: async ({ destination }: { destination: string }): Promise<void> => {
      fs.writeFileSync(
        paths.join(destination, 'manifest.json'),
        JSON.stringify({
          format: 'nebulahome-backup',
          formatVersion: 2,
          createdAt: '2026-11-01T03:00:00.000Z',
          schema: { version: 1, latestHash: 'abc' },
          database: { timescaledbVersion: null, roles: [], tableBytes: archive.tableBytes },
          instanceKeys: { secretsKey: archive.secretsKey, totpKey: null },
        }),
      );
      fs.mkdirSync(paths.join(destination, 'database'), { recursive: true });
      fs.writeFileSync(paths.join(destination, 'database/toc.dat'), 'PGDMP');
      fs.mkdirSync(paths.join(destination, 'files/hub/integrations'), { recursive: true });
      fs.writeFileSync(paths.join(destination, 'files/hub/integrations/restored.json'), '{}');

      return Promise.resolve();
    },
  };
});

vi.mock('./s6-services.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  waitForApi: async (): Promise<boolean> => Promise.resolve(database.isApiReady),
}));

const RUN_ID = '1a2b3c4d-0000-4000-8000-000000000000';
const PREVIOUS = 'nebula_pre_restore_1a2b3c4d';
const OWN_KEY = randomBytes(32);
const OWN_FILE = keyFileOf(OWN_KEY, new Date('2026-01-01T00:00:00.000Z'));
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'nebula-restore-'));
  mkdirSync(path.join(root, 'secrets'), { recursive: true });
  writeFileSync(path.join(root, 'secrets/secrets-key'), 'aa\n');
  writeFileSync(path.join(root, 'secrets/backup-key.json'), 'the own key file');
  mkdirSync(path.join(root, 'hub/integrations'), { recursive: true });
  writeFileSync(path.join(root, 'hub/integrations/before.json'), '{}');
  database.asked = [];
  database.json = [];
  database.answer = (query): unknown[] =>
    query.includes('FROM pg_database WHERE datname IN')
      ? [{ datname: 'nebula' }, { datname: PREVIOUS }]
      : [];
  database.isApiReady = true;
  archive.keyId = keyIdOf(OWN_KEY);
  archive.unpackedBytes = 1;
  archive.tableBytes = 1;
  archive.secretsKey = 'aa';
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A fake that answers at once. */
type Fake = ReturnType<typeof vi.fn<() => Promise<void>>>;

/**
 * A restore's context, every collaborator a fake.
 *
 * @returns The context, and the fakes to look at.
 */
function fakes(): {
  readonly context: RestoreJobContext;
  readonly stop: Fake;
  readonly start: Fake;
  readonly resume: Fake;
  readonly adoptKey: ReturnType<typeof vi.fn<(file: BackupKeyFile) => Promise<void>>>;
} {
  const key: BackupKey = {
    key: OWN_KEY,
    keyId: keyIdOf(OWN_KEY),
    source: 'file',
    createdAt: null,
    file: OWN_FILE,
  };
  const stop = vi.fn(async () => Promise.resolve());
  const start = vi.fn(async () => Promise.resolve());
  const resume = vi.fn(async () => Promise.resolve());
  const adoptKey = vi.fn<(file: BackupKeyFile) => Promise<void>>(async () => Promise.resolve());
  const context: RestoreJobContext = {
    db: {} as unknown as Database,
    logger: {
      error: vi.fn(),
      fatal: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
    } as unknown as PlatformLogger,
    now: () => new Date('2026-11-11T00:00:00.000Z'),
    adminUrl: 'postgres://nebula:secret@localhost:5432/nebula',
    pgBinDir: undefined,
    dataDir: root,
    backupsDir: path.join(root, 'backups'),
    secretsDir: path.join(root, 'secrets'),
    apiUrl: 'http://localhost:1',
    key,
    keyFor: (keyId) => (keyId === key.keyId ? key.key : null),
    secretsKey: Buffer.alloc(32),
    currentKeys: { secretsKey: 'aa', totpKey: null },
    open: {} as unknown as OpenDependencies,
    s6Services: { stop, start } as unknown as S6Services,
    managedContainers: {
      suspend: vi.fn(async () => Promise.resolve()),
      resume,
      importVolumes: vi.fn(async () => Promise.resolve()),
    },
    progress: () => undefined,
    announce: () => undefined,
    safetyBackup: vi.fn(),
    adoptKey,
    signal: new AbortController().signal,
  };

  return { context, stop, start, resume, adoptKey };
}

const REQUEST = {
  runId: RUN_ID,
  location: {} as unknown as StoredLocation,
  archiveName: 'nebulahome-x.nhbk',
  uploadedKey: null,
  takeSafetyBackup: false,
  isFirstRun: false,
};

describe('restoreArchive', () => {
  it('starts the services again when stopping them failed before the switch', async () => {
    const { context, stop, start, resume } = fakes();

    stop.mockRejectedValueOnce(new Error('s6-svc timed out'));

    const result = await restoreArchive(context, REQUEST);

    expect(result.outcome).toBe('failed');
    expect(start).toHaveBeenCalledWith(['core', 'hub', 'packet-manager', 'api']);
    expect(resume).toHaveBeenCalled();
  });

  it('changes nothing while a container could not be stopped, and starts everything again', async () => {
    const { context, stop, start, resume } = fakes();

    vi.mocked(context.managedContainers.suspend).mockRejectedValueOnce(
      new Error('Could not stop nebulahome-zigbee2mqtt'),
    );

    const result = await restoreArchive(context, REQUEST);

    expect(result.outcome).toBe('failed');
    expect(result.message).toContain('Could not stop nebulahome-zigbee2mqtt');
    expect(stop).not.toHaveBeenCalled();
    expect(database.asked.filter((query) => query.includes('RENAME'))).toEqual([]);
    expect(existsSync(path.join(root, 'hub/integrations/before.json'))).toBe(true);
    expect(start).toHaveBeenCalledWith(['core', 'hub', 'packet-manager', 'api']);
    expect(resume).toHaveBeenCalled();
  });

  it('leaves the databases alone when the switch renamed nothing', async () => {
    const { context } = fakes();

    database.answer = (query): unknown[] | Error =>
      query.includes(`RENAME TO ${PREVIOUS}`)
        ? new Error('database "nebula" is being accessed by other users')
        : query.includes('FROM pg_database WHERE datname IN')
          ? [{ datname: 'nebula' }]
          : [];

    const result = await restoreArchive(context, REQUEST);

    expect(result.outcome).toBe('rolled_back');
    expect(database.asked.filter((query) => query.includes('_failed_'))).toEqual([
      'DROP DATABASE IF EXISTS nebula_failed_1a2b3c4d WITH (FORCE)',
    ]);
    expect(database.asked).toContain('ALTER DATABASE nebula ALLOW_CONNECTIONS true');
  });

  it('keeps the folders it replaced when putting things back failed', async () => {
    const { context } = fakes();

    database.isApiReady = false;
    database.answer = (query): unknown[] | Error =>
      query.includes('RENAME TO nebula_failed')
        ? new Error('the server went away')
        : query.includes('FROM pg_database WHERE datname IN')
          ? [{ datname: 'nebula' }, { datname: PREVIOUS }]
          : [];

    const result = await restoreArchive(context, REQUEST);
    const previous = path.join(root, 'backups/.staging', `restore-${RUN_ID}`, 'previous');

    expect(result.outcome).toBe('manual');
    expect(result.message).toContain(previous);
    expect(existsSync(path.join(previous, 'hub/integrations/before.json'))).toBe(true);
    expect(existsSync(path.join(root, 'backups/.staging', `restore-${RUN_ID}`, 'archive'))).toBe(
      false,
    );
  });

  it('puts the backup key back when the restore is rolled back', async () => {
    const { context, adoptKey } = fakes();
    const uploaded = keyFileOf(randomBytes(32), new Date('2025-01-01T00:00:00.000Z'));

    database.isApiReady = false;
    archive.keyId = uploaded.keyId;

    const result = await restoreArchive(context, { ...REQUEST, uploadedKey: uploaded });

    expect(result.outcome).toBe('rolled_back');
    expect(readFileSync(path.join(root, 'secrets/backup-key.json'), 'utf8')).toBe(
      'the own key file\n',
    );
    expect(adoptKey).toHaveBeenLastCalledWith(OWN_FILE);
    expect(readFileSync(path.join(root, 'hub/integrations/before.json'), 'utf8')).toBe('{}');
  });

  it('keeps the key it had when an archive brings another, for the backups made until then', async () => {
    const { context } = fakes();
    const uploaded = keyFileOf(randomBytes(32), new Date('2025-01-01T00:00:00.000Z'));

    archive.keyId = uploaded.keyId;

    const result = await restoreArchive(context, { ...REQUEST, uploadedKey: uploaded });

    expect(result.outcome).toBe('restored');
    expect(
      JSON.parse(readFileSync(path.join(root, 'secrets/backup-key.json'), 'utf8')),
    ).toMatchObject({ keyId: uploaded.keyId });
    expect((await loadFormerKeys(path.join(root, 'secrets'))).get(keyIdOf(OWN_KEY))).toEqual(
      OWN_KEY,
    );
  });

  it('carries over each line of the audit trail once', async () => {
    const { context } = fakes();

    database.answer = (query): unknown[] =>
      query.startsWith('SELECT id::text FROM system.audit_log')
        ? [{ id: 'in-both' }]
        : query.includes('FROM system.audit_log a')
          ? [{ row: { id: 'in-both' } }, { row: { id: 'written-since' } }]
          : [];

    await restoreArchive(context, REQUEST);

    expect(database.json).toContainEqual([{ id: 'written-since' }]);
  });

  it("makes no key the installation's own but the one the archive was made with", async () => {
    const { context, adoptKey } = fakes();
    const other = keyFileOf(randomBytes(32), new Date('2025-01-01T00:00:00.000Z'));

    const result = await restoreArchive(context, { ...REQUEST, uploadedKey: other });

    expect(result.outcome).toBe('restored');
    expect(adoptKey).not.toHaveBeenCalled();
    expect(readFileSync(path.join(root, 'secrets/backup-key.json'), 'utf8')).toBe(
      'the own key file',
    );
  });

  it('opens nothing the data volume has no room for', async () => {
    const { context, stop } = fakes();

    archive.unpackedBytes = Number.MAX_SAFE_INTEGER;

    const result = await restoreArchive(context, REQUEST);

    expect(result).toMatchObject({
      outcome: 'failed',
      message: 'Not enough room on the data volume to open the backup',
    });
    expect(stop).not.toHaveBeenCalled();
  });

  it('makes no second database where there is no room for it', async () => {
    const { context } = fakes();

    archive.tableBytes = Number.MAX_SAFE_INTEGER;
    database.answer = (query): unknown[] =>
      query.includes('data_directory') ? [{ directory: root }] : [];

    const result = await restoreArchive(context, REQUEST);

    expect(result).toMatchObject({
      outcome: 'failed',
      message: 'Not enough room for the restored database beside the one that is here',
    });
    expect(database.asked.some((query) => query.startsWith('CREATE DATABASE'))).toBe(false);
  });

  it("carries this machine's backup catalog and the locations' space into the restored database", async () => {
    const { context } = fakes();
    const location = {
      id: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01',
      name: 'NAS',
      created_by: null,
      free_bytes: 500,
      total_bytes: 1000,
      space_checked_at: '2026-12-21T10:00:00Z',
      scanned_at: '2026-12-21T10:00:00Z',
    };
    const archive = {
      location_id: location.id,
      name: 'nebulahome-20261201T030000Z-aaaaaaaa.nhbk',
      is_kept: true,
    };

    database.answer = (query): unknown[] =>
      query.includes('FROM system.backup_archives a')
        ? [{ row: archive }]
        : query.includes('FROM system.backup_locations l')
          ? [{ row: location }]
          : query.includes('FROM pg_database WHERE datname IN')
            ? [{ datname: 'nebula' }, { datname: PREVIOUS }]
            : [];

    await restoreArchive(context, REQUEST);

    const at = (start: string): number => database.asked.findIndex((q) => q.startsWith(start));

    // The restored database's own catalog goes first, with the locations it belongs to...
    expect(at('DELETE FROM system.backup_archives')).toBeGreaterThan(-1);
    expect(at('DELETE FROM system.backup_archives')).toBeLessThan(
      at('DELETE FROM system.backup_locations'),
    );
    // ...and this machine's come after the locations they point to.
    expect(at('INSERT INTO system.backup_archives')).toBeGreaterThan(
      at('INSERT INTO system.backup_locations'),
    );
    expect(database.json).toContainEqual([location]);
    expect(database.json).toContainEqual([archive]);
  });

  it("leaves the archive's own locations and settings on a machine without an account", async () => {
    const { context } = fakes();

    database.answer = (query): unknown[] =>
      query.includes('FROM system.backup_locations l')
        ? [{ row: { id: 'this-machine' } }]
        : query.includes('FROM system.backup_runs r')
          ? [{ row: { id: 'this-restore', requested_by: null } }]
          : query.includes("LIKE 'backup.%'")
            ? [{ key: 'backup.enabled', value: false, updated_by: null }]
            : [];

    const result = await restoreArchive(context, { ...REQUEST, isFirstRun: true });

    expect(result.outcome).toBe('restored');
    expect(database.asked.some((q) => q.includes('DELETE FROM system.backup_locations'))).toBe(
      false,
    );
    expect(database.asked.some((q) => q.startsWith('UPDATE system.settings'))).toBe(false);
    // The catalog is of the other machine's disks, and the run in progress is of this one.
    expect(database.asked).toContain('DELETE FROM system.backup_archives');
    expect(database.asked.some((q) => q.includes('SET scanned_at = NULL'))).toBe(true);
    expect(database.json).toContainEqual([{ id: 'this-restore', requested_by: null }]);
  });

  it("seals this machine's passwords with the archive's key, and says which one is lost", async () => {
    const { context } = fakes();
    const theirs = 'cd'.repeat(32);
    const config = { host: '192.0.2.10', username: 'backup', password: 'hunter2' };
    const good = {
      id: '0b9c3f52-5d0a-4f43-9d0e-5a4f7a3c1e01',
      created_by: null,
      last_result: 'success',
      last_error: null,
      config: sealSecrets(config, ['password'], context.secretsKey),
    };
    const broken = { ...good, config: sealSecrets(config, ['password'], randomBytes(32)) };

    archive.secretsKey = theirs;
    database.answer = (query): unknown[] =>
      query.includes('FROM system.backup_locations l') ? [{ row: good }, { row: broken }] : [];

    const result = await restoreArchive(context, REQUEST);
    const [first, second] = database.json.find(
      (each) => Array.isArray(each) && each.length === 2,
    ) as [typeof good, typeof good];

    expect(openSecrets(first.config, Buffer.from(theirs, 'hex'))).toEqual(config);
    expect(first.last_error).toBeNull();
    expect(second.config).toEqual(broken.config);
    expect(second).toMatchObject({
      last_result: 'failure',
      last_error: 'The saved password can no longer be read; type it again.',
    });
    // What the service goes on with, as the ones it started again do.
    expect(result.instanceKeys).toEqual({ secretsKey: theirs, totpKey: null });
    expect(readFileSync(path.join(root, 'secrets/secrets-key'), 'utf8')).toBe(`${theirs}\n`);
  });

  it('goes on with the keys the environment sets, which the files do not change', async () => {
    const { context } = fakes();

    archive.secretsKey = 'cd'.repeat(32);
    writeFileSync(path.join(root, 'secrets/secrets-key'), 'bb\n');

    const result = await restoreArchive(context, REQUEST);

    expect(result.instanceKeys).toEqual(context.currentKeys);
    expect(result.message).toContain('NEBULA_SECRETS_KEY');
  });
});
