/**
 * The backup catalog's store functions against the development database, and the grants the
 * service's role and `api`'s role have on its tables.
 *
 * Every test runs in a transaction that is rolled back, so the database is left as it was found,
 * and the functions run as `nebula_backup` - the role the service connects as in production - so
 * a grant the migration forgot fails here rather than in a user's backup.
 *
 * Needs the development stack (`pnpm infra:up`, `pnpm db:migrate`); the `nebula` role of its
 * connection string is a superuser, which may `SET ROLE` to any other.
 */
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';

import { schema, type Database } from '@nebulahome/db';

import {
  clearLocationFailure,
  deleteArchives,
  forgetArchives,
  markScanned,
  missArchives,
  readArchives,
  readCopies,
  readKeptNames,
  readLocation,
  readOrigins,
  setArchiveKept,
  upsertArchive,
  writeLocationSpace,
  type StoredArchive,
} from '@/persistence/backup-store.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';

/** Thrown to roll a transaction back once the test has looked. */
class RollBack extends Error {}

const sql = postgres(DATABASE_URL, { max: 1 });

afterAll(async () => {
  await sql.end({ timeout: 5 });
});

/** The ids of the rows a test starts with. */
type Arranged = {
  /** Two locations. */
  readonly first: string;
  readonly second: string;
  readonly userId: string;
};

/**
 * Runs a check on a database that holds two locations and a user, as another role, and rolls
 * everything back.
 *
 * @param role - The role the check runs as.
 * @param check - What to look at, given a query builder over the transaction and the rows.
 * @returns A promise that settles once the transaction is rolled back.
 */
async function as(
  role: 'nebula_backup' | 'nebula_api',
  check: (db: Database, arranged: Arranged, raw: postgres.TransactionSql) => Promise<void>,
): Promise<void> {
  await sql
    .begin(async (transaction) => {
      const [first] = await transaction<{ id: string }[]>`
        INSERT INTO system.backup_locations (name, kind, config)
        VALUES ('Store test one', 'local', '{"path": "/mnt/one"}') RETURNING id`;
      const [second] = await transaction<{ id: string }[]>`
        INSERT INTO system.backup_locations (name, kind, config)
        VALUES ('Store test two', 'local', '{"path": "/mnt/two"}') RETURNING id`;
      const [user] = await transaction<{ id: string }[]>`
        INSERT INTO auth.users (username, display_name, password_hash, role_id)
        SELECT 'store-test', 'Store test', 'not-a-hash', id FROM auth.roles LIMIT 1
        RETURNING id`;

      await transaction.unsafe(`SET LOCAL ROLE ${role}`);
      await check(
        // Drizzle reads the client's parsers; a transaction carries none, so it lends the pool's.
        drizzle(Object.assign(transaction, { options: sql.options }) as unknown as postgres.Sql, {
          schema,
        }),
        { first: first?.id ?? '', second: second?.id ?? '', userId: user?.id ?? '' },
        transaction,
      );

      throw new RollBack();
    })
    .catch((error: unknown) => {
      if (!(error instanceof RollBack)) {
        throw error;
      }
    });
}

/**
 * An archive of a location.
 *
 * @param locationId - The location.
 * @param name - Its name.
 * @param change - What differs from the usual.
 * @returns The catalog row.
 */
function archive(
  locationId: string,
  name: string,
  change: Partial<StoredArchive> = {},
): StoredArchive {
  return {
    locationId,
    name,
    bytes: 1000,
    madeAt: new Date('2026-12-01T03:00:00.000Z'),
    sections: ['configuration', 'history'],
    keyId: 'ab'.repeat(16),
    platformVersion: '2026.12.0',
    schemaVersion: 28,
    schemaHash: 'abc',
    timescaledbVersion: '2.17.2',
    isReadable: true,
    isKept: false,
    ...change,
  };
}

const A = 'nebulahome-20261201T030000Z-aaaaaaaa.nhbk';
const B = 'nebulahome-20261202T030000Z-bbbbbbbb.nhbk';
const C = 'nebulahome-20261203T030000Z-cccccccc.nhbk';

describe('the catalog', () => {
  it('keeps an archive and what its header said, newest first', async () => {
    await as('nebula_backup', async (db, { first }) => {
      await upsertArchive(db, archive(first, A));
      await upsertArchive(
        db,
        archive(first, B, {
          madeAt: new Date('2026-12-02T03:00:00.000Z'),
          sections: ['configuration'],
        }),
      );

      expect(await readArchives(db, first)).toEqual([
        archive(first, B, {
          madeAt: new Date('2026-12-02T03:00:00.000Z'),
          sections: ['configuration'],
        }),
        archive(first, A),
      ]);
    });
  });

  it('brings what it knows of an archive up to date without changing whether it is kept', async () => {
    await as('nebula_backup', async (db, { first }) => {
      await upsertArchive(db, archive(first, A));
      expect(await setArchiveKept(db, first, A, true)).toBe(true);
      await upsertArchive(db, archive(first, A, { bytes: 2000 }));

      expect(await readArchives(db, first)).toEqual([
        archive(first, A, { bytes: 2000, isKept: true }),
      ]);
    });
  });

  it('says which archives are kept, and that none is kept in an empty location', async () => {
    await as('nebula_backup', async (db, { first, second }) => {
      await upsertArchive(db, archive(first, A, { isKept: true }));
      await upsertArchive(db, archive(first, B));
      await upsertArchive(db, archive(second, C, { isKept: true }));

      expect(await readKeptNames(db, first)).toEqual(new Set([A]));
      expect(await readKeptNames(db, second)).toEqual(new Set([C]));
      await setArchiveKept(db, first, A, false);
      expect(await readKeptNames(db, first)).toEqual(new Set());
    });
  });

  it('says there is no such archive to keep', async () => {
    await as('nebula_backup', async (db, { first }) => {
      expect(await setArchiveKept(db, first, A, true)).toBe(false);
    });
  });

  it('forgets the archives it is told to, in that location only', async () => {
    await as('nebula_backup', async (db, { first, second }) => {
      await upsertArchive(db, archive(first, A));
      await upsertArchive(db, archive(first, B));
      await upsertArchive(db, archive(second, A));

      await deleteArchives(db, first, [A]);
      await deleteArchives(db, first, []);

      expect((await readArchives(db, first)).map((row) => row.name)).toEqual([B]);
      expect((await readArchives(db, second)).map((row) => row.name)).toEqual([A]);
    });
  });

  it('knows which other locations hold the same archive', async () => {
    await as('nebula_backup', async (db, { first, second }) => {
      await upsertArchive(db, archive(first, A));
      await upsertArchive(db, archive(first, B));
      await upsertArchive(db, archive(second, A));

      // Of a location that moved, or was never read, nothing is known to be there.
      expect(await readCopies(db, [archive(second, A)], first)).toEqual(new Map());

      await markScanned(db, first, new Date());
      await markScanned(db, second, new Date());

      expect(
        await readCopies(
          db,
          [A, B, C].map((name) => archive(second, name)),
          first,
        ),
      ).toEqual(new Map([[A, [{ locationId: second, locationName: 'Store test two' }]]]));
      expect(await readCopies(db, [archive(first, A)], second)).toEqual(
        new Map([[A, [{ locationId: first, locationName: 'Store test one' }]]]),
      );
      expect(await readCopies(db, [], first)).toEqual(new Map());
    });
  });

  it('calls no copy what is damaged, of another size, or not found any more', async () => {
    await as('nebula_backup', async (db, { first, second }) => {
      await markScanned(db, second, new Date());
      await upsertArchive(db, { ...archive(second, A), isReadable: false });
      await upsertArchive(db, { ...archive(second, B), bytes: 1 });
      await upsertArchive(db, archive(second, C));
      await setArchiveKept(db, second, C, true);
      await missArchives(db, second, [C]);

      expect(
        await readCopies(
          db,
          [A, B, C].map((name) => archive(first, name)),
          first,
        ),
      ).toEqual(new Map());
    });
  });

  it('keeps a kept archive that is not found until it is found again', async () => {
    await as('nebula_backup', async (db, { first }) => {
      await upsertArchive(db, archive(first, A));
      await upsertArchive(db, archive(first, B));
      await setArchiveKept(db, first, A, true);

      // The disk was away, or the folder mistyped: both are gone from the list.
      await missArchives(db, first, [A, B]);
      expect(await readArchives(db, first)).toEqual([]);
      expect(await readKeptNames(db, first)).toEqual(new Set([A]));

      // Back, and met by a scan as any other archive.
      await upsertArchive(db, archive(first, A));
      await upsertArchive(db, archive(first, B));

      expect((await readArchives(db, first)).map((row) => [row.name, row.isKept]).sort()).toEqual([
        [A, true],
        [B, false],
      ]);

      // Unless the owner says it was emptied.
      await missArchives(db, first, [A, B]);
      await forgetArchives(db, first);
      await upsertArchive(db, archive(first, A));
      expect(await readKeptNames(db, first)).toEqual(new Set());
    });
  });

  it('goes with its location', async () => {
    await sql
      .begin(async (transaction) => {
        const [location] = await transaction<{ id: string }[]>`
          INSERT INTO system.backup_locations (name, kind, config)
          VALUES ('Store test gone', 'local', '{"path": "/mnt/gone"}') RETURNING id`;
        const id = location?.id ?? '';

        await transaction`
          INSERT INTO system.backup_archives (location_id, name, bytes, made_at, sections, is_readable)
          VALUES (${id}, ${A}, 1, now(), ARRAY['configuration'], true)`;
        await transaction`DELETE FROM system.backup_locations WHERE id = ${id}`;

        const rows = await transaction`
          SELECT 1 FROM system.backup_archives WHERE location_id = ${id}`;

        expect(rows).toHaveLength(0);

        throw new RollBack();
      })
      .catch((error: unknown) => {
        if (!(error instanceof RollBack)) {
          throw error;
        }
      });
  });
});

describe('a location', () => {
  it('keeps the room it had and when its archives were listed', async () => {
    await as('nebula_backup', async (db, { first }) => {
      const at = new Date('2026-12-21T10:00:00.000Z');

      await writeLocationSpace(db, first, { freeBytes: 500, totalBytes: 1000 }, at);
      await markScanned(db, first, at);

      expect(await readLocation(db, first)).toMatchObject({ id: first, scannedAt: at });

      const [row] = await db
        .select({
          free: schema.system.backupLocations.freeBytes,
          total: schema.system.backupLocations.totalBytes,
          checked: schema.system.backupLocations.spaceCheckedAt,
        })
        .from(schema.system.backupLocations)
        .where(eq(schema.system.backupLocations.id, first));

      expect(row).toEqual({ free: 500, total: 1000, checked: at });
    });
  });

  it('can say it has no room figures, as an FTP server does', async () => {
    await as('nebula_backup', async (db, { first }) => {
      await writeLocationSpace(db, first, { freeBytes: null, totalBytes: null }, new Date());

      expect(await readLocation(db, first)).not.toBeNull();
    });
  });

  it('is no longer marked as failing after a try that worked, and a success is left as it is', async () => {
    await as('nebula_backup', async (db, { first, second }, raw) => {
      await raw.unsafe('RESET ROLE');
      await raw`
        UPDATE system.backup_locations
        SET last_result = 'failure', last_error = 'It broke'
        WHERE id = ${first}`;
      await raw`
        UPDATE system.backup_locations
        SET last_result = 'success', last_success_at = now()
        WHERE id = ${second}`;
      await raw.unsafe('SET LOCAL ROLE nebula_backup');

      await clearLocationFailure(db, first);
      await clearLocationFailure(db, second);

      const rows = await raw<
        { id: string; last_result: string | null; last_error: string | null }[]
      >`
        SELECT id, last_result, last_error FROM system.backup_locations
        WHERE id IN (${first}, ${second})`;

      expect(rows.find((row) => row.id === first)).toMatchObject({
        last_result: null,
        last_error: null,
      });
      expect(rows.find((row) => row.id === second)).toMatchObject({ last_result: 'success' });
    });
  });
});

describe('where an archive came from', () => {
  /**
   * Writes a run that made an archive.
   *
   * @param raw - The transaction.
   * @param run - What it was.
   * @param run.kind - Backup, upload or restore.
   * @param run.name - The archive it made.
   * @param run.at - When it started.
   * @param run.userId - Who asked, when somebody did.
   */
  async function ran(
    raw: postgres.TransactionSql,
    run: { kind: string; name: string; at: string; userId?: string },
  ): Promise<void> {
    await raw.unsafe('RESET ROLE');
    await raw`
      INSERT INTO system.backup_runs
        (kind, trigger, status, sections, archive_name, requested_by, source, started_at)
      VALUES (${run.kind}, 'manual', 'success', ARRAY['configuration'], ${run.name},
              ${run.userId ?? null},
              ${run.userId === undefined ? null : JSON.stringify({ requestedByName: 'store-test' })}::jsonb,
              ${run.at}::timestamptz)`;
    await raw.unsafe('SET LOCAL ROLE nebula_backup');
  }

  it('is the newest backup or upload that wrote the name, with who asked', async () => {
    await as('nebula_backup', async (db, { userId }, raw) => {
      await ran(raw, { kind: 'backup', name: A, at: '2026-12-01T03:00:00Z' });
      await ran(raw, { kind: 'backup', name: B, at: '2026-12-02T03:00:00Z' });
      await ran(raw, { kind: 'upload', name: B, at: '2026-12-03T09:00:00Z', userId });
      await ran(raw, { kind: 'restore', name: C, at: '2026-12-04T09:00:00Z' });

      expect(await readOrigins(db, [A, B, C, 'nebulahome-20261205T030000Z-dddddddd.nhbk'])).toEqual(
        new Map([
          [A, { kind: 'backup', trigger: 'manual', requestedBy: null }],
          [B, { kind: 'upload', requestedBy: { id: userId, username: 'store-test' } }],
        ]),
      );
      expect(await readOrigins(db, [])).toEqual(new Map());
    });
  });
});

describe('the roles', () => {
  it('lets the backup service write the catalog and the room figures, and nothing else of a location', async () => {
    await as('nebula_backup', async (db, { first }, raw) => {
      await upsertArchive(db, archive(first, A));
      await setArchiveKept(db, first, A, true);
      await deleteArchives(db, first, [A]);
      await writeLocationSpace(db, first, { freeBytes: 1, totalBytes: 2 }, new Date());
      await markScanned(db, first, new Date());

      await expect(
        raw.savepoint(
          async (inner) => inner`UPDATE system.backup_locations SET name = 'x' WHERE id = ${first}`,
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        raw.savepoint(
          async (inner) => inner`DELETE FROM system.backup_locations WHERE id = ${first}`,
        ),
      ).rejects.toMatchObject({ code: '42501' });
    });
  });

  it('lets api read the catalog and not write it', async () => {
    await as('nebula_api', async (db, { first }, raw) => {
      expect(await readArchives(db, first)).toEqual([]);

      await expect(
        raw.savepoint(
          async (inner) => inner`
            INSERT INTO system.backup_archives (location_id, name, bytes, made_at, sections, is_readable)
            VALUES (${first}, ${A}, 1, now(), ARRAY['configuration'], true)`,
        ),
      ).rejects.toMatchObject({ code: '42501' });
    });
  });
});
