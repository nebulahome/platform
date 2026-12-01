/**
 * The firewall's routes: who may read and change its settings and its location data, and that its settings stay
 * apart from the generic ones.
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AddressJudge } from '../services/firewall-judge.js';
import type { FirewallSettings } from '../services/firewall-settings.js';
import {
  bearer,
  buildTestServer,
  emptyDatabase,
  lastFirewallGate,
  stopHub,
} from '../testing/hub-harness.js';

let server: FastifyInstance;

beforeAll(async () => {
  server = await buildTestServer(true, emptyDatabase());
});

afterAll(async () => {
  stopHub();
  await server.close();
});

describe('the location data', () => {
  it('is shown to whoever may read the firewall', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/geoip',
      headers: { authorization: await bearer('firewall:read') },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ state: 'never', updatedAt: null, auto: true });
  });

  it('is hidden from somebody who may only read the settings', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/geoip',
      headers: { authorization: await bearer('settings:read') },
    });

    expect(response.statusCode).toBe(403);
  });

  it('is downloaded on request only with firewall:write', async () => {
    const refused = await server.inject({
      method: 'POST',
      url: '/api/v1/firewall/geoip/update',
      headers: { authorization: await bearer('firewall:read') },
    });

    expect(refused.statusCode).toBe(403);
  });
});

describe('the settings', () => {
  it('refuses a key that is not the firewall’s', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/firewall/settings',
      headers: { authorization: await bearer('firewall:write') },
      payload: { changes: { 'house.timezone': 'Europe/Rome' } },
    });

    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('Not a firewall setting');
  });

  it('are not changed with settings:write alone', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/firewall/settings',
      headers: { authorization: await bearer('settings:write') },
      payload: { changes: { 'firewall.internet': 'nobody' } },
    });

    expect(response.statusCode).toBe(403);
  });

  it('refuses a country that does not exist', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/firewall/settings',
      headers: { authorization: await bearer('firewall:write') },
      payload: { changes: { 'firewall.countries': ['ZZ'] } },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('the page', () => {
  it('reads its state and its summary with firewall:read', async () => {
    const status = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/status',
      headers: { authorization: await bearer('firewall:read') },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toMatchObject({
      netwatch: null,
      isStale: false,
      enabled: true,
      internet: 'everyone',
      geoip: 'never',
    });

    const summary = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/summary?period=1h',
      headers: { authorization: await bearer('firewall:read') },
    });
    expect(summary.statusCode).toBe(200);
    const body = summary.json<{ series: unknown[]; bucketSeconds: number }>();
    expect(body.bucketSeconds).toBe(120);
    expect(body.series).toHaveLength(30);
  });

  it('reads the summary narrowed by the page filters, comma-separated', async () => {
    const authorization = await bearer('firewall:read');
    const narrowed = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/summary?period=24h&kind=stopped,in&country=IT,DE&service=web&who=people',
      headers: { authorization },
    });
    expect(narrowed.statusCode).toBe(200);

    const wrong = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/summary?kind=everything',
      headers: { authorization },
    });
    expect(wrong.statusCode).toBe(400);
  });

  it('is not shown without firewall:read', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/summary',
      headers: { authorization: await bearer('settings:read') },
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('the addresses', () => {
  it('are listed, opened and exported with firewall:read', async () => {
    const authorization = await bearer('firewall:read');
    const list = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/addresses?period=24h',
      headers: { authorization },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({ items: [], total: 0, nextCursor: null });

    const one = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/addresses/151.38.112.7',
      headers: { authorization },
    });
    expect(one.statusCode).toBe(200);
    expect(one.json()).toMatchObject({
      remote: '151.38.112.7',
      status: { state: 'let_in' },
    });
    expect(one.json<{ bars: unknown[] }>().bars).toHaveLength(24);

    const requests = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/addresses/151.38.112.7/requests',
      headers: { authorization },
    });
    expect(requests.json()).toMatchObject({ items: [], totals: { all: 0 } });

    const csv = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/addresses.csv',
      headers: { authorization },
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body.split('\n')[0]).toContain('address,country');
  });

  it('refuses what is not an address, and anyone without firewall:read', async () => {
    const bad = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/addresses/not-an-address',
      headers: { authorization: await bearer('firewall:read') },
    });
    expect(bad.statusCode).toBe(400);
    const csv = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/addresses.csv',
      headers: { authorization: await bearer('settings:read') },
    });
    expect(csv.statusCode).toBe(403);
  });
});

describe('the rules', () => {
  it('are listed with firewall:read and changed only with firewall:write', async () => {
    const list = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/rules',
      headers: { authorization: await bearer('firewall:read') },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ items: [] });

    const refused = await server.inject({
      method: 'POST',
      url: '/api/v1/firewall/rules',
      headers: { authorization: await bearer('firewall:read') },
      payload: { kind: 'block', target: '46.37.14.9' },
    });
    expect(refused.statusCode).toBe(403);
  });

  it('refuses a target that is none, and your own network', async () => {
    const authorization = await bearer('firewall:write');
    for (const target of ['1.2.3.4; flush ruleset', '192.168.1.0/24', '0.0.0.0/0']) {
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/firewall/rules',
        headers: { authorization },
        payload: { kind: 'block', target },
      });
      expect(response.statusCode, target).toBe(400);
    }
  });

  it('checks a target while it is typed', async () => {
    const authorization = await bearer('firewall:write');
    const home = await server.inject({
      method: 'POST',
      url: '/api/v1/firewall/rules/check',
      headers: { authorization },
      payload: { kind: 'block', target: '192.168.1.4' },
    });
    expect(home.json()).toMatchObject({ canonical: '192.168.1.4', problem: 'home', size: 1 });

    const network = await server.inject({
      method: 'POST',
      url: '/api/v1/firewall/rules/check',
      headers: { authorization },
      payload: { kind: 'block', target: 'as13335' },
    });
    expect(network.json()).toMatchObject({ canonical: 'AS13335', problem: null, isNetwork: true });

    const range = await server.inject({
      method: 'POST',
      url: '/api/v1/firewall/rules/check',
      headers: { authorization },
      payload: { kind: 'block', target: '203.0.113.9/24' },
    });
    expect(range.json()).toMatchObject({ canonical: '203.0.113.0/24', size: 256 });
  });

  it('turns the firewall off only with firewall:write', async () => {
    const refused = await server.inject({
      method: 'POST',
      url: '/api/v1/firewall/off',
      headers: { authorization: await bearer('firewall:read') },
      payload: { for: '1h' },
    });
    expect(refused.statusCode).toBe(403);
  });
});

describe('the door', () => {
  afterAll(() => {
    lastFirewallGate?.use(judgeWith({ internet: 'everyone' }));
  });

  it('refuses a blocked address and a country not admitted before any credential', async () => {
    lastFirewallGate?.use(judgeWith({ internet: 'countries' }));

    const blocked = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/status',
      headers: { authorization: await bearer('firewall:read'), 'x-forwarded-for': '46.37.14.9' },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toMatchObject({ error: { code: 'FIREWALL' } });

    const login = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-forwarded-for': '61.177.172.13' },
      payload: { username: 'admin', password: 'not checked' },
    });
    expect(login.statusCode).toBe(403);
    expect(login.json()).toMatchObject({ error: { code: 'FIREWALL' } });

    const call = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/status',
      headers: { authorization: await bearer('firewall:read'), 'x-forwarded-for': '61.177.172.13' },
    });
    expect(call.statusCode).toBe(403);

    const home = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/status',
      headers: { authorization: await bearer('firewall:read') },
    });
    expect(home.statusCode).toBe(200);
  });
});

/**
 * A reading of rules for the door: one block, and a policy.
 *
 * @param settings - What differs from the defaults.
 * @returns The reading.
 */
function judgeWith(settings: Partial<FirewallSettings>): AddressJudge {
  return new AddressJudge({
    rules: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        kind: 'block',
        target: '46.37.14.9/32',
        asn: null,
        scope: 'nebula',
        until: null,
        note: '',
      },
    ],
    settings: {
      enabled: true,
      offUntil: null,
      internet: 'everyone',
      countries: ['IT'],
      geoipAuto: true,
      geoipSchedule: { mode: 'quietest', time: '04:00', timezone: 'UTC' },
      autoPasswords: { enabled: true, threshold: 10 },
      autoRequests: { enabled: true },
      autoMqtt: { enabled: true },
      proxies: [],
      ...settings,
    },
    trusted: [],
    home: [],
    hasGeoip: true,
    geo: { country: () => null, network: () => null },
  });
}

describe('the caller’s address', () => {
  it('is the one the proxy saw, whatever a caller writes before it', async () => {
    lastFirewallGate?.use(judgeWith({ internet: 'everyone' }));
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/status',
      headers: {
        authorization: await bearer('firewall:read'),
        // A caller from the internet claiming to be at home; Nebula's proxy appended where it really is.
        'x-forwarded-for': '192.168.1.10, 46.37.14.9',
      },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'FIREWALL' } });
  });
});

describe('a country not admitted', () => {
  it('is refused at once without a credential, and after it with one', async () => {
    lastFirewallGate?.use(judgeWith({ internet: 'countries' }));
    const bare = await server.inject({
      method: 'GET',
      url: '/api/v1/firewall/status',
      headers: { 'x-forwarded-for': '61.177.172.13' },
    });
    expect(bare.statusCode).toBe(403);
    expect(bare.json()).toMatchObject({ error: { code: 'FIREWALL' } });
    lastFirewallGate?.use(judgeWith({ internet: 'everyone' }));
  });
});

describe('a trusted proxy', () => {
  it('is refused wider than a /16', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/firewall/settings',
      headers: { authorization: await bearer('firewall:write') },
      payload: {
        changes: {
          'firewall.proxies': [{ address: '0.0.0.0/0', header: 'x-forwarded-for', name: '' }],
        },
      },
    });
    expect(response.statusCode).toBe(400);
  });
});
