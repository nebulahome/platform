/**
 * Sets of ranges to test addresses against, and the ranges that are your network wherever the server is
 * (HANDOFF_FIREWALL.md §6.3.4): the private ranges, the carrier-grade NAT range a VPN may hand out, loopback and
 * link-local. `netwatch` adds the prefixes of the computer's interfaces to them.
 */
import { BlockList } from 'node:net';

import { maskBytes, normalizeIp, parseCidr, parseIp } from './ip.js';

/** The ranges that are your network wherever the server is. */
export const FIXED_HOME = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '169.254.0.0/16',
  '100.64.0.0/10',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
];

/**
 * A set of ranges to test addresses against.
 *
 * @param ranges - The ranges, `address/prefix`.
 * @returns The set; a range that isn't one is left out.
 */
export function rangeSet(ranges: readonly string[]): BlockList {
  const list = new BlockList();
  for (const text of ranges) {
    const range = parseCidr(text);
    if (range) {
      const [network = ''] = range.text.split('/');
      list.addSubnet(network, range.prefix, range.family === 4 ? 'ipv4' : 'ipv6');
    }
  }
  return list;
}

/**
 * Whether an address is in a set of ranges.
 *
 * @param list - The set.
 * @param address - The address, canonical.
 * @returns True when it is.
 */
export function inRanges(list: BlockList, address: string): boolean {
  return list.check(address, address.includes(':') ? 'ipv6' : 'ipv4');
}

/**
 * Whether a range holds an address.
 *
 * @param range - The range, `address/prefix`.
 * @param address - The address.
 * @returns True when it does; false when either isn't one, or their families differ.
 */
export function cidrContains(range: string, address: string): boolean {
  const cidr = parseCidr(range);
  const ip = parseIp(normalizeIp(address) ?? '');
  if (cidr === null || cidr.family !== ip?.family) return false;
  const masked = maskBytes(ip.bytes, cidr.prefix);
  return masked.every((byte, index) => byte === cidr.bytes[index]);
}
