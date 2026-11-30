/**
 * What the firewall did or noticed (HANDOFF_FIREWALL.md §8): a sign-in that failed, an address slowed down, a rule
 * changed. Shown among an address's requests, and later as toasts (PLAN_FIREWALL.md F6). The same event of the
 * same address within a minute is one row with a count, so a flood of failed sign-ins is a handful of rows.
 */
import type { BusClient, BusSubscription } from '@nebulahome/bus';
import { busSubjects, firewallAuthFailedSchema } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import { normalizeIp } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

/** The kinds of event. */
export type FirewallEventKind =
  | 'sign_in_failed'
  | 'mqtt_sign_in_failed'
  | 'slowed_down'
  | 'blocked_auto'
  | 'stopped'
  | 'blocked'
  | 'unblocked'
  | 'allowed'
  | 'rule_changed'
  | 'off'
  | 'on'
  | 'geoip_updated'
  | 'geoip_failed';

/** An event waiting to be written. */
type Pending = {
  readonly time: Date;
  readonly remote: string | null;
  readonly kind: FirewallEventKind;
  readonly details: Record<string, unknown>;
  count: number;
  lastMs: number;
};

/** How long the same event of the same address is folded into one row. */
const FOLD_MS = 60_000;
/** How often the events are written. */
const FLUSH_MS = 2000;
/** The most events waiting; past it, new ones are dropped. */
const MAX_PENDING = 5000;

/** The firewall's events. */
export class FirewallEvents {
  readonly #db: Database;
  readonly #logger: PlatformLogger;
  readonly #now: () => number;
  readonly #pending = new Map<string, Pending>();
  #timer: NodeJS.Timeout | undefined;
  #listener:
    | ((kind: FirewallEventKind, remote: string | null, details: Record<string, unknown>) => void)
    | undefined;

  /**
   * Prepares the writer.
   *
   * @param options - What it needs.
   * @param options.db - The database.
   * @param options.logger - The logger.
   * @param options.now - The clock.
   */
  constructor(options: { db: Database; logger: PlatformLogger; now?: () => number }) {
    this.#db = options.db;
    this.#logger = options.logger;
    this.#now = options.now ?? Date.now;
  }

  /**
   * Follows the MQTT broker's refused sign-ins, which `hub` reports (PLAN_FIREWALL.md F4.3).
   *
   * @param client - The bus.
   * @returns The subscription.
   */
  follow(client: BusClient): BusSubscription {
    return client.subscribe(
      busSubjects.firewallAuthFailed(),
      firewallAuthFailedSchema,
      (failure) => {
        const remote = normalizeIp(failure.remote);
        if (remote !== null)
          this.record('mqtt_sign_in_failed', remote, { username: failure.username });
        return Promise.resolve();
      },
    );
  }

  /**
   * Tells one listener of every event as it is noted, before any folding: the automatic blocks count them.
   *
   * @param listener - Told the kind, the address and the details.
   */
  listen(
    listener: (
      kind: FirewallEventKind,
      remote: string | null,
      details: Record<string, unknown>,
    ) => void,
  ): void {
    this.#listener = listener;
  }

  /** Starts writing. */
  start(): void {
    this.#timer = setInterval(() => {
      void this.flush(false);
    }, FLUSH_MS);
    this.#timer.unref();
  }

  /**
   * Stops, writing what waits.
   *
   * @returns Once written.
   */
  async stop(): Promise<void> {
    clearInterval(this.#timer);
    await this.flush(true);
  }

  /**
   * Notes an event.
   *
   * @param kind - What happened.
   * @param remote - The address it concerns, or null for the firewall as a whole.
   * @param details - What to keep with it; the same details fold into one row with a count.
   */
  record(
    kind: FirewallEventKind,
    remote: string | null,
    details: Record<string, unknown> = {},
  ): void {
    this.#listener?.(kind, remote, details);
    const now = this.#now();
    const key = `${kind}|${remote ?? ''}|${JSON.stringify(details)}`;
    const same = this.#pending.get(key);
    if (same && now - same.lastMs < FOLD_MS) {
      same.count += 1;
      same.lastMs = now;
      return;
    }
    if (this.#pending.size >= MAX_PENDING) return;
    this.#pending.set(key, { time: new Date(now), remote, kind, details, count: 1, lastMs: now });
  }

  /**
   * Writes the events whose minute of folding is over.
   *
   * @param isAll - Write every event, folding or not.
   * @returns Once written; a failure is logged and the events dropped.
   */
  async flush(isAll: boolean): Promise<void> {
    const now = this.#now();
    const rows: (typeof schema.history.firewallEvents.$inferInsert)[] = [];
    for (const [key, event] of this.#pending) {
      if (!isAll && now - event.lastMs < FOLD_MS) continue;
      this.#pending.delete(key);
      rows.push({
        time: event.time,
        remote: event.remote,
        kind: event.kind,
        details: event.count > 1 ? { ...event.details, count: event.count } : event.details,
      });
    }
    if (rows.length === 0) return;
    await this.#db
      .insert(schema.history.firewallEvents)
      .values(rows)
      .catch((error: unknown) => {
        this.#logger.warn(
          { err: error, rows: rows.length },
          'Could not record the firewall’s events',
        );
      });
  }
}
