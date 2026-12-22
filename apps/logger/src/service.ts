/**
 * The `logger` service: every line of every service, from the files `s6-log` writes to the database
 * and to the container's output.
 */
import { setImmediate as breathe, setTimeout as sleep } from 'node:timers/promises';

import type { Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { Delivery, type Pass } from './delivery.js';
import { renderLines, type ContainerOutput } from './destinations/console.js';
import { saveLines } from './destinations/database.js';
import type { OwnLines } from './own-lines.js';
import { DEFAULT_SETTINGS, readLoggerSettings, type LoggerSettings } from './settings.js';

/** How often the files are looked at. */
const POLL_MS = 500;

/**
 * How long to wait when a destination is away: longer each time, up to half a minute. A database
 * that refuses writes says so in its own log each time it is asked.
 */
const AWAY_MS = 2000;
const LONGEST_AWAY_MS = 30_000;

/** How often the settings are read again. */
const SETTINGS_EVERY_MS = 10_000;

/** What the service needs. */
export type LoggerServiceOptions = {
  readonly logsDir: string;
  readonly stateDir: string;
  readonly db: Database;
  readonly logger: PlatformLogger;
  readonly output: ContainerOutput;
  readonly own: OwnLines;
};

/** The service. */
export class LoggerService {
  readonly #options: LoggerServiceOptions;
  readonly #stopping = new AbortController();
  readonly #console: Delivery;
  readonly #database: Delivery;
  #settings: LoggerSettings = DEFAULT_SETTINGS;
  #settingsReadAt = Number.NEGATIVE_INFINITY;
  #running: Promise<unknown> = Promise.resolve();

  /**
   * Prepares both destinations.
   *
   * @param options - See {@link LoggerServiceOptions}.
   */
  public constructor(options: LoggerServiceOptions) {
    const { logsDir, stateDir, db, logger, output } = options;

    this.#options = options;
    this.#console = new Delivery({
      name: 'docker',
      logsDir,
      stateDir,
      logger,

      /**
       * Prints lines.
       *
       * @param records - The lines.
       */
      deliver: async (records) => {
        await output.print(renderLines(records, this.#settings));
      },
    });
    this.#database = new Delivery({
      name: 'database',
      logsDir,
      stateDir,
      logger,

      /**
       * Saves lines.
       *
       * @param records - The lines.
       */
      deliver: async (records) => {
        // Until they are read once, what the owner chose to save is not known.
        if (this.#settingsReadAt === Number.NEGATIVE_INFINITY) {
          await this.#readSettings();
        }

        await saveLines(db, logger, records, this.#settings.minLevel);
      },
    });
  }

  /** Starts both, each at its own pace. */
  public start(): void {
    this.#running = Promise.all([
      this.#repeat(async () => this.#console.pass()),
      this.#repeat(async () => this.#passToDatabase()),
    ]);
  }

  /**
   * Stops, once the container's output has every line there is. The database has stopped before
   * this service when the container stops: it reads the rest at the next start.
   */
  public async stop(): Promise<void> {
    this.#stopping.abort();
    await this.#running;

    // eslint-disable-next-line no-await-in-loop -- a pass goes on from the one before
    while ((await this.#console.pass(true)) === 'more');
  }

  /**
   * Runs passes until the service stops, waiting when there is nothing to do.
   *
   * @param pass - One pass.
   */
  async #repeat(pass: () => Promise<Pass>): Promise<void> {
    const { signal } = this.#stopping;
    let awayMs = AWAY_MS;

    while (!signal.aborted) {
      // eslint-disable-next-line no-await-in-loop -- a pass goes on from the one before
      const went = await pass();

      if (went === 'more') {
        awayMs = AWAY_MS;
        // Behind by megabytes, there is always more: whatever else waits - a signal to stop, the
        // other destination - gets its turn between two passes.
        // eslint-disable-next-line no-await-in-loop -- see above
        await breathe();
      } else {
        // eslint-disable-next-line no-await-in-loop -- the wait between two passes
        await sleep(went === 'away' ? awayMs : POLL_MS, undefined, { signal }).catch(() => {
          // Stopped while waiting.
        });
        awayMs = went === 'away' ? Math.min(awayMs * 2, LONGEST_AWAY_MS) : AWAY_MS;
      }
    }
  }

  /**
   * One pass to the database: the settings when it is time, this service's own lines, the others'.
   *
   * @returns How it went.
   */
  async #passToDatabase(): Promise<Pass> {
    const { db, logger, own } = this.#options;

    try {
      if (Date.now() - this.#settingsReadAt >= SETTINGS_EVERY_MS) {
        await this.#readSettings();
      }

      await own.drain(async (records) => saveLines(db, logger, records, this.#settings.minLevel));
    } catch {
      // Away: the pass below meets the same and says it. The settings known so far go on holding.
    }

    return this.#database.pass();
  }

  /** Reads what the owner chose. */
  async #readSettings(): Promise<void> {
    this.#settings = await readLoggerSettings(this.#options.db);
    this.#settingsReadAt = Date.now();
  }
}
