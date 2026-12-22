/**
 * How much the services write: what the owner chose, and the one source being recorded.
 */
import { LogPolicyFollower, setEveryStep, type BusClient } from '@nebulahome/bus';
import {
  busSubjects,
  LOG_RECORDING_MINUTES,
  PINO_LEVEL_BY_NAME,
  type LogPolicy,
  type LogRecording,
  type LogRecordingRequest,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { readSettingValues } from './settings.js';

/** The setting that says how much is written. */
export const LOG_LEVEL_SETTING = 'history.logs.min_level';

/** How often it is said again, for a service that started since. */
const REPEAT_MS = 60_000;

/** What it needs. */
export type LogPolicyOptions = {
  readonly db: Database;
  readonly bus: BusClient | undefined;

  /** This service's logger, which follows it too. */
  readonly logger: PlatformLogger;

  /** The clock. */
  readonly now?: () => Date;
};

/** Says how much to write, to every service. */
export class LogPolicyKeeper {
  readonly #options: LogPolicyOptions;
  readonly #now: () => Date;
  readonly #own: LogPolicyFollower;

  // shortcut: an api restart forgets it, and the services still stop on time; keep it in the
  // database if longer recordings are ever wanted.
  #recording: LogRecording | null = null;
  #timer: NodeJS.Timeout | undefined;

  /**
   * Prepares it.
   *
   * @param options - See {@link LogPolicyOptions}.
   */
  public constructor(options: LogPolicyOptions) {
    const { logger } = options;
    const usual = logger.level;

    this.#options = options;
    this.#now = options.now ?? ((): Date => new Date());
    this.#own = new LogPolicyFollower((isEveryStepOf) => {
      setEveryStep(logger, usual, isEveryStepOf({ kind: 'service', id: 'api' }));
    });
  }

  /**
   * The recording that runs.
   *
   * @returns It, or null.
   */
  public get recording(): LogRecording | null {
    return this.#recording !== null && this.#recording.until > this.#now() ? this.#recording : null;
  }

  /** Says it now, and every minute from now on. */
  public start(): void {
    void this.announce();
    this.#timer = setInterval(() => {
      void this.announce();
    }, REPEAT_MS);
    this.#timer.unref();
  }

  /** Stops saying it. */
  public stop(): void {
    clearInterval(this.#timer);
  }

  /**
   * Records every step of a source, in place of the one being recorded, or of none.
   *
   * @param source - The source; null to stop.
   * @returns The recording that runs now.
   */
  public async record(source: LogRecordingRequest | null): Promise<LogRecording | null> {
    this.#recording =
      source === null
        ? null
        : { ...source, until: new Date(this.#now().getTime() + LOG_RECORDING_MINUTES * 60_000) };
    await this.announce();

    return this.#recording;
  }

  /** Says it: after a change, and every minute. */
  public async announce(): Promise<void> {
    const { db, bus, logger } = this.#options;

    try {
      const level = Number((await readSettingValues(db)).get(LOG_LEVEL_SETTING));
      const policy: LogPolicy = {
        level: level < PINO_LEVEL_BY_NAME.info ? 'debug' : 'info',
        recording: this.recording,
      };

      this.#own.take(policy);
      bus?.publish(busSubjects.logPolicy(), policy);
    } catch (error: unknown) {
      logger.warn({ err: error }, 'Could not say how much to write');
    }
  }
}
