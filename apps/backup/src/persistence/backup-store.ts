/**
 * What the backup service reads and writes as its own role: the settings, the locations and
 * their outcome, and the runs.
 */
import { and, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';

import {
  backupFrequencySchema,
  backupRetentionSchema,
  backupScheduleSchema,
  backupSectionsSchema,
  type BACKUP_RUN_KINDS,
  type BACKUP_RUN_TRIGGERS,
  type BackupFrequency,
  type BackupLocationKind,
  type BackupRetention,
  type BackupRunStatus,
  type BackupSchedule,
  type BackupSection,
  type BackupSections,
  type JsonObject,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

const { backupArchives, backupLocations, backupRuns, settings } = schema.system;

/** The backup settings, validated. */
export type BackupSettings = {
  readonly isEnabled: boolean;
  readonly sections: BackupSections;
  readonly schedule: BackupSchedule;
  readonly frequency: BackupFrequency;
};

/** What the settings are when a row is missing or does not parse: backups off, the defaults. */
const FALLBACK: BackupSettings = {
  isEnabled: false,
  sections: { history: true, packages: true, containers: true },
  schedule: { mode: 'quietest', time: '03:00', timezone: 'UTC' },
  frequency: { mode: 'daily' },
};

/**
 * Reads the backup settings.
 *
 * @param db - The service's connection.
 * @returns The settings; the defaults for any that do not parse.
 */
export async function readBackupSettings(db: Database): Promise<BackupSettings> {
  const rows = await db
    .select({ key: settings.key, value: settings.value })
    .from(settings)
    .where(
      inArray(settings.key, [
        'backup.enabled',
        'backup.sections',
        'backup.schedule',
        'backup.frequency',
      ]),
    );
  /**
   * One setting's value.
   *
   * @param key - The setting.
   * @returns Its value, or undefined.
   */
  const value = (key: string): unknown => rows.find((row) => row.key === key)?.value;
  const enabled = value('backup.enabled');
  const sections = backupSectionsSchema.safeParse(value('backup.sections'));
  const schedule = backupScheduleSchema.safeParse(value('backup.schedule'));
  const frequency = backupFrequencySchema.safeParse(value('backup.frequency'));

  return {
    isEnabled: enabled === true,
    sections: sections.success ? sections.data : FALLBACK.sections,
    schedule: schedule.success ? schedule.data : FALLBACK.schedule,
    frequency: frequency.success ? frequency.data : FALLBACK.frequency,
  };
}

/**
 * The sections a backup with these settings takes.
 *
 * @param sections - The optional ones chosen.
 * @returns The configuration, and the optional ones chosen.
 */
export function sectionsOf(sections: BackupSections): BackupSection[] {
  return [
    'configuration',
    ...(sections.history ? (['history'] as const) : []),
    ...(sections.packages ? (['packages'] as const) : []),
    ...(sections.containers ? (['containers'] as const) : []),
  ];
}

/** A location as stored: its settings still sealed. */
export type StoredLocation = {
  readonly id: string;
  readonly name: string;
  readonly kind: BackupLocationKind;
  readonly config: JsonObject;
  readonly isEnabled: boolean;
  readonly retention: BackupRetention;

  /** When its archives were last listed from the location itself; null before the first time. */
  readonly scannedAt: Date | null;
};

/**
 * Reads the locations.
 *
 * @param db - The service's connection.
 * @param options - Which.
 * @param options.onlyEnabled - Only those enabled.
 * @returns The locations, the system one first.
 */
export async function readLocations(
  db: Database,
  options: { readonly onlyEnabled: boolean },
): Promise<StoredLocation[]> {
  const rows = await db
    .select()
    .from(backupLocations)
    .where(options.onlyEnabled ? eq(backupLocations.isEnabled, true) : undefined)
    .orderBy(sql`${backupLocations.kind} <> 'system'`, backupLocations.createdAt);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind as BackupLocationKind,
    config: row.config as JsonObject,
    isEnabled: row.isEnabled,
    retention: backupRetentionSchema.parse({ mode: row.retentionMode, value: row.retentionValue }),
    scannedAt: row.scannedAt,
  }));
}

/**
 * Reads one location.
 *
 * @param db - The service's connection.
 * @param id - Its id.
 * @returns It, or null when there is none.
 */
export async function readLocation(db: Database, id: string): Promise<StoredLocation | null> {
  const all = await readLocations(db, { onlyEnabled: false });

  return all.find((location) => location.id === id) ?? null;
}

/**
 * Records how a location took the last archive.
 *
 * @param db - The service's connection.
 * @param id - The location.
 * @param outcome - Success, or the error.
 * @param outcome.error - What went wrong, or null when nothing did.
 * @param at - When.
 */
export async function recordLocationResult(
  db: Database,
  id: string,
  outcome: { readonly error: string | null },
  at: Date,
): Promise<void> {
  await db
    .update(backupLocations)
    .set(
      outcome.error === null
        ? { lastResult: 'success', lastError: null, lastSuccessAt: at }
        : { lastResult: 'failure', lastError: outcome.error.slice(0, 4000) },
    )
    .where(eq(backupLocations.id, id));
}

/**
 * Clears a location's failure after a try that worked: it is no longer marked as not working.
 *
 * Only a failure is cleared; a location that last took a backup keeps saying so.
 *
 * @param db - The service's connection.
 * @param id - The location.
 */
export async function clearLocationFailure(db: Database, id: string): Promise<void> {
  await db
    .update(backupLocations)
    .set({ lastResult: null, lastError: null })
    .where(and(eq(backupLocations.id, id), eq(backupLocations.lastResult, 'failure')));
}

/**
 * Keeps the room a location had when it was last looked at.
 *
 * @param db - The service's connection.
 * @param id - The location.
 * @param space - What it said; null for what it cannot say (an FTP server).
 * @param space.freeBytes - The room left.
 * @param space.totalBytes - The size of the disk.
 * @param at - When.
 */
export async function writeLocationSpace(
  db: Database,
  id: string,
  space: { readonly freeBytes: number | null; readonly totalBytes: number | null },
  at: Date,
): Promise<void> {
  await db
    .update(backupLocations)
    .set({ freeBytes: space.freeBytes, totalBytes: space.totalBytes, spaceCheckedAt: at })
    .where(eq(backupLocations.id, id));
}

/**
 * Records that a location's archives were just listed from the location itself.
 *
 * @param db - The service's connection.
 * @param id - The location.
 * @param at - When.
 */
export async function markScanned(db: Database, id: string, at: Date): Promise<void> {
  await db.update(backupLocations).set({ scannedAt: at }).where(eq(backupLocations.id, id));
}

/** An archive in a location, as the catalog stores it. */
export type StoredArchive = {
  readonly locationId: string;
  readonly name: string;
  readonly bytes: number;
  readonly madeAt: Date;
  readonly sections: readonly BackupSection[];
  readonly keyId: string | null;
  readonly platformVersion: string | null;
  readonly schemaVersion: number | null;
  readonly schemaHash: string | null;
  readonly timescaledbVersion: string | null;
  readonly isReadable: boolean;
  readonly isKept: boolean;
};

/**
 * Reads a location's archives from the catalog: those that were there when it was last read.
 *
 * @param db - The service's connection.
 * @param locationId - The location.
 * @returns Its archives, newest first.
 */
export async function readArchives(db: Database, locationId: string): Promise<StoredArchive[]> {
  const rows = await db
    .select()
    .from(backupArchives)
    .where(and(eq(backupArchives.locationId, locationId), eq(backupArchives.isMissing, false)))
    .orderBy(desc(backupArchives.madeAt), desc(backupArchives.name));

  return rows.map((row) => ({
    locationId: row.locationId,
    name: row.name,
    bytes: row.bytes,
    madeAt: row.madeAt,
    sections: row.sections as BackupSection[],
    keyId: row.keyId,
    platformVersion: row.platformVersion,
    schemaVersion: row.schemaVersion,
    schemaHash: row.schemaHash,
    timescaledbVersion: row.timescaledbVersion,
    isReadable: row.isReadable,
    isKept: row.isKept,
  }));
}

/**
 * Finds the other locations that hold the same archives.
 *
 * Only what can be relied on when the owner deletes the one here: in a location read where it is
 * now - not one that moved, or was never read - there when it was read, readable, and as large.
 *
 * @param db - The service's connection.
 * @param archives - The archives: their names and sizes.
 * @param exceptLocationId - The location asking, which is not a copy of itself.
 * @returns For each name, the other locations that have it.
 */
export async function readCopies(
  db: Database,
  archives: readonly Pick<StoredArchive, 'name' | 'bytes'>[],
  exceptLocationId: string,
): Promise<Map<string, { locationId: string; locationName: string }[]>> {
  const copies = new Map<string, { locationId: string; locationName: string }[]>();
  const sizes = new Map(archives.map((archive) => [archive.name, archive.bytes]));

  if (sizes.size === 0) {
    return copies;
  }

  const rows = await db
    .select({
      name: backupArchives.name,
      bytes: backupArchives.bytes,
      locationId: backupArchives.locationId,
      locationName: backupLocations.name,
    })
    .from(backupArchives)
    .innerJoin(backupLocations, eq(backupLocations.id, backupArchives.locationId))
    .where(
      and(
        inArray(backupArchives.name, [...sizes.keys()]),
        ne(backupArchives.locationId, exceptLocationId),
        eq(backupArchives.isReadable, true),
        eq(backupArchives.isMissing, false),
        isNotNull(backupLocations.scannedAt),
      ),
    )
    .orderBy(backupLocations.name);

  for (const row of rows.filter((each) => each.bytes === sizes.get(each.name))) {
    copies.set(row.name, [
      ...(copies.get(row.name) ?? []),
      { locationId: row.locationId, locationName: row.locationName },
    ]);
  }

  return copies;
}

/**
 * Adds an archive to the catalog, or brings what is known of it up to date.
 *
 * Whether it is kept is not touched when it was there already: that is only ever the owner's
 * word, through {@link setArchiveKept}.
 *
 * @param db - The service's connection.
 * @param row - The archive.
 */
export async function upsertArchive(db: Database, row: StoredArchive): Promise<void> {
  const facts = {
    bytes: row.bytes,
    madeAt: row.madeAt,
    sections: [...row.sections],
    keyId: row.keyId,
    platformVersion: row.platformVersion,
    schemaVersion: row.schemaVersion,
    schemaHash: row.schemaHash,
    timescaledbVersion: row.timescaledbVersion,
    isReadable: row.isReadable,
    isMissing: false,
  };

  await db
    .insert(backupArchives)
    .values({ locationId: row.locationId, name: row.name, isKept: row.isKept, ...facts })
    .onConflictDoUpdate({
      target: [backupArchives.locationId, backupArchives.name],
      set: facts,
    });
}

/**
 * Removes archives from the catalog: they are gone from the location.
 *
 * @param db - The service's connection.
 * @param locationId - The location.
 * @param names - The archives' names.
 */
export async function deleteArchives(
  db: Database,
  locationId: string,
  names: readonly string[],
): Promise<void> {
  if (names.length === 0) {
    return;
  }

  await db
    .delete(backupArchives)
    .where(
      and(eq(backupArchives.locationId, locationId), inArray(backupArchives.name, [...names])),
    );
}

/**
 * Notes that archives are not where they were: gone from the catalog, but for the kept ones. Those
 * only go missing, and are kept still if they are found again - on a disk that was unplugged, or in
 * the folder a location was moved from by mistake.
 *
 * @param db - The service's connection.
 * @param locationId - The location.
 * @param names - The archives' names.
 */
export async function missArchives(
  db: Database,
  locationId: string,
  names: readonly string[],
): Promise<void> {
  if (names.length === 0) {
    return;
  }

  const gone = and(
    eq(backupArchives.locationId, locationId),
    inArray(backupArchives.name, [...names]),
  );

  await db.delete(backupArchives).where(and(gone, eq(backupArchives.isKept, false)));
  await db.update(backupArchives).set({ isMissing: true }).where(gone);
}

/**
 * Forgets every archive of a location, the kept ones that are missing too: the owner's word that it
 * was emptied.
 *
 * @param db - The service's connection.
 * @param locationId - The location.
 */
export async function forgetArchives(db: Database, locationId: string): Promise<void> {
  await db.delete(backupArchives).where(eq(backupArchives.locationId, locationId));
}

/**
 * Keeps an archive, or lets retention have it again.
 *
 * @param db - The service's connection.
 * @param locationId - The location.
 * @param name - The archive's name.
 * @param isKept - Whether retention leaves it alone.
 * @returns False when the catalog has no such archive.
 */
export async function setArchiveKept(
  db: Database,
  locationId: string,
  name: string,
  isKept: boolean,
): Promise<boolean> {
  const rows = await db
    .update(backupArchives)
    .set({ isKept })
    .where(and(eq(backupArchives.locationId, locationId), eq(backupArchives.name, name)))
    .returning({ name: backupArchives.name });

  return rows.length > 0;
}

/**
 * Reads the names of a location's kept archives, the missing ones too: found again, they are kept.
 *
 * @param db - The service's connection.
 * @param locationId - The location.
 * @returns Their names.
 */
export async function readKeptNames(db: Database, locationId: string): Promise<Set<string>> {
  const rows = await db
    .select({ name: backupArchives.name })
    .from(backupArchives)
    .where(and(eq(backupArchives.locationId, locationId), eq(backupArchives.isKept, true)));

  return new Set(rows.map((row) => row.name));
}

/** Where an archive came from, as its run says. */
export type ArchiveOrigin =
  | {
      readonly kind: 'backup';
      readonly trigger: (typeof BACKUP_RUN_TRIGGERS)[number];
      readonly requestedBy: { readonly id: string; readonly username: string } | null;
    }
  | {
      readonly kind: 'upload';
      readonly requestedBy: { readonly id: string; readonly username: string } | null;
    };

/**
 * Finds out where archives came from: the newest backup or upload run that wrote each name.
 *
 * Who asked is the name the run kept at the time (`source.requestedBy`): this service's role
 * cannot read the users, and a name that changed since is not worth a join.
 *
 * @param db - The service's connection.
 * @param names - The archives' names.
 * @returns The origin of each name that has a run; a name without one was made elsewhere.
 */
export async function readOrigins(
  db: Database,
  names: readonly string[],
): Promise<Map<string, ArchiveOrigin>> {
  const origins = new Map<string, ArchiveOrigin>();

  if (names.length === 0) {
    return origins;
  }

  const rows = await db
    .selectDistinctOn([backupRuns.archiveName], {
      name: backupRuns.archiveName,
      kind: backupRuns.kind,
      trigger: backupRuns.trigger,
      requestedBy: backupRuns.requestedBy,
      source: backupRuns.source,
    })
    .from(backupRuns)
    .where(
      and(
        inArray(backupRuns.archiveName, [...names]),
        inArray(backupRuns.kind, ['backup', 'upload']),
      ),
    )
    .orderBy(backupRuns.archiveName, desc(backupRuns.startedAt));

  for (const row of rows) {
    const username = (row.source as { requestedByName?: unknown } | null)?.requestedByName;
    const requestedBy =
      row.requestedBy !== null && typeof username === 'string'
        ? { id: row.requestedBy, username }
        : null;

    if (row.name !== null) {
      origins.set(
        row.name,
        row.kind === 'upload'
          ? { kind: 'upload', requestedBy }
          : {
              kind: 'backup',
              trigger: row.trigger as (typeof BACKUP_RUN_TRIGGERS)[number],
              requestedBy,
            },
      );
    }
  }

  return origins;
}

/** A run's opening facts. */
export type NewRun = {
  readonly kind: (typeof BACKUP_RUN_KINDS)[number];
  readonly trigger: (typeof BACKUP_RUN_TRIGGERS)[number];
  readonly sections: readonly BackupSection[];
  readonly requestedBy: string | null;
  readonly scheduledFor: Date | null;
  readonly source?: JsonObject | undefined;
};

/**
 * Records a run as started.
 *
 * @param db - The service's connection.
 * @param run - What it is.
 * @returns Its id.
 */
export async function startRun(db: Database, run: NewRun): Promise<string> {
  const [row] = await db
    .insert(backupRuns)
    .values({
      kind: run.kind,
      trigger: run.trigger,
      sections: [...run.sections],
      requestedBy: run.requestedBy,
      scheduledFor: run.scheduledFor,
      source: run.source ?? null,
    })
    .returning({ id: backupRuns.id });

  if (row === undefined) {
    throw new Error('The run was not recorded');
  }

  return row.id;
}

/** How a run ended. */
export type RunOutcome = {
  readonly status: Exclude<BackupRunStatus, 'running'>;

  /** What an upload found its archive holds: known only once its header was read. */
  readonly sections?: readonly BackupSection[];
  readonly archiveName?: string | null;
  readonly archiveBytes?: number | null;
  readonly sectionBytes?: Readonly<Record<string, number>>;
  readonly keyId?: string | null;
  readonly destinations?: readonly JsonObject[];
  readonly error?: string | null;
};

/**
 * Records how a run ended.
 *
 * @param db - The service's connection.
 * @param id - The run.
 * @param outcome - How it ended.
 * @param at - When.
 */
export async function finishRun(
  db: Database,
  id: string,
  outcome: RunOutcome,
  at: Date,
): Promise<void> {
  await db
    .update(backupRuns)
    .set({
      status: outcome.status,
      finishedAt: at,
      ...(outcome.sections === undefined ? {} : { sections: [...outcome.sections] }),
      ...(outcome.archiveName === undefined ? {} : { archiveName: outcome.archiveName }),
      ...(outcome.archiveBytes === undefined ? {} : { archiveBytes: outcome.archiveBytes }),
      ...(outcome.sectionBytes === undefined ? {} : { sectionBytes: { ...outcome.sectionBytes } }),
      ...(outcome.keyId === undefined ? {} : { keyId: outcome.keyId }),
      ...(outcome.destinations === undefined ? {} : { destinations: [...outcome.destinations] }),
      ...(outcome.error === undefined ? {} : { error: outcome.error?.slice(0, 4000) ?? null }),
    })
    .where(eq(backupRuns.id, id));
}

/**
 * Marks the runs a previous process left running as interrupted.
 *
 * @param db - The service's connection.
 * @param at - When.
 * @returns Them.
 */
export async function interruptLeftoverRuns(
  db: Database,
  at: Date,
): Promise<{ readonly id: string; readonly kind: string }[]> {
  return db
    .update(backupRuns)
    .set({ status: 'interrupted', finishedAt: at, error: 'The backup service stopped during it' })
    .where(eq(backupRuns.status, 'running'))
    .returning({ id: backupRuns.id, kind: backupRuns.kind });
}

/** What the last backups say about the next one. */
export type BackupHistory = {
  /** The last backup that made an archive. */
  readonly lastArchive: {
    readonly runId: string;
    readonly status: BackupRunStatus;
    readonly archiveBytes: number | null;
    readonly finishedAt: Date | null;
    readonly sectionBytes: Readonly<Record<string, number>>;
    readonly sections: readonly BackupSection[];
  } | null;

  /** When the last backup of any kind started. */
  readonly lastStartedAt: Date | null;

  /** When the last scheduled backup started, for the quiet time in use. */
  readonly lastScheduledAt: Date | null;

  /** How long the last successful backups took, in minutes. */
  readonly recentDurationsMinutes: readonly number[];
};

/**
 * Reads what the last backups say about the next one.
 *
 * @param db - The service's connection.
 * @returns The history.
 */
export async function readBackupHistory(db: Database): Promise<BackupHistory> {
  const recent = await db
    .select()
    .from(backupRuns)
    .where(eq(backupRuns.kind, 'backup'))
    .orderBy(desc(backupRuns.startedAt))
    .limit(20);
  const last = recent.find(
    (run) => run.archiveBytes !== null && (run.status === 'success' || run.status === 'partial'),
  );

  return {
    lastArchive:
      last === undefined
        ? null
        : {
            runId: last.id,
            status: last.status as BackupRunStatus,
            archiveBytes: last.archiveBytes,
            finishedAt: last.finishedAt,
            sectionBytes: last.sectionBytes as Record<string, number>,
            sections: last.sections as BackupSection[],
          },
    lastStartedAt: recent[0]?.startedAt ?? null,
    lastScheduledAt: recent.find((run) => run.trigger === 'schedule')?.startedAt ?? null,
    recentDurationsMinutes: recent
      .filter((run) => run.status === 'success' && run.finishedAt !== null)
      .slice(0, 5)
      .map((run) => ((run.finishedAt?.getTime() ?? 0) - run.startedAt.getTime()) / 60_000),
  };
}
