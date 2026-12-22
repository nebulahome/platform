/**
 * Carrying the lines of every service to one destination.
 *
 * Each destination has cursors of its own, kept in a file: a database that is away holds nobody
 * back, and what it missed is read again from the files when it answers.
 */
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { failureReason } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { dateOf, readNext, type Cursor, type RawLine, type Read } from './follow.js';
import { openTextStart, parseLines } from './parse.js';
import type { LogRecord } from './record.js';

/**
 * How long a destination is away before it is said. The database always is while the container
 * starts and stops, which is no problem and must not look like one: as long as `init-db` waits for it.
 */
const AWAY_SAID_AFTER_MS = 180_000;

/**
 * How long the last thing a service said may still go on. Postgres writes an error and the query it
 * was in as lines of their own, and a read can fall between them.
 */
const OPEN_MS = 1000;

/** The file the cursors are kept in, as it must read to be believed. */
const cursorsSchema = z.record(
  z.string(),
  z.object({
    file: z.string(),
    offset: z.int().nonnegative(),
    last: z.string(),
    done: z.array(z.string()),
  }),
);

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

  /** Why a service's files could not be read in this pass; the others' go on. */
  #unreadable: unknown = null;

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
   * @param isLast - Whether no other pass follows, so nothing waits to see if it goes on.
   * @returns How it went.
   */
  public async pass(isLast = false): Promise<Pass> {
    let hasMore = false;

    this.#unreadable = null;

    try {
      const services = readdirSync(this.#options.logsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);

      for (const service of services) {
        // eslint-disable-next-line no-await-in-loop -- one at a time: a failure stops the pass
        hasMore = (await this.#carry(service, isLast)) || hasMore;
      }
    } catch (error: unknown) {
      this.#sayAway(error);

      return 'away';
    }

    if (this.#unreadable === null) {
      this.#sayBack();
    } else {
      this.#sayAway(this.#unreadable);
    }

    return hasMore ? 'more' : 'done';
  }

  /**
   * Delivers a chunk of one service's lines.
   *
   * @param service - The service.
   * @param isLast - Whether no other pass follows.
   * @returns Whether there was any.
   */
  async #carry(service: string, isLast: boolean): Promise<boolean> {
    let read: Read;

    try {
      read = readNext(path.join(this.#options.logsDir, service), this.#cursors[service]);
    } catch (error: unknown) {
      this.#unreadable = error;

      return false;
    }

    const { lost } = read;
    const lines = isLast ? read.lines : this.#ended(read.lines);
    const next = read.lines[lines.length];
    const last = lines.at(-1);

    if (last === undefined || read.cursor === undefined) {
      return false;
    }

    await this.#options.deliver(parseLines(service, lines));

    if (lost !== undefined) {
      this.#options.logger.warn(
        { of: service, destination: this.#options.name, ...lost },
        'Lines were lost: they were deleted before they could be read',
      );
    }

    this.#cursors[service] =
      next === undefined ? read.cursor : { ...read.cursor, offset: next.offset, last: last.stamp };
    // Replaced in one go: a power cut leaves the old one or the new one.
    writeFileSync(`${this.#file}.tmp`, JSON.stringify(this.#cursors));
    renameSync(`${this.#file}.tmp`, this.#file);

    return true;
  }

  /**
   * The lines that can go: all but the last thing said, when it is text and may go on. That one is
   * read again at the next pass, where it comes first and goes as soon as it is old enough.
   *
   * @param lines - The lines read.
   * @returns Those that can go.
   */
  #ended(lines: readonly RawLine[]): readonly RawLine[] {
    const start = openTextStart(lines);
    const first = lines[0];

    if (start > 0 || first === undefined) {
      return lines.slice(0, start);
    }

    const isYoung = Math.abs(this.#now() - dateOf(first.stamp).getTime()) < OPEN_MS;

    return isYoung ? [] : lines;
  }

  /**
   * Reads the cursors kept.
   *
   * @returns Them; none at the first start, or when the file does not read.
   */
  #readCursors(): Record<string, Cursor> {
    try {
      return cursorsSchema.parse(JSON.parse(readFileSync(this.#file, 'utf8')));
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
