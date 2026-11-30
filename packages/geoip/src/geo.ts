/**
 * Looking addresses up in the location data the api downloads (HANDOFF_FIREWALL.md §7). Everything stays on the
 * server: the files are read into memory and nothing is ever asked of anyone outside.
 *
 * The folder holds one subfolder per downloaded copy (`v-20261130T040000Z`) and a file `CURRENT` naming the one in
 * use. A new copy is written in full first, then `CURRENT` is replaced by a rename, so a reader sees the old copy
 * or the new one, never half of each. The previous copy is kept.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Reader } from 'maxmind';

import { COUNTRY_CODES } from '@nebulahome/contracts';

import { normalizeIp, parseCidr } from './ip.js';

/** The files of one copy. */
export const GEO_FILES = {
  countryDb: 'user-country.mmdb',
  networkDb: 'origin-asn.mmdb',
  countryV4: 'user-country-ipv4-cidr.csv',
  countryV6: 'user-country-ipv6-cidr.csv',
  networkV4: 'origin-asn-ipv4-cidr.csv',
  networkV6: 'origin-asn-ipv6-cidr.csv',
} as const;

/** The file naming the copy in use. */
export const CURRENT_FILE = 'CURRENT';

/** What `meta.json` in a copy says about it. */
export const META_FILE = 'meta.json';

/** A copy's folder name: `v-` and when it was downloaded, in UTC. */
const VERSION_NAME = /^v-\d{8}T\d{6}Z$/;

/**
 * A copy's folder name for a moment.
 *
 * @param at - When it was downloaded.
 * @returns `v-20261130T040000Z`.
 */
export function versionName(at: Date): string {
  return `v-${at.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
}

/**
 * Whether a name is a copy's folder: checked before it is joined to a path.
 *
 * @param name - The name.
 * @returns True for `v-20261130T040000Z`.
 */
export function isVersionName(name: string): boolean {
  return VERSION_NAME.test(name);
}

/**
 * Which copy is in use.
 *
 * @param dir - The location data's folder.
 * @returns The copy's folder name, or null when there is none yet.
 */
export async function readCurrentVersion(dir: string): Promise<string | null> {
  try {
    const name = (await readFile(join(dir, CURRENT_FILE), 'utf8')).trim();
    return isVersionName(name) ? name : null;
  } catch {
    return null;
  }
}

/** A network: the autonomous system that announces an address, and its name. */
export type GeoNetwork = {
  readonly asn: number;
  readonly org: string;
};

/** The two answers the firewall needs about an address. */
export type GeoLookup = {
  /** The ISO country of the address's users, or null when unknown or the data is missing. */
  country(ip: string): string | null;
  /** The network announcing the address, or null. */
  network(ip: string): GeoNetwork | null;
};

/** A database opened from a file: what it holds for an address, unchecked. */
export type GeoDb = {
  /** The record for an address, or null. */
  get(ip: string): unknown;
  /** The record and the prefix length of the range it holds the address in. */
  getWithPrefixLength?(ip: string): [unknown, number];
};

/** A range the location data holds an address in. */
export type GeoRange = {
  /** The range written canonically. */
  readonly cidr: string;
  /** How many addresses it covers (IPv6: /64 networks). */
  readonly size: number;
};

/** Reads a database file; replaceable in tests. */
export type OpenDb = (buffer: Buffer) => GeoDb;

/**
 * Reads a database file with the MaxMind reader.
 *
 * @param buffer - The file's bytes.
 * @returns The database.
 * @throws {Error} When the file is not a database.
 */
export function openGeoDb(buffer: Buffer): GeoDb {
  return new Reader<object>(buffer);
}

/**
 * A field of a record that came out of a file, if the record is an object.
 *
 * @param record - The record.
 * @param key - The field.
 * @returns Its value, or undefined.
 */
function field(record: unknown, key: string): unknown {
  return typeof record === 'object' && record !== null
    ? (record as Record<string, unknown>)[key]
    : undefined;
}

/** Lookups answered by two open databases, either of which may be missing. */
export class DbLookup implements GeoLookup {
  readonly #countries: GeoDb | null;
  readonly #networks: GeoDb | null;

  /**
   * Wraps the two databases.
   *
   * @param countries - The countries database.
   * @param networks - The networks database.
   */
  constructor(countries: GeoDb | null, networks: GeoDb | null) {
    this.#countries = countries;
    this.#networks = networks;
  }

  /**
   * The ISO country of an address's users.
   *
   * @param ip - The address.
   * @returns `IT`, or null.
   */
  country(ip: string): string | null {
    const code = field(field(ask(this.#countries, ip), 'country'), 'iso_code');
    return typeof code === 'string' && COUNTRY_CODES.has(code) ? code : null;
  }

  /**
   * The network announcing an address.
   *
   * @param ip - The address.
   * @returns Its AS number and name, or null.
   */
  network(ip: string): GeoNetwork | null {
    const record = ask(this.#networks, ip);
    const asn = field(record, 'autonomous_system_number');
    if (typeof asn !== 'number' || !Number.isInteger(asn) || asn < 1) return null;
    const org = field(record, 'autonomous_system_organization');
    return { asn, org: typeof org === 'string' ? org.slice(0, 120) : '' };
  }

  /**
   * The range the network announces an address in: what "its whole range" blocks.
   *
   * @param ip - The address.
   * @returns The range, or null when unknown.
   */
  range(ip: string): GeoRange | null {
    const canonical = normalizeIp(ip);
    const db = this.#networks;
    if (canonical === null || db?.getWithPrefixLength === undefined) return null;
    try {
      const [record, length] = db.getWithPrefixLength(canonical);
      if (record === null || record === undefined) return null;
      const family = canonical.includes(':') ? 6 : 4;
      const parsed = parseCidr(`${canonical}/${String(length)}`);
      if (parsed === null) return null;
      return {
        cidr: parsed.text,
        size: 2 ** Math.max(0, (family === 4 ? 32 : 64) - parsed.prefix),
      };
    } catch {
      return null;
    }
  }
}

/**
 * Asks a database about an address, written canonically first.
 *
 * @param db - The database, maybe missing.
 * @param ip - The address.
 * @returns The record, or null (also when the address isn't one or the database throws).
 */
function ask(db: GeoDb | null, ip: string): unknown {
  const canonical = db ? normalizeIp(ip) : null;
  if (!db || canonical === null) return null;
  try {
    return db.get(canonical);
  } catch {
    return null;
  }
}

/** An open copy of the location data that follows the copy in use. */
export class Geo implements GeoLookup {
  readonly #dir: string;
  readonly #open: OpenDb;
  #version: string | null = null;
  #lookup = new DbLookup(null, null);

  /**
   * Prepares the lookups; call {@link Geo.refresh} to load the copy in use.
   *
   * @param dir - The location data's folder.
   * @param open - How a database file is read (tests pass a fake).
   */
  constructor(dir: string, open: OpenDb = openGeoDb) {
    this.#dir = dir;
    this.#open = open;
  }

  /**
   * The copy loaded.
   *
   * @returns Its folder name, or null when there is none.
   */
  get version(): string | null {
    return this.#version;
  }

  /**
   * The ISO country of an address's users.
   *
   * @param ip - The address.
   * @returns `IT`, or null when unknown or there is no data.
   */
  country(ip: string): string | null {
    return this.#lookup.country(ip);
  }

  /**
   * The network announcing an address.
   *
   * @param ip - The address.
   * @returns Its AS number and name, or null.
   */
  network(ip: string): GeoNetwork | null {
    return this.#lookup.network(ip);
  }

  /**
   * The range the network announces an address in.
   *
   * @param ip - The address.
   * @returns The range, or null when unknown.
   */
  range(ip: string): GeoRange | null {
    return this.#lookup.range(ip);
  }

  /**
   * Loads the copy in use if it changed since the last call.
   *
   * @returns True when the copy changed.
   */
  async refresh(): Promise<boolean> {
    const next = await readCurrentVersion(this.#dir);
    if (next === this.#version) return false;
    if (next === null) {
      this.#version = null;
      this.#lookup = new DbLookup(null, null);
      return true;
    }
    const [countries, networks] = await Promise.all([
      readFile(join(this.#dir, next, GEO_FILES.countryDb)),
      readFile(join(this.#dir, next, GEO_FILES.networkDb)),
    ]);
    this.#lookup = new DbLookup(this.#open(countries), this.#open(networks));
    this.#version = next;
    return true;
  }
}

/**
 * Opens the location data in a folder. With no copy yet every lookup answers null; {@link Geo.refresh} picks up
 * the first copy and every later one.
 *
 * @param dir - The location data's folder.
 * @param open - How a database file is read (tests pass a fake).
 * @returns The open data.
 */
export async function openGeo(dir: string, open?: OpenDb): Promise<Geo> {
  const geo = new Geo(dir, open);
  await geo.refresh().catch(() => false);
  return geo;
}
