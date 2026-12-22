/**
 * The backup service: its schedule, the one run it does at a time, and everything it answers.
 *
 * One run at a time - a backup, a restore or an upload - and a second is refused while one runs, or
 * while an archive is being deleted; a backup whose time came meanwhile is taken after. The schedule
 * is rebuilt whenever the settings change (`svc.backup.reload`, sent by `api`), at start,
 * and once a day just after midnight, when core has learned the quietest time again
 * (`sensor.system_quiet_time`). A backup the machine was off for is taken a few minutes after it starts again.
 */
import { existsSync } from 'node:fs';
import { access, constants, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { Cron } from 'croner';

import type { BusClient, BusSubscription } from '@nebulahome/bus';
import { resolveDataLayout, roomIn } from '@nebulahome/config';
import {
  canReusePassword,
  ConfigurationError,
  ConflictError,
  DeviceUnavailableError,
  errorMessage,
  NotFoundError,
  SUPERVISOR_METHODS,
  SUPERVISOR_SERVICE,
  supervisorAcknowledgementSchema,
  volumesExportReplySchema,
  volumesImportReplySchema,
  ValidationError,
  busSubjects,
  isSameBackupTarget,
  localPathProblem,
  type BackupArchive,
  type BackupArchiveList,
  type BackupBrowseResult,
  type BackupInspection,
  type BackupKeyFile,
  type BackupLocationTest,
  type BackupLocationTestResult,
  type BackupPhase,
  type BackupRunStatus,
  type BackupStatus,
  type JsonObject,
  type MaintenanceState,
  type QuietTime,
} from '@nebulahome/contracts';
import {
  openSecret,
  openSecrets,
  readQuietTime,
  recordSystemAudit,
  sealSecret,
  type Database,
} from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { adminDatabaseUrl, type BackupConfig } from './config.js';
import { parseArchiveName } from './domain/archive-name.js';
import { cronPatternFor, isBackupOwed } from './domain/schedule.js';
import { loadBackupKey, loadFormerKeys, parseKeyFile, type BackupKey } from './key/backup-key.js';
import {
  clearLocationFailure,
  deleteArchives,
  finishRun,
  interruptLeftoverRuns,
  readArchives,
  readBackupHistory,
  readBackupSettings,
  readLocation,
  sectionsOf,
  setArchiveKept,
  startRun,
  writeLocationSpace,
  type BackupSettings,
  type NewRun,
  type StoredLocation,
} from './persistence/backup-store.js';
import { takeBackup, destinationJson, type BackupJobOutcome } from './services/backup-job.js';
import {
  archiveViews,
  inspectArchive,
  listArchives,
  placeOf,
  unpluggedProblem,
  type CatalogContext,
  type ScanProblem,
} from './services/catalog.js';
import {
  DOWNLOAD_SWEEP_MS,
  emptyDownloads,
  releaseDownload,
  stageDownload,
  sweepDownloads,
} from './services/downloads.js';
import {
  EstimateCache,
  estimateSections,
  measureOnDisk,
  type OnDisk,
} from './services/estimates.js';
import { checkLocation } from './services/location-test.js';
import {
  recordRestore,
  restoreArchive,
  type InstanceKeys,
  type RestoreOutcome,
} from './services/restore-job.js';
import { S6Services } from './services/s6-services.js';
import { ingestArchive } from './services/upload-job.js';
import { mountProblem } from './transports/mount.js';
import {
  openLocation,
  targetOf,
  type LocationTarget,
  type OpenDependencies,
} from './transports/open-location.js';

/**
 * How long the supervisor has to stop or start the containers that keep their data in the data
 * directory: one at a time, each given up to 20 s to stop. One that is away answers at once.
 */
const SUPERVISOR_TIMEOUT_MS = 300_000;

/** How long the supervisor has to copy the named volumes out or back: they can be gigabytes. */
const VOLUMES_TIMEOUT_MS = 2 * 60 * 60 * 1000;
/** The most folders the folder picker lists at once. */
const BROWSE_LIMIT = 500;

/** The phases during which `api` answers 503: the database is about to change under it. */
const MAINTENANCE_PHASES: readonly BackupPhase[] = [
  'restoring_database',
  'reconciling',
  'switching',
  'starting_services',
  'finishing',
];

/** The run in progress. */
type ActiveRun = {
  readonly runId: string;
  readonly kind: 'backup' | 'restore' | 'upload';
  readonly startedAt: Date;
  readonly abort: AbortController;
  phase: BackupPhase;
  bytesDone: number;
  bytesTotal: number | null;
};

/** Who asked for a run, as the bus carries it. */
type Requester = { readonly id: string; readonly username: string };

/**
 * What a run records of who asked. The user's name goes with it: this service's role cannot read
 * the users, and the catalog says "uploaded by" from the run.
 *
 * @param requestedBy - Who asked.
 * @returns The run's `source`, or none for a run nobody asked for.
 */
function sourceOf(requestedBy: Requester | null): JsonObject | undefined {
  return requestedBy === null ? undefined : { requestedByName: requestedBy.username };
}

/** What the service needs. */
export type BackupServiceOptions = {
  readonly config: BackupConfig;
  readonly db: Database;
  readonly client: BusClient;
  readonly logger: PlatformLogger;
  readonly now?: () => Date;
};

/** The state of no maintenance, and no restore to speak of. */
const NORMAL: MaintenanceState = {
  state: 'normal',
  runId: null,
  phase: null,
  percent: null,
  outcome: null,
  message: null,
  tokensInvalidBefore: null,
};

/** The backup service. */
export class BackupService {
  readonly #config: BackupConfig;
  readonly #db: Database;
  readonly #client: BusClient;
  readonly #logger: PlatformLogger;
  readonly #now: () => Date;
  readonly #layout: ReturnType<typeof resolveDataLayout>;
  readonly #s6Services: S6Services;
  readonly #estimates = new EstimateCache();

  /** The instance keys: the start's, or those of the archive restored since. */
  #instanceKeys: InstanceKeys;
  #key: BackupKey | null = null;

  /** The keys it had before a restore gave it another's, by id. */
  #formerKeys = new Map<string, Buffer>();
  #settings: BackupSettings | null = null;
  #quietTime: QuietTime | null = null;
  #jobs: Cron[] = [];
  #catchUp: NodeJS.Timeout | null = null;
  #sweep: NodeJS.Timeout | null = null;
  #active: ActiveRun | null = null;

  /** Whether the one lock is taken: from before its run is recorded, or by a delete, without one. */
  #isLocked = false;
  #isStopped = false;

  /** How many times the schedule was asked to be rebuilt: only the last one does. */
  #reloads = 0;
  #maintenance: MaintenanceState = NORMAL;
  #subscriptions: BusSubscription[] = [];

  /**
   * The locations being read now, by id and place: everybody who asks meanwhile gets the same
   * answer, but not who asks after one moved.
   */
  readonly #scans = new Map<string, Promise<BackupArchiveList>>();

  /** What was wrong with each location when it was last read, said until a look finds it well. */
  readonly #scanProblems = new Map<string, ScanProblem>();

  /**
   * @param options - See {@link BackupServiceOptions}.
   */
  public constructor(options: BackupServiceOptions) {
    this.#config = options.config;
    this.#db = options.db;
    this.#client = options.client;
    this.#logger = options.logger;
    this.#now = options.now ?? ((): Date => new Date());
    this.#layout = resolveDataLayout(options.config);
    this.#s6Services = new S6Services(options.config.BACKUP_SERVICE_DIR);
    this.#instanceKeys = {
      secretsKey: options.config.NEBULA_SECRETS_KEY.toLowerCase(),
      totpKey: options.config.API_TOTP_ENCRYPTION_KEY?.toLowerCase() ?? null,
    };
  }

  /**
   * The key the secrets in the database are sealed with.
   *
   * @returns The key.
   */
  get #secretsKey(): Buffer {
    return Buffer.from(this.#instanceKeys.secretsKey, 'hex');
  }

  /**
   * The key, once loaded.
   *
   * @returns The key.
   * @throws {Error} Before `start` loaded it.
   */
  get #backupKey(): BackupKey {
    if (this.#key === null) {
      throw new Error('The backup key is not loaded yet');
    }

    return this.#key;
  }

  /**
   * The backup keys the installation has: its own, and those it had before.
   *
   * @param keyId - The key's id.
   * @returns The key, or null when it is not one of them.
   */
  readonly #keyFor = (keyId: string): Buffer | null =>
    keyId === this.#backupKey.keyId ? this.#backupKey.key : (this.#formerKeys.get(keyId) ?? null);

  /**
   * Starts: the key, what a previous process left behind, the schedule.
   *
   * @param subscriptions - The bus methods, started by the caller once this is ready.
   */
  public async start(subscriptions: () => BusSubscription[]): Promise<void> {
    const key = await loadBackupKey({
      secretsDir: this.#layout.secrets,
      environmentKey: this.#config.NEBULA_BACKUP_KEY,
      now: this.#now,
    });

    this.#key = key;
    this.#formerKeys = await loadFormerKeys(this.#layout.secrets);

    if (key.isNew) {
      this.#logger.info(
        { keyId: key.keyId },
        'Generated the backup key: download it from Settings, Backup',
      );
    }

    const interrupted = await interruptLeftoverRuns(this.#db, this.#now());

    if (interrupted.length > 0) {
      this.#logger.warn(
        { runs: interrupted.length },
        'Runs a previous process left unfinished were marked interrupted',
      );
    }

    const staging = path.join(this.#layout.backups, '.staging');
    const cut = interrupted.find((run) => run.kind === 'restore');

    for (const entry of await readdir(staging).catch(() => [])) {
      const kept = path.join(staging, entry, 'previous');

      // What a restore replaced and could not put back: the owner's way back, never removed here.
      if (existsSync(kept)) {
        this.#logger.warn(
          { folder: kept },
          'A restore that was not undone left the folders it replaced here: they are kept',
        );
        continue;
      }

      // eslint-disable-next-line no-await-in-loop -- a handful of folders.
      await rm(path.join(staging, entry), { recursive: true, force: true });
    }

    // Staged for a download before this start: nobody is left to fetch them.
    await emptyDownloads(this.#layout.transfersOut);
    this.#sweep = setInterval(() => {
      void sweepDownloads(this.#layout.transfersOut, this.#now()).catch((error: unknown) => {
        this.#logger.warn({ err: error }, 'Could not sweep the staged downloads');
      });
    }, DOWNLOAD_SWEEP_MS);
    this.#sweep.unref();

    await this.reload();
    this.#subscriptions = subscriptions();

    // Whoever waits on that restore - the page that started it, `api` that answers for it - would
    // wait for ever: only the process that is gone could have said how it ended.
    if (cut !== undefined) {
      const kept = path.join(staging, `restore-${cut.id}`, 'previous');
      const isSwitched = existsSync(kept);

      this.#announce({
        ...NORMAL,
        runId: cut.id,
        outcome: isSwitched ? 'manual' : 'failed',
        message: isSwitched
          ? `The backup service stopped while it switched to the restored data: the folders it replaced are in ${kept}`
          : 'The backup service stopped during the restore, before anything was changed',
      });
    }
  }

  /** Stops the schedule and whatever backup is running. */
  public stop(): void {
    this.#isStopped = true;

    for (const subscription of this.#subscriptions) {
      subscription.unsubscribe();
    }

    this.#subscriptions = [];
    this.#stopJobs();

    if (this.#sweep !== null) {
      clearInterval(this.#sweep);
      this.#sweep = null;
    }

    // A restore past the point of no return is never stopped from here.
    if (this.#active !== null && this.#active.kind !== 'restore') {
      this.#active.abort.abort();
    }
  }

  /** Stops the schedule's jobs and the pending catch-up. */
  #stopJobs(): void {
    for (const job of this.#jobs) {
      job.stop();
    }

    this.#jobs = [];

    if (this.#catchUp !== null) {
      clearTimeout(this.#catchUp);
      this.#catchUp = null;
    }
  }

  /**
   * Reads the settings again, learns the quietest time again, and rebuilds the schedule.
   */
  public async reload(): Promise<void> {
    this.#reloads += 1;

    const turn = this.#reloads;
    /**
     * Whether this is over: the service stopped while it was read - a run that ends then asks for
     * this - or the settings are being read again, and two would leave a missed backup due twice.
     *
     * @returns True when it is.
     */
    const isOver = (): boolean => this.#isStopped || turn !== this.#reloads;
    const settings = await readBackupSettings(this.#db);
    const quietTime = await this.#learnQuietTime(settings);

    if (isOver()) {
      return;
    }

    this.#settings = settings;
    this.#quietTime = quietTime;
    this.#stopJobs();

    const timezone = this.#effectiveTimezone(settings);

    // Once a day, just after midnight, when core has learned the quietest time again.
    this.#jobs.push(
      new Cron('5 0 * * *', { timezone, protect: true }, () => {
        void this.reload().catch((error: unknown) => {
          this.#logger.error({ err: error }, 'Could not rebuild the backup schedule');
        });
      }),
    );

    if (!settings.isEnabled) {
      this.#logger.info('Backups are off');

      return;
    }

    const time = this.#effectiveTime(settings);
    const job = new Cron(
      cronPatternFor(settings.frequency, time),
      { timezone, protect: true },
      (self: Cron) => {
        void this.#startRun('schedule', null, self.currentRun()).catch((error: unknown) => {
          this.#logger.error({ err: error }, 'The scheduled backup did not start');
        });
      },
    );

    this.#jobs.push(job);
    this.#logger.info(
      { time, timezone, nextRunAt: job.nextRun()?.toISOString() ?? null },
      'Backups scheduled',
    );

    const previous = job.previousRuns(1)[0] ?? null;
    const history = await readBackupHistory(this.#db);

    if (isOver()) {
      return;
    }

    if (isBackupOwed(previous, history.lastStartedAt) && history.lastStartedAt !== null) {
      this.#catchUp = setTimeout(() => {
        this.#catchUp = null;
        void this.#startRun('catch_up', null, previous).catch((error: unknown) => {
          this.#logger.error({ err: error }, 'The missed backup did not start');
        });
      }, this.#config.BACKUP_CATCH_UP_DELAY_MS);
    }
  }

  /**
   * The time of day backups start at, by the settings.
   *
   * @param settings - The settings.
   * @returns `HH:MM`.
   */
  #effectiveTime(settings: BackupSettings): string {
    return settings.schedule.mode === 'fixed' || this.#quietTime === null
      ? settings.schedule.time
      : this.#quietTime.time;
  }

  /**
   * The zone that time is in: the house's for the quietest time, which core learns in it.
   *
   * @param settings - The settings.
   * @returns An IANA zone.
   */
  #effectiveTimezone(settings: BackupSettings): string {
    return settings.schedule.mode === 'fixed'
      ? settings.schedule.timezone
      : (this.#quietTime?.timezone ?? settings.schedule.timezone);
  }

  /**
   * Reads the quietest time core learned (`sensor.system_quiet_time`).
   *
   * @param settings - The settings.
   * @returns What was learned; the schedule's own time, unavailable, when it cannot be read.
   */
  async #learnQuietTime(settings: BackupSettings): Promise<QuietTime> {
    const quiet = await readQuietTime(this.#db).catch((error: unknown) => {
      this.#logger.warn({ err: error }, 'Could not read the quietest time');

      return null;
    });

    return (
      quiet ?? {
        state: 'unavailable',
        time: settings.schedule.time,
        quietFrom: null,
        quietTo: null,
        daysOfData: 0,
        daysNeeded: 3,
        profile: [],
        reason: 'The quietest time has not been learned yet',
      }
    );
  }

  /**
   * What opening a location needs.
   *
   * @returns The folders, the mount root and the timeout.
   */
  get #openDependencies(): OpenDependencies {
    return {
      systemDirectory: this.#layout.backups,
      dataDirectory: this.#layout.root,
      mountRoot: this.#config.BACKUP_MOUNT_ROOT,
      timeoutMs: this.#config.BACKUP_LOCATION_TIMEOUT_MS,
      logger: this.#logger,
    };
  }

  /**
   * Counts what is on disk, at most every ten minutes.
   *
   * @returns What the parts take.
   */
  async #onDisk(): Promise<OnDisk> {
    return this.#estimates.onDisk(
      async () => measureOnDisk(adminDatabaseUrl(this.#config), this.#layout.root),
      this.#now().getTime(),
    );
  }

  /**
   * The service's state.
   *
   * @returns See {@link BackupStatus}.
   */
  public async status(): Promise<BackupStatus> {
    const settings = this.#settings ?? (await readBackupSettings(this.#db));
    const history = await readBackupHistory(this.#db);
    const job = this.#jobs[1];
    const problems: BackupStatus['problems'] = [];
    let estimates: BackupStatus['estimates'] = null;

    try {
      const onDisk = await this.#onDisk();
      const last = history.lastArchive;
      const measured = last?.sectionBytes;

      estimates = estimateSections(
        onDisk,
        measured?.['disk_database_configuration'] === undefined
          ? null
          : {
              sectionBytes: measured,
              onDisk: {
                database: {
                  configuration: measured['disk_database_configuration'] ?? 0,
                  history: measured['disk_database_history'] ?? 0,
                },
                files: {
                  configuration: measured['disk_files_configuration'] ?? 0,
                  packages: measured['disk_files_packages'] ?? 0,
                  containers: measured['disk_files_containers'] ?? 0,
                },
              },
            },
        this.#now(),
      );
    } catch (error: unknown) {
      problems.push({
        code: 'database',
        message: `The database could not be measured: ${errorMessage(error)}`,
      });
    }

    if (!this.#s6Services.isAvailable()) {
      problems.push({
        code: 'not-in-container',
        message: 'Restoring needs the NebulaHome container, which stops and starts the services',
      });
    }

    const key = this.#backupKey;

    return {
      isEnabled: settings.isEnabled,
      schedule: {
        mode: settings.schedule.mode,
        time: this.#effectiveTime(settings),
        timezone: this.#effectiveTimezone(settings),
        nextRunAt: settings.isEnabled ? (job?.nextRun() ?? null) : null,
      },
      // Learned again when it could not be: the processor's sensor may have appeared since.
      quietTime:
        this.#quietTime === null || this.#quietTime.state === 'unavailable'
          ? (this.#quietTime = await this.#learnQuietTime(settings))
          : this.#quietTime,
      estimates,
      lastBackup:
        history.lastArchive === null
          ? null
          : {
              runId: history.lastArchive.runId,
              status: history.lastArchive.status,
              archiveBytes: history.lastArchive.archiveBytes,
              finishedAt: history.lastArchive.finishedAt,
              sections: [...history.lastArchive.sections],
            },
      active:
        this.#active === null
          ? null
          : {
              runId: this.#active.runId,
              kind: this.#active.kind,
              phase: this.#active.phase,
              startedAt: this.#active.startedAt,
              bytesDone: this.#active.bytesDone,
              bytesTotal: this.#active.bytesTotal,
            },
      key: { keyId: key.keyId, source: key.source, createdAt: key.createdAt },
      capabilities: {
        canMount: mountProblem() === null,
        mountProblem: mountProblem(),
        nfsProblem: mountProblem('nfs'),
      },
      problems,
      maintenance: this.#maintenance,
      canRestore: this.#s6Services.isAvailable(),
    };
  }

  /**
   * The refusal for asking while a run is on.
   *
   * @returns The error to throw.
   */
  #busy(): ConflictError {
    return new ConflictError('A backup, a restore, an upload or a deletion is already running', {
      details: { reason: 'busy', activeRunId: this.#active?.runId ?? null },
    });
  }

  /**
   * Takes the one lock, at once: two requests in the same moment never both have it.
   *
   * @throws {ConflictError} When something else has it.
   */
  #lock(): void {
    if (this.#isLocked) {
      throw this.#busy();
    }

    this.#isLocked = true;
  }

  /**
   * Lets the lock go, and looks at the schedule again: a backup whose time came meanwhile was
   * refused, and is owed.
   */
  #unlock(): void {
    this.#isLocked = false;
    this.#active = null;
    void this.reload().catch(() => undefined);
  }

  /**
   * Records a run, for whoever has the lock.
   *
   * @param kind - What the run is.
   * @param run - Its opening facts.
   * @param phase - What it begins with.
   * @returns The run.
   */
  async #openRun(kind: 'backup' | 'upload', run: NewRun, phase: BackupPhase): Promise<ActiveRun> {
    const active: ActiveRun = {
      runId: await startRun(this.#db, run),
      kind,
      startedAt: this.#now(),
      abort: new AbortController(),
      phase,
      bytesDone: 0,
      bytesTotal: null,
    };

    this.#active = active;
    this.#announceRun(active, 'running');

    return active;
  }

  /**
   * Starts a backup, unless something is running.
   *
   * @param trigger - Why.
   * @param requestedBy - Who asked, for a manual one.
   * @param scheduledFor - The moment the schedule came round, for a scheduled one.
   * @returns The run's id.
   * @throws {ConflictError} When a backup, a restore or an upload is running.
   */
  async #startRun(
    trigger: 'schedule' | 'catch_up' | 'manual',
    requestedBy: Requester | null,
    scheduledFor: Date | null,
  ): Promise<string> {
    this.#lock();

    let sections: ReturnType<typeof sectionsOf>;
    let active: ActiveRun;

    try {
      const settings = this.#settings ?? (await readBackupSettings(this.#db));

      sections = sectionsOf(settings.sections);
      active = await this.#openRun(
        'backup',
        {
          kind: 'backup',
          trigger,
          sections,
          requestedBy: requestedBy?.id ?? null,
          scheduledFor,
          source: sourceOf(requestedBy),
        },
        'preparing',
      );
    } catch (error: unknown) {
      this.#unlock();

      throw error;
    }

    const { runId } = active;

    this.#logger.info({ runId, trigger, sections }, 'Backup started');

    void this.#runBackup(active, sections, true)
      .then(async (outcome) => {
        this.#announceRun(active, outcome.status, null);
        await this.#recordOwnRun(runId, trigger, outcome.status, outcome.error);
      })
      .catch(async (error: unknown) => {
        this.#logger.error({ err: error, runId }, 'The backup ended badly');
        // Recorded, or the run stays `running` until the service starts again.
        await finishRun(
          this.#db,
          runId,
          { status: 'failure', error: errorMessage(error) },
          this.#now(),
        ).catch(() => undefined);
        this.#announceRun(active, 'failure', null);
        await this.#recordOwnRun(runId, trigger, 'failure', errorMessage(error));
      })
      .finally(() => {
        this.#estimates.invalidate();
        this.#unlock();
      });

    return runId;
  }

  /**
   * Writes a backup nobody asked for in the audit trail. One somebody asked for was written by
   * `api`, in their name.
   *
   * @param runId - The run.
   * @param trigger - Why it ran.
   * @param status - How it ended.
   * @param error - What went wrong, when something did.
   */
  async #recordOwnRun(
    runId: string,
    trigger: 'schedule' | 'catch_up' | 'manual',
    status: BackupJobOutcome['status'],
    error: string | null,
  ): Promise<void> {
    if (trigger === 'manual') {
      return;
    }

    await recordSystemAudit(this.#db, this.#logger, {
      action: 'backup.run',
      resourceType: 'backup_run',
      resourceId: runId,
      result: status === 'success' ? 'success' : 'failure',
      details: { isAutomatic: true, status, ...(error === null ? {} : { error }) },
    });
  }

  /**
   * Runs a backup and records how it ended.
   *
   * @param active - The run.
   * @param sections - The parts it takes.
   * @param prunes - Whether the locations are trimmed by their retention after.
   * @returns How it ended.
   */
  async #runBackup(
    active: ActiveRun,
    sections: ReturnType<typeof sectionsOf>,
    prunes: boolean,
  ): Promise<BackupJobOutcome> {
    const outcome = await takeBackup(
      {
        db: this.#db,
        logger: this.#logger,
        now: this.#now,
        adminUrl: adminDatabaseUrl(this.#config),
        pgBinDir: this.#config.BACKUP_PG_BIN_DIR,
        dataDir: this.#layout.root,
        backupsDir: this.#layout.backups,
        platformVersion: this.#config.NEBULA_VERSION,
        key: this.#backupKey,
        secretsKey: this.#secretsKey,
        instanceKeys: this.#instanceKeys,
        open: this.#openDependencies,
        /**
         * Counts what is on disk.
         *
         * @returns What the parts take.
         */
        measureOnDisk: async (): Promise<OnDisk> => this.#onDisk(),
        /**
         * Has the supervisor copy the named volumes.
         *
         * @param folder - Where, under the data directory.
         * @returns What it copied.
         */
        exportVolumes: async (folder) =>
          this.#client.request(
            busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.exportVolumes),
            { folder },
            volumesExportReplySchema,
            { timeoutMs: VOLUMES_TIMEOUT_MS },
          ),
        /**
         * Keeps the run's progress for the status.
         *
         * @param phase - What it does now.
         * @param bytesDone - How far along.
         * @param bytesTotal - Out of how much.
         */
        progress: (phase, bytesDone, bytesTotal): void => {
          const isNewPhase = active.phase !== phase;

          active.phase = phase;
          active.bytesDone = bytesDone ?? 0;
          active.bytesTotal = bytesTotal ?? null;

          // Once per phase: the bytes of an upload are read from the status while it runs.
          if (isNewPhase) {
            this.#announceRun(active, 'running');
          }
        },
        signal: active.abort.signal,
      },
      { runId: active.runId, sections, prunes },
    );

    for (const destination of outcome.destinations) {
      // It took a backup: whatever was wrong when it was last read is over.
      if (destination.status === 'success') {
        this.#scanProblems.delete(destination.locationId);
      }
    }

    await finishRun(
      this.#db,
      active.runId,
      {
        status: outcome.status,
        archiveName: outcome.archiveName,
        archiveBytes: outcome.archiveBytes,
        sectionBytes: outcome.sectionBytes,
        keyId: this.#backupKey.keyId,
        destinations: outcome.destinations.map(destinationJson),
        error: outcome.error,
      },
      this.#now(),
    );
    this.#logger.info(
      { runId: active.runId, status: outcome.status, bytes: outcome.archiveBytes },
      'Backup finished',
    );

    return outcome;
  }

  /**
   * Starts a backup now.
   *
   * @param requestedBy - Who asked.
   * @returns The run's id.
   */
  public async run(requestedBy: Requester | null): Promise<string> {
    return this.#startRun('manual', requestedBy, null);
  }

  /**
   * Cancels the run in progress, if it is that one and still can be.
   *
   * @param runId - The run.
   * @throws {NotFoundError} When that run is not running.
   * @throws {ConflictError} When it is a restore past the point of no return.
   */
  public cancel(runId: string): void {
    if (this.#active?.runId !== runId) {
      throw new NotFoundError('That run is not running');
    }

    if (this.#active.kind === 'restore' && MAINTENANCE_PHASES.includes(this.#active.phase)) {
      throw new ConflictError('The restore is past the point where it can be cancelled');
    }

    this.#active.abort.abort();
  }

  /**
   * Tries a location step by step: reaches it, signs in, writes a small file, and says how it
   * went. A successful try of a saved location clears its failure and keeps its room.
   *
   * @param request - The target, and the saved location whose password to use when none is typed.
   * @returns What was found.
   */
  public async testLocation(request: BackupLocationTest): Promise<BackupLocationTestResult> {
    const stored =
      request.locationId === undefined ? null : await readLocation(this.#db, request.locationId);
    let target: LocationTarget = request.target;

    // A password left empty means the saved one - zod leaves the key out, so test the value.
    if (
      stored !== null &&
      (request.target.kind === 'smb' || request.target.kind === 'ftp') &&
      (request.target.password ?? '') === '' &&
      canReusePassword(stored.config, request.target)
    ) {
      let password: unknown;

      try {
        password = openSecrets(stored.config, this.#secretsKey)['password'];
      } catch (error: unknown) {
        if (!(error instanceof ConfigurationError)) {
          throw error;
        }

        const message = 'The saved password can no longer be read; type it again.';

        return {
          isReachable: false,
          message,
          freeBytes: null,
          archiveCount: null,
          steps: [
            { id: 'reach', status: 'skipped', detail: null, message: null },
            { id: 'authenticate', status: 'failed', detail: null, message },
            { id: 'write', status: 'skipped', detail: null, message: null },
          ],
          totalBytes: null,
        };
      }

      if (typeof password === 'string') {
        target = { ...request.target, password };
      }
    }

    const result = await checkLocation(target, this.#openDependencies);

    // What worked is the saved location only when it is the saved settings that were tried.
    if (result.isReachable && stored !== null && isSameBackupTarget(stored, request.target)) {
      const known = await readArchives(this.#db, stored.id).catch(() => []);
      const unplugged = unpluggedProblem(stored, result.archiveCount ?? 0, known.length);

      if (unplugged !== null) {
        return {
          ...result,
          isReachable: false,
          message: unplugged,
          steps: result.steps.map((step) =>
            step.id === 'write' ? { ...step, status: 'failed', message: unplugged } : step,
          ),
        };
      }

      await clearLocationFailure(this.#db, stored.id).catch(() => undefined);
      await writeLocationSpace(
        this.#db,
        stored.id,
        { freeBytes: result.freeBytes, totalBytes: result.totalBytes },
        this.#now(),
      ).catch(() => undefined);
    }

    return result;
  }

  /**
   * Lists the folders in a folder of this machine, for the local location's picker.
   *
   * @param folder - The folder; the top when absent.
   * @returns Its folders.
   */
  public async browse(folder: string | undefined): Promise<BackupBrowseResult> {
    const target = folder === undefined ? '/' : path.posix.normalize(folder);
    let names: string[];

    try {
      names = (await readdir(target, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b));
    } catch (error: unknown) {
      throw new ValidationError(`That folder cannot be read: ${errorMessage(error)}`);
    }

    let isWritable = localPathProblem(target, this.#layout.root) === null;

    if (isWritable) {
      isWritable = await access(target, constants.W_OK).then(
        () => true,
        () => false,
      );
    }

    return {
      path: target,
      parent: target === '/' ? null : path.posix.dirname(target),
      directories: names.slice(0, BROWSE_LIMIT),
      isTruncated: names.length > BROWSE_LIMIT,
      isWritable,
    };
  }

  /**
   * What the catalog needs from this service.
   *
   * @returns The database, the key, the places to open locations.
   */
  get #catalog(): CatalogContext {
    return {
      db: this.#db,
      logger: this.#logger,
      now: this.#now,
      open: this.#openDependencies,
      secretsKey: this.#secretsKey,
      keyFor: this.#keyFor,
      adminUrl: adminDatabaseUrl(this.#config),
      problems: this.#scanProblems,
    };
  }

  /**
   * A saved location, enabled or not.
   *
   * @param locationId - Its id.
   * @returns It.
   * @throws {NotFoundError} When there is none.
   */
  async #location(locationId: string): Promise<StoredLocation> {
    const location = await readLocation(this.#db, locationId);

    if (location === null) {
      throw new NotFoundError('There is no such location');
    }

    return location;
  }

  /**
   * An archive's name, checked: it is what a location lists, so it is never a path.
   *
   * @param name - What the caller says.
   * @throws {NotFoundError} When it is not named like an archive.
   */
  #assertArchiveName(name: string): void {
    if (parseArchiveName(name) === null) {
      throw new NotFoundError('There is no such archive');
    }
  }

  /**
   * A location's archives, from the catalog: read from the location first when it never was.
   *
   * @param locationId - The location.
   * @returns The archives, newest first.
   * @throws {NotFoundError} When there is no such location.
   */
  public async locationArchives(locationId: string): Promise<BackupArchiveList> {
    const location = await this.#location(locationId);

    return location.scannedAt === null
      ? this.#scan(location, false)
      : listArchives(this.#catalog, location, 'catalog');
  }

  /**
   * Reads a location again and brings the catalog in line with it.
   *
   * @param locationId - The location.
   * @param options - How to read it.
   * @param options.isEmptied - The owner's word that an empty folder is empty, not unplugged.
   * @returns Its archives, newest first.
   * @throws {NotFoundError} When there is no such location.
   */
  public async scanLocation(
    locationId: string,
    options: { readonly isEmptied: boolean } = { isEmptied: false },
  ): Promise<BackupArchiveList> {
    return this.#scan(await this.#location(locationId), options.isEmptied);
  }

  /**
   * Reads a location, once for everybody who asks while it is being read.
   *
   * @param location - The location.
   * @param isEmptied - The owner's word that an empty folder is empty: never answered by a read
   * that began without it.
   * @returns Its archives.
   */
  async #scan(location: StoredLocation, isEmptied: boolean): Promise<BackupArchiveList> {
    if (isEmptied) {
      const list = await listArchives(this.#catalog, location, 'emptied');

      // What failed there was the folder being empty, which it now may be.
      if (list.problem === null) {
        await clearLocationFailure(this.#db, location.id);
      }

      return list;
    }

    const place = `${location.id} ${placeOf(location)}`;
    const going = this.#scans.get(place);

    if (going !== undefined) {
      return going;
    }

    const scan = listArchives(this.#catalog, location, 'location').finally(() => {
      this.#scans.delete(place);
    });

    this.#scans.set(place, scan);

    return scan;
  }

  /**
   * Stages an archive where `api` can stream it from.
   *
   * @param request - Which archive.
   * @param request.locationId - The location.
   * @param request.archiveName - The archive's name.
   * @returns The ticket's token, the file's name and its size.
   * @throws {NotFoundError} When there is no such location or archive.
   * @throws {ConflictError} With `details.reason` `no-room-here` when this machine cannot hold a
   * copy of it for as long as it is sent.
   */
  public async prepareDownload(request: {
    readonly locationId: string;
    readonly archiveName: string;
  }): Promise<{ token: string; fileName: string; bytes: number }> {
    this.#assertArchiveName(request.archiveName);

    const location = await this.#location(request.locationId);
    const target = targetOf(location, this.#secretsKey);
    const session = await openLocation(target, this.#openDependencies);

    try {
      const file = (await session.list()).find((each) => each.name === request.archiveName);

      if (file === undefined) {
        throw new NotFoundError('There is no such archive');
      }

      const room = await roomIn(this.#layout.root);

      if (room !== null && room < file.bytes) {
        throw new ConflictError('This machine has not enough room to prepare that download', {
          details: { reason: 'no-room-here' },
        });
      }

      return await stageDownload(this.#layout.transfersOut, {
        session,
        name: request.archiveName,
        bytes: file.bytes,
      });
    } finally {
      await session.close();
    }
  }

  /**
   * Removes a staged download once it was sent.
   *
   * @param token - The staging folder's name.
   */
  public async releaseDownload(token: string): Promise<void> {
    await releaseDownload(this.#layout.transfersOut, token);
  }

  /**
   * Takes in an archive `api` received, as an upload: the one lock held for its whole length.
   *
   * @param request - What was uploaded.
   * @param request.locationId - Where it goes.
   * @param request.fileName - Its name on the owner's computer.
   * @param request.tempName - Its name in `cache/transfers/in/`.
   * @param request.isReplacing - Whether it takes the place of one of the same name.
   * @param request.requestedBy - Who uploaded it.
   * @returns The archive, as the catalog has it.
   * @throws {ConflictError} When a run is on (`busy`), the location has it (`exists`) or no room
   * for it (`no-room`).
   * @throws {ValidationError} When it is not a backup (`not-a-backup`) or cannot be read
   * (`unreadable`).
   * @throws {NotFoundError} When there is no such location.
   */
  public async ingestUpload(request: {
    readonly locationId: string;
    readonly fileName: string;
    readonly tempName: string;
    readonly isReplacing: boolean;
    readonly requestedBy: Requester | null;
  }): Promise<BackupArchive> {
    this.#lock();

    try {
      return await this.#ingest(await this.#location(request.locationId), request);
    } finally {
      this.#unlock();
    }
  }

  /**
   * Takes in an uploaded archive, for {@link ingestUpload}, which holds the lock.
   *
   * @param location - Where it goes.
   * @param request - What was uploaded, and by whom.
   * @returns The archive, as the catalog has it.
   */
  async #ingest(
    location: StoredLocation,
    request: Parameters<BackupService['ingestUpload']>[0],
  ): Promise<BackupArchive> {
    const active = await this.#openRun(
      'upload',
      {
        kind: 'upload',
        trigger: 'manual',
        sections: [],
        requestedBy: request.requestedBy?.id ?? null,
        scheduledFor: null,
        source: sourceOf(request.requestedBy),
      },
      'verifying',
    );
    let uploaded: Awaited<ReturnType<typeof ingestArchive>>;

    this.#logger.info({ runId: active.runId, location: location.name }, 'Upload started');

    try {
      uploaded = await ingestArchive(
        {
          ...this.#catalog,
          transfersIn: this.#layout.transfersIn,
          /**
           * Keeps the run's progress for the status.
           *
           * @param phase - What it does now.
           * @param bytesDone - How far along.
           * @param bytesTotal - Out of how much.
           */
          progress: (phase, bytesDone, bytesTotal): void => {
            const isNewPhase = active.phase !== phase;

            active.phase = phase;
            active.bytesDone = bytesDone ?? 0;
            active.bytesTotal = bytesTotal ?? null;

            if (isNewPhase) {
              this.#announceRun(active, 'running');
            }
          },
          signal: active.abort.signal,
        },
        location,
        request,
      );
      await finishRun(
        this.#db,
        active.runId,
        {
          status: 'success',
          sections: uploaded.sections,
          archiveName: uploaded.name,
          archiveBytes: uploaded.bytes,
          keyId: uploaded.keyId,
          destinations: [
            destinationJson({
              locationId: location.id,
              name: location.name,
              kind: location.kind,
              status: 'success',
              error: null,
              bytes: uploaded.bytes,
              durationMs: this.#now().getTime() - active.startedAt.getTime(),
              pruned: 0,
            }),
          ],
        },
        this.#now(),
      );
      this.#announceRun(active, 'success', null);
      this.#logger.info({ runId: active.runId, archive: uploaded.name }, 'Upload finished');
    } catch (error: unknown) {
      const status = active.abort.signal.aborted ? 'cancelled' : 'failure';

      this.#logger.warn({ err: error, runId: active.runId }, 'The upload did not finish');
      // Recorded, or the run stays `running` until the service starts again.
      await finishRun(
        this.#db,
        active.runId,
        { status, error: errorMessage(error) },
        this.#now(),
      ).catch(() => undefined);
      this.#announceRun(active, status, null);

      throw error;
    }

    const [item] = await archiveViews(this.#catalog, location, [uploaded]);

    if (item === undefined) {
      throw new Error('The uploaded archive was not listed');
    }

    return item;
  }

  /**
   * Deletes an archive from a location, for good.
   *
   * @param request - Which archive.
   * @param request.locationId - The location.
   * @param request.archiveName - The archive's name.
   * @param request.requestedBy - Who asked.
   * @returns How many bytes it freed.
   * @throws {ConflictError} When a run is on: it may be writing or reading the same location.
   * @throws {NotFoundError} When there is no such location or archive.
   */
  public async deleteArchive(request: {
    readonly locationId: string;
    readonly archiveName: string;
    readonly requestedBy: Requester | null;
  }): Promise<{ freedBytes: number }> {
    this.#assertArchiveName(request.archiveName);
    this.#lock();

    try {
      return await this.#delete(await this.#location(request.locationId), request);
    } finally {
      this.#unlock();
    }
  }

  /**
   * Deletes an archive, for {@link deleteArchive}, which holds the lock.
   *
   * @param location - The location it is in.
   * @param request - Which archive, and who asked.
   * @returns How many bytes it freed.
   */
  async #delete(
    location: StoredLocation,
    request: Parameters<BackupService['deleteArchive']>[0],
  ): Promise<{ freedBytes: number }> {
    const session = await openLocation(
      targetOf(location, this.#secretsKey),
      this.#openDependencies,
    );

    try {
      const file = (await session.list()).find((each) => each.name === request.archiveName);

      if (file === undefined) {
        // Gone from the location already: the catalog still said otherwise, and no longer does.
        await deleteArchives(this.#db, location.id, [request.archiveName]);

        throw new NotFoundError('There is no such archive');
      }

      await session.remove(file.name);
      await deleteArchives(this.#db, location.id, [file.name]);
      await writeLocationSpace(
        this.#db,
        location.id,
        { freeBytes: await session.freeBytes(), totalBytes: await session.totalBytes() },
        this.#now(),
      ).catch(() => undefined);
      this.#logger.info(
        { location: location.name, archive: file.name, by: request.requestedBy?.id ?? null },
        'A backup was deleted',
      );

      return { freedBytes: file.bytes };
    } finally {
      await session.close();
    }
  }

  /**
   * Keeps an archive, so retention leaves it alone, or lets retention have it again.
   *
   * @param request - Which archive, and whether to keep it.
   * @param request.locationId - The location.
   * @param request.archiveName - The archive's name.
   * @param request.isKept - Whether retention leaves it alone.
   * @returns The archive as the catalog now has it.
   * @throws {NotFoundError} When there is no such location, or the catalog has no such archive.
   */
  public async keepArchive(request: {
    readonly locationId: string;
    readonly archiveName: string;
    readonly isKept: boolean;
  }): Promise<BackupArchive> {
    const location = await this.#location(request.locationId);

    if (!(await setArchiveKept(this.#db, location.id, request.archiveName, request.isKept))) {
      throw new NotFoundError('There is no such archive');
    }

    const row = (await readArchives(this.#db, location.id)).find(
      (each) => each.name === request.archiveName,
    );
    const [item] = row === undefined ? [] : await archiveViews(this.#catalog, location, [row]);

    if (item === undefined) {
      throw new NotFoundError('There is no such archive');
    }

    return item;
  }

  /**
   * Says what an archive is from its first bytes.
   *
   * @param head - Them, in base64.
   * @returns What its header says, and whether this machine could restore it.
   */
  public async inspect(head: string): Promise<BackupInspection> {
    return inspectArchive(this.#catalog, Buffer.from(head, 'base64'));
  }

  /**
   * The key file, sealed with the instance's secrets key, as it crosses the bus.
   *
   * @returns The sealed text.
   */
  public sealedKeyFile(): string {
    return sealSecret(JSON.stringify(this.#backupKey.file), this.#secretsKey).$sealed;
  }

  /**
   * Starts restoring an archive.
   *
   * @param request - Which archive, the key it needs, whether to back up first, who asked.
   * @param request.locationId - The location it is in.
   * @param request.archiveName - Its name.
   * @param request.sealedKeyFile - The uploaded key file, sealed, when it needs another key.
   * @param request.takeSafetyBackup - Whether to back up what is here now, first.
   * @param request.isFirstRun - Whether there is no account here yet.
   * @param request.requestedBy - Who asked.
   * @returns The run's id.
   */
  public async restore(request: {
    readonly locationId: string;
    readonly archiveName: string;
    readonly sealedKeyFile?: string | undefined;
    readonly takeSafetyBackup: boolean;
    readonly isFirstRun: boolean;
    readonly requestedBy: { readonly id: string } | null;
  }): Promise<string> {
    if (!this.#s6Services.isAvailable()) {
      throw new ConflictError(
        'Restoring needs the NebulaHome container, which stops and starts the services',
        {
          details: { reason: 'not-in-container' },
        },
      );
    }

    this.#lock();

    try {
      return await this.#startRestore(request);
    } catch (error: unknown) {
      this.#unlock();

      throw error;
    }
  }

  /**
   * Starts a restore, for {@link restore}, which took the lock: the run lets it go when it ends.
   *
   * @param request - What to restore, and who asked.
   * @returns The run's id.
   */
  async #startRestore(request: Parameters<BackupService['restore']>[0]): Promise<string> {
    const location = await readLocation(this.#db, request.locationId);

    if (location === null || parseArchiveName(request.archiveName) === null) {
      throw new NotFoundError('There is no such archive');
    }

    let uploadedKey: BackupKeyFile | null = null;

    if (request.sealedKeyFile !== undefined) {
      try {
        uploadedKey = parseKeyFile(
          openSecret({ $sealed: request.sealedKeyFile }, this.#secretsKey),
        );
      } catch (error: unknown) {
        throw new ValidationError(errorMessage(error));
      }
    }

    const settings = this.#settings ?? (await readBackupSettings(this.#db));
    const runId = await startRun(this.#db, {
      kind: 'restore',
      trigger: 'manual',
      sections: sectionsOf(settings.sections),
      requestedBy: request.requestedBy?.id ?? null,
      scheduledFor: null,
      source: {
        locationId: location.id,
        locationName: location.name,
        archiveName: request.archiveName,
      },
    });
    const active: ActiveRun = {
      runId,
      kind: 'restore',
      startedAt: this.#now(),
      abort: new AbortController(),
      phase: 'downloading',
      bytesDone: 0,
      bytesTotal: 100,
    };

    this.#active = active;
    this.#announce({ ...NORMAL, runId, phase: active.phase, percent: 0 });
    this.#logger.info({ runId, archive: request.archiveName }, 'Restore started');

    void this.#runRestore(active, {
      runId,
      location,
      archiveName: request.archiveName,
      uploadedKey,
      takeSafetyBackup: request.takeSafetyBackup,
      isFirstRun: request.isFirstRun,
    })
      .catch(async (error: unknown) => {
        const failed: RestoreOutcome = {
          outcome: 'failed',
          message: errorMessage(error),
          switchedAt: null,
        };

        this.#logger.error({ err: error, runId }, 'The restore ended badly');
        await recordRestore(this.#db, runId, failed, this.#now()).catch(() => undefined);
        this.#announce({ ...NORMAL, runId, outcome: failed.outcome, message: failed.message });
      })
      .finally(() => {
        this.#estimates.invalidate();
        this.#unlock();
      });

    return runId;
  }

  /**
   * Has the supervisor stop the containers that keep their data in the data directory.
   *
   * One that is away - it answers nothing, at once - does not hold the restore up: nothing can be
   * stopped then. One that answers it could not stop a container does, and so does one still at it
   * when its time is up: the folders would be swapped, and the volumes emptied, under containers
   * that write to them.
   *
   * @throws {Error} When a container may still be running.
   */
  async #suspendContainers(): Promise<void> {
    const startedAt = Date.now();

    try {
      await this.#client.request(
        busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.suspendManaged),
        {},
        supervisorAcknowledgementSchema,
        { timeoutMs: SUPERVISOR_TIMEOUT_MS },
      );
    } catch (error: unknown) {
      const isAway =
        error instanceof DeviceUnavailableError &&
        error.details['timeoutMs'] !== undefined &&
        Date.now() - startedAt < SUPERVISOR_TIMEOUT_MS;

      if (!isAway) {
        throw new Error(
          `Nothing was restored: the containers could not be stopped first (${errorMessage(error)})`,
          { cause: error },
        );
      }

      this.#logger.warn({ err: error }, 'No supervisor answers: no container was stopped');
    }
  }

  /**
   * Has the supervisor start them again. One that does not answer is said in the log: the restore
   * is over, and a supervisor that starts again looks at them itself.
   */
  async #resumeContainers(): Promise<void> {
    try {
      await this.#client.request(
        busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.resumeManaged),
        {},
        supervisorAcknowledgementSchema,
        { timeoutMs: SUPERVISOR_TIMEOUT_MS },
      );
    } catch (error: unknown) {
      this.#logger.warn({ err: error }, 'The supervisor did not start the containers again');
    }
  }

  /**
   * Runs a restore, announces its end, and records it.
   *
   * @param active - The run.
   * @param request - What to restore.
   */
  async #runRestore(
    active: ActiveRun,
    request: Parameters<typeof restoreArchive>[1],
  ): Promise<void> {
    const settings = this.#settings ?? (await readBackupSettings(this.#db));
    const result = await restoreArchive(
      {
        db: this.#db,
        logger: this.#logger,
        now: this.#now,
        adminUrl: adminDatabaseUrl(this.#config),
        pgBinDir: this.#config.BACKUP_PG_BIN_DIR,
        dataDir: this.#layout.root,
        backupsDir: this.#layout.backups,
        secretsDir: this.#layout.secrets,
        apiUrl: this.#config.BACKUP_API_URL,
        key: this.#backupKey,
        keyFor: this.#keyFor,
        secretsKey: this.#secretsKey,
        currentKeys: this.#instanceKeys,
        open: this.#openDependencies,
        s6Services: this.#s6Services,
        managedContainers: {
          /**
           * Stops the containers that keep their data in the data directory.
           *
           * @returns Once they are stopped, or no supervisor is there to stop them.
           */
          suspend: async () => this.#suspendContainers(),

          /**
           * Starts them again.
           *
           * @returns Once the supervisor answered, or was given up on.
           */
          resume: async () => this.#resumeContainers(),

          /**
           * Writes the named volumes back.
           *
           * @param folder - Where their tars are, under the data directory.
           */
          importVolumes: async (folder): Promise<void> => {
            await this.#client.request(
              busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.importVolumes),
              { folder },
              volumesImportReplySchema,
              { timeoutMs: VOLUMES_TIMEOUT_MS },
            );
          },
        },
        /**
         * Keeps the restore's progress and announces it: as maintenance once the database is about
         * to change.
         *
         * @param phase - What it does now.
         * @param percent - How far along.
         */
        progress: (phase, percent): void => {
          active.phase = phase;
          active.bytesDone = percent ?? active.bytesDone;

          this.#announce({
            ...NORMAL,
            state: MAINTENANCE_PHASES.includes(phase) ? 'restoring' : 'normal',
            runId: active.runId,
            phase,
            percent,
          });
        },
        /**
         * Announces a maintenance state.
         *
         * @param state - The state.
         */
        announce: (state): void => {
          this.#announce(state);
        },
        /**
         * Backs up what is here now, before the restore.
         *
         * @returns How it went.
         */
        safetyBackup: async (): Promise<BackupJobOutcome> => {
          const safetyId = await startRun(this.#db, {
            kind: 'backup',
            trigger: 'pre_restore',
            sections: sectionsOf(settings.sections),
            requestedBy: null,
            scheduledFor: null,
          });

          // Not trimmed: retention could remove the very archive about to be restored.
          return this.#runBackup(
            { ...active, runId: safetyId, kind: 'backup' },
            sectionsOf(settings.sections),
            false,
          );
        },
        /**
         * Makes an uploaded key the installation's own.
         *
         * @param file - The key file, already written to `secrets/`.
         */
        adoptKey: async (file): Promise<void> => {
          this.#formerKeys = await loadFormerKeys(this.#layout.secrets);
          this.#key = await loadBackupKey({
            secretsDir: this.#layout.secrets,
            environmentKey: this.#config.NEBULA_BACKUP_KEY,
            now: this.#now,
          }).catch(() => ({
            key: Buffer.from(file.key, 'hex'),
            keyId: file.keyId,
            source: 'file' as const,
            createdAt: new Date(file.createdAt),
            file,
            isNew: false,
          }));
        },
        signal: active.abort.signal,
      },
      request,
    );

    // The other services read them as they started again: this one never stopped.
    this.#instanceKeys = result.instanceKeys ?? this.#instanceKeys;

    if (result.outcome === 'restored') {
      // Of the locations there were. The settings are read again as the lock is let go.
      this.#scanProblems.clear();
    }

    await recordRestore(this.#db, active.runId, result, this.#now()).catch((error: unknown) => {
      this.#logger.error({ err: error }, 'The restore was not recorded');
    });
    this.#announce({
      ...NORMAL,
      runId: active.runId,
      outcome: result.outcome,
      message: result.message,
      tokensInvalidBefore: result.outcome === 'restored' ? result.switchedAt : null,
    });
    this.#logger.info({ runId: active.runId, outcome: result.outcome }, 'Restore finished');
  }

  /**
   * Publishes the maintenance state.
   *
   * @param state - The state.
   */
  #announce(state: MaintenanceState): void {
    this.#maintenance = state;
    this.#client.publish(busSubjects.maintenanceEvent(), state);
  }

  /**
   * Announces that a backup began, went on to another phase, or ended, so a page watching the
   * backups follows it at once - a scheduled one included - rather than at its next poll.
   *
   * @param active - The run.
   * @param status - `running`, or how it ended.
   * @param phase - The phase it is in; null once it ended.
   */
  #announceRun(
    active: ActiveRun,
    status: BackupRunStatus,
    phase: BackupPhase | null = active.phase,
  ): void {
    this.#client.publish(busSubjects.backupEvent(), {
      runId: active.runId,
      kind: active.kind,
      phase,
      status,
    });
  }
}
