/**
 * The firewall's live side in `api` (HANDOFF_FIREWALL.md §9.4): the last five minutes `core` sends, kept so a page
 * that opens gets the whole list at once, labelled with the people of the house, and forwarded to the pages open
 * at most once a second; and the last word from `netwatch`, for the page's status line.
 *
 * The people come from the sessions: the address a session was last seen from (or signed in from) names whoever
 * holds it. Only `api` reads the sessions; `core` never sees them.
 */
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';

import type { BusClient, BusSubscription } from '@nebulahome/bus';
import {
  busSubjects,
  firewallLiveSchema,
  firewallStatusSchema,
  type FirewallLive,
  type FirewallLiveRow,
  type FirewallStatus,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import { normalizeIp } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import type { EventFanout } from './events.js';

/** How often the changes go to the pages open. */
const FORWARD_MS = 1000;

/** How often the people are read again from the sessions. */
const PEOPLE_MS = 60_000;

/** After this long without a word from `netwatch`, its numbers are old. */
export const NETWATCH_STALE_MS = 90_000;

/** What the cache needs. */
export type FirewallLiveOptions = {
  readonly db: Database;
  readonly events: EventFanout;
  readonly logger: PlatformLogger;
  readonly now?: () => number;
};

/** The last five minutes and the last status, kept for the pages. */
export class FirewallLiveCache {
  readonly #options: FirewallLiveOptions;
  readonly #now: () => number;
  readonly #rows = new Map<string, FirewallLiveRow>();
  readonly #pending = new Map<string, FirewallLiveRow>();
  readonly #removed = new Set<string>();
  #isFullPending = false;
  #people = new Map<string, string>();
  #status: { readonly status: FirewallStatus; readonly receivedAt: number } | null = null;
  #timers: NodeJS.Timeout[] = [];

  /**
   * Prepares the cache; nothing is received until {@link FirewallLiveCache.start}.
   *
   * @param options - What it needs.
   */
  constructor(options: FirewallLiveOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  /**
   * Follows `core`'s list and `netwatch`'s status.
   *
   * @param client - The bus.
   * @returns The subscriptions, for the service to end.
   */
  start(client: BusClient): BusSubscription[] {
    const forward = setInterval(() => {
      this.flush();
    }, FORWARD_MS);
    const people = setInterval(() => {
      void this.readPeople();
    }, PEOPLE_MS);
    forward.unref();
    people.unref();
    this.#timers = [forward, people];
    void this.readPeople();
    return [
      client.subscribe(busSubjects.firewallLive(), firewallLiveSchema, (live) => {
        this.take(live);
        return Promise.resolve();
      }),
      client.subscribe(busSubjects.firewallStatus(), firewallStatusSchema, async (status) => {
        this.#status = { status, receivedAt: this.#now() };
        await this.#addHits(status.hits);
      }),
    ];
  }

  /**
   * Adds what each rule stopped to its count.
   *
   * @param hits - The connections each rule stopped since the last status.
   * @returns Once written; a failure is logged.
   */
  async #addHits(hits: readonly { readonly id: string; readonly count: number }[]): Promise<void> {
    const rules = schema.system.firewallRules;
    try {
      // shortcut: one update per rule, at most 500 a status; a single statement if thousands of rules hit at once.
      for (const hit of hits.slice(0, 500)) {
        // eslint-disable-next-line no-await-in-loop -- a few at a time; one connection is enough
        await this.#options.db
          .update(rules)
          .set({ hits: sql`${rules.hits} + ${hit.count}` })
          .where(eq(rules.id, hit.id));
      }
    } catch (error) {
      this.#options.logger.warn({ err: error }, "Could not count the rules' hits");
    }
  }

  /** Stops forwarding. */
  stop(): void {
    for (const timer of this.#timers) clearInterval(timer);
    this.#timers = [];
  }

  /**
   * Takes what `core` sent.
   *
   * @param live - The changes, or the whole list.
   */
  take(live: FirewallLive): void {
    if (live.isFull) {
      this.#rows.clear();
      this.#pending.clear();
      this.#removed.clear();
      this.#isFullPending = true;
    }
    for (const row of live.rows) {
      const labelled = { ...row, person: this.#people.get(row.remote) ?? null };
      this.#rows.set(row.remote, labelled);
      this.#pending.set(row.remote, labelled);
      this.#removed.delete(row.remote);
    }
    for (const remote of live.removed) {
      this.#rows.delete(remote);
      this.#pending.delete(remote);
      this.#removed.add(remote);
    }
  }

  /** Sends the pages open what changed since the last time, in one message. */
  flush(): void {
    if (!this.#isFullPending && this.#pending.size === 0 && this.#removed.size === 0) return;
    const live: FirewallLive = this.#isFullPending
      ? this.snapshot()
      : {
          at: new Date(this.#now()),
          isFull: false,
          rows: [...this.#pending.values()],
          removed: [...this.#removed],
        };
    this.#pending.clear();
    this.#removed.clear();
    this.#isFullPending = false;
    this.#options.events.broadcast('firewall', { type: 'firewall_live', live });
  }

  /**
   * Who of the house was last seen at an address.
   *
   * @param remote - The address, canonical.
   * @returns Their name, or null.
   */
  personAt(remote: string): string | null {
    return this.#people.get(remote) ?? null;
  }

  /**
   * The device of your network at an address, as `core` named it in the last five minutes.
   *
   * @param remote - The address, canonical.
   * @returns Its name, or null.
   */
  deviceAt(remote: string): string | null {
    return this.#rows.get(remote)?.device ?? null;
  }

  /**
   * The whole list, for a page that just opened.
   *
   * @returns The last five minutes.
   */
  snapshot(): FirewallLive {
    return { at: new Date(this.#now()), isFull: true, rows: [...this.#rows.values()], removed: [] };
  }

  /**
   * The last word from `netwatch`.
   *
   * @returns Its status and whether it is old, or null when it never spoke.
   */
  status(): { readonly status: FirewallStatus; readonly isStale: boolean } | null {
    if (this.#status === null) return null;
    return {
      status: this.#status.status,
      isStale: this.#now() - this.#status.receivedAt > NETWATCH_STALE_MS,
    };
  }

  /**
   * Reads who of the house is at which address, from the sessions still open.
   *
   * @returns Once read; a failure keeps the last names.
   */
  async readPeople(): Promise<void> {
    const { sessions, users } = schema.auth;
    const rows = await this.#options.db
      .select({
        lastIp: sessions.lastIp,
        ipAddress: sessions.ipAddress,
        displayName: users.displayName,
        username: users.username,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date(this.#now()))))
      .orderBy(desc(sessions.lastSeenAt))
      .limit(2000)
      .catch((error: unknown) => {
        this.#options.logger.debug({ err: error }, 'Could not read the people of the sessions');
        return null;
      });
    if (rows === null) return;
    const people = new Map<string, string>();
    for (const row of rows) {
      const address = normalizeIp(row.lastIp ?? row.ipAddress ?? '');
      // The most recent session at an address names it.
      if (address !== null && !people.has(address))
        people.set(address, row.displayName === '' ? row.username : row.displayName);
    }
    this.#people = people;
  }
}
