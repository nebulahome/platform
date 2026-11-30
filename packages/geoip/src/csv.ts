/**
 * The location data's range files (`*-cidr.csv`), read strictly: they come from the internet and end up in the
 * kernel's firewall, so every line is parsed again and written back canonically, and a line that doesn't fit is
 * dropped, never passed on.
 *
 * Two shapes, no header line:
 * - countries: `1.0.0.0/24,AU`
 * - networks: `1.0.0.0/24,13335,"Cloudflare, Inc."`
 */
import { COUNTRY_CODES } from '@nebulahome/contracts';

import { parseCidr } from './ip.js';

/** A range and the country its users are in. */
export type CountryRange = {
  readonly cidr: string;
  readonly family: 4 | 6;
  readonly prefix: number;
  readonly country: string;
};

/** A range and the network (autonomous system) that announces it. */
export type NetworkRange = {
  readonly cidr: string;
  readonly family: 4 | 6;
  readonly prefix: number;
  readonly asn: number;
  readonly org: string;
};

/** The largest AS number (32 bits). */
const MAX_ASN = 4_294_967_295;

/**
 * Reads one line of a countries file.
 *
 * @param line - The line, without its line break.
 * @returns The range, or null when the line is not one (a blank line included).
 */
export function parseCountryLine(line: string): CountryRange | null {
  const comma = line.indexOf(',');
  if (comma < 0) return null;
  const country = line.slice(comma + 1).trim();
  if (!COUNTRY_CODES.has(country)) return null;
  const range = parseCidr(line.slice(0, comma).trim(), true);
  if (!range) return null;
  return { cidr: range.text, family: range.family, prefix: range.prefix, country };
}

/**
 * Reads one line of a networks file. The name may be quoted, with commas and doubled quotes inside.
 *
 * @param line - The line, without its line break.
 * @returns The range, or null when the line is not one.
 */
export function parseNetworkLine(line: string): NetworkRange | null {
  const first = line.indexOf(',');
  const second = first < 0 ? -1 : line.indexOf(',', first + 1);
  if (second < 0) return null;
  const range = parseCidr(line.slice(0, first).trim(), true);
  const asnText = line.slice(first + 1, second).trim();
  if (!range || !/^\d{1,10}$/.test(asnText)) return null;
  const asn = Number(asnText);
  if (asn < 1 || asn > MAX_ASN) return null;
  let org = line.slice(second + 1);
  if (org.startsWith('"')) {
    if (!org.endsWith('"') || org.length < 2) return null;
    org = org.slice(1, -1).replaceAll('""', '"');
  }
  // A name is shown, never parsed: keep it short and printable.
  org = Array.from(org)
    .filter((ch) => ch >= ' ' && ch !== '\u007f')
    .join('')
    .slice(0, 120);
  return { cidr: range.text, family: range.family, prefix: range.prefix, asn, org };
}

/** What reading a whole file found. */
export type ReadResult<T> = {
  readonly rows: T[];
  /** Lines that were not blank and were dropped. */
  readonly rejected: number;
};

/**
 * Reads every line of a file.
 *
 * @param text - The file's content.
 * @param parse - {@link parseCountryLine} or {@link parseNetworkLine}.
 * @param keep - Which rows to keep (the others are read, checked and counted, not returned).
 * @returns The rows kept and how many lines were dropped.
 */
export function readRanges<T>(
  text: string,
  parse: (line: string) => T | null,
  keep: (row: T) => boolean = () => true,
): ReadResult<T> {
  const rows: T[] = [];
  let rejected = 0;
  for (const line of text.split('\n')) {
    const trimmed = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (trimmed === '') continue;
    const row = parse(trimmed);
    if (row === null) rejected += 1;
    else if (keep(row)) rows.push(row);
  }
  return { rows, rejected };
}

/** Per country, its IPv4 addresses and IPv6 /64 networks. */
export type SpaceTally = Record<string, { v4: number; v6: number }>;

/**
 * Adds a range to its country's space: IPv4 addresses and IPv6 /64 networks, as plain numbers (a float is exact
 * enough to compare two versions of the data). One range at a time, so a file of half a million lines is
 * tallied without keeping them.
 *
 * @param tally - The space so far, changed in place.
 * @param range - The range.
 */
export function addSpace(tally: SpaceTally, range: CountryRange): void {
  const entry = (tally[range.country] ??= { v4: 0, v6: 0 });
  if (range.family === 4) entry.v4 += 2 ** (32 - range.prefix);
  else entry.v6 += 2 ** Math.max(0, 64 - range.prefix);
}

/**
 * How much address space each country has.
 *
 * @param ranges - The ranges of both families.
 * @returns Per country, its space.
 */
export function countrySpace(ranges: readonly CountryRange[]): SpaceTally {
  const tally: SpaceTally = {};
  for (const range of ranges) addSpace(tally, range);
  return tally;
}
