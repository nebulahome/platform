/**
 * Taking one backup: the database dumped, the folders and the dump packed and encrypted into one
 * archive, and the archive written to every enabled location, each then trimmed by its retention.
 *
 * The archive is made once, in `backups/.staging/<run>/` on the data volume. The system location,
 * when enabled, takes it first, by a rename - on the same volume, so the largest copy is never
 * made, and one is safe before a slow or broken share is asked for anything - and the others read
 * it from there, or from the staging folder. A location that fails does not stop the others: the
 * run is then `partial`, and the location says why on the Backup page. Cancelling stops there: what
 * was written stays, and no location is said to have failed.
 *
 * When the backup takes the containers, their named volumes are copied by the supervisor, which
 * alone reaches Docker, into `volumes/` of the same staging folder, and packed with the rest. A
 * copy that fails fails the backup: an archive without them would restore the containers empty.
 * Left out, the archive has neither their folders nor their volumes, and a restore leaves both
 * as they are.
 */
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

import { roomIn } from '@nebulahome/config';
import {
  errorMessage,
  type BackupDestination,
  type BackupPhase,
  type BackupRunStatus,
  type BackupSection,
  type JsonObject,
  type VolumesExportReply,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import {
  DATABASE_ENTRY,
  FILE_SECTIONS,
  VOLUMES_ENTRY,
  writeArchive,
  type ArchiveManifest,
} from '../archive/archive.js';
import { connectAdmin, databaseFacts, historyExclusions } from '../database/admin.js';
import { dumpDatabase, dumpJobs } from '../database/pg-tools.js';
import { archiveNameFor } from '../domain/archive-name.js';
import { archivesToRemove } from '../domain/retention.js';
import type { BackupKey } from '../key/backup-key.js';
import {
  deleteArchives,
  readArchives,
  readBackupHistory,
  readKeptNames,
  readLocations,
  recordLocationResult,
  upsertArchive,
  writeLocationSpace,
  type StoredArchive,
  type StoredLocation,
} from '../persistence/backup-store.js';
import { directorySize } from '../persistence/directory-size.js';
import { openLocation, targetOf, type OpenDependencies } from '../transports/open-location.js';
import { COPY_PIECE_BYTES, type LocationSession } from '../transports/session.js';

import { unpluggedProblem } from './catalog.js';
import type { OnDisk } from './estimates.js';

/** What a backup needs from the service around it. */
export type BackupJobContext = {
  readonly db: Database;
  readonly logger: PlatformLogger;
  readonly now: () => Date;
  readonly adminUrl: string;
  readonly pgBinDir: string | undefined;
  readonly dataDir: string;
  readonly backupsDir: string;
  readonly platformVersion: string;
  readonly key: BackupKey;
  readonly secretsKey: Buffer;
  readonly instanceKeys: ArchiveManifest['instanceKeys'];
  readonly open: OpenDependencies;
  readonly measureOnDisk: () => Promise<OnDisk>;

  /**
   * Has the supervisor copy the named volumes into a folder.
   *
   * @param folder - The folder, relative to the data directory, with forward slashes.
   * @returns What it copied.
   */
  readonly exportVolumes: (folder: string) => Promise<VolumesExportReply>;

  /** Says what the run is doing, for the status. */
  readonly progress: (phase: BackupPhase, bytesDone?: number, bytesTotal?: number | null) => void;
  readonly signal: AbortSignal;
};

/** How a backup ended. */
export type BackupJobOutcome = {
  readonly status: Exclude<BackupRunStatus, 'running'>;
  readonly archiveName: string | null;
  readonly archiveBytes: number | null;
  readonly sectionBytes: Readonly<Record<string, number>>;
  readonly destinations: readonly BackupDestination[];
  readonly error: string | null;
};

/** The archive a backup wrote: where it is staged, and what its header says. */
type WrittenArchive = Omit<StoredArchive, 'locationId' | 'isReadable' | 'isKept'> & {
  readonly path: string;
};

/**
 * Removes what a location's retention no longer keeps.
 *
 * Never without knowing which archives the owner keeps: when that cannot be read, nothing is
 * removed.
 *
 * @param context - The job's context.
 * @param session - The location, open.
 * @param location - The location.
 * @param justWritten - The archive this run wrote.
 * @returns How many were removed.
 */
async function prune(
  context: BackupJobContext,
  session: LocationSession,
  location: StoredLocation,
  justWritten: string,
): Promise<number> {
  let kept: Set<string>;

  try {
    kept = await readKeptNames(context.db, location.id);
  } catch (error: unknown) {
    context.logger.warn(
      { location: location.name, err: error },
      'Could not read which backups are kept: nothing was removed',
    );

    return 0;
  }

  const names = (await session.list()).map((file) => file.name);
  const doomed = archivesToRemove(names, location.retention, context.now(), justWritten, kept);
  const removed: string[] = [];

  try {
    for (const name of doomed) {
      // Asked again for each: the owner may keep one while the others are being removed.
      // eslint-disable-next-line no-await-in-loop -- one at a time, on one connection.
      if ((await readKeptNames(context.db, location.id)).has(name)) {
        continue;
      }

      // eslint-disable-next-line no-await-in-loop -- as above.
      await session.remove(name);
      removed.push(name);
    }
  } finally {
    // What went from the location goes from the catalog, also when a later one failed.
    await deleteArchives(context.db, location.id, removed).catch((error: unknown) => {
      context.logger.warn(
        { location: location.name, err: error },
        'The catalog still lists backups that were removed: a scan corrects it',
      );
    });
  }

  return removed.length;
}

/**
 * Notes a written archive in the catalog, and the room its location has left.
 *
 * The archive is there either way: when the catalog cannot be written the page lists it after
 * the next scan, and the failure is only logged.
 *
 * @param context - The job's context.
 * @param location - The location.
 * @param archive - What was written.
 */
async function recordArchive(
  context: BackupJobContext,
  location: StoredLocation,
  archive: WrittenArchive,
): Promise<void> {
  try {
    await upsertArchive(context.db, {
      ...archive,
      locationId: location.id,
      isReadable: true,
      isKept: false,
    });
  } catch (error: unknown) {
    context.logger.warn(
      { location: location.name, err: error },
      'The new backup could not be noted in the catalog: a scan adds it',
    );
  }
}

/**
 * Keeps the room a location has left, once a backup was written and the old ones removed.
 *
 * @param context - The job's context.
 * @param location - The location.
 * @param session - The location, open.
 */
async function recordSpace(
  context: BackupJobContext,
  location: StoredLocation,
  session: LocationSession,
): Promise<void> {
  try {
    await writeLocationSpace(
      context.db,
      location.id,
      { freeBytes: await session.freeBytes(), totalBytes: await session.totalBytes() },
      context.now(),
    );
  } catch (error: unknown) {
    context.logger.warn({ location: location.name, err: error }, 'Could not note the room left');
  }
}

/**
 * Refuses to go on without the room it takes.
 *
 * @param context - The job's context.
 * @param bytes - What is about to be written to the data volume.
 * @throws {Error} When there is less.
 */
async function assertRoom(context: BackupJobContext, bytes: number): Promise<void> {
  // All of it: a machine short of room is better off with a backup than without.
  const room = await roomIn(context.backupsDir, 0);

  if (room !== null && room < bytes) {
    throw new Error(
      'Not enough room on the data volume to make the archive: what goes in it is gathered there first',
    );
  }
}

/**
 * Refuses a location that looks unplugged, before anything is written to it.
 *
 * @param context - The job's context.
 * @param location - The location.
 * @param session - The location, open.
 * @throws {Error} When it is empty and held backups.
 */
async function assertPluggedIn(
  context: BackupJobContext,
  location: StoredLocation,
  session: LocationSession,
): Promise<void> {
  // Not knowing what was there is no reason to go without a backup.
  const known = await readArchives(context.db, location.id).catch(() => []);
  // Nor is a list that cannot be read: writing says what is wrong.
  const listed = await session.list().catch(() => null);
  const problem = listed === null ? null : unpluggedProblem(location, listed.length, known.length);

  if (problem !== null) {
    throw new Error(problem);
  }
}

/**
 * Writes the archive to one location and trims it.
 *
 * @param context - The job's context.
 * @param location - The location.
 * @param archive - The archive, staged - or already in the system location.
 * @param prunes - Whether to trim the location by its retention.
 * @returns How it went.
 * @throws {Error} When the run was cancelled meanwhile: that is no failure of the location's.
 */
async function deliver(
  context: BackupJobContext,
  location: StoredLocation,
  archive: WrittenArchive,
  prunes: boolean,
): Promise<BackupDestination> {
  const startedAt = Date.now();

  try {
    const session = await openLocation(targetOf(location, context.secretsKey), context.open);

    try {
      // Opening it may have taken a while: a run cancelled meanwhile writes nothing.
      context.signal.throwIfAborted();
      await assertPluggedIn(context, location, session);

      let { bytes } = archive;

      if (location.kind === 'system') {
        // The archive is already on this volume.
        await rename(archive.path, path.join(context.backupsDir, archive.name));
      } else {
        bytes = await session.write(
          archive.name,
          createReadStream(archive.path, { highWaterMark: COPY_PIECE_BYTES }),
          context.signal,
        );
      }

      // Retention removes older archives next: never on the word of one that did not arrive whole.
      if (bytes !== archive.bytes) {
        // Under its own name it would be listed, and counted, as a backup.
        await session.remove(archive.name).catch(() => undefined);

        throw new Error(
          `The location holds ${String(bytes)} bytes of the archive instead of ${String(archive.bytes)}: it was not written whole`,
        );
      }

      await recordArchive(context, location, archive);

      let pruned = 0;
      let pruneError: string | null = null;

      // The archive is there: a clean-up that fails does not undo that.
      if (prunes) {
        try {
          pruned = await prune(context, session, location, archive.name);
        } catch (error: unknown) {
          pruneError = `Older backups could not be removed: ${errorMessage(error)}`;
          context.logger.warn(
            { location: location.name, err: error },
            'Older backups could not be removed',
          );
        }
      }

      await recordSpace(context, location, session);
      // The archive is there, noted or not.
      await recordLocationResult(context.db, location.id, { error: null }, context.now()).catch(
        (error: unknown) => {
          context.logger.warn({ location: location.name, err: error }, 'Could not note the backup');
        },
      );

      return {
        locationId: location.id,
        name: location.name,
        kind: location.kind,
        status: 'success',
        error: pruneError,
        bytes,
        durationMs: Date.now() - startedAt,
        pruned,
      };
    } finally {
      await session.close();
    }
  } catch (error: unknown) {
    if (context.signal.aborted) {
      throw error;
    }

    const message = errorMessage(error);

    context.logger.warn(
      { location: location.name, err: error },
      'A location did not take the backup',
    );
    await recordLocationResult(context.db, location.id, { error: message }, context.now()).catch(
      () => undefined,
    );

    return {
      locationId: location.id,
      name: location.name,
      kind: location.kind,
      status: 'failure',
      error: message,
      bytes: null,
      durationMs: Date.now() - startedAt,
      pruned: 0,
    };
  }
}

/**
 * Takes one backup.
 *
 * @param context - See {@link BackupJobContext}.
 * @param run - The run's id and the parts it takes.
 * @param run.runId - The run's id.
 * @param run.sections - The parts it takes.
 * @param run.prunes - Whether the locations are trimmed by their retention after: not before a
 * restore, which may be of an archive retention would remove.
 * @returns How it ended.
 */
export async function takeBackup(
  context: BackupJobContext,
  run: {
    readonly runId: string;
    readonly sections: readonly BackupSection[];
    readonly prunes: boolean;
  },
): Promise<BackupJobOutcome> {
  const createdAt = context.now();
  const archiveName = archiveNameFor(run.runId, createdAt);
  const staging = path.join(context.backupsDir, '.staging', run.runId);
  const sectionBytes: Record<string, number> = {};
  const destinations: BackupDestination[] = [];
  let archiveBytes: number | null = null;

  await mkdir(staging, { recursive: true, mode: 0o700 });

  try {
    context.progress('preparing');

    const locations = await readLocations(context.db, { onlyEnabled: true });

    if (locations.length === 0) {
      throw new Error('No backup location is enabled');
    }

    const hasHistory = run.sections.includes('history');
    const admin = connectAdmin(context.adminUrl);
    let facts;
    let exclusions: string[];

    try {
      facts = await databaseFacts(admin);
      exclusions = hasHistory ? [] : await historyExclusions(admin);
    } finally {
      await admin.end({ timeout: 5 });
    }

    const onDisk = await context.measureOnDisk();
    const folderBytes =
      onDisk.files.configuration +
      (run.sections.includes('packages') ? onDisk.files.packages : 0) +
      (run.sections.includes('containers') ? onDisk.files.containers : 0);
    // The containers' volumes are measured only by copying them: as large as they were last time.
    const lastVolumeBytes = run.sections.includes('containers')
      ? ((await readBackupHistory(context.db)).lastArchive?.sectionBytes['volumes'] ?? 0)
      : 0;
    const dumpEstimate =
      (onDisk.database.configuration + (hasHistory ? onDisk.database.history : 0)) * 0.5;

    // The dump and the volumes are there twice, gathered and packed; the folders once.
    await assertRoom(context, (dumpEstimate + lastVolumeBytes) * 2 + folderBytes);

    context.progress('dumping');

    const dumpPath = path.join(staging, DATABASE_ENTRY);

    await dumpDatabase(
      { binDir: context.pgBinDir },
      {
        url: context.adminUrl,
        output: dumpPath,
        jobs: dumpJobs(),
        excludeTableData: exclusions,
        signal: context.signal,
        /**
         * Notes that the dump is taken again, one table at a time.
         *
         * @param error - Why.
         */
        onRetry: (error: unknown): void => {
          context.logger.warn({ err: error }, 'The dump is taken again, one table at a time');
        },
      },
    );

    const dumpBytes = await directorySize(dumpPath);

    context.progress('packing');

    const volumesDir = path.join(staging, VOLUMES_ENTRY);

    await mkdir(volumesDir, { mode: 0o700 });

    const { volumes } = run.sections.includes('containers')
      ? await context.exportVolumes(
          path.relative(context.dataDir, volumesDir).split(path.sep).join('/'),
        )
      : { volumes: [] };
    const volumeBytes = volumes.reduce((sum, each) => sum + each.bytes, 0);

    // Known now, rather than guessed.
    await assertRoom(context, dumpBytes + volumeBytes + folderBytes);

    const folders = FILE_SECTIONS.filter((each) => run.sections.includes(each.section));
    const files = await Promise.all(
      folders.map(async (each) => ({
        section: each.section,
        path: each.path,
        bytes: await directorySize(path.join(context.dataDir, each.path)),
      })),
    );
    const databaseTotal =
      onDisk.database.configuration + (hasHistory ? onDisk.database.history : 0) || 1;
    /**
     * What a part's folders take.
     *
     * @param section - The part.
     * @returns The bytes.
     */
    const filesOf = (section: BackupSection): number =>
      files.filter((each) => each.section === section).reduce((sum, each) => sum + each.bytes, 0);

    // The dump holds both database parts: each is given its share of it, by what it takes on disk.
    const dumpShare = (dumpBytes * onDisk.database.configuration) / databaseTotal;

    sectionBytes['configuration'] = Math.round(dumpShare + filesOf('configuration'));
    sectionBytes['history'] = hasHistory
      ? Math.round((dumpBytes * onDisk.database.history) / databaseTotal)
      : 0;
    sectionBytes['packages'] = filesOf('packages');
    sectionBytes['containers'] = filesOf('containers') + volumeBytes;
    sectionBytes['volumes'] = volumeBytes;
    // What was on disk, which the next estimate scales from.
    sectionBytes['disk_database_configuration'] = onDisk.database.configuration;
    sectionBytes['disk_database_history'] = onDisk.database.history;
    sectionBytes['disk_files_configuration'] = onDisk.files.configuration;
    sectionBytes['disk_files_packages'] = onDisk.files.packages;
    sectionBytes['disk_files_containers'] = onDisk.files.containers;

    const manifest: ArchiveManifest = {
      format: 'nebulahome-backup',
      formatVersion: 2,
      runId: run.runId,
      createdAt: createdAt.toISOString(),
      platformVersion: context.platformVersion,
      sections: run.sections,
      schema: facts.schema,
      database: {
        postgresVersion: facts.postgresVersion,
        timescaledbVersion: facts.timescaledbVersion,
        historyIncluded: hasHistory,
        roles: facts.roles,
        bytes: dumpBytes,
        tableBytes: onDisk.database.configuration + (hasHistory ? onDisk.database.history : 0),
      },
      files: files.map((each) => ({ path: each.path, bytes: each.bytes })),
      volumes,
      sectionBytes: {
        configuration: sectionBytes['configuration'] ?? 0,
        history: sectionBytes['history'] ?? 0,
        packages: sectionBytes['packages'] ?? 0,
        containers: sectionBytes['containers'] ?? 0,
      },
      instanceKeys: context.instanceKeys,
    };

    const archivePath = path.join(staging, archiveName);

    archiveBytes = (
      await writeArchive({
        output: archivePath,
        stagingDir: staging,
        manifest,
        databaseDump: dumpPath,
        dataDir: context.dataDir,
        folders: folders.map((each) => each.path),
        volumesDir: volumes.length === 0 ? null : volumesDir,
        backupKey: context.key.key,
        keyId: context.key.keyId,
        signal: context.signal,
      })
    ).bytes;

    await rm(dumpPath, { recursive: true, force: true });
    await rm(volumesDir, { recursive: true, force: true });
    context.progress('uploading', 0, archiveBytes);

    // The dump went in as it was, compressed already; each folder and volume at what they all came
    // to, so the parts add up to the archive and the next estimate is of what it will be.
    const plainBytes = files.reduce((sum, each) => sum + each.bytes, 0) + volumeBytes;
    const ratio =
      plainBytes === 0 ? 1 : Math.min(1, Math.max(0, archiveBytes - dumpBytes) / plainBytes);

    sectionBytes['configuration'] = Math.round(dumpShare + filesOf('configuration') * ratio);
    sectionBytes['packages'] = Math.round(filesOf('packages') * ratio);
    sectionBytes['containers'] = Math.round((filesOf('containers') + volumeBytes) * ratio);

    // What the archive's own header says, which the catalog keeps.
    const written = {
      name: archiveName,
      bytes: archiveBytes,
      madeAt: createdAt,
      sections: run.sections,
      keyId: context.key.keyId,
      platformVersion: context.platformVersion,
      schemaVersion: manifest.schema.version,
      schemaHash: manifest.schema.latestHash,
      timescaledbVersion: manifest.database.timescaledbVersion,
    };
    const inSystem = path.join(context.backupsDir, archiveName);

    // The system one comes first (readLocations): a copy is safe before a share is asked for anything.
    for (const [index, location] of locations.entries()) {
      context.signal.throwIfAborted();
      destinations.push(
        // eslint-disable-next-line no-await-in-loop -- one location at a time: one upload's bandwidth.
        await deliver(
          context,
          location,
          { ...written, path: existsSync(inSystem) ? inSystem : archivePath },
          run.prunes,
        ),
      );
      context.progress('uploading', (index + 1) * archiveBytes, archiveBytes * locations.length);
    }

    const taken = destinations.filter((each) => each.status === 'success').length;

    return {
      status: taken === destinations.length ? 'success' : taken > 0 ? 'partial' : 'failure',
      archiveName,
      archiveBytes,
      sectionBytes,
      destinations,
      error: taken === 0 ? 'No location took the backup' : null,
    };
  } catch (error: unknown) {
    const isCancelled = context.signal.aborted;

    context.logger.error(
      { err: error },
      isCancelled ? 'The backup was cancelled' : 'The backup failed',
    );

    return {
      status: isCancelled ? 'cancelled' : 'failure',
      // A copy written before it was cancelled stays, and the catalog says which run made it.
      archiveName: destinations.some((each) => each.status === 'success') ? archiveName : null,
      archiveBytes,
      sectionBytes,
      destinations,
      error: isCancelled ? 'Cancelled' : errorMessage(error),
    };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/**
 * A destination, as the run's record stores it.
 *
 * @param destination - The destination.
 * @returns The JSON.
 */
export function destinationJson(destination: BackupDestination): JsonObject {
  return { ...destination };
}
