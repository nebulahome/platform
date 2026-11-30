/**
 * Proxies and tunnels in front of the server (HANDOFF_FIREWALL.md §6.7, PLAN_FIREWALL.md F7.2): who `api` believes
 * about who is really connecting. Nebula's own proxy appends the address on its socket to `X-Forwarded-For`; the
 * list is read from the end and believed only while each hop is trusted - Nebula's proxy on loopback, and the
 * machines the owner added. A tunnel that writes `Forwarded` or `CF-Connecting-IP` instead is read the same way,
 * and only when the call comes through it: whatever a caller writes in those headers itself is ignored.
 *
 * It also counts, for the suggestion (F7.3), the calls from one machine of your network that carry forwarding
 * headers: a tunnel nobody added yet makes everyone look like it.
 */
import type { IncomingMessage } from 'node:http';
import type { BlockList } from 'node:net';

import type { TrustedProxy } from '@nebulahome/contracts';
import { FIXED_HOME, inRanges, normalizeIp, rangeSet } from '@nebulahome/geoip';

/** A machine of your network that seems to forward calls. */
export type ProxySuggestion = {
  readonly address: string;
  readonly header: TrustedProxy['header'];
  readonly requests: number;
  /** How many of its calls carried the header, from 0 to 1. */
  readonly share: number;
};

/** What is counted of one machine of your network. */
type Seen = { total: number; withHeader: number; header: TrustedProxy['header'] };

/** The most machines counted. */
const MAX_SEEN = 64;

/** Calls with a forwarding header before a machine is suggested. */
const SUGGEST_AFTER = 20;

/** The share of its calls that must carry one. */
const SUGGEST_SHARE = 0.8;

/** Loopback: Nebula's own proxy, which is the only thing that reaches `api` directly. */
const LOOPBACK = new Set(['127.0.0.1', '::1']);

/**
 * The last `for=` of a `Forwarded` header: the one the trusted proxy added.
 *
 * @param header - The header.
 * @returns The address, canonical; null when there is none.
 */
export function lastForwardedFor(header: string): string | null {
  const parts = [...header.matchAll(/for=("?)\[?([^\]";,\s]+)\]?(?::\d+)?\1/giu)];
  const last = parts.at(-1)?.[2];
  return last === undefined ? null : normalizeIp(last);
}

/**
 * A header's value as one string.
 *
 * @param value - What Node parsed.
 * @returns The text, empty when absent.
 */
function textOf(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value.join(', ') : (value ?? '');
}

/** The proxies and tunnels `api` trusts. */
export class TrustedProxies {
  #entries: readonly { readonly proxy: TrustedProxy; readonly range: BlockList }[] = [];
  readonly #home = rangeSet(FIXED_HOME);
  readonly #seen = new Map<string, Seen>();

  /**
   * Uses a new list.
   *
   * @param proxies - The `firewall.proxies` setting.
   */
  set(proxies: readonly TrustedProxy[]): void {
    this.#entries = proxies.map((proxy) => ({ proxy, range: rangeSet([proxy.address]) }));
  }

  /**
   * The proxy an address is, if any.
   *
   * @param address - The address.
   * @returns The proxy, or undefined.
   */
  #proxyAt(address: string): TrustedProxy | undefined {
    const ip = normalizeIp(address);
    return ip === null
      ? undefined
      : this.#entries.find((entry) => inRanges(entry.range, ip))?.proxy;
  }

  /**
   * Whether a hop is believed about who is behind it: Fastify's `trustProxy`.
   *
   * @param address - The hop's address.
   * @param hop - How far from the socket: 0 is the socket itself.
   * @returns True to read the next address of the list.
   */
  trusts(address: string, hop: number): boolean {
    const ip = normalizeIp(address);
    if (ip === null) return false;
    if (hop === 0 && LOOPBACK.has(ip)) return true;
    return this.#proxyAt(ip) !== undefined;
  }

  /**
   * Before anything reads the caller's address: a call through a trusted tunnel that names the caller in
   * `Forwarded` or `CF-Connecting-IP` gets that address in `X-Forwarded-For`, so `request.ip` is the caller's.
   * Counts the calls of your network's machines for the suggestion too.
   *
   * @param raw - The call.
   */
  prepare(raw: IncomingMessage): void {
    if (!LOOPBACK.has(normalizeIp(raw.socket.remoteAddress) ?? '')) return;
    const list = textOf(raw.headers['x-forwarded-for'])
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
    const hop = list.at(-1);
    if (hop === undefined) return;
    const proxy = this.#proxyAt(hop);
    const forwarded = textOf(raw.headers.forwarded);
    const cf = textOf(raw.headers['cf-connecting-ip']).trim();

    if (proxy === undefined) {
      this.#count(
        hop,
        list.length > 1,
        forwarded !== '' ? 'forwarded' : cf !== '' ? 'cf-connecting-ip' : 'x-forwarded-for',
        forwarded !== '' || cf !== '',
      );
      return;
    }
    if (proxy.header === 'x-forwarded-for') return;
    const real = proxy.header === 'forwarded' ? lastForwardedFor(forwarded) : normalizeIp(cf);
    if (real !== null) raw.headers['x-forwarded-for'] = `${real}, ${hop}`;
  }

  /**
   * Counts one call of a machine, when it is of your network.
   *
   * @param hop - The machine.
   * @param hasList - Whether it sent an `X-Forwarded-For` of its own.
   * @param header - The header it wrote.
   * @param hasOther - Whether it sent `Forwarded` or `CF-Connecting-IP`.
   */
  #count(hop: string, hasList: boolean, header: TrustedProxy['header'], hasOther: boolean): void {
    const ip = normalizeIp(hop);
    if (ip === null || !inRanges(this.#home, ip)) return;
    let seen = this.#seen.get(ip);
    if (seen === undefined) {
      if (this.#seen.size >= MAX_SEEN) return;
      seen = { total: 0, withHeader: 0, header };
      this.#seen.set(ip, seen);
    }
    seen.total += 1;
    if (hasList || hasOther) {
      seen.withHeader += 1;
      seen.header = header;
    }
  }

  /**
   * The machine of your network that most looks like an untrusted tunnel: nearly every call it passes on says
   * who is behind it.
   *
   * @returns The suggestion, or null.
   */
  suggestion(): ProxySuggestion | null {
    let best: ProxySuggestion | null = null;
    for (const [address, seen] of this.#seen) {
      if (this.#proxyAt(address) !== undefined) continue;
      const share = seen.withHeader / Math.max(1, seen.total);
      if (seen.withHeader < SUGGEST_AFTER || share < SUGGEST_SHARE) continue;
      if (best === null || seen.withHeader > best.requests) {
        best = { address, header: seen.header, requests: seen.withHeader, share };
      }
    }
    return best;
  }
}
