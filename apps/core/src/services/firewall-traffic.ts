/**
 * The firewall's traffic in `core` (HANDOFF_FIREWALL.md §6.5): `netwatch` sends what it counted every few
 * seconds; `core` names it - the country and the network of an address, the part of Nebula it was for, the house's
 * device at an address of your network - keeps a row a minute per address in `history.firewall_traffic`, and
 * hands the api the last five minutes, one row per address, at most once a second.
 *
 * `core` writes no rule (U21): what it receives only ever becomes history and a list on a page.
 */
import { readFile } from 'node:fs/promises';

import { inArray } from 'drizzle-orm';

import type { BusClient, BusSubscription } from '@nebulahome/bus';
import {
  FIREWALL_LIVE_MAX_ROWS,
  busSubjects,
  firewallTrafficSchema,
  type FirewallLive,
  type FirewallLiveRow,
  type FirewallTraffic,
  type FirewallTrafficRow,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import type { GeoLookup } from '@nebulahome/geoip';
import type { PlatformLogger } from '@nebulahome/logging';

import { BatchWriter } from '../persistence/batch-writer.js';

/** A row of `history.firewall_traffic`. */
type TrafficRow = typeof schema.history.firewallTraffic.$inferInsert;

/** The ports of the MQTT broker the hub runs. */
const MQTT_PORTS = new Set([1883, 8883]);

/** The live list's window, and the width of one of its bars. */
const LIVE_WINDOW_MS = 5 * 60_000;
const BUCKET_MS = 30_000;
const BUCKETS = 10;

/** The most addresses kept a minute; the rest is summed without its address. */
const MINUTE_MAX_ADDRESSES = 500;

/** How often the changes go to the api, and how often the whole list. */
const LIVE_PUBLISH_MS = 1000;
const LIVE_FULL_MS = 30_000;

/** How often the devices of your network are looked up by their hardware address. */
const DEVICES_MS = 60_000;

/**
 * The part of Nebula a connection was for, from who listens or opened it.
 *
 * @param row - The direction, the owner and the port.
 * @param row.direction - In or out.
 * @param row.owner - The owner `netwatch` found.
 * @param row.port - The port.
 * @returns `web`, `mqtt`, `integrations`, `updates`, `cloud`, `container:<name>`, `package:<id>`…
 */
export function serviceOf(row: Pick<FirewallTrafficRow, 'direction' | 'owner' | 'port'>): string {
  const { owner } = row;
  if (owner === null) return 'nebula';
  if (owner.startsWith('container:') || owner.startsWith('package:')) return owner;
  if (row.direction === 'in') {
    if (owner === 'proxy' || owner === 'api') return 'web';
    if (owner === 'hub') return MQTT_PORTS.has(row.port) ? 'mqtt' : 'hub';
    return owner;
  }
  switch (owner) {
    case 'hub':
      return 'integrations';
    case 'packet-manager':
      return 'updates';
    case 'api':
    case 'core':
      return 'cloud';
    case 'proxy':
      return 'certificates';
    default:
      return owner;
  }
}

/**
 * The 30 seconds a moment falls in.
 *
 * @param ms - The moment.
 * @returns The bucket's number.
 */
function bucketOf(ms: number): number {
  return Math.floor(ms / BUCKET_MS);
}

/**
 * The addresses of your network and their hardware addresses, from `/proc/net/arp`.
 *
 * @param text - The file.
 * @returns Address to lower-case hardware address; incomplete entries are left out.
 */
export function parseArp(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split('\n').slice(1)) {
    const [ip = '', , flags = '', mac = ''] = line.trim().split(/\s+/);
    if (
      flags !== '0x0' &&
      /^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(mac) &&
      mac !== '00:00:00:00:00:00'
    ) {
      out.set(ip, mac.toLowerCase());
    }
  }
  return out;
}

/** One address of the live list while it is kept. */
type LiveEntry = {
  row: FirewallLiveRow;
  /** Connections per 30 seconds, by bucket number. */
  readonly counts: Map<number, number>;
  lastMs: number;
};

/** What the service needs. */
export type FirewallTrafficOptions = {
  readonly client: BusClient;
  readonly db: Database;
  readonly geo: GeoLookup;
  readonly logger: PlatformLogger;
  /** `/proc/net/arp`, for the devices of your network. */
  readonly arpPath?: string;
  readonly now?: () => number;
};

/** The firewall's traffic: named, kept a minute per row, and live. */
export class FirewallTrafficService {
  readonly #options: FirewallTrafficOptions;
  readonly #now: () => number;
  readonly #writer: BatchWriter<TrafficRow>;
  readonly #minutes = new Map<number, Map<string, TrafficRow>>();
  readonly #live = new Map<string, LiveEntry>();
  readonly #changed = new Set<string>();
  readonly #removed = new Set<string>();
  #devices = new Map<string, string>();
  #timers: NodeJS.Timeout[] = [];

  /**
   * Prepares the service; nothing runs until {@link FirewallTrafficService.start}.
   *
   * @param options - What it needs.
   */
  constructor(options: FirewallTrafficOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#writer = new BatchWriter<TrafficRow>({
      name: 'firewall-traffic',
      logger: options.logger,
      flushIntervalMs: 5000,

      /**
       * Writes a batch of minutes.
       *
       * @param rows - The rows.
       * @returns Once written.
       */
      write: async (rows) => {
        await options.db.insert(schema.history.firewallTraffic).values([...rows]);
      },
    });
  }

  /**
   * Starts listening to `netwatch` and the timers.
   *
   * @returns The subscription, for the service to end.
   */
  start(): BusSubscription {
    this.#writer.start();
    /**
     * Runs work on a timer, logging what it throws.
     *
     * @param ms - How often.
     * @param work - The work.
     */
    const every = (ms: number, work: () => unknown): void => {
      const timer = setInterval(() => {
        void Promise.resolve()
          .then(work)
          .catch((error: unknown) => {
            this.#options.logger.warn(
              { err: error },
              'A periodic task of the firewall traffic failed',
            );
          });
      }, ms);
      timer.unref();
      this.#timers.push(timer);
    };
    every(LIVE_PUBLISH_MS, () => {
      this.#closeMinutes(false);
      this.publishChanges();
    });
    every(LIVE_FULL_MS, () => {
      this.publishFull();
    });
    every(DEVICES_MS, () => this.#readDevices());
    void this.#readDevices().catch(() => undefined);
    return this.#options.client.subscribe(
      busSubjects.firewallTraffic(),
      firewallTrafficSchema,
      (traffic) => {
        this.take(traffic);
        return Promise.resolve();
      },
    );
  }

  /**
   * Stops the timers and writes the minutes still open.
   *
   * @returns Once written.
   */
  async stop(): Promise<void> {
    for (const timer of this.#timers) clearInterval(timer);
    this.#timers = [];
    this.#closeMinutes(true);
    await this.#writer.stop();
  }

  /**
   * Takes a summary from `netwatch`.
   *
   * @param traffic - What it counted.
   */
  take(traffic: FirewallTraffic): void {
    const at = traffic.at.getTime();
    const minute = Math.floor(at / 60_000) * 60_000;
    let rows = this.#minutes.get(minute);
    if (rows === undefined) {
      rows = new Map();
      this.#minutes.set(minute, rows);
    }
    for (const row of traffic.rows) {
      const service = serviceOf(row);
      const isInternet = row.outcome !== 'lan';
      const country = isInternet ? this.#options.geo.country(row.remote) : null;
      const network = isInternet ? this.#options.geo.network(row.remote) : null;
      this.#addMinute(rows, {
        time: new Date(minute),
        remote: row.remote,
        direction: row.direction,
        service,
        port: row.port,
        outcome: row.outcome,
        connections: row.connections,
        bytesIn: row.bytesIn,
        bytesOut: row.bytesOut,
        country,
        asn: network?.asn ?? null,
      });
      this.#addLive(row, service, country, network, at);
    }
    for (const sum of traffic.others) {
      this.#addMinute(rows, {
        time: new Date(minute),
        remote: null,
        direction: sum.direction,
        service: 'nebula',
        port: null,
        outcome: sum.outcome,
        connections: sum.connections,
        bytesIn: sum.bytesIn,
        bytesOut: sum.bytesOut,
        country: null,
        asn: null,
      });
    }
    for (const count of traffic.other) {
      this.#addMinute(rows, {
        time: new Date(minute),
        remote: null,
        direction: count.direction,
        service: 'other',
        port: count.port,
        outcome: 'other',
        connections: count.connections,
        bytesIn: 0,
        bytesOut: 0,
        country: null,
        asn: null,
      });
    }
  }

  /**
   * Adds a row to its minute, summing it with the same address, service and outcome.
   *
   * @param rows - The minute's rows.
   * @param row - The row.
   */
  #addMinute(rows: Map<string, TrafficRow>, row: TrafficRow): void {
    const key = [
      row.remote ?? '',
      row.direction,
      row.service,
      String(row.port ?? ''),
      row.outcome,
    ].join('|');
    const existing = rows.get(key);
    if (existing === undefined) {
      rows.set(key, { ...row });
      return;
    }
    existing.connections += row.connections;
    existing.bytesIn = (existing.bytesIn ?? 0) + (row.bytesIn ?? 0);
    existing.bytesOut = (existing.bytesOut ?? 0) + (row.bytesOut ?? 0);
  }

  /**
   * Writes the minutes that are over: the first addresses by connections, the rest without their address.
   *
   * @param isAll - Write the minute still running too.
   */
  #closeMinutes(isAll: boolean): void {
    // A summary may arrive a few seconds late: a minute is closed 10 seconds after it ends.
    const open = Math.floor((this.#now() - 10_000) / 60_000) * 60_000;
    for (const [minute, rows] of this.#minutes) {
      if (!isAll && minute >= open) continue;
      this.#minutes.delete(minute);
      const addressed = [...rows.values()]
        .filter((row) => row.remote !== null)
        .sort((a, b) => b.connections - a.connections);
      const rest = [...rows.values()].filter((row) => row.remote === null);
      const folded = new Map<string, TrafficRow>();
      for (const row of addressed.slice(MINUTE_MAX_ADDRESSES)) {
        this.#addMinute(folded, {
          ...row,
          remote: null,
          country: null,
          asn: null,
          service: 'nebula',
          port: null,
        });
      }
      for (const row of [
        ...addressed.slice(0, MINUTE_MAX_ADDRESSES),
        ...rest,
        ...folded.values(),
      ]) {
        this.#writer.add(row);
      }
    }
  }

  /**
   * Adds a row to the live list.
   *
   * @param row - The row from `netwatch`.
   * @param service - The part of Nebula it was for.
   * @param country - Its country.
   * @param network - Its network.
   * @param at - When it was counted.
   */
  #addLive(
    row: FirewallTrafficRow,
    service: string,
    country: string | null,
    network: { asn: number; org: string } | null,
    at: number,
  ): void {
    let entry = this.#live.get(row.remote);
    if (entry === undefined) {
      entry = {
        row: {
          remote: row.remote,
          direction: row.direction,
          outcome: row.outcome,
          protocol: row.protocol,
          port: row.port,
          service,
          country,
          asn: network?.asn ?? null,
          org: network && network.org !== '' ? network.org : null,
          device: null,
          person: null,
          connections: 0,
          buckets: new Array<number>(BUCKETS).fill(0),
          bytes: 0,
          lastAt: new Date(at),
        },
        counts: new Map(),
        lastMs: at,
      };
      this.#live.set(row.remote, entry);
    }
    const bucket = bucketOf(at);
    if (row.connections > 0) {
      entry.counts.set(bucket, (entry.counts.get(bucket) ?? 0) + row.connections);
      // The row shows what the address did last.
      entry.row = {
        ...entry.row,
        direction: row.direction,
        outcome: row.outcome,
        protocol: row.protocol,
        port: row.port,
        service,
      };
    }
    entry.lastMs = Math.max(entry.lastMs, at);
    entry.row = {
      ...entry.row,
      device: row.outcome === 'lan' ? (this.#devices.get(row.remote) ?? null) : null,
      bytes: entry.row.bytes + row.bytesIn + row.bytesOut,
      lastAt: new Date(entry.lastMs),
    };
    this.#changed.add(row.remote);
  }

  /**
   * An entry's row as the page shows it: its bars ending with the 30 seconds of its last connection.
   *
   * @param entry - The entry.
   * @returns The row.
   */
  #rowOf(entry: LiveEntry): FirewallLiveRow {
    const last = bucketOf(entry.lastMs);
    for (const bucket of entry.counts.keys()) {
      if (bucket <= last - BUCKETS) entry.counts.delete(bucket);
    }
    const buckets = [...Array<number>(BUCKETS).keys()].map(
      (index) => entry.counts.get(last - BUCKETS + 1 + index) ?? 0,
    );
    return { ...entry.row, buckets, connections: buckets.reduce((sum, n) => sum + n, 0) };
  }

  /** Drops the addresses quiet for five minutes. */
  #prune(): void {
    const oldest = this.#now() - LIVE_WINDOW_MS;
    for (const [remote, entry] of this.#live) {
      if (entry.lastMs < oldest) {
        this.#live.delete(remote);
        this.#changed.delete(remote);
        this.#removed.add(remote);
      }
    }
    // Over the cap, the quietest go first.
    if (this.#live.size > FIREWALL_LIVE_MAX_ROWS) {
      const byAge = [...this.#live.values()].sort((a, b) => a.lastMs - b.lastMs);
      for (const entry of byAge.slice(0, this.#live.size - FIREWALL_LIVE_MAX_ROWS)) {
        this.#live.delete(entry.row.remote);
        this.#changed.delete(entry.row.remote);
        this.#removed.add(entry.row.remote);
      }
    }
  }

  /** Hands the api what changed since the last time. */
  publishChanges(): void {
    this.#prune();
    if (this.#changed.size === 0 && this.#removed.size === 0) return;
    const rows = [...this.#changed]
      .map((remote) => this.#live.get(remote))
      .filter((entry): entry is LiveEntry => entry !== undefined)
      .map((entry) => this.#rowOf(entry));
    const live: FirewallLive = {
      at: new Date(this.#now()),
      isFull: false,
      rows: rows.slice(0, FIREWALL_LIVE_MAX_ROWS),
      removed: [...this.#removed].slice(0, FIREWALL_LIVE_MAX_ROWS),
    };
    this.#changed.clear();
    this.#removed.clear();
    this.#options.client.publish(busSubjects.firewallLive(), live);
  }

  /** Hands the api the whole list, so one that started late catches up. */
  publishFull(): void {
    this.#prune();
    const live: FirewallLive = {
      at: new Date(this.#now()),
      isFull: true,
      rows: [...this.#live.values()].map((entry) => this.#rowOf(entry)),
      removed: [],
    };
    this.#changed.clear();
    this.#removed.clear();
    this.#options.client.publish(busSubjects.firewallLive(), live);
  }

  /**
   * Looks up the devices of your network by their hardware address.
   *
   * @returns Once read; a failure keeps the last names.
   */
  async #readDevices(): Promise<void> {
    const arp = parseArp(
      await readFile(this.#options.arpPath ?? '/proc/net/arp', 'utf8').catch(() => ''),
    );
    const macs = [...new Set(arp.values())];
    if (macs.length === 0) {
      this.#devices = new Map();
      return;
    }
    const rows = await this.#options.db
      .select({ mac: schema.registry.devices.mac, name: schema.registry.devices.name })
      .from(schema.registry.devices)
      .where(inArray(schema.registry.devices.mac, macs.slice(0, 1000)))
      .catch(() => null);
    if (rows === null) return;
    const nameOf = new Map(rows.map((row) => [row.mac ?? '', row.name]));
    const devices = new Map<string, string>();
    for (const [ip, mac] of arp) {
      const name = nameOf.get(mac);
      if (name !== undefined) devices.set(ip, name);
    }
    this.#devices = devices;
  }
}
