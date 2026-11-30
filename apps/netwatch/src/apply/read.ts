/**
 * What the rules are built from (HANDOFF_FIREWALL.md §6.3.5, PLAN_FIREWALL.md F5.2): the rules and the
 * `firewall.*` settings, read with the read-only role `nebula_netwatch`; the ranges of the countries admitted and
 * of the networks named by a rule, from the location data the api downloaded.
 *
 * Everything is parsed again here and written back canonically. A value that does not parse is dropped and
 * logged, never passed on; and there are limits, so a database filled by mistake or on purpose cannot make a
 * script the kernel chokes on.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { desc, gt, isNull, or, sql } from 'drizzle-orm';

import { COUNTRY_CODES } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import {
  GEO_FILES,
  parseCidr,
  parseCountryLine,
  parseNetworkLine,
  readRanges,
} from '@nebulahome/geoip';

import type { Perimeter } from '../aggregate.js';

import type { RulePlan, SetElement } from './build.js';

/** The most rules applied; the api refuses more. */
export const MAX_RULES = 10_000;

/** The most ranges of countries and networks together. */
export const MAX_INTERVALS = 500_000;

/** The largest AS number (32 bits). */
const MAX_ASN = 4_294_967_295;

/** A rule as stored. */
export type StoredRule = {
  readonly id: string;
  readonly kind: string;
  readonly target: string | null;
  readonly asn: number | null;
  readonly scope: string;
  readonly until: Date | null;
};

/** A rule checked. */
export type ValidRule = {
  readonly id: string;
  readonly kind: 'block' | 'allow' | 'auto';
  readonly scope: 'nebula' | 'web';
  /** Its range, canonical; null for a network. */
  readonly cidr: string | null;
  readonly asn: number | null;
  readonly until: Date | null;
};

/** The settings that shape the rules. */
export type ValidSettings = {
  /** On, or off for a while that has passed. */
  readonly isOn: boolean;
  readonly internet: 'everyone' | 'countries' | 'nobody';
  readonly countries: readonly string[];
};

/** What was read from the database. */
export type Stored = {
  readonly rules: readonly StoredRule[];
  readonly settings: ReadonlyMap<string, unknown>;
};

/**
 * Reads the rules in force and the firewall's settings.
 *
 * @param db - The database, as `nebula_netwatch`.
 * @param now - The moment.
 * @returns What is stored.
 */
export async function readStored(db: Database, now: Date): Promise<Stored> {
  const table = schema.system.firewallRules;
  const [rules, settings] = await Promise.all([
    db
      .select({
        id: table.id,
        kind: table.kind,
        target: table.target,
        asn: table.asn,
        scope: table.scope,
        until: table.until,
      })
      .from(table)
      .where(or(isNull(table.until), gt(table.until, now)))
      // Past the limit the automatic blocks go first: allows and blocks by hand are kept, newest first.
      .orderBy(
        sql`CASE ${table.kind} WHEN 'allow' THEN 0 WHEN 'block' THEN 1 ELSE 2 END`,
        desc(table.createdAt),
      )
      .limit(MAX_RULES + 1),
    db.execute<{ key: string; value: unknown }>(
      sql`SELECT key, value FROM system.firewall_settings`,
    ),
  ]);
  return { rules, settings: new Map([...settings].map((row) => [row.key, row.value])) };
}

/**
 * Checks the rules, dropping what does not parse.
 *
 * @param rows - The rules as stored.
 * @param now - The moment.
 * @param drop - Told about each rule dropped and why.
 * @returns The rules kept, at most {@link MAX_RULES}.
 */
export function validateRules(
  rows: readonly StoredRule[],
  now: Date,
  drop: (id: string, why: string) => void,
): ValidRule[] {
  const kept: ValidRule[] = [];
  for (const row of rows) {
    if (kept.length >= MAX_RULES) {
      drop(row.id, 'past the limit of rules');
      continue;
    }
    if (row.kind !== 'block' && row.kind !== 'allow' && row.kind !== 'auto') {
      drop(row.id, 'unknown kind');
      continue;
    }
    if (row.scope !== 'nebula' && row.scope !== 'web') {
      drop(row.id, 'unknown scope');
      continue;
    }
    if (row.until !== null && !(row.until instanceof Date && row.until > now)) {
      drop(row.id, 'ended');
      continue;
    }
    const range = row.target === null ? null : parseCidr(row.target);
    const asn =
      row.asn !== null && Number.isInteger(row.asn) && row.asn >= 1 && row.asn <= MAX_ASN
        ? row.asn
        : null;
    if ((range === null) === (asn === null)) {
      drop(row.id, 'not one range or one network');
      continue;
    }
    kept.push({
      id: row.id,
      kind: row.kind,
      scope: row.scope,
      cidr: range?.text ?? null,
      asn,
      until: row.until,
    });
  }
  return kept;
}

/**
 * Checks the settings; a value that does not parse is its default.
 *
 * @param values - The `firewall.*` settings, by key.
 * @param now - The moment.
 * @returns The settings.
 */
export function validateSettings(values: ReadonlyMap<string, unknown>, now: Date): ValidSettings {
  const enabled = values.get('firewall.enabled');
  const offUntil = values.get('firewall.off_until');
  const internet = values.get('firewall.internet');
  const countries = values.get('firewall.countries');
  const offEnd = typeof offUntil === 'string' ? Date.parse(offUntil) : Number.NaN;
  return {
    isOn: enabled !== false || (Number.isFinite(offEnd) && offEnd <= now.getTime()),
    internet: internet === 'countries' || internet === 'nobody' ? internet : 'everyone',
    countries: Array.isArray(countries)
      ? [
          ...new Set(
            countries.filter(
              (code): code is string => typeof code === 'string' && COUNTRY_CODES.has(code),
            ),
          ),
        ]
      : [],
  };
}

/**
 * The ranges of a location data file that pass a test.
 *
 * @param dir - The location data's folder.
 * @param version - The copy in use, or null when there is none.
 * @param files - The files of the copy.
 * @param parse - The line reader.
 * @param keep - Which rows to keep.
 * @param limit - The most ranges.
 * @returns The ranges, canonical; null when there is no copy, or it holds more than the limit.
 */
async function rangesOf<T extends { readonly cidr: string }>(
  dir: string,
  version: string | null,
  files: readonly string[],
  parse: (line: string) => T | null,
  keep: (row: T) => boolean,
  limit: number,
): Promise<{ rows: T[] } | null> {
  if (version === null) return null;
  const rows: T[] = [];
  for (const file of files) {
    // One file after the other: each is tens of megabytes as text.
    // eslint-disable-next-line no-await-in-loop -- see above
    const text = await readFile(join(dir, version, file), 'utf8').catch(() => null);
    if (text === null) return null;
    for (const row of readRanges(text, parse, keep).rows) {
      if (rows.length >= limit) return null;
      rows.push(row);
    }
  }
  return { rows };
}

/**
 * The ranges of the countries admitted.
 *
 * @param dir - The location data's folder.
 * @param version - The copy in use, or null when there is none.
 * @param countries - The countries.
 * @param limit - The most ranges.
 * @returns The ranges; null without location data or past the limit.
 */
export async function readCountryRanges(
  dir: string,
  version: string | null,
  countries: readonly string[],
  limit: number,
): Promise<string[] | null> {
  const wanted = new Set(countries);
  const found = await rangesOf(
    dir,
    version,
    [GEO_FILES.countryV4, GEO_FILES.countryV6],
    parseCountryLine,
    (row) => wanted.has(row.country),
    limit,
  );
  return found === null ? null : found.rows.map((row) => row.cidr);
}

/**
 * The ranges each network announces.
 *
 * @param dir - The location data's folder.
 * @param version - The copy in use, or null when there is none.
 * @param asns - The networks.
 * @param limit - The most ranges.
 * @returns Each network's ranges; empty without location data or past the limit.
 */
export async function readNetworkRanges(
  dir: string,
  version: string | null,
  asns: ReadonlySet<number>,
  limit: number,
): Promise<Map<number, string[]>> {
  const ranges = new Map<number, string[]>();
  if (asns.size === 0) return ranges;
  const found = await rangesOf(
    dir,
    version,
    [GEO_FILES.networkV4, GEO_FILES.networkV6],
    parseNetworkLine,
    (row) => asns.has(row.asn),
    limit,
  );
  for (const row of found?.rows ?? []) {
    const list = ranges.get(row.asn) ?? [];
    list.push(row.cidr);
    ranges.set(row.asn, list);
  }
  return ranges;
}

/** What a plan is made from. */
export type PlanParts = {
  readonly rules: readonly ValidRule[];
  readonly settings: ValidSettings;
  readonly home: readonly string[];
  readonly perimeter: Perimeter;
  /** The ranges of the countries admitted; null without location data (the country rule waits, U22). */
  readonly countryRanges: readonly string[] | null;
  readonly networkRanges: ReadonlyMap<number, readonly string[]>;
  readonly now: Date;
};

/** A plan, and when it changes by itself. */
export type Plan = {
  readonly plan: RulePlan;
  /** The first end of a rule: the rules are applied again then. */
  readonly nextEnd: Date | null;
  /** Each blocking rule's ranges, to tell which rule stopped an address. */
  readonly blocking: readonly { readonly id: string; readonly cidrs: readonly string[] }[];
};

/**
 * Nebula's ports and the web interface's, from the perimeter.
 *
 * @param perimeter - The perimeter.
 * @returns The TCP and UDP ports, and the web interface's TCP ports.
 */
function portsOf(perimeter: Perimeter): Pick<RulePlan, 'ports' | 'webPorts'> {
  const tcp: number[] = [];
  const udp: number[] = [];
  const web: number[] = [];
  for (const [key, owner] of [...perimeter.listening, ...perimeter.published]) {
    const [protocol, text = ''] = key.split(':');
    const port = Number(text);
    if (protocol === 'tcp') tcp.push(port);
    else if (protocol === 'udp') udp.push(port);
    if (protocol === 'tcp' && owner === 'proxy') web.push(port);
  }
  return { ports: { tcp, udp }, webPorts: web };
}

/**
 * Builds the plan of the rules.
 *
 * @param parts - The rules, the settings, your network, the perimeter and the ranges read.
 * @returns The plan.
 */
export function planOf(parts: PlanParts): Plan {
  const { now } = parts;
  const allow: string[] = [];
  const block: SetElement[] = [];
  const webBlock: SetElement[] = [];
  const blocking: { id: string; cidrs: string[] }[] = [];
  let nextEnd: Date | null = null;

  for (const rule of parts.rules) {
    const cidrs =
      rule.cidr === null ? [...(parts.networkRanges.get(rule.asn ?? 0) ?? [])] : [rule.cidr];
    if (rule.until !== null && (nextEnd === null || rule.until < nextEnd)) nextEnd = rule.until;
    if (rule.kind === 'allow') {
      allow.push(...cidrs);
      continue;
    }
    const timeoutSeconds =
      rule.until === null
        ? null
        : Math.max(1, Math.ceil((rule.until.getTime() - now.getTime()) / 1000));
    const into = rule.scope === 'web' ? webBlock : block;
    into.push(...cidrs.map((cidr) => ({ cidr, timeoutSeconds })));
    blocking.push({ id: rule.id, cidrs });
  }

  const policy =
    parts.settings.internet === 'countries' && parts.countryRanges === null
      ? 'everyone'
      : parts.settings.internet;

  return {
    plan: {
      home: parts.home,
      ...portsOf(parts.perimeter),
      nebulaAddresses: [...parts.perimeter.containerAddresses.keys()].flatMap((address) => {
        const range = parseCidr(address);
        return range === null ? [] : [range.text];
      }),
      allow,
      block,
      webBlock,
      policy,
      countries: policy === 'countries' ? (parts.countryRanges ?? []) : [],
    },
    nextEnd,
    blocking,
  };
}
