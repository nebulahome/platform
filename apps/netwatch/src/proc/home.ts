/**
 * Your network and the server's own addresses, read from `/proc/net` (HANDOFF_FIREWALL.md §6.3.4).
 *
 * Your network always gets in and is never listed as "from the internet": the private ranges, the carrier-grade
 * NAT range a VPN may hand out, and the prefixes of the computer's interfaces, IPv6 among them, which the operator
 * may change at any time and are read again every minute.
 */
import { readFile } from 'node:fs/promises';
import { BlockList } from 'node:net';
import { join } from 'node:path';

import { formatIp, maskBytes, parseCidr } from '@nebulahome/geoip';

import { procAddress } from './sockets.js';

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

/** What `/proc/net` says about the server's own network. */
export type HomeNetwork = {
  /** Every range of your network, canonical. */
  readonly ranges: readonly string[];
  /** The server's own addresses. */
  readonly local: readonly string[];
};

/**
 * The IPv4 networks directly attached, from `/proc/net/route`: routes with no gateway.
 *
 * @param text - The file.
 * @returns The networks, canonical.
 */
export function parseRoutes(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n').slice(1)) {
    const [, destination = '', gateway = '', , , , , mask = ''] = line.trim().split(/\s+/);
    if (gateway !== '00000000' || destination === '00000000') continue;
    const address = procAddress(destination);
    const maskAddress = procAddress(mask);
    if (address === null || maskAddress === null) continue;
    const prefix = maskAddress
      .split('.')
      .reduce((bits, octet) => bits + (Number(octet).toString(2).match(/1/g)?.length ?? 0), 0);
    const range = parseCidr(`${address}/${String(prefix)}`);
    if (range) out.push(range.text);
  }
  return out;
}

/**
 * The IPv6 addresses of the interfaces and their networks, from `/proc/net/if_inet6`.
 *
 * @param text - The file.
 * @returns Each address and its network, canonical.
 */
export function parseInet6(text: string): { addresses: string[]; networks: string[] } {
  const addresses: string[] = [];
  const networks: string[] = [];
  for (const line of text.split('\n')) {
    const [hex = '', , prefixHex = ''] = line.trim().split(/\s+/);
    if (!/^[0-9a-f]{32}$/i.test(hex) || !/^[0-9a-f]{1,2}$/i.test(prefixHex)) continue;
    const bytes = Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
    const prefix = Number.parseInt(prefixHex, 16);
    addresses.push(formatIp({ family: 6, bytes }));
    if (prefix > 0 && prefix < 128) {
      networks.push(
        `${formatIp({ family: 6, bytes: maskBytes(bytes, prefix) })}/${String(prefix)}`,
      );
    }
  }
  return { addresses, networks };
}

/**
 * The server's own IPv4 addresses, from `/proc/net/fib_trie`: the `/32 host LOCAL` entries.
 *
 * @param text - The file.
 * @returns The addresses.
 */
export function parseFibTrie(text: string): string[] {
  const out = new Set<string>();
  let last: string | null = null;
  for (const line of text.split('\n')) {
    const leaf = /\|--\s+(\d{1,3}(?:\.\d{1,3}){3})\s*$/.exec(line);
    if (leaf?.[1] !== undefined) last = leaf[1];
    else if (last !== null && line.includes('/32 host LOCAL')) out.add(last);
  }
  return [...out];
}

/**
 * Reads your network and the server's addresses.
 *
 * @param procDir - `/proc`.
 * @returns Both; a file that can't be read adds nothing.
 */
export async function readHome(procDir: string): Promise<HomeNetwork> {
  /**
   * One file of `/proc/net`, empty when it can't be read.
   *
   * @param file - Its name.
   * @returns Its text.
   */
  const read = (file: string): Promise<string> =>
    readFile(join(procDir, 'net', file), 'utf8').catch(() => '');
  const [route, inet6, trie] = await Promise.all([
    read('route'),
    read('if_inet6'),
    read('fib_trie'),
  ]);
  const v6 = parseInet6(inet6);
  return {
    ranges: [...new Set([...FIXED_HOME, ...parseRoutes(route), ...v6.networks])],
    local: [...new Set([...parseFibTrie(trie), ...v6.addresses])],
  };
}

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
