/**
 * Beginning a device's pairing against a hub that answers on a bus in memory: what the owner
 * typed is checked against the connection and sealed before the hub sees it. Saving a changed
 * connection writes a row, and is tested against a real database (`tests/integration`).
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  accountRequests,
  bearer,
  buildTestServer,
  emptyDatabase,
  stopHub,
  TYPED_PRINTER,
} from '../testing/hub-harness.js';

let server: FastifyInstance;

/** Where a device is recognised through the printer's local connection. */
const URL = '/api/v1/integrations/vendors/bambu-lab/connections/lan/pairing';

describe('with the hub answering and nothing saved', () => {
  beforeAll(async () => {
    server = await buildTestServer(true, emptyDatabase());
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('checks what was typed against the connection, and seals the code before the hub', async () => {
    const authorization = await bearer('device:write');
    const refused = await server.inject({
      method: 'POST',
      url: URL,
      headers: { authorization },
      payload: { values: { url: 'mqtts://192.168.1.80:8883' } },
    });
    const recognised = await server.inject({
      method: 'POST',
      url: URL,
      headers: { authorization },
      payload: { values: { url: 'mqtts://192.168.1.80:8883', password: '87654321' } },
    });
    const sent = accountRequests.at(-1)?.payload as { values: Record<string, unknown> };

    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({
      error: { details: { issues: [{ path: 'values.password' }] } },
    });
    expect(recognised.statusCode).toBe(200);
    expect(recognised.json()).toMatchObject({
      kind: 'connected',
      result: { type: 'candidates', candidates: [{ id: TYPED_PRINTER.id, isListed: false }] },
    });
    expect(accountRequests.at(-1)?.payload).toMatchObject({
      target: { owner: 'connection', vendorId: 'bambu-lab', connectionId: 'lan' },
      fromAccount: {},
    });
    // The connection's constants beside what was typed, the code sealed.
    expect(sent.values).toMatchObject({ username: 'bblp', url: 'mqtts://192.168.1.80:8883' });
    expect(sent.values['password']).toMatchObject({ $sealed: expect.any(String) as unknown });
  });

  it('leaves a field taken from an account to the hub', async () => {
    const response = await server.inject({
      method: 'POST',
      url: URL,
      headers: { authorization: await bearer('device:write') },
      payload: {
        values: { url: 'mqtts://192.168.1.80:8883' },
        fromAccount: { password: 'uid-42' },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(accountRequests.at(-1)?.payload).toMatchObject({ fromAccount: { password: 'uid-42' } });
  });

  it('takes an account only for a connection that has one, and only one of the vendor', async () => {
    const authorization = await bearer('device:write');
    const noAccount = await server.inject({
      method: 'POST',
      url: URL,
      headers: { authorization },
      payload: {
        values: { url: 'mqtts://192.168.1.80:8883', password: '87654321' },
        account: 'acct-1',
      },
    });
    const unknown = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/cloudy/connections/cloud/pairing',
      headers: { authorization },
      payload: { values: {}, account: 'acct-1' },
    });

    expect(noAccount.statusCode).toBe(400);
    expect(noAccount.json()).toMatchObject({ error: { details: { connectionId: 'lan' } } });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ error: { details: { accountId: 'acct-1' } } });
  });

  it('keeps pairing from somebody who may only read, and knows no such connection', async () => {
    const forbidden = await server.inject({
      method: 'POST',
      url: URL,
      headers: { authorization: await bearer('device:read') },
      payload: { values: {} },
    });
    const unknown = await server.inject({
      method: 'POST',
      url: '/api/v1/integrations/vendors/bambu-lab/connections/cloud/pairing',
      headers: { authorization: await bearer('device:write') },
      payload: { values: {} },
    });

    expect(forbidden.statusCode).toBe(403);
    expect(unknown.statusCode).toBe(404);
  });

  it('says there is no device whose connection could change', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices/bambu-lab-x1c/connection/pairing',
      headers: { authorization: await bearer('device:write') },
      payload: { values: { url: 'mqtts://192.168.1.81:8883' } },
    });

    expect(response.statusCode).toBe(404);
  });
});
