/**
 * The vendor routes against a hub that answers on a bus in memory.
 *
 * The catalogue comes from the hub; what the owner has done about each vendor comes from the
 * database, which here is either a stub that rejects everything or one with nothing in it.
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  accountRequests,
  bearer,
  buildTestServer,
  emptyDatabase,
  PAIRING_FLOW_ID,
  stopHub,
} from '../testing/hub-harness.js';
import { packetManagerRequests } from '../testing/packet-manager-fake.js';

let server: FastifyInstance;

describe('with the hub answering', () => {
  beforeAll(async () => {
    server = await buildTestServer(true);
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('keeps the catalogue from somebody without the permission', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/integrations/vendors',
      headers: { authorization: await bearer('entity:read') },
    });

    expect(response.statusCode).toBe(403);
  });
});

describe('with the hub answering and nothing saved', () => {
  beforeAll(async () => {
    server = await buildTestServer(true, emptyDatabase());
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('lists the vendors the hub has loaded, saying which still need setting up', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/integrations/vendors',
      headers: { authorization: await bearer('integration:read') },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      items: [
        {
          id: 'bambu-lab',
          needsSetup: false,
          isConfigured: false,
          drivers: [{ id: 'bambu-lab/printer', models: ['X1C', 'P1S'] }],
        },
        { id: 'acme', needsSetup: true, isConfigured: false },
        { id: 'cloudy', needsSetup: false, needsAccount: true, accounts: [] },
        {
          id: 'relay',
          needsPackage: true,
          packageProblems: ['Relay needs the MQTT package, which is not running'],
        },
      ],
    });
  });

  it('checks what signing in is given, and seals the password before it reaches the hub', async () => {
    const refused = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/cloudy/accounts',
      headers: { authorization: await bearer('integration:configure') },
      payload: { values: { email: 'owner@example.com' } },
    });

    expect(refused.statusCode).toBe(400);
    expect(
      refused
        .json<{ error: { details: { issues: { path: string }[] } } }>()
        .error.details.issues.map((issue) => issue.path),
    ).toEqual(['values.password']);

    const asked = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/cloudy/accounts',
      headers: { authorization: await bearer('integration:configure') },
      payload: { values: { email: 'owner@example.com', password: 'hunter2' } },
    });

    expect(asked.statusCode).toBe(200);
    expect(asked.json()).toMatchObject({ kind: 'ask', message: 'Cloudy emailed a code' });

    const sent = accountRequests.at(-1)?.payload as { values: Record<string, unknown> };

    expect(sent.values['email']).toBe('owner@example.com');
    expect(JSON.stringify(sent.values)).not.toContain('hunter2');
    expect(sent.values['password']).toMatchObject({ $sealed: expect.any(String) as unknown });
    expect(accountRequests.at(-1)?.payload).toMatchObject({
      target: { owner: 'account', vendorId: 'cloudy' },
      fromAccount: {},
    });
  });

  it('carries the sign-in on under the permission it was begun with, until it is connected', async () => {
    const url = `/api/v1/pairing/${PAIRING_FLOW_ID}`;
    const forbidden = await server.inject({
      method: 'POST',
      url: `${url}/poll`,
      headers: { authorization: await bearer('device:write') },
    });
    const polled = await server.inject({
      method: 'POST',
      url: `${url}/poll`,
      headers: { authorization: await bearer('integration:configure') },
    });
    const answered = await server.inject({
      method: 'POST',
      url: `${url}/answer`,
      headers: { authorization: await bearer('integration:configure') },
      payload: { answers: { code: '123456' } },
    });

    expect(forbidden.statusCode).toBe(403);
    expect(polled.statusCode).toBe(200);
    expect(polled.json()).toMatchObject({ kind: 'link', flowId: PAIRING_FLOW_ID });
    expect(answered.statusCode).toBe(200);
    expect(answered.json()).toMatchObject({
      kind: 'connected',
      result: { type: 'account', account: { id: 'uid-42' } },
    });
    expect(accountRequests.at(-1)).toEqual({
      method: 'pairing_answer',
      payload: { flowId: PAIRING_FLOW_ID, answers: { code: '123456' } },
    });

    // Connected, the flow is over: it is not carried on again.
    const after = await server.inject({
      method: 'POST',
      url: `${url}/poll`,
      headers: { authorization: await bearer('integration:configure') },
    });

    expect(after.statusCode).toBe(404);
  });

  it('cancels a sign-in on the hub, and knows no flow it did not begin', async () => {
    const unknown = await server.inject({
      method: 'DELETE',
      url: '/api/v1/pairing/0f0e2c1a-3b4d-4e5f-8a9b-0c1d2e3f4a5b',
      headers: { authorization: await bearer('integration:configure') },
    });

    await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/cloudy/accounts',
      headers: { authorization: await bearer('integration:configure') },
      payload: { values: { email: 'owner@example.com', password: 'hunter2' } },
    });

    const cancelled = await server.inject({
      method: 'DELETE',
      url: `/api/v1/pairing/${PAIRING_FLOW_ID}`,
      headers: { authorization: await bearer('integration:configure') },
    });

    expect(unknown.statusCode).toBe(404);
    expect(cancelled.statusCode).toBe(204);
    expect(accountRequests.at(-1)).toEqual({
      method: 'pairing_cancel',
      payload: { flowId: PAIRING_FLOW_ID },
    });
  });

  it('refuses to sign in to a vendor without an account, or for somebody who may not', async () => {
    const none = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/acme/accounts',
      headers: { authorization: await bearer('integration:configure') },
      payload: { values: {} },
    });
    const forbidden = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/cloudy/accounts',
      headers: { authorization: await bearer('integration:read') },
      payload: { values: {} },
    });

    expect(none.statusCode).toBe(404);
    expect(forbidden.statusCode).toBe(403);
  });

  it('signs out of an account through the hub', async () => {
    const response = await server.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/vendors/cloudy/accounts/uid-42',
      headers: { authorization: await bearer('integration:configure') },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ wasSignedIn: true });
    expect(accountRequests.at(-1)).toEqual({
      method: 'account_sign_out',
      payload: { vendorId: 'cloudy', accountId: 'uid-42' },
    });
  });

  it('reads one vendor by its id, and says when there is no such vendor', async () => {
    const found = await server.inject({
      method: 'GET',
      url: '/api/v1/integrations/vendors/acme',
      headers: { authorization: await bearer('integration:read') },
    });
    const missing = await server.inject({
      method: 'GET',
      url: '/api/v1/integrations/vendors/nobody',
      headers: { authorization: await bearer('integration:read') },
    });

    expect(found.statusCode).toBe(200);
    expect(found.json()).toMatchObject({ id: 'acme', name: 'ACME', internetRequired: true });
    expect(missing.statusCode).toBe(404);
  });

  it("refuses a vendor's settings that are not what the vendor asks", async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/integrations/vendors/acme/config',
      headers: { authorization: await bearer('integration:configure') },
      payload: { transportConfig: { region: 'eu' } },
    });

    expect(response.statusCode).toBe(400);

    const body = response.json<{ error: { details: { issues: { path: string }[] } } }>();

    expect(body.error.details.issues.map((issue) => issue.path).sort()).toEqual([
      'transportConfig',
      'transportConfig.apiKey',
    ]);
  });
});

describe('with the bus away', () => {
  beforeAll(async () => {
    server = await buildTestServer(false);
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('cannot list vendors, and says which dependency is missing', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/integrations/vendors',
      headers: { authorization: await bearer('integration:read') },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { code: 'DEVICE_UNAVAILABLE' } });
  });
});

describe('installing integrations from the Community Hub', () => {
  beforeAll(async () => {
    server = await buildTestServer(true, emptyDatabase());
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('searches the Hub for whoever may read integrations, and says more of one', async () => {
    const authorization = await bearer('integration:read');
    const found = await server.inject({
      method: 'GET',
      url: '/api/v1/integrations/catalogue?q=zig',
      headers: { authorization },
    });
    const detail = await server.inject({
      method: 'GET',
      url: '/api/v1/integrations/catalogue/zigbee',
      headers: { authorization },
    });

    expect(found.statusCode).toBe(200);
    expect(found.json()).toMatchObject({ items: [{ id: 'zigbee', stars: 14 }], hubNotice: null });
    expect(packetManagerRequests).toContainEqual({
      method: 'integration_search',
      payload: { q: 'zig' },
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({ owner: 'nebulahome', transports: ['mqtt'] });
  });

  it('installs only for whoever may install, naming who asked', async () => {
    const refused = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/zigbee/install',
      headers: { authorization: await bearer('integration:read', 'integration:configure') },
      payload: {},
    });
    const installed = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/zigbee/install',
      headers: { authorization: await bearer('integration:install') },
      payload: { version: '1.1.0' },
    });
    const asked = packetManagerRequests.at(-1);

    expect(refused.statusCode).toBe(403);
    expect(installed.statusCode).toBe(200);
    expect(installed.json()).toMatchObject({ vendorId: 'zigbee', action: 'installed' });
    expect(asked).toMatchObject({
      method: 'integration_install',
      payload: { vendorId: 'zigbee', version: '1.1.0' },
    });
    expect((asked?.payload as { requestedBy?: string }).requestedBy).toEqual(expect.any(String));
  });

  it('installs code of a publisher that is not official only once the owner trusts it', async () => {
    const authorization = await bearer('integration:install');
    const refused = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/coded/install',
      headers: { authorization },
      payload: {},
    });
    const trusted = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/coded/install',
      headers: { authorization },
      payload: { trustPublisher: true },
    });

    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      error: { details: { reason: 'trust-required', reasons: ['code'] } },
    });
    expect(trusted.statusCode).toBe(200);
    expect(packetManagerRequests.at(-1)).toMatchObject({
      method: 'integration_install',
      payload: { vendorId: 'coded' },
    });
  });

  it('removes one the platform installed, and refuses a copy under development', async () => {
    const authorization = await bearer('integration:install');
    const removed = await server.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/vendors/zigbee?data=true',
      headers: { authorization },
    });
    const builtIn = await server.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/vendors/acme',
      headers: { authorization },
    });

    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ devices: 0, accounts: 0, isRestartNeeded: false });
    expect(packetManagerRequests.at(-1)).toEqual({
      method: 'integration_remove',
      payload: { vendorId: 'zigbee', isDataRemoved: true },
    });
    expect(builtIn.statusCode).toBe(409);
    expect(JSON.stringify(builtIn.json())).toContain('a copy under development');
  });
});
