/**
 * The firewall's addresses (HANDOFF_FIREWALL.md §10.3; boards FW-Addresses, FW-Address, FW-Requests): everybody who
 * connected to Nebula and everybody it reached, from the minute rows `core` writes and the calls `api` records; an
 * address's dialog; and its requests, with what the firewall did and the connections no request came through.
 */
import { sql } from 'drizzle-orm';

import type {
  FirewallAddressDetail,
  FirewallAddressRow,
  FirewallAddresses,
  FirewallPeriod,
  FirewallRequestItem,
  FirewallRequests,
} from '@nebulahome/contracts';
import { COUNTRY_CODES } from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import type { Geo } from '@nebulahome/geoip';

import type { AddressJudge } from './firewall-judge.js';
import type { FirewallLiveCache } from './firewall-live.js';
import { FIREWALL_PERIOD_SPANS } from './firewall-summary.js';

/** The most addresses one list reads. */
const MAX_ADDRESSES = 20_000;

/** The kinds of event that are failed sign-ins. */
const FAILED_KINDS = ['sign_in_failed', 'mqtt_sign_in_failed'];

/** What the readers need. */
export type AddressSources = {
  readonly db: Database;
  readonly geo: Geo;
  readonly live: FirewallLiveCache;
  readonly judge: AddressJudge;
  readonly now: Date;
};

/** A count read back through raw SQL. */
type Count = string | number | null;

/**
 * A count as a number.
 *
 * @param value - What Postgres gave back.
 * @returns The number, 0 for none.
 */
function count(value: Count | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

/**
 * A country code from the database, when it is one.
 *
 * @param value - What was stored.
 * @returns The code, or null.
 */
function countryOf(value: unknown): string | null {
  return typeof value === 'string' && COUNTRY_CODES.has(value) ? value : null;
}

/**
 * Failed sign-ins per address in the last 10 minutes.
 *
 * @param db - The database.
 * @param now - The moment.
 * @param remote - One address only, or every one.
 * @returns Address to count.
 */
export async function readFailedSignIns(
  db: Database,
  now: Date,
  remote?: string,
): Promise<Map<string, number>> {
  const since = new Date(now.getTime() - 10 * 60_000).toISOString();
  const rows = await db.execute<{ remote: string; n: Count }>(sql`
    SELECT host(remote) AS remote, sum(coalesce((details->>'count')::int, 1)) AS n
    FROM history.firewall_events
    WHERE time >= ${since}::timestamptz AND remote IS NOT NULL
      AND kind IN (${sql.join(
        FAILED_KINDS.map((kind) => sql`${kind}`),
        sql`, `,
      )})
      ${remote === undefined ? sql`` : sql`AND remote = ${remote}::inet`}
    GROUP BY remote`);
  return new Map(rows.map((row) => [row.remote, count(row.n)]));
}

/**
 * The addresses of a period, filtered and one page of them.
 *
 * @param sources - The database, the lookups and the judge.
 * @param query - The period, the filters and the page.
 * @param query.period - How far back.
 * @param query.q - Words to find in the address, its network, device or person.
 * @param query.country - Only this country.
 * @param query.asn - Only this network.
 * @param query.state - Only this state.
 * @param query.cursor - How many to skip.
 * @param query.limit - How many to give.
 * @returns The page.
 */
export async function readAddresses(
  sources: AddressSources,
  query: {
    period: FirewallPeriod;
    q?: string | undefined;
    country?: string | undefined;
    asn?: number | undefined;
    state?: string | undefined;
    cursor: number;
    limit: number;
  },
): Promise<FirewallAddresses> {
  const all = await readAllAddresses(sources, query.period);
  const words = query.q?.trim().toLowerCase() ?? '';
  const shown = all.filter(
    (row) =>
      (query.country === undefined || row.country === query.country) &&
      (query.asn === undefined || row.asn === query.asn) &&
      (query.state === undefined || row.state === query.state) &&
      (words === '' ||
        [row.remote, row.org, row.person, row.asn === null ? null : `as${String(row.asn)}`]
          .filter((text): text is string => text !== null)
          .some((text) => text.toLowerCase().includes(words))),
  );
  const items = shown.slice(query.cursor, query.cursor + query.limit);
  return {
    items,
    total: shown.length,
    all: all.length,
    nextCursor: query.cursor + query.limit < shown.length ? query.cursor + query.limit : null,
  };
}

/**
 * Every address of a period, newest first.
 *
 * @param sources - The database, the lookups and the judge.
 * @param period - How far back.
 * @returns The rows.
 */
export async function readAllAddresses(
  sources: AddressSources,
  period: FirewallPeriod,
): Promise<FirewallAddressRow[]> {
  const from = new Date(sources.now.getTime() - FIREWALL_PERIOD_SPANS[period].ms).toISOString();
  const [traffic, requests, failed] = await Promise.all([
    sources.db.execute<{
      remote: string;
      first_at: string | Date;
      last_at: string | Date;
      connections: Count;
      bytes: Count;
      services: unknown;
      only_out: boolean | null;
      country: string | null;
      asn: number | null;
    }>(sql`
      SELECT host(remote) AS remote, min(time) AS first_at, max(time) AS last_at,
        sum(connections) AS connections, sum(bytes_in + bytes_out) AS bytes,
        (array_agg(DISTINCT service))[1:8] AS services, bool_and(direction = 'out') AS only_out,
        max(country) AS country, max(asn) AS asn
      FROM history.firewall_traffic
      WHERE time >= ${from}::timestamptz AND remote IS NOT NULL
      GROUP BY remote
      ORDER BY max(time) DESC
      LIMIT ${MAX_ADDRESSES}`),
    sources.db.execute<{
      remote: string;
      first_at: string | Date;
      last_at: string | Date;
      requests: Count;
    }>(sql`
      SELECT host(remote) AS remote, min(time) AS first_at, max(last_at) AS last_at, sum(repeats) AS requests
      FROM history.firewall_requests
      WHERE time >= ${from}::timestamptz
      GROUP BY remote
      LIMIT ${MAX_ADDRESSES}`),
    readFailedSignIns(sources.db, sources.now),
  ]);
  const rows = new Map<string, FirewallAddressRow & { isOnlyOut: boolean }>();
  for (const row of traffic) {
    rows.set(row.remote, {
      remote: row.remote,
      country: countryOf(row.country) ?? sources.geo.country(row.remote),
      asn: row.asn,
      org: null,
      person: null,
      state: 'let_in',
      services: Array.isArray(row.services) ? row.services.map(String).slice(0, 8) : [],
      connections: count(row.connections),
      bytes: count(row.bytes),
      firstAt: new Date(row.first_at),
      lastAt: new Date(row.last_at),
      isOnlyOut: row.only_out === true,
    });
  }
  for (const row of requests) {
    const known = rows.get(row.remote);
    const firstAt = new Date(row.first_at);
    const lastAt = new Date(row.last_at);
    if (known) {
      if (firstAt < known.firstAt) known.firstAt = firstAt;
      if (lastAt > known.lastAt) known.lastAt = lastAt;
      known.isOnlyOut = false;
      if (!known.services.includes('web')) known.services = ['web', ...known.services].slice(0, 8);
      continue;
    }
    rows.set(row.remote, {
      remote: row.remote,
      country: sources.geo.country(row.remote),
      asn: null,
      org: null,
      person: null,
      state: 'let_in',
      services: ['web'],
      connections: count(row.requests),
      bytes: 0,
      firstAt,
      lastAt,
      isOnlyOut: false,
    });
  }
  const out: FirewallAddressRow[] = [];
  for (const row of rows.values()) {
    const network = sources.geo.network(row.remote);
    const person = sources.live.personAt(row.remote);
    const status = sources.judge.judge({
      remote: row.remote,
      country: row.country,
      asn: row.asn ?? network?.asn ?? null,
      isOnlyOut: row.isOnlyOut,
      person,
      device: sources.live.deviceAt(row.remote),
      failedSignIns: failed.get(row.remote) ?? 0,
    });
    out.push({
      remote: row.remote,
      country: row.country,
      services: row.services,
      connections: row.connections,
      bytes: row.bytes,
      firstAt: row.firstAt,
      lastAt: row.lastAt,
      asn: row.asn ?? network?.asn ?? null,
      org: network?.org === '' ? null : (network?.org ?? null),
      person,
      state: status.state,
    });
  }
  return out.sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
}

/**
 * An address's requests, newest first: its calls to the API, what the firewall did about it, and the connections
 * no request came through (stopped by the firewall, or to a port that carries none).
 *
 * @param db - The database.
 * @param remote - The address, canonical.
 * @param query - The search, the chip and the page.
 * @param query.q - Words to find in a path, a status or a username.
 * @param query.result - Which chip.
 * @param query.cursor - Only what came before this moment.
 * @param query.limit - How many to give.
 * @returns The page and the totals of each chip.
 */
export async function readRequests(
  db: Database,
  remote: string,
  query: {
    q?: string | undefined;
    result: 'all' | 'answered' | 'refused' | 'stopped';
    cursor?: string | undefined;
    limit: number;
  },
): Promise<FirewallRequests> {
  const before = query.cursor ?? new Date(Date.now() + 60_000).toISOString();
  const words = query.q?.trim() ?? '';
  const like = `%${words.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  const take = query.limit + 1;
  const wantsRequests = query.result !== 'stopped';
  const wantsOther = query.result === 'all' || query.result === 'stopped';
  const statusFilter =
    query.result === 'answered'
      ? sql`AND status < 400`
      : query.result === 'refused'
        ? sql`AND status >= 400`
        : sql``;
  const [requests, events, connections, totals] = await Promise.all([
    wantsRequests
      ? db.execute<{
          time: string | Date;
          last_at: string | Date;
          method: string;
          path: string;
          status: Count;
          repeats: Count;
          bytes: Count;
          duration_ms: Count;
          user_agent: string | null;
          username: string | null;
        }>(sql`
          SELECT time, last_at, method, path, status, repeats, bytes, duration_ms, user_agent, username
          FROM history.firewall_requests
          WHERE remote = ${remote}::inet AND time < ${before}::timestamptz ${statusFilter}
            ${words === '' ? sql`` : sql`AND (path ILIKE ${like} OR username ILIKE ${like} OR status::text = ${words} OR method ILIKE ${like})`}
          ORDER BY time DESC
          LIMIT ${take}`)
      : Promise.resolve([]),
    query.result === 'all' && words === ''
      ? db.execute<{ time: string | Date; kind: string; details: unknown }>(sql`
          SELECT time, kind, details FROM history.firewall_events
          WHERE remote = ${remote}::inet AND time < ${before}::timestamptz
          ORDER BY time DESC LIMIT ${take}`)
      : Promise.resolve([]),
    wantsOther && words === ''
      ? db.execute<{
          time: string | Date;
          service: string;
          port: number | null;
          outcome: string;
          connections: Count;
        }>(sql`
          SELECT time, service, port, outcome, connections FROM history.firewall_traffic
          WHERE remote = ${remote}::inet AND time < ${before}::timestamptz
            AND (outcome = 'stopped' ${query.result === 'stopped' ? sql`` : sql`OR (service <> 'web' AND direction = 'in')`})
          ORDER BY time DESC LIMIT ${take}`)
      : Promise.resolve([]),
    db.execute<{ answered: Count; refused: Count; stopped: Count }>(sql`
      SELECT
        (SELECT sum(repeats) FROM history.firewall_requests WHERE remote = ${remote}::inet AND status < 400) AS answered,
        (SELECT sum(repeats) FROM history.firewall_requests WHERE remote = ${remote}::inet AND status >= 400) AS refused,
        (SELECT sum(connections) FROM history.firewall_traffic WHERE remote = ${remote}::inet AND outcome = 'stopped') AS stopped`),
  ]);
  const items: FirewallRequestItem[] = [
    ...requests.map((row): FirewallRequestItem => ({
      kind: 'request',
      time: new Date(row.time),
      lastAt: new Date(row.last_at),
      method: row.method,
      path: row.path,
      status: count(row.status),
      repeats: Math.max(1, count(row.repeats)),
      bytes: count(row.bytes),
      durationMs: count(row.duration_ms),
      userAgent: row.user_agent,
      username: row.username,
    })),
    ...events.map((row): FirewallRequestItem => ({
      kind: 'event',
      time: new Date(row.time),
      event: row.kind,
      details:
        typeof row.details === 'object' && row.details !== null
          ? (row.details as Record<string, unknown>)
          : {},
    })),
    ...connections.map((row): FirewallRequestItem => ({
      kind: 'connection',
      time: new Date(row.time),
      lastAt: new Date(new Date(row.time).getTime() + 59_000),
      service: row.service,
      port: row.port,
      outcome: row.outcome,
      connections: count(row.connections),
    })),
  ].sort((a, b) => b.time.getTime() - a.time.getTime());
  const page = items.slice(0, query.limit);
  const [total] = totals;
  const answered = count(total?.answered);
  const refused = count(total?.refused);
  const stopped = count(total?.stopped);
  return {
    items: page,
    totals: { all: answered + refused + stopped, answered, refused, stopped },
    nextCursor: items.length > query.limit ? (page.at(-1)?.time.toISOString() ?? null) : null,
  };
}

/**
 * An address's dialog: what the firewall does with it, its facts, its last two hours and its latest requests.
 *
 * @param sources - The database, the lookups and the judge.
 * @param remote - The address, canonical.
 * @param viewer - The address the asking page is connected from.
 * @returns The dialog's content.
 */
export async function readAddressDetail(
  sources: AddressSources,
  remote: string,
  viewer: string | null,
): Promise<FirewallAddressDetail> {
  const { db, geo, now } = sources;
  const since2h = new Date(Math.floor((now.getTime() - 2 * 3_600_000) / 300_000 + 1) * 300_000);
  const since24h = new Date(now.getTime() - 86_400_000).toISOString();
  const [facts, requests, bars, latest, failed] = await Promise.all([
    db.execute<{
      first_at: string | Date | null;
      last_at: string | Date | null;
      stopped: Count;
      ports: unknown;
      only_out: boolean | null;
      country: string | null;
      asn: number | null;
    }>(sql`
      SELECT min(time) AS first_at, max(time) AS last_at,
        sum(connections) FILTER (WHERE outcome = 'stopped') AS stopped,
        (array_agg(DISTINCT port) FILTER (WHERE direction = 'in' AND port IS NOT NULL))[1:8] AS ports,
        bool_and(direction = 'out') AS only_out, max(country) AS country, max(asn) AS asn
      FROM history.firewall_traffic WHERE remote = ${remote}::inet`),
    db.execute<{
      first_at: string | Date | null;
      last_at: string | Date | null;
      requests: Count;
    }>(sql`
      SELECT min(time) AS first_at, max(last_at) AS last_at, sum(repeats) AS requests
      FROM history.firewall_requests WHERE remote = ${remote}::inet`),
    db.execute<{ at: string | Date; connections: Count; stopped: Count }>(sql`
      SELECT time_bucket(interval '5 minutes', time, ${since2h.toISOString()}::timestamptz) AS at,
        sum(connections) FILTER (WHERE outcome <> 'stopped') AS connections,
        sum(connections) FILTER (WHERE outcome = 'stopped') AS stopped
      FROM history.firewall_traffic
      WHERE remote = ${remote}::inet AND time >= ${since2h.toISOString()}::timestamptz
      GROUP BY 1`),
    readRequests(db, remote, { result: 'all', limit: 5 }),
    readFailedSignIns(db, now, remote),
  ]);
  const fact = facts[0];
  const asked = requests[0];
  const network = geo.network(remote);
  const asn = fact?.asn ?? network?.asn ?? null;
  const country = countryOf(fact?.country) ?? geo.country(remote);
  const dates = [fact?.first_at, fact?.last_at, asked?.first_at, asked?.last_at]
    .filter((value): value is string | Date => value !== null && value !== undefined)
    .map((value) => new Date(value).getTime());
  const byStart = new Map(bars.map((row) => [new Date(row.at).getTime(), row]));
  const others =
    asn === null
      ? []
      : await db.execute<{ others: Count }>(sql`
          SELECT count(DISTINCT remote) AS others FROM history.firewall_traffic
          WHERE asn = ${asn} AND remote <> ${remote}::inet AND time >= ${since24h}::timestamptz`);
  const status = sources.judge.judge({
    remote,
    country,
    asn,
    isOnlyOut: fact?.only_out === true && count(asked?.requests) === 0,
    person: sources.live.personAt(remote),
    device: sources.live.deviceAt(remote),
    failedSignIns: failed.get(remote) ?? 0,
  });
  return {
    remote,
    country,
    asn,
    org: network?.org === '' ? null : (network?.org ?? null),
    range: geo.range(remote),
    status,
    isYours: viewer !== null && viewer === remote,
    firstAt: dates.length === 0 ? null : new Date(Math.min(...dates)),
    lastAt: dates.length === 0 ? null : new Date(Math.max(...dates)),
    requests: count(asked?.requests),
    stopped: count(fact?.stopped),
    ports: Array.isArray(fact?.ports) ? fact.ports.map(Number).filter(Number.isInteger) : [],
    bars: [...Array<number>(24).keys()].map((index) => {
      const at = since2h.getTime() + index * 300_000;
      const row = byStart.get(at);
      return {
        at: new Date(at),
        connections: count(row?.connections),
        stopped: count(row?.stopped),
      };
    }),
    latest: latest.items,
    network:
      asn === null || network === null
        ? null
        : { asn, org: network.org, others: count(others[0]?.others) },
  };
}

/**
 * A table as CSV, every field quoted when it needs to be.
 *
 * @param header - The column names.
 * @param rows - The rows.
 * @returns The text.
 */
export function toCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  /**
   * One field, written safely: quoted when it holds a separator, and with a leading `=`, `+`, `-` or `@` defused
   * so a spreadsheet does not read it as a formula.
   *
   * @param value - The field.
   * @returns The text.
   */
  const field = (value: unknown): string => {
    if (value === null || value === undefined) return '';
    let text =
      value instanceof Date
        ? value.toISOString()
        : typeof value === 'string'
          ? value
          : typeof value === 'number' || typeof value === 'boolean'
            ? String(value)
            : JSON.stringify(value);
    // A leading tab or carriage return hides a formula from a quick look as well.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [header, ...rows].map((row) => row.map(field).join(',')).join('\n') + '\n';
}
