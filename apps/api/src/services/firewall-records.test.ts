import { describe, expect, it } from 'vitest';

import type { Database } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';

import { toCsv } from './firewall-addresses.js';
import { FirewallEvents } from './firewall-events.js';
import { AddressJudge, type ActiveRule } from './firewall-judge.js';
import { FirewallRequestLog, type RequestRecord } from './firewall-requests.js';
import type { FirewallSettings } from './firewall-settings.js';

const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });

function database(): { db: Database; rows: unknown[] } {
  const rows: unknown[] = [];
  const db = {
    insert: () => ({
      values: (values: unknown[]) => {
        rows.push(...values);
        return Promise.resolve();
      },
    }),
  } as unknown as Database;
  return { db, rows };
}

const call = (at: number, extra: Partial<RequestRecord> = {}): RequestRecord => ({
  at: new Date(at),
  remote: '46.37.14.9',
  method: 'POST',
  path: '/api/v1/auth/login',
  status: 401,
  bytes: 200,
  durationMs: 300,
  userAgent: 'python-requests/2.31',
  username: 'admin',
  ...extra,
});

describe('FirewallRequestLog', () => {
  it('keeps a run of repeats as one row, and a different call as another', async () => {
    let now = 1_000_000;
    const { db, rows } = database();
    const log = new FirewallRequestLog({ db, logger, now: () => now });
    log.record(call(now));
    log.record(call(now + 5000));
    log.record(call(now + 9000));
    log.record(call(now + 10_000, { username: 'root' }));
    now += 30_000;
    await log.flush(false);
    expect(rows).toEqual([
      expect.objectContaining({
        username: 'admin',
        repeats: 3,
        bytes: 600,
        lastAt: new Date(1_009_000),
      }),
      expect.objectContaining({ username: 'root', repeats: 1 }),
    ]);
  });

  it('counts an address past 60 runs a minute in one row without a path', async () => {
    const now = 2_000_000;
    const { db, rows } = database();
    const log = new FirewallRequestLog({ db, logger, now: () => now });
    for (let i = 0; i < 70; i += 1) log.record(call(now + i, { path: `/api/v1/x/${String(i)}` }));
    await log.flush(true);
    expect(rows).toHaveLength(61);
    expect(rows.at(-1)).toMatchObject({ method: '*', path: '…', repeats: 10 });
  });

  it('shows the runs not written yet', () => {
    const { db } = database();
    const log = new FirewallRequestLog({ db, logger, now: () => 0 });
    log.record(call(0));
    expect(log.unwritten('46.37.14.9')).toHaveLength(1);
    expect(log.unwritten('1.1.1.1')).toHaveLength(0);
  });
});

describe('FirewallEvents', () => {
  it('folds the same event of an address within a minute into one row with a count', async () => {
    let now = 0;
    const { db, rows } = database();
    const events = new FirewallEvents({ db, logger, now: () => now });
    events.record('sign_in_failed', '46.37.14.9', { username: 'admin' });
    events.record('sign_in_failed', '46.37.14.9', { username: 'admin' });
    events.record('slowed_down', '46.37.14.9');
    now = 30_000;
    await events.flush(false);
    expect(rows).toHaveLength(0);
    now = 120_000;
    await events.flush(false);
    expect(rows).toEqual([
      expect.objectContaining({ kind: 'sign_in_failed', details: { username: 'admin', count: 2 } }),
      expect.objectContaining({ kind: 'slowed_down', details: {} }),
    ]);
  });
});

describe('AddressJudge', () => {
  const settings: FirewallSettings = {
    enabled: true,
    offUntil: null,
    internet: 'countries',
    countries: ['IT'],
    geoipAuto: true,
    geoipSchedule: { mode: 'quietest', time: '04:00', timezone: 'UTC' },
    autoPasswords: { enabled: true, threshold: 10 },
    autoRequests: { enabled: true },
    autoMqtt: { enabled: true },
    proxies: [],
  };
  const rule = (extra: Partial<ActiveRule>): ActiveRule => ({
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'block',
    target: null,
    asn: null,
    scope: 'nebula',
    until: null,
    note: '',
    ...extra,
  });
  const geo = {
    country: () => null,
    network: (ip: string) => (ip.startsWith('5.') ? { asn: 24_940, org: 'Hetzner' } : null),
  };
  const judge = new AddressJudge({
    rules: [
      rule({ target: '2.228.10.0/24', note: 'Aruba hosting' }),
      rule({ id: '00000000-0000-4000-8000-000000000002', kind: 'allow', target: '81.2.69.160/32' }),
      rule({
        id: '00000000-0000-4000-8000-000000000003',
        kind: 'auto',
        target: '46.37.14.9/32',
        until: new Date(9e12),
      }),
      rule({ id: '00000000-0000-4000-8000-000000000004', asn: 24_940 }),
      rule({ id: '00000000-0000-4000-8000-000000000005', target: '79.0.0.0/8', scope: 'web' }),
    ],
    settings,
    trusted: [
      {
        kind: 'token',
        id: '00000000-0000-4000-8000-0000000000aa',
        ip: '93.41.200.18',
        name: 'Solar forecast script',
      },
    ],
    home: ['192.168.1.0/24'],
    hasGeoip: true,
    geo,
  });

  it('says what the firewall does with each kind of address', () => {
    expect(
      judge.judge({ remote: '192.168.1.30', country: null, asn: null, device: 'Shelly' }).state,
    ).toBe('device');
    expect(judge.judge({ remote: '10.0.0.4', country: null, asn: null }).state).toBe('lan');
    expect(judge.judge({ remote: '2.228.10.44', country: 'IT', asn: null })).toMatchObject({
      state: 'rule',
      ruleTarget: '2.228.10.0/24',
      note: 'Aruba hosting',
    });
    expect(judge.judge({ remote: '81.2.69.160', country: 'GB', asn: null }).state).toBe('allowed');
    expect(judge.judge({ remote: '46.37.14.9', country: 'IT', asn: null }).state).toBe('auto');
    expect(judge.judge({ remote: '5.75.140.22', country: 'DE', asn: null })).toMatchObject({
      state: 'rule',
      ruleTarget: 'AS24940',
    });
    expect(judge.judge({ remote: '93.41.200.18', country: 'DE', asn: null }).state).toBe('trusted');
    expect(
      judge.judge({ remote: '151.38.112.7', country: 'IT', asn: null, person: 'bobby' }).state,
    ).toBe('person');
    expect(judge.judge({ remote: '61.177.172.13', country: 'CN', asn: null }).state).toBe(
      'country',
    );
    expect(
      judge.judge({ remote: '140.82.121.6', country: 'US', asn: null, isOnlyOut: true }).state,
    ).toBe('opened');
    expect(judge.judge({ remote: '151.19.44.203', country: 'IT', asn: null }).state).toBe('let_in');
  });

  it('applies a web-only rule to the web interface only', () => {
    expect(judge.rulesFor('79.33.4.150', 'web')).toHaveLength(1);
    expect(judge.rulesFor('79.33.4.150', 'nebula')).toHaveLength(0);
  });

  it('waits with the country rule while the location data is missing', () => {
    const waiting = new AddressJudge({
      rules: [],
      settings,
      trusted: [],
      home: [],
      hasGeoip: false,
      geo,
    });
    expect(waiting.isCountryStopped('CN')).toBe(false);
    expect(
      new AddressJudge({
        rules: [],
        settings: { ...settings, internet: 'nobody' },
        trusted: [],
        home: [],
        hasGeoip: false,
        geo,
      }).isCountryStopped('IT'),
    ).toBe(true);
  });
});

describe('toCsv', () => {
  it('quotes what needs it and defuses formulas', () => {
    expect(
      toCsv(
        ['a', 'b'],
        [
          ['x,y', '=SUM(A1)'],
          [null, new Date(0)],
        ],
      ),
    ).toBe('a,b\n"x,y",\'=SUM(A1)\n,1970-01-01T00:00:00.000Z\n');
  });
});
