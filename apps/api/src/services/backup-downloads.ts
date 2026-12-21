/**
 * The tickets a backup is downloaded with.
 *
 * A browser downloads a file by following a link, and a link carries no `Authorization` header: so
 * the signed-in owner asks for the download (`POST …/download`, with their credential) and gets a
 * ticket, and the browser follows `GET /backup/downloads/<ticket>`, which needs nothing else. A
 * ticket is 32 random bytes, kept only in this process' memory, good once and for ten minutes.
 */
import { randomBytes } from 'node:crypto';

/** How long a ticket stays good after it was issued. */
export const DOWNLOAD_TICKET_TTL_MS = 10 * 60 * 1000;

/** How often expired tickets are let go. */
const SWEEP_INTERVAL_MS = 60 * 1000;

/** A download the backup service staged, and when its ticket stops being good. */
export type StagedDownload = {
  /** The staging folder's name, which the backup service removes on release. */
  readonly token: string;

  /** The archive's file name. */
  readonly fileName: string;

  /** Its size. */
  readonly bytes: number;

  /** When the ticket expires, in epoch milliseconds. */
  readonly expiresAt: number;
};

/** The tickets issued and not yet used. */
export class BackupDownloads {
  readonly #tickets = new Map<string, StagedDownload>();
  readonly #now: () => number;
  readonly #release: (token: string) => void;
  #timer: NodeJS.Timeout | null = null;

  /**
   * @param release - Lets the backup service remove a staged download nobody fetched.
   * @param now - The clock, in epoch milliseconds.
   */
  public constructor(release: (token: string) => void, now: () => number = Date.now) {
    this.#release = release;
    this.#now = now;
  }

  /**
   * Issues a ticket for a staged download.
   *
   * @param download - What the backup service staged.
   * @param download.token - Its staging folder.
   * @param download.fileName - The archive's file name.
   * @param download.bytes - Its size.
   * @returns The ticket.
   */
  public issue(download: {
    readonly token: string;
    readonly fileName: string;
    readonly bytes: number;
  }): string {
    const ticket = randomBytes(32).toString('base64url');

    this.#tickets.set(ticket, { ...download, expiresAt: this.#now() + DOWNLOAD_TICKET_TTL_MS });

    return ticket;
  }

  /**
   * The download a ticket is good for, without using it up: for a `HEAD`.
   *
   * @param ticket - The ticket.
   * @returns The download, or null when the ticket is unknown, used or expired.
   */
  public peek(ticket: string): StagedDownload | null {
    const download = this.#tickets.get(ticket);

    return download === undefined || download.expiresAt <= this.#now() ? null : download;
  }

  /**
   * Uses a ticket up.
   *
   * @param ticket - The ticket.
   * @returns The download, or null when the ticket is unknown, used or expired.
   */
  public take(ticket: string): StagedDownload | null {
    const download = this.peek(ticket);

    this.#tickets.delete(ticket);

    return download;
  }

  /** Lets go of the expired tickets' downloads; once a minute from {@link start}. */
  public sweep(): void {
    const now = this.#now();

    for (const [ticket, download] of this.#tickets) {
      if (download.expiresAt <= now) {
        this.#tickets.delete(ticket);
        this.#release(download.token);
      }
    }
  }

  /** Starts sweeping. */
  public start(): void {
    this.#timer ??= setInterval(() => {
      this.sweep();
    }, SWEEP_INTERVAL_MS).unref();
  }

  /** Stops sweeping. */
  public stop(): void {
    if (this.#timer !== null) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }
}
