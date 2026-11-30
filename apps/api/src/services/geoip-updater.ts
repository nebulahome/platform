/**
 * Downloads the location data the firewall names countries and networks with (HANDOFF_FIREWALL.md §7), once a
 * day at the time the owner chose, or when asked.
 *
 * The files come from the internet and end up in the kernel's firewall, so a copy is used only once all of it
 * checks out:
 * 1. each file's SHA-256 is fetched from the project's checksum release and compared;
 * 2. both databases open, and agree with the range files on a sample of addresses;
 * 3. the range files parse, line by line, with almost nothing dropped;
 * 4. no country the firewall admits loses half of its addresses compared with the copy in use.
 *
 * Only then is `CURRENT` switched to the new copy, by a rename. Anything failing leaves the copy in use alone and
 * is recorded as a `geoip_failed` event. The copy before is kept; older ones are removed.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

import { Cron } from 'croner';

import type { GeoipStatus, QuietTime } from '@nebulahome/contracts';
import { readQuietTime, schema, type Database } from '@nebulahome/db';
import {
  CURRENT_FILE,
  GEO_FILES,
  META_FILE,
  addSpace,
  implausibility,
  isVersionName,
  openGeoDb,
  parseCountryLine,
  parseNetworkLine,
  readCurrentVersion,
  readRanges,
  versionName,
  type CountryRange,
  type CountrySpace,
  type SpaceTally,
  type Geo,
  type NetworkRange,
  type OpenDb,
} from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import { readFirewallSettings, type FirewallSettings } from './firewall-settings.js';

/** How long one file may take to arrive. */
const DOWNLOAD_TIMEOUT_MS = 300_000;

/** The largest file accepted; the biggest is about 30 MB today. */
const MAXIMUM_FILE_BYTES = 128 * 1024 * 1024;

/** The share of a range file's lines that may be dropped before the copy is refused. */
const MAXIMUM_REJECTED_SHARE = 0.01;

/** How many ranges are looked up in the database to see that both agree. */
const SAMPLE_SIZE = 200;

/** The share of the sample that must agree. */
const MINIMUM_AGREEMENT = 0.9;

/** When the first copy is fetched after a start without one. */
const FIRST_DOWNLOAD_DELAY_MS = 60_000;

/** The file remembering the last failure. */
const STATUS_FILE = 'status.json';

/** What `meta.json` keeps about a copy. */
type CopyMeta = {
  readonly downloadedAt: string;
  readonly bytes: number;
  readonly space: CountrySpace;
};

/** What `status.json` keeps. */
type FailureNote = {
  readonly error: string | null;
  readonly errorAt: string | null;
};

/** What the updater needs. */
export type GeoipUpdaterOptions = {
  /** The location data's folder (`resolveDataLayout().geoip`). */
  readonly directory: string;
  /** Where the releases are: `<base>/latest/<file>` and `<base>/checksum/<file>.sha256`. */
  readonly baseUrl: string;
  /** Who is asking, in every request. */
  readonly userAgent: string;
  readonly fetch: typeof globalThis.fetch;
  readonly db: Database;
  /** The lookups `api` answers from: refreshed after a new copy. */
  readonly geo: Geo;
  readonly logger: PlatformLogger;
  /** Called after a new copy is in use, to tell `netwatch` and `core`. */
  readonly onUpdated?: () => void;
  /** Called after a download failed, with why: every page says it in a toast. */
  readonly onFailed?: (error: string) => void;
  /** How a database file is opened for the checks (tests pass a fake). */
  readonly openDb?: OpenDb;
  readonly now?: () => Date;
};

/**
 * A short reason from anything thrown.
 *
 * @param error - What was thrown.
 * @returns Its message.
 */
function reasonOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300);
}

/**
 * The SHA-256 a checksum file states for a file: `<hex>  <name>`.
 *
 * @param text - The checksum file.
 * @param file - The file it must name.
 * @returns The hex digest.
 * @throws {Error} When the file says something else.
 */
export function checksumOf(text: string, file: string): string {
  const match = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/.exec(text.trim());
  if (match?.[2] !== file || match[1] === undefined)
    throw new Error(`The checksum of ${file} is unreadable`);
  return match[1];
}

/**
 * Picks every n-th row, so a sample spans the whole file.
 *
 * @param rows - The rows.
 * @param size - How many to pick.
 * @returns The sample.
 */
function sampleOf<T>(rows: readonly T[], size: number): T[] {
  const step = Math.max(1, Math.floor(rows.length / size));
  return rows.filter((row, index) => index % step === 0).slice(0, size);
}

/**
 * The first address of a range, written as text.
 *
 * @param cidr - The range.
 * @returns Its address part.
 */
function firstAddress(cidr: string): string {
  return cidr.slice(0, cidr.indexOf('/'));
}

/** Downloads the location data on its schedule and when asked. */
export class GeoipUpdater {
  readonly #options: GeoipUpdaterOptions;
  readonly #now: () => Date;
  #jobs: Cron[] = [];
  #daily: Cron | undefined;
  #first: NodeJS.Timeout | undefined;
  #running: Promise<void> | undefined;
  #isStopped = false;

  /**
   * Prepares the updater; nothing runs until {@link GeoipUpdater.start}.
   *
   * @param options - What it needs.
   */
  constructor(options: GeoipUpdaterOptions) {
    this.#options = options;
    this.#now = options.now ?? ((): Date => new Date());
  }

  /** Plans the downloads; fetches the first copy soon when there is none. */
  start(): void {
    this.#isStopped = false;
    void this.reload().catch((error: unknown) => {
      this.#options.logger.warn({ err: error }, 'Could not plan the location data updates');
    });
  }

  /** Stops the planned downloads; one already running finishes. */
  stop(): void {
    this.#isStopped = true;
    this.#clear();
  }

  /** Clears every planned run. */
  #clear(): void {
    for (const job of this.#jobs) job.stop();
    this.#jobs = [];
    this.#daily = undefined;
    clearTimeout(this.#first);
    this.#first = undefined;
  }

  /**
   * Reads the settings and the quietest time again and plans the next download; call after a change.
   *
   * @returns Once planned.
   */
  async reload(): Promise<void> {
    const settings = await readFirewallSettings(this.#options.db);
    const quiet = await this.#quietTime(settings);
    this.#clear();
    if (this.#isStopped) return;
    // Just after midnight the quietest time may have moved: plan again.
    this.#jobs.push(
      new Cron('5 0 * * *', { timezone: settings.geoipSchedule.timezone, protect: true }, () => {
        void this.reload().catch((error: unknown) => {
          this.#options.logger.warn({ err: error }, 'Could not plan the location data updates');
        });
      }),
    );
    if (!settings.geoipAuto) return;
    const { time, timezone } = this.#when(settings, quiet);
    const [hours = '4', minutes = '0'] = time.split(':');
    this.#daily = new Cron(
      `${String(Number(minutes))} ${String(Number(hours))} * * *`,
      { timezone, protect: true },
      () => void this.update(),
    );
    this.#jobs.push(this.#daily);
    if ((await readCurrentVersion(this.#options.directory)) === null && this.#first === undefined) {
      this.#first = setTimeout(() => void this.update(), FIRST_DOWNLOAD_DELAY_MS);
      this.#first.unref();
    }
  }

  /**
   * The time and zone of the daily download.
   *
   * @param settings - The firewall's settings.
   * @param quiet - The quietest time learned.
   * @returns `HH:MM` and an IANA zone.
   */
  #when(settings: FirewallSettings, quiet: QuietTime): { time: string; timezone: string } {
    const schedule = settings.geoipSchedule;
    if (schedule.mode === 'fixed' || quiet.state !== 'ready') {
      return { time: schedule.time, timezone: schedule.timezone };
    }
    return { time: quiet.time, timezone: quiet.timezone ?? schedule.timezone };
  }

  /**
   * The quietest time `core` learned, or the schedule's own time while there is none.
   *
   * @param settings - The firewall's settings.
   * @returns The quietest time.
   */
  async #quietTime(settings: FirewallSettings): Promise<QuietTime> {
    const quiet = await readQuietTime(this.#options.db).catch(() => null);
    return (
      quiet ?? {
        state: 'unavailable',
        time: settings.geoipSchedule.time,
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
   * Downloads a new copy now, unless one is downloading already.
   *
   * @returns Once the download ended, well or not: a failure is recorded, never thrown.
   */
  update(): Promise<void> {
    this.#running ??= this.#update().finally(() => {
      this.#running = undefined;
    });
    return this.#running;
  }

  /**
   * Where the location data stands.
   *
   * @returns The status the settings page shows.
   */
  async status(): Promise<GeoipStatus> {
    const settings = await readFirewallSettings(this.#options.db);
    const [quiet, version, failure] = await Promise.all([
      this.#quietTime(settings),
      readCurrentVersion(this.#options.directory),
      this.#readFailure(),
    ]);
    const meta = version === null ? null : await this.#readMeta(version);
    const updatedAt = meta ? new Date(meta.downloadedAt) : null;
    const errorAt = failure.errorAt === null ? null : new Date(failure.errorAt);
    const hasFailedSince = errorAt !== null && (updatedAt === null || errorAt > updatedAt);
    const nextRun = settings.geoipAuto ? (this.#daily?.nextRun() ?? null) : null;
    let state: GeoipStatus['state'] = version === null ? 'never' : 'ready';
    if (hasFailedSince) state = 'failed';
    if (this.#running) state = 'updating';
    return {
      state,
      updatedAt,
      sizeBytes: meta?.bytes ?? null,
      error: hasFailedSince ? failure.error : null,
      errorAt: hasFailedSince ? errorAt : null,
      nextAt: nextRun,
      auto: settings.geoipAuto,
      schedule: settings.geoipSchedule,
      quietTime: quiet,
    };
  }

  /**
   * The whole download, its checks and the switch.
   *
   * @returns Once done; a failure is recorded, never thrown.
   */
  async #update(): Promise<void> {
    const { directory, logger } = this.#options;
    const name = versionName(this.#now());
    const staging = join(directory, `.${name}-${randomBytes(4).toString('hex')}`);
    try {
      await mkdir(staging, { recursive: true });
      await Object.values(GEO_FILES).reduce(
        (previous, file) => previous.then(() => this.#fetchFile(file, staging)),
        Promise.resolve(),
      );
      const settings = await readFirewallSettings(this.#options.db);
      const meta = await this.#check(staging, settings);
      await writeFile(join(staging, META_FILE), JSON.stringify(meta));
      await rename(staging, join(directory, name));
      const pointer = join(directory, `${CURRENT_FILE}.${randomBytes(4).toString('hex')}`);
      const previous = await readCurrentVersion(directory);
      await writeFile(pointer, `${name}\n`);
      await rename(pointer, join(directory, CURRENT_FILE));
      await this.#prune([name, previous]);
      await this.#writeFailure({ error: null, errorAt: null });
      await this.#options.geo.refresh();
      this.#options.onUpdated?.();
      await this.#event('geoip_updated', { version: name, bytes: meta.bytes });
      logger.info({ version: name, bytes: meta.bytes }, 'The location data is up to date');
    } catch (error) {
      const reason = reasonOf(error);
      logger.warn({ err: error }, 'The location data was not updated');
      await rm(staging, { recursive: true, force: true }).catch(() => undefined);
      await this.#writeFailure({ error: reason, errorAt: this.#now().toISOString() }).catch(
        () => undefined,
      );
      await this.#event('geoip_failed', { error: reason });
      this.#options.onFailed?.(reason);
    }
  }

  /**
   * Downloads one file and its checksum, compares them and writes the file.
   *
   * @param file - The file's name in the release.
   * @param staging - The folder of the copy being made.
   * @returns Once written.
   * @throws {Error} When either is unreachable, too large, or they disagree.
   */
  async #fetchFile(file: string, staging: string): Promise<void> {
    const base = this.#options.baseUrl.replace(/\/+$/, '');
    const checksumText = (await this.#download(`${base}/checksum/${file}.sha256`, 4096)).toString(
      'utf8',
    );
    const expected = checksumOf(checksumText, file);
    const body = await this.#download(`${base}/latest/${file}`, MAXIMUM_FILE_BYTES);
    const actual = createHash('sha256').update(body).digest('hex');
    if (actual !== expected) throw new Error(`${file} does not match its checksum`);
    await writeFile(join(staging, file), body);
  }

  /**
   * Fetches a URL into memory, refusing more than a size.
   *
   * @param url - The URL.
   * @param maximumBytes - The most accepted.
   * @returns The body.
   * @throws {Error} When the server fails or sends too much.
   */
  async #download(url: string, maximumBytes: number): Promise<Buffer> {
    const response = await this.#options.fetch(url, {
      headers: { 'user-agent': this.#options.userAgent },
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!response.ok || response.body === null) {
      throw new Error(`${url} answered ${String(response.status)}`);
    }
    if (Number(response.headers.get('content-length') ?? 0) > maximumBytes) {
      throw new Error(`${url} is larger than expected`);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    await pipeline(
      Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>),
      new Writable({
        /**
         * Keeps a chunk, or stops once too much arrived.
         *
         * @param chunk - The bytes.
         * @param encoding - Unused: the chunks are bytes.
         * @param done - Called when the chunk is kept.
         */
        write(chunk: Buffer, encoding, done): void {
          size += chunk.length;
          if (size > maximumBytes) {
            done(new Error(`${url} is larger than expected`));
            return;
          }
          chunks.push(chunk);
          done();
        },
      }),
    );
    return Buffer.concat(chunks);
  }

  /**
   * Checks a downloaded copy.
   *
   * @param staging - Its folder.
   * @param settings - The firewall's settings: the countries it admits must not shrink.
   * @returns What to keep about it.
   * @throws {Error} When any check fails.
   */
  async #check(staging: string, settings: FirewallSettings): Promise<CopyMeta> {
    const open = this.#options.openDb ?? openGeoDb;
    const [countryFile, networkFile, ...rangeFiles] = await Promise.all(
      [
        GEO_FILES.countryDb,
        GEO_FILES.networkDb,
        GEO_FILES.countryV4,
        GEO_FILES.countryV6,
        GEO_FILES.networkV4,
        GEO_FILES.networkV6,
      ].map((file) => readFile(join(staging, file))),
    );
    if (!countryFile || !networkFile) throw new Error('The databases are missing');
    const countryDb = open(countryFile);
    const networkDb = open(networkFile);

    // Every line is parsed and counted; only every 997th is kept, as a sample spread over the file.
    const space: SpaceTally = {};
    const countryRows: CountryRange[] = [];
    const networkSample: NetworkRange[] = [];
    let lines = 0;
    let rejected = 0;
    for (const file of rangeFiles.slice(0, 2)) {
      let seen = 0;
      const result = readRanges(file.toString('utf8'), parseCountryLine, (row) => {
        addSpace(space, row);
        seen += 1;
        return seen % 997 === 1;
      });
      countryRows.push(...result.rows);
      lines += seen + result.rejected;
      rejected += result.rejected;
    }
    for (const file of rangeFiles.slice(2)) {
      let seen = 0;
      const result = readRanges(file.toString('utf8'), parseNetworkLine, () => {
        seen += 1;
        return seen % 997 === 1;
      });
      networkSample.push(...result.rows);
      lines += seen + result.rejected;
      rejected += result.rejected;
    }
    if (lines === 0 || rejected / lines > MAXIMUM_REJECTED_SHARE) {
      throw new Error(
        `${String(rejected)} of ${String(lines)} lines in the range files are unreadable`,
      );
    }

    const countrySample = sampleOf(countryRows, SAMPLE_SIZE);
    const countryAgree = countrySample.filter((row) => {
      const record = countryDb.get(firstAddress(row.cidr)) as {
        country?: { iso_code?: unknown };
      } | null;
      return record?.country?.iso_code === row.country;
    }).length;
    const asnSample = sampleOf(networkSample, SAMPLE_SIZE);
    const asnAgree = asnSample.filter((row) => {
      const record = networkDb.get(firstAddress(row.cidr)) as {
        autonomous_system_number?: unknown;
      } | null;
      return record?.autonomous_system_number === row.asn;
    }).length;
    if (
      countryAgree < countrySample.length * MINIMUM_AGREEMENT ||
      asnAgree < asnSample.length * MINIMUM_AGREEMENT
    ) {
      throw new Error('The databases and the range files disagree');
    }

    const previous = await readCurrentVersion(this.#options.directory);
    const previousMeta = previous === null ? null : await this.#readMeta(previous);
    const watched = settings.internet === 'countries' ? settings.countries : [];
    const refusal = implausibility(previousMeta?.space ?? null, space, watched);
    if (refusal !== null) throw new Error(refusal);

    const sizes = await Promise.all(
      Object.values(GEO_FILES).map((file) => stat(join(staging, file))),
    );
    return {
      downloadedAt: this.#now().toISOString(),
      bytes: sizes.reduce((sum, each) => sum + each.size, 0),
      space,
    };
  }

  /**
   * Removes the copies other than the ones named, and any unfinished one.
   *
   * @param keep - The copies to keep.
   * @returns Once done.
   */
  async #prune(keep: readonly (string | null)[]): Promise<void> {
    const entries = await readdir(this.#options.directory);
    await Promise.all(
      entries
        .filter(
          (entry) => (isVersionName(entry) && !keep.includes(entry)) || entry.startsWith('.v-'),
        )
        .map((entry) => rm(join(this.#options.directory, entry), { recursive: true, force: true })),
    );
  }

  /**
   * What a copy's `meta.json` says.
   *
   * @param version - The copy.
   * @returns Its meta, or null when unreadable.
   */
  async #readMeta(version: string): Promise<CopyMeta | null> {
    try {
      const meta = JSON.parse(
        await readFile(join(this.#options.directory, version, META_FILE), 'utf8'),
      ) as CopyMeta;
      return typeof meta.downloadedAt === 'string' && typeof meta.bytes === 'number' ? meta : null;
    } catch {
      return null;
    }
  }

  /**
   * The last failure remembered.
   *
   * @returns It, or nothing.
   */
  async #readFailure(): Promise<FailureNote> {
    try {
      const note = JSON.parse(
        await readFile(join(this.#options.directory, STATUS_FILE), 'utf8'),
      ) as FailureNote;
      return {
        error: typeof note.error === 'string' ? note.error : null,
        errorAt: note.errorAt ?? null,
      };
    } catch {
      return { error: null, errorAt: null };
    }
  }

  /**
   * Remembers the last failure, or that there is none.
   *
   * @param note - The failure.
   * @returns Once written.
   */
  async #writeFailure(note: FailureNote): Promise<void> {
    await mkdir(this.#options.directory, { recursive: true });
    await writeFile(join(this.#options.directory, STATUS_FILE), JSON.stringify(note));
  }

  /**
   * Records an event of the firewall's.
   *
   * @param kind - `geoip_updated` or `geoip_failed`.
   * @param details - What to keep with it.
   * @returns Once recorded; a failed write is logged.
   */
  async #event(kind: string, details: Record<string, unknown>): Promise<void> {
    await this.#options.db
      .insert(schema.history.firewallEvents)
      .values({ time: this.#now(), kind, details })
      .catch((error: unknown) => {
        this.#options.logger.warn({ err: error }, 'Could not record a firewall event');
      });
  }
}
