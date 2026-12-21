/**
 * A location's archives as the catalog knows them: read from the location itself by a scan, then
 * listed from the database until the next one.
 *
 * A scan reads the plain header of every archive the catalog has not met, once; what was already
 * there only has its size brought up to date, and what is gone is forgotten. A backup, an upload,
 * a delete and retention keep the catalog current as they go, so a scan is only the owner's
 * "look again", and the first time a location is listed.
 */
import { errorMessage, type BackupArchive, type BackupArchiveList } from '@nebulahome/contracts';
import { readSchemaVersion, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import {
  headerFactsOf,
  readHead,
  restorabilityOf,
  type RestoreContext,
} from '../archive/header-facts.js';
import { MAX_HEADER_LENGTH } from '../archive/stream-cipher.js';
import { canInstallTimescale, connectAdmin, type AdminSql } from '../database/admin.js';
import { parseArchiveName } from '../domain/archive-name.js';
import {
  deleteArchives,
  markScanned,
  readArchives,
  readCopies,
  readOrigins,
  upsertArchive,
  writeLocationSpace,
  type StoredArchive,
  type StoredLocation,
} from '../persistence/backup-store.js';
import { openLocation, targetOf, type OpenDependencies } from '../transports/open-location.js';
import type { LocationSession } from '../transports/session.js';

/** What the catalog needs from the service around it. */
export type CatalogContext = {
  readonly db: Database;
  readonly logger: PlatformLogger;
  readonly now: () => Date;
  readonly open: OpenDependencies;
  readonly secretsKey: Buffer;

  /** The backup key this installation has. */
  readonly keyId: string;

  /** The superuser's connection string: what asks whether a TimescaleDB can be installed. */
  readonly adminUrl: string;
};

/**
 * Reads the header of an archive in a location.
 *
 * @param session - The location, open.
 * @param file - The archive.
 * @param file.name - Its name.
 * @param file.bytes - Its size.
 * @param locationId - The location's id.
 * @returns The catalog's row for it: unreadable when its header could not be read.
 */
async function rowFor(
  session: LocationSession,
  file: { readonly name: string; readonly bytes: number },
  locationId: string,
): Promise<StoredArchive> {
  try {
    const facts = headerFactsOf(await readHead(await session.read(file.name, MAX_HEADER_LENGTH)));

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
 * @returns When it was scanned and why not, when it could not be: the catalog is then as it was.
 */
export async function scanLocation(
  context: CatalogContext,
  location: StoredLocation,
): Promise<{ readonly scannedAt: Date | null; readonly problem: string | null }> {
  try {
    const session = await openLocation(targetOf(location, context.secretsKey), context.open);

    try {
      const files = await session.list();
      const known = new Map(
        (await readArchives(context.db, location.id)).map((row) => [row.name, row]),
      );

      for (const file of files) {
        const row = known.get(file.name);

        if (row === undefined) {
          // eslint-disable-next-line no-await-in-loop -- one header at a time: some are FTP.
          await upsertArchive(context.db, await rowFor(session, file, location.id));
        } else if (row.bytes !== file.bytes) {
          // eslint-disable-next-line no-await-in-loop -- as above.
          await upsertArchive(context.db, { ...row, bytes: file.bytes });
        }
      }

      const listed = new Set(files.map((file) => file.name));

      await deleteArchives(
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

      return { scannedAt: at, problem: null };
    } finally {
      await session.close();
    }
  } catch (error: unknown) {
    context.logger.warn({ location: location.name, err: error }, 'A location could not be scanned');

    return { scannedAt: location.scannedAt, problem: errorMessage(error) };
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
      keyId: context.keyId,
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
    readCopies(context.db, names, location.id),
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
 * A location's archives: from the catalog, newest first, scanning first when it never was.
 *
 * @param context - See {@link CatalogContext}.
 * @param location - The location.
 * @param options - How to list.
 * @param options.isScanned - Scan it now whatever the catalog says: "look again".
 * @returns The archives, when they were last read from the location, and why that failed.
 */
export async function listArchives(
  context: CatalogContext,
  location: StoredLocation,
  options: { readonly isScanned: boolean },
): Promise<BackupArchiveList> {
  const scan =
    options.isScanned || location.scannedAt === null
      ? await scanLocation(context, location)
      : { scannedAt: location.scannedAt, problem: null };

  return {
    items: await archiveViews(context, location, await readArchives(context.db, location.id)),
    scannedAt: scan.scannedAt,
    problem: scan.problem,
  };
}
