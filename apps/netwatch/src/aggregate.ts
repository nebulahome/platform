/**
 * From conntrack's flows to the summary `core` receives every few seconds (HANDOFF_FIREWALL.md §6.2, §6.3.8).
 *
 * A flow is Nebula's when it reaches a port a process of Nebula listens on or a container Nebula installed
 * publishes, or when Nebula opened it. Everything else is one of the computer's other programs: counted by port,
 * never kept by address. Loopback, multicast and broadcast are left out altogether.
 *
 * Connections are counted at NEW. Bytes come from the differences between one listing and the next, and from
 * the last figures a DESTROY brings (F0: NEW carries none, DESTROY comes only after TIME_WAIT).
 */
import type { BlockList } from 'node:net';

import {
  FIREWALL_TRAFFIC_MAX_ROWS,
  type FirewallTraffic,
  type FirewallTrafficRow,
  type TrafficDirection,
  type TrafficProtocol,
} from '@nebulahome/contracts';

import type { Flow } from './conntrack/parse.js';
import { inRanges } from './proc/home.js';

/** What tells Nebula's flows from the rest. */
export type Perimeter = {
  /** Ports a process of Nebula listens on, `tcp:8443`, to its owner. */
  readonly listening: ReadonlyMap<string, string>;
  /** Ports of the computer published by a container Nebula installed, to `container:<name>`. */
  readonly published: ReadonlyMap<string, string>;
  /** Addresses of those containers on their own networks, to `container:<name>`. */
  readonly containerAddresses: ReadonlyMap<string, string>;
};

/** Where the server is: its own addresses, your network, and Nebula's perimeter. */
export type Surroundings = {
  readonly perimeter: Perimeter;
  readonly local: ReadonlySet<string>;
  readonly home: BlockList;
};

/** Which way a flow goes, seen from the server. */
export type FlowWay = 'in' | 'out' | 'container' | null;

/** A row's identity: everything but its counts. */
type RowShape = Omit<FirewallTrafficRow, 'connections' | 'bytesIn' | 'bytesOut'>;

/** What a flow is to the firewall. */
export type Classified =
  | { readonly kind: 'nebula'; readonly row: RowShape }
  | {
      readonly kind: 'other';
      readonly direction: TrafficDirection;
      readonly protocol: TrafficProtocol;
      readonly port: number;
    };

/**
 * Whether an address is never a connection worth showing: loopback, unspecified, multicast or broadcast.
 *
 * @param address - The address, canonical.
 * @returns True when it is noise.
 */
export function isNoise(address: string): boolean {
  if (address.includes(':')) {
    return address === '::' || address === '::1' || address.startsWith('ff');
  }
  const first = Number(address.split('.')[0]);
  return first === 0 || first === 127 || first >= 224;
}

/**
 * Which way a flow goes.
 *
 * @param flow - The flow.
 * @param around - Where the server is.
 * @returns `in` towards the server, `out` from it, `container` from one of Nebula's containers; null otherwise.
 */
export function wayOf(flow: Flow, around: Surroundings): FlowWay {
  const { src, dst } = flow.orig;
  if (isNoise(src) || isNoise(dst)) return null;
  const isFromHere = around.local.has(src);
  const isToHere = around.local.has(dst);
  if (isToHere && !isFromHere) return 'in';
  if (isFromHere && !isToHere) return 'out';
  if (around.perimeter.containerAddresses.has(src)) return 'container';
  return null;
}

/**
 * Tells what a flow is.
 *
 * @param flow - The flow.
 * @param around - Where the server is.
 * @param opener - For a flow going out: who of Nebula opened it, or null when none did.
 * @returns Nebula's row or another program's count; null for a flow left out.
 */
export function classify(
  flow: Flow,
  around: Surroundings,
  opener: string | null,
): Classified | null {
  const way = wayOf(flow, around);
  if (way === null) return null;
  const { protocol } = flow;
  if (way === 'in') {
    const port = flow.orig.dport;
    const key = `${protocol}:${String(port)}`;
    const owner = around.perimeter.listening.get(key) ?? around.perimeter.published.get(key);
    if (owner === undefined) return { kind: 'other', direction: 'in', protocol, port };
    const remote = flow.orig.src;
    return {
      kind: 'nebula',
      row: {
        remote,
        direction: 'in',
        outcome: inRanges(around.home, remote) ? 'lan' : 'let_in',
        protocol,
        port,
        owner,
      },
    };
  }
  const owner =
    way === 'container' ? (around.perimeter.containerAddresses.get(flow.orig.src) ?? null) : opener;
  const port = flow.orig.dport;
  if (owner === null) return { kind: 'other', direction: 'out', protocol, port };
  const remote = flow.orig.dst;
  return {
    kind: 'nebula',
    row: {
      remote,
      direction: 'out',
      outcome: inRanges(around.home, remote) ? 'lan' : 'out',
      protocol,
      port,
      owner,
    },
  };
}

/** A flow followed for its bytes. */
type Tracked = { readonly shape: RowShape; bytesOrig: number; bytesReply: number; seen: number };

/** The most flows followed at once; past it, new ones are counted but their bytes not measured. */
const MAX_TRACKED = 250_000;

/** The most distinct ports counted for the other programs in one window. */
const MAX_OTHER = 200;

/**
 * The key of a row.
 *
 * @param shape - The row's identity.
 * @returns A string unique to it.
 */
function keyOf(shape: RowShape): string {
  return [
    shape.remote,
    shape.direction,
    shape.outcome,
    shape.protocol,
    String(shape.port),
    shape.owner ?? '',
  ].join('|');
}

/** Sums flows into the summary of a window. */
export class TrafficAggregator {
  readonly #rows = new Map<string, FirewallTrafficRow>();
  readonly #other = new Map<string, FirewallTraffic['other'][number]>();
  readonly #tracked = new Map<number, Tracked>();
  #listing = 0;

  /**
   * The row of a shape in this window, made when missing.
   *
   * @param shape - The row's identity.
   * @returns The row, to add to.
   */
  #row(shape: RowShape): FirewallTrafficRow {
    const key = keyOf(shape);
    let row = this.#rows.get(key);
    if (row === undefined) {
      row = { ...shape, connections: 0, bytesIn: 0, bytesOut: 0 };
      this.#rows.set(key, row);
    }
    return row;
  }

  /**
   * Counts a new connection.
   *
   * @param flow - The NEW flow.
   * @param what - What it is.
   */
  count(flow: Flow, what: Classified): void {
    if (what.kind === 'other') {
      const key = `${what.direction}|${what.protocol}|${String(what.port)}`;
      const entry = this.#other.get(key);
      if (entry) entry.connections += 1;
      else if (this.#other.size < MAX_OTHER) {
        this.#other.set(key, {
          direction: what.direction,
          protocol: what.protocol,
          port: what.port,
          connections: 1,
        });
      }
      return;
    }
    this.#row(what.row).connections += 1;
    if (flow.id !== null && this.#tracked.size < MAX_TRACKED) {
      this.#tracked.set(flow.id, {
        shape: what.row,
        bytesOrig: 0,
        bytesReply: 0,
        seen: this.#listing,
      });
    }
  }

  /**
   * Counts attempts the firewall dropped: they never become connections, so conntrack never sees them (F0).
   *
   * @param remote - Who tried.
   * @param protocol - TCP or UDP.
   * @param port - The port of the server tried.
   * @param count - How many packets were dropped.
   * @param owner - The part of Nebula that port is, or null.
   */
  stop(
    remote: string,
    protocol: TrafficProtocol,
    port: number,
    count: number,
    owner: string | null,
  ): void {
    this.#row({ remote, direction: 'in', outcome: 'stopped', protocol, port, owner }).connections +=
      count;
  }

  /**
   * Adds the bytes a flow moved since it was last seen.
   *
   * @param flow - A flow of a listing, or a DESTROY with its last figures.
   * @param what - What it is, for a flow not followed yet; its bytes so far count from now.
   */
  measure(flow: Flow, what: Classified | null): void {
    if (flow.id === null) return;
    const orig = flow.orig.bytes;
    const reply = flow.reply?.bytes ?? null;
    if (orig === null || reply === null) return;
    let tracked = this.#tracked.get(flow.id);
    if (tracked === undefined) {
      if (what?.kind !== 'nebula' || flow.event === 'destroy' || this.#tracked.size >= MAX_TRACKED)
        return;
      tracked = { shape: what.row, bytesOrig: orig, bytesReply: reply, seen: this.#listing };
      this.#tracked.set(flow.id, tracked);
      return;
    }
    const sent = Math.max(0, orig - tracked.bytesOrig);
    const answered = Math.max(0, reply - tracked.bytesReply);
    tracked.bytesOrig = Math.max(tracked.bytesOrig, orig);
    tracked.bytesReply = Math.max(tracked.bytesReply, reply);
    tracked.seen = this.#listing;
    if (sent > 0 || answered > 0) {
      const row = this.#row(tracked.shape);
      // In: the remote sent the original direction. Out: the server did.
      row.bytesIn += tracked.shape.direction === 'in' ? sent : answered;
      row.bytesOut += tracked.shape.direction === 'in' ? answered : sent;
    }
    if (flow.event === 'destroy') this.#tracked.delete(flow.id);
  }

  /** Starts a listing: flows not seen in it are forgotten when it ends. */
  beginListing(): void {
    this.#listing += 1;
  }

  /** Ends a listing: forgets the flows it no longer had. */
  endListing(): void {
    for (const [id, tracked] of this.#tracked) {
      if (tracked.seen < this.#listing - 1) this.#tracked.delete(id);
    }
  }

  /**
   * How many flows are followed for their bytes.
   *
   * @returns The count.
   */
  get tracked(): number {
    return this.#tracked.size;
  }

  /**
   * The summary of the window, and a fresh one begins.
   *
   * @param at - The end of the window.
   * @param seconds - Its length.
   * @returns The summary, or null when nothing happened.
   */
  flush(at: Date, seconds: number): FirewallTraffic | null {
    const rows = [...this.#rows.values()].sort(
      (a, b) => b.connections - a.connections || b.bytesIn + b.bytesOut - (a.bytesIn + a.bytesOut),
    );
    const other = [...this.#other.values()];
    this.#rows.clear();
    this.#other.clear();
    if (rows.length === 0 && other.length === 0) return null;
    const kept = rows.slice(0, FIREWALL_TRAFFIC_MAX_ROWS);
    const others = new Map<string, FirewallTraffic['others'][number]>();
    for (const row of rows.slice(FIREWALL_TRAFFIC_MAX_ROWS)) {
      const key = `${row.direction}|${row.outcome}`;
      const sum = others.get(key) ?? {
        direction: row.direction,
        outcome: row.outcome,
        connections: 0,
        bytesIn: 0,
        bytesOut: 0,
      };
      sum.connections += row.connections;
      sum.bytesIn += row.bytesIn;
      sum.bytesOut += row.bytesOut;
      others.set(key, sum);
    }
    return { at, seconds, rows: kept, others: [...others.values()], other };
  }
}
