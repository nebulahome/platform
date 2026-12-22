/**
 * The firewall summary narrowed by the page's filters, against a real database: the kinds, the countries, the
 * services and the addresses each narrow every part of the summary, the period before included.
 *
 * Needs the development stack: `pnpm infra:up` and `pnpm db:migrate`. The rows sit on 1 January 2020, a day no
 * real traffic is on, under services unique to the run, and are removed afterwards.
 */
import { randomUUID } from 'node:crypto';

import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase, schema, type Database } from '@nebulahome/db';

import { NO_FIREWALL_FILTERS, readFirewallSummary } from '@/services/firewall-summary.js';

const DATABASE_URL = 'postgres://nebula:nebula@localhost:5432/nebula';
const RUN = randomUUID().slice(0, 8);
const WEB = `web-${RUN}`;
const MQTT = `mqtt-${RUN}`;
const NOW = new Date('2020-01-01T12:00:00Z');
const AT = new Date('2020-01-01T11:00:00Z');
const BEFORE = new Date('2019-12-31T11:00:00Z');

let db: Database;
let close: () => Promise<void>;

/** What `api` works with, as the role it has in a house; `db`, the superuser, does the rest. */
let asService: ReturnType<typeof createDatabase>;

/**
 * One row of traffic.
 *
 * @param row - What differs from the default.
 * @returns The row.
 */
function traffic(row: Partial<typeof schema.history.firewallTraffic.$inferInsert>) {
  return {
    time: AT,
    remote: '151.38.112.7',
    direction: 'in',
    service: WEB,
    port: 8443,
    outcome: 'let_in',
    connections: 1,
    country: 'IT',
    ...row,
  };
}

beforeAll(async () => {
  const connection = createDatabase({
    connectionString: DATABASE_URL,
    applicationName: 'api-fw-summary-test',
  });
  asService = createDatabase({
    connectionString: DATABASE_URL,
    applicationName: 'api-fw-summary-test',
    role: 'nebula_api',
  });
  db = connection.db;
  close = connection.close;
  await db.insert(schema.history.firewallTraffic).values([
    traffic({ connections: 10 }),
    traffic({ remote: '61.177.172.13', outcome: 'stopped', connections: 4, country: 'CN' }),
    traffic({
      remote: '46.37.14.9',
      outcome: 'stopped',
      connections: 3,
      service: MQTT,
      port: 1883,
    }),
    traffic({
      remote: '192.168.1.30',
      outcome: 'lan',
      connections: 20,
      country: null,
      service: MQTT,
    }),
    traffic({
      remote: '140.82.121.6',
      direction: 'out',
      outcome: 'out',
      connections: 2,
      country: 'US',
      port: 443,
    }),
    traffic({ time: BEFORE, outcome: 'stopped', connections: 7 }),
    traffic({
      time: BEFORE,
      remote: '192.168.1.30',
      outcome: 'lan',
      connections: 5,
      country: null,
    }),
  ]);
});

afterAll(async () => {
  await db
    .delete(schema.history.firewallTraffic)
    .where(inArray(schema.history.firewallTraffic.service, [WEB, MQTT]));
  await asService.close();
  await close();
});

describe('the narrowed summary', () => {
  it('without filters counts every kind', async () => {
    const { totals } = await readFirewallSummary(asService.db, '24h', NOW, NO_FIREWALL_FILTERS);

    expect(totals).toMatchObject({ lan: 20, letIn: 10, stopped: 7, out: 2, previousLan: 5 });
  });

  it('keeps only the kinds asked for, in totals, bars, countries and services', async () => {
    const summary = await readFirewallSummary(asService.db, '24h', NOW, {
      ...NO_FIREWALL_FILTERS,
      kind: ['stopped'],
    });

    expect(summary.totals).toMatchObject({
      lan: 0,
      letIn: 0,
      stopped: 7,
      out: 0,
      previousStopped: 7,
    });
    expect(summary.series.reduce((sum, bar) => sum + bar.stopped + bar.letIn, 0)).toBe(7);
    expect(summary.countries.map((row) => row.country).sort()).toEqual(['CN', 'IT']);
    expect(summary.services.map((row) => row.service).sort()).toEqual([MQTT, WEB].sort());
  });

  it('narrows to countries, which leaves your network out', async () => {
    const { totals, countries } = await readFirewallSummary(asService.db, '24h', NOW, {
      ...NO_FIREWALL_FILTERS,
      country: ['IT'],
    });

    expect(totals).toMatchObject({ lan: 0, letIn: 10, stopped: 3, out: 0 });
    expect(countries.map((row) => row.country)).toEqual(['IT']);
  });

  it('narrows to services and to addresses', async () => {
    const byService = await readFirewallSummary(asService.db, '24h', NOW, {
      ...NO_FIREWALL_FILTERS,
      service: [MQTT],
    });
    expect(byService.totals).toMatchObject({ lan: 20, stopped: 3, letIn: 0 });

    const byAddress = await readFirewallSummary(asService.db, '24h', NOW, {
      ...NO_FIREWALL_FILTERS,
      remotes: ['151.38.112.7'],
    });
    expect(byAddress.totals).toMatchObject({ letIn: 10, stopped: 0, previousStopped: 7 });
    expect(byAddress.whoAddresses).toEqual(['151.38.112.7']);

    const nobody = await readFirewallSummary(asService.db, '24h', NOW, {
      ...NO_FIREWALL_FILTERS,
      remotes: [],
    });
    expect(nobody.totals).toMatchObject({ lan: 0, letIn: 0, stopped: 0, out: 0 });
  });
});
