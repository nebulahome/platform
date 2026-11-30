/**
 * The firewall's rules (HANDOFF_FIREWALL.md §9.2, PLAN_FIREWALL.md F5.1): what a typed target means, the check
 * made while the owner types it, and the rules as the settings list them. Only the api writes them; `netwatch`
 * reads them back and applies them in the kernel.
 *
 * A target is an address, a range (written canonically, host bits cleared) or a network by its AS number. The
 * networks' names and sizes come from the location data's `origin-asn` files, indexed once per copy.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { and, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';

import type { FirewallRule, FirewallRuleCheck } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import {
  cidrContains,
  FIXED_HOME,
  GEO_FILES,
  parseCidr,
  parseNetworkLine,
  readRanges,
  type Geo,
  type GeoLookup,
} from '@nebulahome/geoip';

/** What a rule names. */
export type RuleTarget =
  | {
      readonly kind: 'range';
      /** `address/prefix`, host bits cleared: what the database keeps. */
      readonly cidr: string;
      /** What the owner reads: a single address without its prefix. */
      readonly canonical: string;
      readonly size: number;
    }
  | { readonly kind: 'network'; readonly asn: number; readonly canonical: string };

/** `AS9009`, `as 9009`, `ASN9009`. */
const ASN_TEXT = /^ASN?\s*(\d{1,10})$/iu;

/** The largest AS number (32 bits). */
const MAX_ASN = 4_294_967_295;

/** How long each duration of a rule made by hand lasts. */
export const RULE_DURATION_MS = {
  '1h': 3_600_000,
  '1d': 86_400_000,
  '1w': 604_800_000,
  always: null,
} as const;

/** What "Add a day" adds. */
const DAY_MS = 86_400_000;

/**
 * A range as the owner reads it: a single address without its `/32` or `/128`.
 *
 * @param cidr - The range, `address/prefix`.
 * @returns The address alone, or the range as it was.
 */
export function displayTarget(cidr: string): string {
  const range = parseCidr(cidr);
  if (range === null) return cidr;
  const [address = ''] = range.text.split('/');
  return range.prefix === (range.family === 4 ? 32 : 128) ? address : range.text;
}

/**
 * Reads what a rule names.
 *
 * @param text - What the owner typed.
 * @returns The target, or null when it is none of an address, a range and `AS<number>`.
 */
export function parseRuleTarget(text: string): RuleTarget | null {
  const trimmed = text.trim();
  const asn = ASN_TEXT.exec(trimmed);
  if (asn !== null) {
    const number = Number(asn[1]);
    if (number < 1 || number > MAX_ASN) return null;
    return { kind: 'network', asn: number, canonical: `AS${String(number)}` };
  }
  const range = parseCidr(trimmed);
  if (range === null) return null;
  const bits = (range.family === 4 ? 32 : 128) - range.prefix;
  return { kind: 'range', cidr: range.text, canonical: displayTarget(range.text), size: 2 ** bits };
}

/**
 * Whether two ranges share an address: one holds the other's first address.
 *
 * @param a - A range.
 * @param b - Another.
 * @returns True when they overlap.
 */
export function rangesOverlap(a: string, b: string): boolean {
  const [first = ''] = a.split('/');
  const [second = ''] = b.split('/');
  return cidrContains(a, second) || cidrContains(b, first);
}

/** A network in the location data. */
type Network = { readonly org: string; ranges: number };

/** The networks of the location data in use, by AS number: their names and how many ranges each announces. */
export class AsnIndex {
  readonly #dir: string;
  readonly #geo: Pick<Geo, 'version'>;
  #version: string | null = null;
  #networks = new Map<number, Network>();
  #loading: Promise<void> | null = null;

  /**
   * Remembers where the location data is.
   *
   * @param dir - Its folder.
   * @param geo - The lookups, for which copy is in use.
   */
  constructor(dir: string, geo: Pick<Geo, 'version'>) {
    this.#dir = dir;
    this.#geo = geo;
  }

  /**
   * The index of the copy in use, read again when the copy changed.
   *
   * @returns The networks.
   */
  async #ready(): Promise<ReadonlyMap<number, Network>> {
    const version = this.#geo.version;
    if (version === this.#version) return this.#networks;
    this.#loading ??= this.#load(version).finally(() => {
      this.#loading = null;
    });
    await this.#loading;
    return this.#networks;
  }

  /**
   * Reads both `origin-asn` files of a copy; a missing file leaves its family out.
   *
   * @param version - The copy, or null when there is none.
   */
  async #load(version: string | null): Promise<void> {
    const networks = new Map<number, Network>();
    if (version !== null) {
      for (const file of [GEO_FILES.networkV4, GEO_FILES.networkV6]) {
        // One file after the other: each is tens of megabytes as text.
        // eslint-disable-next-line no-await-in-loop -- see above
        const text = await readFile(join(this.#dir, version, file), 'utf8').catch(() => '');
        readRanges(text, parseNetworkLine, (row) => {
          const known = networks.get(row.asn);
          if (known === undefined) networks.set(row.asn, { org: row.org, ranges: 1 });
          else known.ranges += 1;
          return false;
        });
      }
    }
    this.#networks = networks;
    this.#version = version;
  }

  /**
   * A network's name and size.
   *
   * @param asn - Its AS number.
   * @returns What the location data knows, or null.
   */
  async of(asn: number): Promise<Network | null> {
    return (await this.#ready()).get(asn) ?? null;
  }

  /**
   * The networks whose name holds a text, the largest first.
   *
   * @param text - Part of a name, at least 3 letters.
   * @param limit - How many at most.
   * @returns The networks.
   */
  async search(text: string, limit = 8): Promise<{ asn: number; org: string; ranges: number }[]> {
    const needle = text.trim().toLowerCase();
    if (needle.length < 3) return [];
    const found: { asn: number; org: string; ranges: number }[] = [];
    for (const [asn, network] of await this.#ready()) {
      if (network.org.toLowerCase().includes(needle)) found.push({ asn, ...network });
    }
    return found.sort((a, b) => b.ranges - a.ranges).slice(0, limit);
  }
}

/** A rule row as read, before it is shown. */
type RuleRow = {
  id: string;
  kind: string;
  target: string | null;
  asn: number | null;
  scope: string;
  until: Date | null;
  note: string;
  autoLevel: number | null;
  hits: number;
  createdAt: Date;
  displayName: string | null;
  username: string | null;
};

/** What showing rules needs. */
export type RuleSources = {
  readonly db: Database;
  readonly geo: GeoLookup;
  readonly asns: AsnIndex;
  readonly now: Date;
};

/**
 * A rule as the settings show it.
 *
 * @param sources - The lookups.
 * @param row - The rule as read.
 * @returns The rule.
 */
async function toRule(sources: RuleSources, row: RuleRow): Promise<FirewallRule> {
  const range = row.target === null ? null : parseRuleTarget(row.target);
  const network = row.asn === null ? null : await sources.asns.of(row.asn);
  const [first = ''] = range?.kind === 'range' ? range.cidr.split('/') : [];
  return {
    id: row.id,
    kind: row.kind === 'allow' ? 'allow' : row.kind === 'auto' ? 'auto' : 'block',
    target: range?.canonical ?? null,
    asn: row.asn,
    org: range === null ? (network?.org ?? null) : (sources.geo.network(first)?.org ?? null),
    size: range?.kind === 'range' ? range.size : (network?.ranges ?? 0),
    scope: row.scope === 'web' ? 'web' : 'nebula',
    until: row.until,
    note: row.note,
    createdBy: row.displayName === null || row.displayName === '' ? row.username : row.displayName,
    autoLevel: row.autoLevel,
    hits: row.hits,
    createdAt: row.createdAt,
  };
}

/**
 * Reads rules, newest first.
 *
 * @param sources - Where to read.
 * @param ids - Only these; every rule in force when left out.
 * @returns The rules.
 */
export async function readRules(
  sources: RuleSources,
  ids?: readonly string[],
): Promise<FirewallRule[]> {
  const rules = schema.system.firewallRules;
  const { users } = schema.auth;
  const rows = await sources.db
    .select({
      id: rules.id,
      kind: rules.kind,
      target: rules.target,
      asn: rules.asn,
      scope: rules.scope,
      until: rules.until,
      note: rules.note,
      autoLevel: rules.autoLevel,
      hits: rules.hits,
      createdAt: rules.createdAt,
      displayName: users.displayName,
      username: users.username,
    })
    .from(rules)
    .leftJoin(users, eq(users.id, rules.createdBy))
    .where(
      ids === undefined
        ? or(isNull(rules.until), gt(rules.until, sources.now))
        : inArray(rules.id, [...ids]),
    )
    .orderBy(desc(rules.createdAt));
  return Promise.all(rows.map(async (row) => toRule(sources, row)));
}

/** What the check needs beyond the lookups. */
export type CheckSources = RuleSources & {
  /** Your network as `netwatch` last read it. */
  readonly home: readonly string[];
};

/**
 * What the firewall saw from a target in the last day.
 *
 * @param db - The database.
 * @param target - The target.
 * @param now - The moment.
 * @returns Its addresses and their connections.
 */
async function seenFrom(
  db: Database,
  target: RuleTarget,
  now: Date,
): Promise<{ addresses: number; connections: number }> {
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  const where =
    target.kind === 'range'
      ? sql`remote <<= ${target.cidr}::inet`
      : sql`asn = ${target.asn} AND remote IS NOT NULL`;
  const rows = await db.execute<{
    addresses: string | number | null;
    connections: string | number | null;
  }>(sql`
    SELECT count(DISTINCT remote) AS addresses, sum(connections) AS connections
      FROM history.firewall_traffic
     WHERE time > ${since}::timestamptz AND direction = 'in' AND ${where}`);
  const [row] = rows;
  return { addresses: Number(row?.addresses ?? 0), connections: Number(row?.connections ?? 0) };
}

/**
 * Checks a rule while the owner types it.
 *
 * @param sources - The lookups, your network and the database.
 * @param request - The rule's kind and its target as typed.
 * @param request.kind - Block or allow.
 * @param request.target - The text.
 * @param caller - The address of the page asking, canonical; null when unknown.
 * @returns What the field says.
 */
export async function checkRule(
  sources: CheckSources,
  request: { kind: 'block' | 'allow'; target: string },
  caller: string | null,
): Promise<FirewallRuleCheck> {
  const target = parseRuleTarget(request.target);
  const empty: FirewallRuleCheck = {
    canonical: null,
    problem: 'invalid',
    size: 0,
    isNetwork: false,
    org: null,
    country: null,
    covered: null,
    isYours: false,
    seen: { addresses: 0, connections: 0 },
    networks: [],
  };
  if (target === null) {
    // A name: the networks it may mean, to pick one of.
    const networks = /\p{L}/u.test(request.target) ? await sources.asns.search(request.target) : [];
    return { ...empty, networks };
  }

  const [first = ''] = target.kind === 'range' ? target.cidr.split('/') : [];
  const isHome =
    target.kind === 'range' &&
    [...FIXED_HOME, ...sources.home].some((home) => rangesOverlap(home, target.cidr));
  const network = target.kind === 'network' ? await sources.asns.of(target.asn) : null;
  const callerAsn = caller === null ? null : (sources.geo.network(caller)?.asn ?? null);

  const kinds = request.kind === 'allow' ? ['allow'] : ['block', 'auto'];
  const rules = schema.system.firewallRules;
  const active = await sources.db
    .select({ id: rules.id, target: rules.target, asn: rules.asn, until: rules.until })
    .from(rules)
    .where(and(inArray(rules.kind, kinds), or(isNull(rules.until), gt(rules.until, sources.now))));
  const targetAsn =
    target.kind === 'network' ? target.asn : (sources.geo.network(first)?.asn ?? null);
  const cover = active.find((rule) => {
    if (rule.asn !== null) return rule.asn === targetAsn;
    const range = rule.target === null ? null : parseCidr(rule.target);
    if (range === null || target.kind !== 'range') return false;
    const mine = parseCidr(target.cidr);
    return mine !== null && range.prefix <= mine.prefix && cidrContains(range.text, first);
  });

  return {
    canonical: target.canonical,
    problem: isHome ? 'home' : null,
    size: target.kind === 'range' ? target.size : (network?.ranges ?? 0),
    isNetwork: target.kind === 'network',
    org:
      target.kind === 'range' ? (sources.geo.network(first)?.org ?? null) : (network?.org ?? null),
    country: target.kind === 'range' ? sources.geo.country(first) : null,
    covered:
      cover === undefined
        ? null
        : {
            id: cover.id,
            target:
              cover.asn === null ? displayTarget(cover.target ?? '') : `AS${String(cover.asn)}`,
            until: cover.until,
          },
    isYours:
      caller !== null &&
      (target.kind === 'range' ? cidrContains(target.cidr, caller) : target.asn === callerAsn),
    seen: await seenFrom(sources.db, target, sources.now),
    networks: [],
  };
}

/**
 * When a rule made now for a duration ends.
 *
 * @param duration - How long.
 * @param now - The moment.
 * @returns The end, or null for always.
 */
export function untilOf(duration: keyof typeof RULE_DURATION_MS, now: Date): Date | null {
  const span = RULE_DURATION_MS[duration];
  return span === null ? null : new Date(now.getTime() + span);
}

/**
 * The end of a rule after "Add a day": a day past its end, or past now when it already ended.
 *
 * @param until - Its end.
 * @param now - The moment.
 * @returns The new end.
 */
export function extendedUntil(until: Date, now: Date): Date {
  return new Date(Math.max(until.getTime(), now.getTime()) + DAY_MS);
}
