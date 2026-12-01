/**
 * What the firewall page draws for a period (HANDOFF_FIREWALL.md §10.1), from the rows `core` writes a minute per
 * address in `history.firewall_traffic`: the tiles' totals, the bars of the Traffic chart, the countries of the map
 * and the parts of Nebula. The computer's other programs (`outcome = 'other'`) appear only as one count.
 */
import { sql } from 'drizzle-orm';

import { COUNTRY_CODES, type FirewallPeriod, type FirewallSummary } from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';

/** Each period: how far back, and the width of one bar. */
export const FIREWALL_PERIOD_SPANS: Readonly<
  Record<FirewallPeriod, { ms: number; bucketSeconds: number }>
> = {
  '1h': { ms: 3_600_000, bucketSeconds: 120 },
  '24h': { ms: 86_400_000, bucketSeconds: 1800 },
  '7d': { ms: 7 * 86_400_000, bucketSeconds: 6 * 3600 },
  '30d': { ms: 30 * 86_400_000, bucketSeconds: 86_400 },
};

/** A sum read back through raw SQL: text, or null over no rows. */
type Sum = string | number | null;

/** A tally of connections by outcome, as raw SQL gives it back. */
type OutcomeSums = { lan: Sum; let_in: Sum; stopped: Sum; out: Sum };
/** The totals of a period, as raw SQL gives them back. */
type TotalsRow = OutcomeSums & {
  bytes_in: Sum;
  bytes_out: Sum;
  addresses_in: Sum;
  countries_in: Sum;
  addresses_stopped: Sum;
  countries_stopped: Sum;
};
/** The connections of the period before. */
type PreviousRow = { connections: Sum; let_in: Sum; stopped: Sum; bytes_in: Sum };
/** One bar of the chart. */
type SeriesRow = OutcomeSums & { at: string | Date; bytes_in: Sum; bytes_out: Sum };
/** One country. */
type CountryRow = { country: string | null; let_in: Sum; stopped: Sum; out: Sum; addresses: Sum };
/** One part of Nebula. */
type ServiceRow = { service: string; ports: unknown; connections: Sum };

/**
 * A sum as a number.
 *
 * @param value - What Postgres gave back.
 * @returns The number, 0 for none.
 */
function count(value: Sum | undefined): number {
  return value === null || value === undefined ? 0 : Number(value);
}

/**
 * Reads the summary of a period.
 *
 * @param db - The database.
 * @param period - The period.
 * @param now - Its end.
 * @returns Everything the page draws.
 */
export async function readFirewallSummary(
  db: Database,
  period: FirewallPeriod,
  now: Date,
): Promise<FirewallSummary> {
  const span = FIREWALL_PERIOD_SPANS[period];
  // The bars line up on whole buckets: the period starts at the beginning of its first one.
  const bucketMs = span.bucketSeconds * 1000;
  const to = now;
  const from = new Date(Math.floor((now.getTime() - span.ms) / bucketMs + 1) * bucketMs);
  const before = new Date(from.getTime() - span.ms);
  const range = sql`time >= ${from.toISOString()}::timestamptz AND time < ${to.toISOString()}::timestamptz`;

  // shortcut: every period reads the minute rows (30 days at most); switch the 7 and 30 days to the daily
  // aggregates (history.firewall_traffic_1d, _ip_1d) when a busy server makes them slow.
  const [totals, previous, series, countries, services] = await Promise.all([
    db.execute<TotalsRow>(sql`
      SELECT
        sum(connections) FILTER (WHERE outcome = 'lan') AS lan,
        sum(connections) FILTER (WHERE outcome = 'let_in') AS let_in,
        sum(connections) FILTER (WHERE outcome = 'stopped') AS stopped,
        sum(connections) FILTER (WHERE outcome = 'out') AS out,
        sum(bytes_in) FILTER (WHERE outcome <> 'other') AS bytes_in,
        sum(bytes_out) FILTER (WHERE outcome <> 'other') AS bytes_out,
        count(DISTINCT remote) FILTER (WHERE outcome = 'let_in') AS addresses_in,
        count(DISTINCT country) FILTER (WHERE outcome = 'let_in') AS countries_in,
        count(DISTINCT remote) FILTER (WHERE outcome = 'stopped') AS addresses_stopped,
        count(DISTINCT country) FILTER (WHERE outcome = 'stopped') AS countries_stopped
      FROM history.firewall_traffic
      WHERE ${range}`),
    db.execute<PreviousRow>(sql`
      SELECT
        sum(connections) AS connections,
        sum(connections) FILTER (WHERE outcome = 'let_in') AS let_in,
        sum(connections) FILTER (WHERE outcome = 'stopped') AS stopped,
        sum(bytes_in) AS bytes_in
      FROM history.firewall_traffic
      WHERE outcome <> 'other'
        AND time >= ${before.toISOString()}::timestamptz AND time < ${from.toISOString()}::timestamptz`),
    db.execute<SeriesRow>(sql`
      SELECT
        time_bucket(${span.bucketSeconds} * interval '1 second', time, ${from.toISOString()}::timestamptz) AS at,
        sum(connections) FILTER (WHERE outcome = 'lan') AS lan,
        sum(connections) FILTER (WHERE outcome = 'let_in') AS let_in,
        sum(connections) FILTER (WHERE outcome = 'stopped') AS stopped,
        sum(connections) FILTER (WHERE outcome = 'out') AS out,
        sum(bytes_in) FILTER (WHERE outcome <> 'other') AS bytes_in,
        sum(bytes_out) FILTER (WHERE outcome <> 'other') AS bytes_out
      FROM history.firewall_traffic
      WHERE ${range}
      GROUP BY 1
      ORDER BY 1`),
    db.execute<CountryRow>(sql`
      SELECT
        country,
        sum(connections) FILTER (WHERE outcome = 'let_in') AS let_in,
        sum(connections) FILTER (WHERE outcome = 'stopped') AS stopped,
        sum(connections) FILTER (WHERE outcome = 'out') AS out,
        count(DISTINCT remote) FILTER (WHERE direction = 'in') AS addresses
      FROM history.firewall_traffic
      WHERE ${range} AND country IS NOT NULL AND outcome IN ('let_in', 'stopped', 'out')
      GROUP BY country`),
    db.execute<ServiceRow>(sql`
      SELECT
        service,
        (array_agg(DISTINCT port) FILTER (WHERE direction = 'in' AND port IS NOT NULL))[1:8] AS ports,
        sum(connections) AS connections
      FROM history.firewall_traffic
      WHERE ${range}
      GROUP BY service
      ORDER BY 3 DESC
      LIMIT 24`),
  ]);

  const total: Partial<TotalsRow> = totals[0] ?? {};
  // The empty buckets are drawn too: the chart's width is the period, whatever happened in it.
  const byStart = new Map(series.map((row) => [new Date(row.at).getTime(), row]));
  const bars: FirewallSummary['series'] = [];
  for (let at = from.getTime(); at < to.getTime(); at += bucketMs) {
    const row = byStart.get(at);
    bars.push({
      at: new Date(at),
      lan: count(row?.lan),
      letIn: count(row?.let_in),
      stopped: count(row?.stopped),
      out: count(row?.out),
      bytesIn: count(row?.bytes_in),
      bytesOut: count(row?.bytes_out),
    });
  }

  return {
    period,
    from,
    to,
    bucketSeconds: span.bucketSeconds,
    totals: {
      lan: count(total.lan),
      letIn: count(total.let_in),
      stopped: count(total.stopped),
      out: count(total.out),
      bytesIn: count(total.bytes_in),
      bytesOut: count(total.bytes_out),
      previousConnections: count(previous[0]?.connections),
      previousLetIn: count(previous[0]?.let_in),
      previousStopped: count(previous[0]?.stopped),
      previousBytesIn: count(previous[0]?.bytes_in),
      addressesIn: count(total.addresses_in),
      countriesIn: count(total.countries_in),
      addressesStopped: count(total.addresses_stopped),
      countriesStopped: count(total.countries_stopped),
    },
    series: bars,
    countries: countries
      .filter((row) => row.country !== null && COUNTRY_CODES.has(row.country))
      .map((row) => ({
        country: row.country ?? '',
        letIn: count(row.let_in),
        stopped: count(row.stopped),
        out: count(row.out),
        addresses: count(row.addresses),
      })),
    services: services.map((row) => ({
      service: row.service,
      ports: Array.isArray(row.ports) ? row.ports.map(Number).filter(Number.isInteger) : [],
      connections: count(row.connections),
    })),
  };
}
