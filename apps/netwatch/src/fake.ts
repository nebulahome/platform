/**
 * The fake source (`NETWATCH_SOURCE=fake:<file>`, HANDOFF_FIREWALL.md §6.3.9): conntrack lines recorded or
 * written by hand, replayed in a loop, so the page can be worked on where there is no Linux kernel to read.
 *
 * The file is conntrack's own lines, with the surroundings in comments first:
 *
 * ```
 * # local 192.168.1.10              the server's own address
 * # home 192.168.1.0/24             your network
 * # listen tcp 8443 proxy           a port of Nebula, and who listens on it
 * # publish tcp 8099 zigbee2mqtt    a port a container of Nebula publishes
 * # opener 51000 packet-manager     who opened the connection going out from that port
 * [NEW] ipv4 2 tcp 6 120 SYN_SENT src=… id=1
 * ```
 */
import { readFile } from 'node:fs/promises';

import { normalizeIp, parseCidr } from '@nebulahome/geoip';

import type { Perimeter } from './aggregate.js';

/** What a fake file holds. */
export type FakeCapture = {
  readonly local: readonly string[];
  readonly home: readonly string[];
  readonly perimeter: Perimeter;
  /** A local port to who opened the connection going out from it. */
  readonly openers: ReadonlyMap<number, string>;
  readonly lines: readonly string[];
};

/**
 * Reads a fake file.
 *
 * @param text - The file.
 * @returns Its surroundings and its lines; a directive that doesn't parse is left out.
 */
export function parseFakeCapture(text: string): FakeCapture {
  const local: string[] = [];
  const home: string[] = [];
  const listening = new Map<string, string>();
  const published = new Map<string, string>();
  const openers = new Map<number, string>();
  const lines: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    if (!line.startsWith('#')) {
      lines.push(line);
      continue;
    }
    const [directive = '', ...rest] = line.slice(1).trim().split(/\s+/);
    const [a = '', b = '', c = ''] = rest;
    if (directive === 'local') {
      const address = normalizeIp(a);
      if (address) local.push(address);
    } else if (directive === 'home') {
      const range = parseCidr(a);
      if (range) home.push(range.text);
    } else if (
      (directive === 'listen' || directive === 'publish') &&
      /^(?:tcp|udp)$/.test(a) &&
      /^\d{1,5}$/.test(b)
    ) {
      if (directive === 'listen') listening.set(`${a}:${b}`, c);
      else published.set(`${a}:${b}`, `container:${c}`);
    } else if (directive === 'opener' && /^\d{1,5}$/.test(a) && b !== '') {
      openers.set(Number(a), b);
    }
  }
  return {
    local,
    home,
    perimeter: { listening, published, containerAddresses: new Map() },
    openers,
    lines,
  };
}

/**
 * Reads a fake file from disk.
 *
 * @param path - The file.
 * @returns What it holds.
 */
export async function readFakeCapture(path: string): Promise<FakeCapture> {
  return parseFakeCapture(await readFile(path, 'utf8'));
}

/**
 * Gives each pass over the lines ids of its own, so a flow of one pass is not taken for the last pass's.
 *
 * @param line - A conntrack line.
 * @param pass - Which pass over the file this is.
 * @returns The line with its last `id=` moved on.
 */
export function withPass(line: string, pass: number): string {
  return line.replace(
    /id=(\d+)\s*$/,
    (match, id: string) => `id=${String(pass * 1_000_000 + Number(id))}`,
  );
}
