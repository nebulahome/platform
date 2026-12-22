/**
 * Carrying the lines of every service to one destination.
 *
 * Each destination has cursors of its own, kept in a file: a database that is away holds nobody
 * back, and what it missed is read again from the files when it answers.
 */
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { failureReason } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { readNext, type Cursor } from './follow.js';
import { parseLines } from './parse.js';
import type { LogRecord } from './record.js';

/**
 * How long a destination is away before it is said. The database always is while the container
 * starts and stops, which is no problem and must not look like one.
 */
const AWAY_SAID_AFTER_MS = 60_000;

/** How a pass went. */
export type Pass =
  /** There was something, so there may be more. */
  | 'more'
  /** Everything there was is delivered. */
  | 'done'
  /** The destination, or a file, is away: try again later. */
  | 'away';

/** What a delivery needs. */
export type DeliveryOptions = {
  /** The destination, as its file and its lines name it. */
  readonly name: string;

  /** The folder of the services' folders. */
  readonly logsDir: string;

  /** Where the cursors are kept. */
  readonly stateDir: string;
  readonly logger: PlatformLogger;

  /**
   * Hands lines over.
   *
   * @param records - The lines.
   * @returns Once they are safe there; it rejects when they are not.
   */
  readonly deliver: (records: readonly LogRecord[]) => Promise<void>;

  /** The clock, in milliseconds. */
  readonly now?: () => number;
};

/** One destination and how far it has got. */
export class Delivery {
  readonly #options: DeliveryOptions;
  readonly #now: () => number;
  readonly #file: string;
  readonly #cursors: Record<string, Cursor>;
  #awaySince: number | null = null;
  #isAwaySaid = false;

  /**
   * Picks up where the destination was.
   *
   * @param options - See {@link DeliveryOptions}.
   */
  public constructor(options: DeliveryOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#file = path.join(options.stateDir, `${options.name}.json`);
    this.#cursors = this.#readCursors();
  }

  /**
   * Delivers a chunk of each service's lines: a little of each, so one that writes without end
   * does not keep the others waiting.
   *
   * @returns How it went.
   */
  public async pass(): Promise<Pass> {
    let hasMore = false;

    try {
      const services = readdirSync(this.#options.logsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);

      for (const service of services) {
        // eslint-disable-next-line no-await-in-loop -- one at a time: a failure stops the pass
        hasMore = (await this.#carry(service)) || hasMore;
      }
    } catch (error: unknown) {
      this.#sayAway(error);

      return 'away';
    }

    this.#sayBack();

    return hasMore ? 'more' : 'done';
  }

  /**
   * Delivers a chunk of one service's lines.
   *
   * @param service - The service.
   * @returns Whether there was any.
   */
  async #carry(service: string): Promise<boolean> {
    const { lines, cursor, lost } = readNext(
      path.join(this.#options.logsDir, service),
      this.#cursors[service],
    );

    if (lines.length === 0 || cursor === undefined) {
      return false;
    }

    await this.#options.deliver(parseLines(service, lines));

    if (lost !== undefined) {
      this.#options.logger.warn(
        { of: service, destination: this.#options.name, ...lost },
        'Lines were lost: they were deleted before they could be read',
      );
    }

    this.#cursors[service] = cursor;
    // Replaced in one go: a power cut leaves the old one or the new one.
    writeFileSync(`${this.#file}.tmp`, JSON.stringify(this.#cursors));
    renameSync(`${this.#file}.tmp`, this.#file);

    return true;
  }

  /**
   * Reads the cursors kept.
   *
   * @returns Them; none at the first start, or when the file does not read.
   */
  #readCursors(): Record<string, Cursor> {
    try {
      return JSON.parse(readFileSync(this.#file, 'utf8')) as Record<string, Cursor>;
    } catch {
      return {};
    }
  }

  /**
   * Says the destination is away, once, when it has been for a while.
   *
   * @param error - Why.
   */
  #sayAway(error: unknown): void {
    this.#awaySince ??= this.#now();

    if (!this.#isAwaySaid && this.#now() - this.#awaySince >= AWAY_SAID_AFTER_MS) {
      this.#isAwaySaid = true;
      // The reason alone: a failed query's own message holds every line it carried.
      this.#options.logger.warn(
        { destination: this.#options.name, reason: failureReason(error) },
        'Lines are waiting in their files: they cannot be delivered',
      );
    }
  }

  /** Says the destination is back, when it was said to be away. */
  #sayBack(): void {
    if (this.#isAwaySaid && this.#awaySince !== null) {
      this.#options.logger.info(
        { destination: this.#options.name, awayMs: this.#now() - this.#awaySince },
        'Lines are delivered again',
      );
    }

    this.#awaySince = null;
    this.#isAwaySaid = false;
  }
}
