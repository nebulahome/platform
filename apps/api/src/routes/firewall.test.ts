/**
 * The firewall's routes: who may read and change its settings and its location data, and that its settings stay
 * apart from the generic ones.
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bearer, buildTestServer, emptyDatabase, stopHub } from '../testing/hub-harness.js';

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
