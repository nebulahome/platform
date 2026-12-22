/**
 * A location's archives as the catalog knows them: read from the location itself by a scan, then
 * listed from the database until the next one.
 *
 * A scan reads the plain header of every archive the catalog has not met, and again of one that
 * changed size or could not be read the last time - met while it was still being copied there,
 * say. What is gone is forgotten, but for the kept ones, which are only missing until they are found
 * again; and never a whole location at once: an empty folder that held backups is a disk that is
 * unplugged until the owner says otherwise. A backup, an upload, a delete and retention keep the
 * catalog current as they go, so a scan is only the owner's "look again", and the first time a
 * location is listed, or listed where it moved to.
 */
import {
  errorMessage,
  type BackupArchive,
  type BackupArchiveList,
  type BackupInspection,
} from '@nebulahome/contracts';
import { readSchemaVersion, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import {
  chosenFileFacts,
  headerFactsOf,
  readHead,
  restorabilityOf,
  type RestoreContext,
} from '../archive/header-facts.js';
import { MAX_HEADER_LENGTH } from '../archive/stream-cipher.js';
import { canInstallTimescale, connectAdmin, type AdminSql } from '../database/admin.js';
import { parseArchiveName } from '../domain/archive-name.js';
import {
  forgetArchives,
  markScanned,
  missArchives,
  readArchives,
  readCopies,
  readLocation,
  readOrigins,
  upsertArchive,
  writeLocationSpace,
  type StoredArchive,
  type StoredLocation,
} from '../persistence/backup-store.js';
import { openLocation, targetOf, type OpenDependencies } from '../transports/open-location.js';

/** What the catalog needs from the service around it. */
export type CatalogContext = {
  readonly db: Database;
  readonly logger: PlatformLogger;
  readonly now: () => Date;
  readonly open: OpenDependencies;
  readonly secretsKey: Buffer;

  /**
   * The backup keys this installation has: its own, and those it had before.
   *
   * @param keyId - The id of the key an archive was made with.
   * @returns The key, or null when it is not one of them.
   */
  readonly keyFor: (keyId: string) => Buffer | null;

  /** The superuser's connection string: what asks whether a TimescaleDB can be installed. */
  readonly adminUrl: string;

  /** What was wrong with each location, by id, when it was last read; without those that were well. */
  readonly problems: Map<string, ScanProblem>;
};

/** Why a location could not be read, or not whole. */
export type ScanProblem = {
  readonly message: string;

  /** Whether it is an empty folder that held backups: a disk that is probably unplugged. */
  readonly isDisconnected: boolean;
};

/**
 * Why an empty location is not believed, if it is not: it held backups when it was last read where
 * it is now, and a disk that is not plugged in, or not mounted yet, shows just such a folder.
 *
 * Nothing is forgotten then, and nothing written: a backup would land on the machine's own disk,
 * under the folder the other one is mounted on. Never this machine's own folder, which is no mount.
 *
 * @param location - The location.
 * @param listed - How many archives it lists now.
 * @param known - How many the catalog knows in it.
 * @returns What to say, or null when there is nothing odd.
 */
export function unpluggedProblem(
  location: Pick<StoredLocation, 'kind' | 'scannedAt'>,
  listed: number,
  known: number,
): string | null {
  return location.kind === 'system' || location.scannedAt === null || listed > 0 || known === 0
    ? null
    : 'The folder is empty, but there were backups in it: is the disk connected?';
}

/**
 * Where a location is, to tell whether it is still there.
 *
 * @param location - The location.
 * @returns Its kind and its settings.
 */
export function placeOf(location: Pick<StoredLocation, 'kind' | 'config'>): string {
  return JSON.stringify([location.kind, location.config]);
}

/**
 * The catalog's row for an archive, from its first bytes.
 *
 * @param head - Its first bytes.
 * @param file - The archive.
 * @param file.name - Its name.
 * @param file.bytes - Its size.
 * @param locationId - The location's id.
 * @returns The row: unreadable when those bytes are no header.
 */
function rowOf(
  head: Buffer,
  file: { readonly name: string; readonly bytes: number },
  locationId: string,
): StoredArchive {
  try {
    const facts = headerFactsOf(head);

    return {
      locationId,
      name: file.name,
      bytes: file.bytes,
      isReadable: true,
      isKept: false,
      ...facts,
    };
  } catch {
    return {
      locationId,
      name: file.name,
      bytes: file.bytes,
      // The name says when, and the rest is not known.
      madeAt: parseArchiveName(file.name)?.createdAt ?? new Date(0),
      sections: [],
      keyId: null,
      platformVersion: null,
      schemaVersion: null,
      schemaHash: null,
      timescaledbVersion: null,
      isReadable: false,
      isKept: false,
    };
  }
}

/**
 * Lists a location itself and brings the catalog in line with it.
 *
 * @param context - See {@link CatalogContext}.
 * @param location - The location.
 * @param isEmptied - The owner's word that an empty folder is empty, not unplugged.
 * @returns When it was scanned, and what is wrong with it: when it could not be read, or is not
 * believed, the catalog is as it was.
 */
async function scanLocation(
  context: CatalogContext,
  location: StoredLocation,
  isEmptied: boolean,
): Promise<{ readonly scannedAt: Date | null; readonly problem: ScanProblem | null }> {
  try {
    const session = await openLocation(targetOf(location, context.secretsKey), context.open);

    try {
      // Before the location is listed: one written in between is then new, never gone.
      const known = new Map(
        (await readArchives(context.db, location.id)).map((row) => [row.name, row]),
      );
      const files = await session.list();
      const unplugged = isEmptied ? null : unpluggedProblem(location, files.length, known.size);

      if (unplugged !== null) {
        return {
          scannedAt: location.scannedAt,
          problem: { message: unplugged, isDisconnected: true },
        };
      }

      let unread = 0;
      let unreadError: unknown = null;
      const met: StoredArchive[] = [];

      for (const file of files) {
        const row = known.get(file.name);

        if (row?.isReadable === true && row.bytes === file.bytes) {
          continue;
        }

        let head: Buffer;

        try {
          // eslint-disable-next-line no-await-in-loop -- one header at a time: some are FTP.
          head = await readHead(await session.read(file.name, MAX_HEADER_LENGTH));
        } catch (error: unknown) {
          // The location's failure, not the archive's: it stays as it was, for the next look.
          unread += 1;
          unreadError = error;
          continue;
        }

        met.push(rowOf(head, file, location.id));
      }

      // Reading it may have taken minutes: what was found is not of the place it moved to meanwhile.
      const now = await readLocation(context.db, location.id);

      if (now === null || placeOf(now) !== placeOf(location)) {
        throw new Error('The location was changed while it was being read');
      }

      if (isEmptied && files.length === 0) {
        await forgetArchives(context.db, location.id);
      }

      for (const row of met) {
        // eslint-disable-next-line no-await-in-loop -- a handful of rows, mostly none.
        await upsertArchive(context.db, row);
      }

      const listed = new Set(files.map((file) => file.name));

      await missArchives(
        context.db,
        location.id,
        [...known.keys()].filter((name) => !listed.has(name)),
      );

      const at = context.now();

      await writeLocationSpace(
        context.db,
        location.id,
        { freeBytes: await session.freeBytes(), totalBytes: await session.totalBytes() },
        at,
      );
      await markScanned(context.db, location.id, at);

      return {
        scannedAt: at,
        problem:
          unread === 0
            ? null
            : {
                message: `${String(unread)} of the backups could not be read: ${errorMessage(unreadError)}`,
                isDisconnected: false,
              },
      };
    } finally {
      await session.close();
    }
  } catch (error: unknown) {
    context.logger.warn({ location: location.name, err: error }, 'A location could not be scanned');

    return {
      scannedAt: location.scannedAt,
      problem: { message: errorMessage(error), isDisconnected: false },
    };
  }
}

/**
 * What this machine is, to tell which archives it could restore. The superuser's connection is
 * opened only when an archive asks about a TimescaleDB, and its answers kept for the listing.
 *
 * @param context - See {@link CatalogContext}.
 * @returns The context, and what lets go of the connection.
 */
async function restoreContextOf(
  context: CatalogContext,
): Promise<{ readonly restore: RestoreContext; readonly close: () => Promise<void> }> {
  const schema = await readSchemaVersion(context.db);
  const answers = new Map<string, boolean>();
  let admin: AdminSql | null = null;

  return {
    restore: {
      schema: { version: schema.version, latestHash: schema.latestHash },
      /**
       * Whether a key is one of this installation's.
       *
       * @param keyId - The key's id.
       * @returns True when an archive made with it opens here.
       */
      hasKey: (keyId) => context.keyFor(keyId) !== null,
      /**
       * Asks whether this server can install a TimescaleDB version, once per version.
       *
       * @param version - The version, or null for an archive without one.
       * @returns True when it can.
       */
      canInstallTimescale: async (version): Promise<boolean> => {
        if (version === null) {
          return true;
        }

        const known = answers.get(version);

        if (known !== undefined) {
          return known;
        }

        try {
          admin ??= connectAdmin(context.adminUrl);

          const can = await canInstallTimescale(admin, version);

          answers.set(version, can);

          return can;
        } catch (error: unknown) {
          // The restore itself checks again: not knowing is not a reason to say it cannot.
          context.logger.warn(
            { err: error },
            'Could not ask whether a TimescaleDB can be installed',
          );

          return true;
        }
      },
    },
    /** Lets go of the superuser's connection, when one was opened. */
    close: async (): Promise<void> => {
      await admin?.end({ timeout: 5 });
    },
  };
}

/**
 * Says what an archive is from its first bytes, before anybody sends the rest.
 *
 * @param context - See {@link CatalogContext}.
 * @param head - Its first bytes.
 * @returns What its header says, and whether this machine could restore it.
 * @throws {ValidationError} When they are not an archive's (`not-a-backup`), or not whole
 * (`unreadable`).
 */
export async function inspectArchive(
  context: CatalogContext,
  head: Buffer,
): Promise<BackupInspection> {
  const facts = chosenFileFacts(head);
  const machine = await restoreContextOf(context);

  try {
    return {
      madeAt: facts.madeAt,
      sections: [...facts.sections],
      platformVersion: facts.platformVersion,
      keyId: facts.keyId,
      restorable: await restorabilityOf({ isReadable: true, ...facts }, machine.restore),
    };
  } finally {
    await machine.close();
  }
}

/**
 * Turns catalog rows into what the interface shows.
 *
 * @param context - See {@link CatalogContext}.
 * @param location - The location they are in.
 * @param rows - The archives.
 * @returns The same, with whether each can be restored, where it came from and who else has it.
 */
export async function archiveViews(
  context: CatalogContext,
  location: StoredLocation,
  rows: readonly StoredArchive[],
): Promise<BackupArchive[]> {
  const names = rows.map((row) => row.name);
  const [copies, origins, machine] = await Promise.all([
    readCopies(context.db, rows, location.id),
    readOrigins(context.db, names),
    restoreContextOf(context),
  ]);

  try {
    const items: BackupArchive[] = [];

    for (const row of rows) {
      const origin = origins.get(row.name);

      items.push({
        locationId: row.locationId,
        name: row.name,
        madeAt: row.madeAt,
        bytes: row.bytes,
        sections: [...row.sections],
        keyId: row.keyId,
        platformVersion: row.platformVersion,
        // eslint-disable-next-line no-await-in-loop -- answers are kept per version: few asks.
        restorable: await restorabilityOf(row, machine.restore),
        isKept: row.isKept,
        origin: origin ?? { kind: 'elsewhere' },
        copies: copies.get(row.name) ?? [],
      });
    }

    return items;
  } finally {
    await machine.close();
  }
}

/**
 * A location's archives, newest first.
 *
 * @param context - See {@link CatalogContext}.
 * @param location - The location.
 * @param from - `catalog` as it is, `location` to read it first, or `emptied` to read it with the
 * owner's word that an empty folder is empty.
 * @returns The archives, when they were last read from the location, and what was wrong with it
 * then. None of a location that was never read where it is now: what the catalog has would be of
 * the place it moved from.
 */
export async function listArchives(
  context: CatalogContext,
  location: StoredLocation,
  from: 'catalog' | 'location' | 'emptied',
): Promise<BackupArchiveList> {
  let { scannedAt } = location;

  if (from !== 'catalog') {
    const scan = await scanLocation(context, location, from === 'emptied');

    scannedAt = scan.scannedAt;

    if (scan.problem === null) {
      context.problems.delete(location.id);
    } else {
      context.problems.set(location.id, scan.problem);
    }
  }

  const problem = context.problems.get(location.id);

  return {
    items:
      scannedAt === null
        ? []
        : await archiveViews(context, location, await readArchives(context.db, location.id)),
    scannedAt,
    problem: problem?.message ?? null,
    isDisconnected: problem?.isDisconnected ?? false,
  };
}
