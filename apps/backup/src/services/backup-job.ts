/**
 * Taking one backup: the database dumped, the folders and the dump packed and encrypted into one
 * archive, and the archive written to every enabled location, each then trimmed by its retention.
 *
 * The archive is made once, in `backups/.staging/<run>/` on the data volume, and read from there
 * by every location; the system location, when enabled, then takes it by a rename - on the same
 * volume, so the largest copy is never made. A location that fails does not stop the others: the
 * run is then `partial`, and the location says why on the Backup page.
 *
 * When the backup takes the containers, their named volumes are copied by the supervisor, which
 * alone reaches Docker, into `volumes/` of the same staging folder, and packed with the rest. A
 * copy that fails fails the backup: an archive without them would restore the containers empty.
 * Left out, the archive has neither their folders nor their volumes, and a restore leaves both
 * as they are.
 */
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat, statfs } from 'node:fs/promises';
import path from 'node:path';

import {
  errorMessage,
  type BackupDestination,
  type BackupPhase,
  type BackupRetention,
  type BackupRunStatus,
  type BackupSection,
  type JsonObject,
  type VolumesExportReply,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import {
  FILE_SECTIONS,
  VOLUMES_ENTRY,
  writeArchive,
  type ArchiveManifest,
} from '../archive/archive.js';
import { connectAdmin, databaseFacts, historyExclusions } from '../database/admin.js';
import { dumpDatabase } from '../database/pg-tools.js';
import { archiveNameFor } from '../domain/archive-name.js';
import { archivesToRemove } from '../domain/retention.js';
import type { BackupKey } from '../key/backup-key.js';
import {
  readLocations,
  recordLocationResult,
  type StoredLocation,
} from '../persistence/backup-store.js';
import { directorySize } from '../persistence/directory-size.js';
import { openFolder } from '../transports/filesystem.js';
import { openLocation, targetOf, type OpenDependencies } from '../transports/open-location.js';
import type { LocationSession } from '../transports/session.js';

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

/**
 * Removes what a location's retention no longer keeps.
 *
 * @param session - The location, open.
 * @param retention - What it keeps.
 * @param justWritten - The archive this run wrote.
 * @param now - When.
 * @returns How many were removed.
 */
async function prune(
  session: LocationSession,
  retention: BackupRetention,
  justWritten: string,
  now: Date,
): Promise<number> {
  const names = (await session.list()).map((file) => file.name);
  const doomed = archivesToRemove(names, retention, now, justWritten);

  for (const name of doomed) {
    // eslint-disable-next-line no-await-in-loop -- one at a time, on one connection.
    await session.remove(name);
  }

  return doomed.length;
}

/**
 * Writes the archive to one location and trims it.
 *
 * @param context - The job's context.
 * @param location - The location.
 * @param archive - The archive, staged.
 * @param archive.path - Where it is.
 * @param archive.name - Its name.
 * @param archive.bytes - Its size.
 * @param prunes - Whether to trim the location by its retention.
 * @returns How it went.
 */
async function deliver(
  context: BackupJobContext,
  location: StoredLocation,
  archive: { readonly path: string; readonly name: string; readonly bytes: number },
  prunes: boolean,
): Promise<BackupDestination> {
  const startedAt = Date.now();

  try {
    const session = await openLocation(targetOf(location, context.secretsKey), context.open);

    try {
      const bytes = await session.write(
        archive.name,
        createReadStream(archive.path),
        context.signal,
      );

      // Retention removes older archives next: never on the word of one that did not arrive whole.
      if (bytes !== archive.bytes) {
        throw new Error(
          `The location holds ${String(bytes)} bytes of the archive instead of ${String(archive.bytes)}: it was not written whole`,
        );
      }

      let pruned = 0;
      let pruneError: string | null = null;

      // The archive is there: a clean-up that fails does not undo that.
      if (prunes) {
        try {
          pruned = await prune(session, location.retention, archive.name, context.now());
        } catch (error: unknown) {
          pruneError = `Older backups could not be removed: ${errorMessage(error)}`;
          context.logger.warn(
            { location: location.name, err: error },
            'Older backups could not be removed',
          );
        }
      }

      await recordLocationResult(context.db, location.id, { error: null }, context.now());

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
    const expected =
      (onDisk.database.configuration + (hasHistory ? onDisk.database.history : 0)) * 0.5 +
      onDisk.files.configuration +
      (run.sections.includes('packages') ? onDisk.files.packages : 0) +
      (run.sections.includes('containers') ? onDisk.files.containers : 0);
    const room = await statfs(context.backupsDir).catch(() => null);

    if (room !== null && room.bavail * room.bsize < expected * 2) {
      throw new Error(
        'Not enough room on the data volume to make the archive: it needs about twice its size',
      );
    }

    context.progress('dumping');

    const dumpPath = path.join(staging, 'database.pgdump');

    await dumpDatabase(
      { binDir: context.pgBinDir },
      {
        url: context.adminUrl,
        output: dumpPath,
        excludeTableData: exclusions,
        signal: context.signal,
      },
    );

    const dumpBytes = (await stat(dumpPath)).size;

    context.progress('packing');

    const volumesDir = path.join(staging, VOLUMES_ENTRY);

    await mkdir(volumesDir, { mode: 0o700 });

    const { volumes } = run.sections.includes('containers')
      ? await context.exportVolumes(
          path.relative(context.dataDir, volumesDir).split(path.sep).join('/'),
        )
      : { volumes: [] };
    const volumeBytes = volumes.reduce((sum, each) => sum + each.bytes, 0);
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
    sectionBytes['configuration'] = Math.round(
      (dumpBytes * onDisk.database.configuration) / databaseTotal + filesOf('configuration'),
    );
    sectionBytes['history'] = hasHistory
      ? Math.round((dumpBytes * onDisk.database.history) / databaseTotal)
      : 0;
    sectionBytes['packages'] = filesOf('packages');
    sectionBytes['containers'] = filesOf('containers') + volumeBytes;
    // What was on disk, which the next estimate scales from.
    sectionBytes['disk_database_configuration'] = onDisk.database.configuration;
    sectionBytes['disk_database_history'] = onDisk.database.history;
    sectionBytes['disk_files_configuration'] = onDisk.files.configuration;
    sectionBytes['disk_files_packages'] = onDisk.files.packages;
    sectionBytes['disk_files_containers'] = onDisk.files.containers;

    const manifest: ArchiveManifest = {
      format: 'nebulahome-backup',
      formatVersion: 1,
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

    await rm(dumpPath, { force: true });
    await rm(volumesDir, { recursive: true, force: true });
    context.progress('uploading', 0, archiveBytes);

    const destinations: BackupDestination[] = [];
    const remote = locations.filter((location) => location.kind !== 'system');
    const system = locations.find((location) => location.kind === 'system');

    for (const [index, location] of remote.entries()) {
      destinations.push(
        // eslint-disable-next-line no-await-in-loop -- one location at a time: one upload's bandwidth.
        await deliver(
          context,
          location,
          { path: archivePath, name: archiveName, bytes: archiveBytes },
          run.prunes,
        ),
      );
      context.progress('uploading', (index + 1) * archiveBytes, archiveBytes * locations.length);
    }

    if (system !== undefined) {
      // Last, by a rename: the archive is already on this volume.
      const startedAt = Date.now();

      try {
        await rename(archivePath, path.join(context.backupsDir, archiveName));

        const session = await openFolder(context.backupsDir);
        const pruned = run.prunes
          ? await prune(session, system.retention, archiveName, context.now())
          : 0;

        await recordLocationResult(context.db, system.id, { error: null }, context.now());
        destinations.push({
          locationId: system.id,
          name: system.name,
          kind: 'system',
          status: 'success',
          error: null,
          bytes: archiveBytes,
          durationMs: Date.now() - startedAt,
          pruned,
        });
      } catch (error: unknown) {
        await recordLocationResult(
          context.db,
          system.id,
          { error: errorMessage(error) },
          context.now(),
        );
        destinations.push({
          locationId: system.id,
          name: system.name,
          kind: 'system',
          status: 'failure',
          error: errorMessage(error),
          bytes: null,
          durationMs: Date.now() - startedAt,
          pruned: 0,
        });
      }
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
      archiveName: null,
      archiveBytes,
      sectionBytes,
      destinations: [],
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
