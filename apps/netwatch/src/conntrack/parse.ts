/**
 * The lines `conntrack` prints, read into flows. Two forms, the same fields:
 *
 * ```
 * [1795998424.602659]	    [NEW] ipv4     2 tcp      6 120 SYN_SENT src=192.168.50.10 dst=192.168.50.1 sport=47896
 *   dport=8443 [UNREPLIED] src=192.168.50.1 dst=192.168.50.10 sport=8443 dport=47896 id=2699367456
 * ipv4     2 tcp      6 431999 ESTABLISHED src=… dst=… sport=… dport=… packets=10 bytes=1234 src=… … id=123
 * ```
 *
 * The first `src`/`dst`/`sport`/`dport`/`packets`/`bytes` are the original direction (who opened it), the second
 * the reply. The last `id=` is conntrack's id of the flow (an ICMP tuple has an `id=` of its own before it).
 */
import { normalizeIp } from '@nebulahome/geoip';

/** One direction of a flow. */
export type FlowTuple = {
  readonly src: string;
  readonly dst: string;
  readonly sport: number;
  readonly dport: number;
  /** Bytes sent this way; null when the computer does not measure them. */
  readonly bytes: number | null;
};

/** A connection as conntrack reports it. */
export type Flow = {
  /** `new` or `destroy` for an event line; null for a line of a listing. */
  readonly event: 'new' | 'destroy' | null;
  readonly family: 4 | 6;
  readonly protocol: 'tcp' | 'udp' | 'other';
  readonly orig: FlowTuple;
  readonly reply: FlowTuple | null;
  /** Conntrack's id of the flow; null when the line has none. */
  readonly id: number | null;
};

/** A tuple's fields while they are read. */
type Fields = { src?: string; dst?: string; sport?: number; dport?: number; bytes?: number };

/**
 * Reads a port, refusing anything that isn't one.
 *
 * @param text - The digits.
 * @returns The port, or undefined.
 */
function portOf(text: string): number | undefined {
  if (!/^\d{1,5}$/.test(text)) return undefined;
  const port = Number(text);
  return port <= 65_535 ? port : undefined;
}

/**
 * Turns read fields into a tuple, when it has both addresses.
 *
 * @param fields - The fields.
 * @returns The tuple, or null.
 */
function tupleOf(fields: Fields): FlowTuple | null {
  if (fields.src === undefined || fields.dst === undefined) return null;
  return {
    src: fields.src,
    dst: fields.dst,
    sport: fields.sport ?? 0,
    dport: fields.dport ?? 0,
    bytes: fields.bytes ?? null,
  };
}

/**
 * Reads one line of `conntrack -E -o extended,id` or `conntrack -L -o extended,id`.
 *
 * @param line - The line.
 * @returns The flow, or null for a line that isn't one (a warning, a summary, a broken line).
 */
export function parseFlowLine(line: string): Flow | null {
  const tokens = line.trim().split(/\s+/);
  let event: Flow['event'] = null;
  let family: 4 | 6 | null = null;
  let protocol: Flow['protocol'] | null = null;
  const tuples: Fields[] = [{}, {}];
  let id: number | null = null;
  let isBroken = false;

  for (const token of tokens) {
    if (token === '[NEW]') event = 'new';
    else if (token === '[DESTROY]') event = 'destroy';
    else if (token === 'ipv4') family = 4;
    else if (token === 'ipv6') family = 6;
    else if (protocol === null && (token === 'tcp' || token === 'udp')) protocol = token;
    else if (protocol === null && /^(?:icmp|icmpv6|sctp|dccp|gre|udplite|unknown)$/.test(token))
      protocol = 'other';
    else {
      const eq = token.indexOf('=');
      if (eq <= 0) continue;
      const key = token.slice(0, eq);
      const value = token.slice(eq + 1);
      if (key === 'id') {
        id = /^\d{1,10}$/.test(value) ? Number(value) : null;
        continue;
      }
      if (key === 'src' || key === 'dst') {
        const address = normalizeIp(value);
        if (address === null) {
          isBroken = true;
          continue;
        }
        const slot = tuples[0]?.[key] === undefined ? tuples[0] : tuples[1];
        if (slot) slot[key] = address;
      } else if (key === 'sport' || key === 'dport') {
        const port = portOf(value);
        const slot = tuples[0]?.[key] === undefined ? tuples[0] : tuples[1];
        if (slot && port !== undefined) slot[key] = port;
      } else if (key === 'bytes' && /^\d{1,16}$/.test(value)) {
        const slot = tuples[0]?.bytes === undefined ? tuples[0] : tuples[1];
        if (slot) slot.bytes = Number(value);
      }
    }
  }

  const orig = tupleOf(tuples[0] ?? {});
  if (isBroken || family === null || protocol === null || orig === null) return null;
  return { event, family, protocol, orig, reply: tupleOf(tuples[1] ?? {}), id };
}
