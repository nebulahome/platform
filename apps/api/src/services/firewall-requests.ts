/**
 * The firewall's record of the calls to the API (HANDOFF_FIREWALL.md §6.4, U31, U32): who called, what, with
 * which answer, how big and how long. A row per run of repeats - the same address, method, path, answer and
 * username in a row, each within a minute of the last - so a flood is a few rows, not millions.
 *
 * Rows are written once their run ends (10 seconds without a repeat, or a minute long), a few seconds late. An
 * address may start at most 60 runs a minute; past that its calls are counted in one row, path `…`.
 */
import { schema, type Database } from '@nebulahome/db';
import { addressKey } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

/** One call, as the server answered it. */
export type RequestRecord = {
  readonly at: Date;
  readonly remote: string;
  readonly method: string;
  /** The path with its secrets hidden and without its query. */
  readonly path: string;
  readonly status: number;
  readonly bytes: number;
  readonly durationMs: number;
  readonly userAgent: string | null;
  /** The username tried at a sign-in; never a password. */
  readonly username: string | null;
};

/** A row of `history.firewall_requests`. */
type RequestRow = typeof schema.history.firewallRequests.$inferInsert;

/** A run still open. */
type Run = { row: RequestRow; readonly key: string; readonly startedMs: number; lastMs: number };

/** A run ends after this long without a repeat. */
const IDLE_MS = 10_000;

/** Rows a statement writes at most: 11 columns each, well under PostgreSQL's 65,535 parameters. */
const INSERT_BATCH = 1000;
/** A run lasts at most this long. */
const LONGEST_MS = 60_000;
/** The most runs an address may start in a minute. */
const RUNS_PER_MINUTE = 60;
/** The most rows waiting to be written; past it, the oldest are dropped. */
const MAX_PENDING = 10_000;
/** How often the finished runs are written. */
const FLUSH_MS = 2000;

/** What the record needs. */
export type FirewallRequestLogOptions = {
  readonly db: Database;
  readonly logger: PlatformLogger;
  readonly now?: () => number;
};

/** The record of the calls to the API. */
export class FirewallRequestLog {
  readonly #options: FirewallRequestLogOptions;
  readonly #now: () => number;
  /** The run open per address. */
  readonly #open = new Map<string, Run>();
  /** Per address, the minute and how many runs it started in it. */
  readonly #started = new Map<string, { minute: number; count: number }>();
  #pending: RequestRow[] = [];
  #timer: NodeJS.Timeout | undefined;

  /**
   * Prepares the record; nothing is written until {@link FirewallRequestLog.start}.
   *
   * @param options - What it needs.
   */
  constructor(options: FirewallRequestLogOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  /** Starts writing the finished runs. */
  start(): void {
    this.#timer = setInterval(() => {
      void this.flush(false);
    }, FLUSH_MS);
    this.#timer.unref();
  }

  /**
   * Stops, writing every run still open.
   *
   * @returns Once written.
   */
  async stop(): Promise<void> {
    clearInterval(this.#timer);
    await this.flush(true);
  }

  /**
   * Takes one call.
   *
   * @param record - The call.
   */
  record(record: RequestRecord): void {
    const atMs = record.at.getTime();
    const minute = Math.floor(atMs / 60_000);
    const key = [record.method, record.path, String(record.status), record.username ?? ''].join(
      ' ',
    );
    const open = this.#open.get(record.remote);
    if (open?.key === key && atMs - open.lastMs <= IDLE_MS && atMs - open.startedMs <= LONGEST_MS) {
      open.lastMs = atMs;
      open.row = {
        ...open.row,
        lastAt: record.at,
        repeats: (open.row.repeats ?? 1) + 1,
        bytes: Math.min(2_147_483_647, (open.row.bytes ?? 0) + record.bytes),
        durationMs: record.durationMs,
      };
      return;
    }
    // The cap is per address, an IPv6 one as its /64: hopping inside it does not get round it.
    const capKey = addressKey(record.remote) ?? record.remote;
    const started = this.#started.get(capKey);
    const count = started?.minute === minute ? started.count + 1 : 1;
    this.#started.set(capKey, { minute, count });
    // Past the cap an address's calls still count, in one run without a path of its own.
    const isOver = count > RUNS_PER_MINUTE;
    const overKey = '* … 0 ';
    if (isOver && open?.key === overKey) {
      open.lastMs = atMs;
      open.row = { ...open.row, lastAt: record.at, repeats: (open.row.repeats ?? 1) + 1 };
      return;
    }
    if (open) this.#close(open);
    this.#open.set(record.remote, {
      key: isOver ? overKey : key,
      startedMs: atMs,
      lastMs: atMs,
      row: isOver
        ? {
            time: record.at,
            lastAt: record.at,
            remote: record.remote,
            method: '*',
            path: '…',
            status: 0,
            repeats: 1,
          }
        : {
            time: record.at,
            lastAt: record.at,
            remote: record.remote,
            method: record.method,
            path: record.path,
            status: record.status,
            repeats: 1,
            bytes: Math.min(2_147_483_647, record.bytes),
            durationMs: record.durationMs,
            userAgent: record.userAgent?.slice(0, 200) ?? null,
            username: record.username?.slice(0, 120) ?? null,
          },
    });
  }

  /**
   * Queues a finished run.
   *
   * @param run - The run.
   */
  #close(run: Run): void {
    this.#pending.push(run.row);
    if (this.#pending.length > MAX_PENDING) this.#pending = this.#pending.slice(-MAX_PENDING);
  }

  /**
   * The runs still open, as rows, for a reader that wants the last few seconds too.
   *
   * @param remote - The address.
   * @returns Its open run, if any, and the ones waiting to be written.
   */
  unwritten(remote: string): RequestRow[] {
    const open = this.#open.get(remote);
    return [...this.#pending.filter((row) => row.remote === remote), ...(open ? [open.row] : [])];
  }

  /**
   * Writes the runs that ended.
   *
   * @param isAll - Close the open runs too.
   * @returns Once written; a failure is logged and the rows dropped (they are history, not state).
   */
  async flush(isAll: boolean): Promise<void> {
    const now = this.#now();
    for (const [remote, run] of this.#open) {
      if (isAll || now - run.lastMs > IDLE_MS || now - run.startedMs > LONGEST_MS) {
        this.#close(run);
        this.#open.delete(remote);
      }
    }
    const minute = Math.floor(now / 60_000);
    for (const [remote, started] of this.#started)
      if (started.minute < minute) this.#started.delete(remote);
    if (this.#pending.length === 0) return;
    const rows = this.#pending;
    this.#pending = [];
    // In batches: one statement of thousands of rows would pass PostgreSQL's limit of parameters.
    for (let start = 0; start < rows.length; start += INSERT_BATCH) {
      const batch = rows.slice(start, start + INSERT_BATCH);
      // eslint-disable-next-line no-await-in-loop -- one batch after the other, on one connection
      await this.#options.db
        .insert(schema.history.firewallRequests)
        .values(batch)
        .catch((error: unknown) => {
          this.#options.logger.warn(
            { err: error, rows: batch.length },
            'Could not record the calls to the API',
          );
        });
    }
  }
}
