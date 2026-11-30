/**
 * Addresses as the firewall keeps them: parsed by hand into bytes, written back in one canonical form, so the
 * same address never shows up spelled two ways (`::ffff:1.2.3.4` and `1.2.3.4`, `2001:DB8::0001` and
 * `2001:db8::1`).
 */
import { isIP } from 'node:net';

/** An address as bytes: 4 for IPv4, 16 for IPv6. */
export type ParsedIp = {
  readonly family: 4 | 6;
  readonly bytes: Uint8Array;
};

/** A range: its first address, with the host bits cleared, and its prefix length. */
export type ParsedCidr = ParsedIp & {
  readonly prefix: number;
  /** The range written canonically: `203.0.113.0/24`, `2001:db8::/32`. */
  readonly text: string;
};

const V4_MAPPED = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff];

/**
 * One byte of an address, 0 past its end.
 *
 * @param bytes - The address.
 * @param index - Which byte.
 * @returns The byte.
 */
function at(bytes: ArrayLike<number>, index: number): number {
  return bytes[index] ?? 0;
}

/**
 * The bytes of a dotted IPv4 address already checked by `isIP`.
 *
 * @param text - The address.
 * @returns Its 4 bytes.
 */
function v4Bytes(text: string): Uint8Array {
  return Uint8Array.from(text.split('.').map(Number));
}

/**
 * The 16-bit words of one side of `::`.
 *
 * @param side - Words separated by colons, maybe none.
 * @returns The words.
 */
function wordsOf(side: string): number[] {
  return side === '' ? [] : side.split(':').map((w) => Number.parseInt(w, 16));
}

/**
 * Reads an IPv4 or IPv6 address.
 *
 * @param text - The address, without a prefix or a zone.
 * @returns Its bytes, or null when it isn't one.
 */
export function parseIp(text: string): ParsedIp | null {
  const family = isIP(text);
  if (family === 4) return { family: 4, bytes: v4Bytes(text) };
  if (family !== 6 || text.includes('%')) return null;
  // An IPv4 tail (`::ffff:1.2.3.4`) becomes its two words; isIP has already checked it.
  let head = text;
  const lastColon = text.lastIndexOf(':');
  const tail = text.slice(lastColon + 1);
  if (tail.includes('.')) {
    const b = v4Bytes(tail);
    const hi = ((at(b, 0) << 8) | at(b, 1)).toString(16);
    const lo = ((at(b, 2) << 8) | at(b, 3)).toString(16);
    head = `${text.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const [left = '', right] = head.split('::');
  const l = wordsOf(left);
  const r = right === undefined ? [] : wordsOf(right);
  const words =
    right === undefined ? l : [...l, ...new Array<number>(8 - l.length - r.length).fill(0), ...r];
  const bytes = new Uint8Array(16);
  words.forEach((w, i) => {
    bytes[i * 2] = w >> 8;
    bytes[i * 2 + 1] = w & 0xff;
  });
  return { family: 6, bytes };
}

/**
 * Writes an address canonically: dotted IPv4, RFC 5952 IPv6 (lower case, the longest run of zero words as `::`).
 *
 * @param ip - The parsed address.
 * @returns The text.
 */
export function formatIp(ip: ParsedIp): string {
  if (ip.family === 4) return Array.from(ip.bytes).join('.');
  const words = [0, 1, 2, 3, 4, 5, 6, 7].map(
    (i) => (at(ip.bytes, i * 2) << 8) | at(ip.bytes, i * 2 + 1),
  );
  let best = -1;
  let bestLen = 1;
  for (let i = 0; i < 8;) {
    if (words[i] !== 0) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < 8 && words[j] === 0) j += 1;
    if (j - i > bestLen) {
      best = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = words.map((w) => w.toString(16));
  if (best < 0) return hex.join(':');
  return `${hex.slice(0, best).join(':')}::${hex.slice(best + bestLen).join(':')}`;
}

/**
 * The one spelling of an address: an IPv4 address written as IPv6 (`::ffff:1.2.3.4`, `::ffff:102:304`) becomes
 * plain IPv4, everything else canonical.
 *
 * @param text - An address as a socket or a header gave it.
 * @returns The canonical text, or null when it isn't an address.
 */
export function normalizeIp(text: string | null | undefined): string | null {
  // A socket that never had a peer (a test's, or one already closed) has no address at all.
  if (typeof text !== 'string') return null;
  const ip = parseIp(text.trim());
  if (!ip) return null;
  if (ip.family === 6 && V4_MAPPED.every((b, i) => ip.bytes[i] === b)) {
    return formatIp({ family: 4, bytes: ip.bytes.slice(12) });
  }
  return formatIp(ip);
}

/**
 * Clears the bits past a prefix.
 *
 * @param bytes - The address.
 * @param prefix - How many leading bits to keep.
 * @returns A new array.
 */
export function maskBytes(bytes: Uint8Array, prefix: number): Uint8Array {
  return bytes.map((b, i) => b & ((0xff << (8 - Math.max(0, Math.min(8, prefix - i * 8)))) & 0xff));
}

/**
 * Reads a range written `address/prefix`, or a single address as its own range (/32 or /128).
 *
 * @param text - The range.
 * @param isStrict - When true, a range with host bits set (`10.0.0.1/8`) is refused instead of cleared.
 * @returns The range, or null when it isn't one.
 */
export function parseCidr(text: string, isStrict = false): ParsedCidr | null {
  const slash = text.indexOf('/');
  const ip = parseIp(slash < 0 ? text : text.slice(0, slash));
  if (!ip) return null;
  const max = ip.family === 4 ? 32 : 128;
  let prefix = max;
  if (slash >= 0) {
    const p = text.slice(slash + 1);
    if (!/^\d{1,3}$/.test(p)) return null;
    prefix = Number(p);
    if (prefix > max) return null;
  }
  const bytes = maskBytes(ip.bytes, prefix);
  if (isStrict && bytes.some((b, i) => b !== ip.bytes[i])) return null;
  const base = { family: ip.family, bytes };
  return { ...base, prefix, text: `${formatIp(base)}/${String(prefix)}` };
}

/**
 * The key an address is counted and blocked by: an IPv4 address itself, an IPv6 address as its /64, since one
 * home or one server usually gets a whole /64 and can hop inside it at will.
 *
 * @param text - The address.
 * @returns `203.0.113.7` or `2001:db8:1:2::/64`; null when it isn't an address.
 */
export function addressKey(text: string): string | null {
  const canonical = normalizeIp(text);
  const ip = canonical === null ? null : parseIp(canonical);
  if (!ip || canonical === null) return null;
  if (ip.family === 4) return canonical;
  return `${formatIp({ family: 6, bytes: maskBytes(ip.bytes, 64) })}/64`;
}
