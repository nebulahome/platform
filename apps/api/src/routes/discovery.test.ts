/**
 * The discovery routes against a hub that answers on a bus in memory.
 *
 * The database is a stub, so what is asserted is what happens before a row is touched: who may
 * list and adopt, a device the hub no longer proposes, a model the device could not be, a field
 * the driver asks that nobody filled, what the hub keeps of a device typed in the wizard, and a
 * vendor that still needs setting up.
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bearer,
  buildTestServer,
  DISCOVERED_ACME,
  DISCOVERED_PRINTER,
  emptyDatabase,
  scanned,
  stopHub,
  TYPED_PRINTER,
} from '../testing/hub-harness.js';

let server: FastifyInstance;

describe('with the hub answering', () => {
  beforeAll(async () => {
    server = await buildTestServer(true);
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('lists what the hub proposes', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/discovery',
      headers: { authorization: await bearer('device:read') },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      items: [
        { id: DISCOVERED_PRINTER.id, kind: 'bambu-lab/printer', model: 'X1C' },
        { id: DISCOVERED_ACME.id, kind: 'acme/printer' },
      ],
    });
    // The printer typed in the wizard is the wizard's to adopt, and is listed nowhere.
    expect(response.json<{ items: unknown[] }>().items).toHaveLength(2);
  });

  it("lists a vendor's found devices without the ones typed in the wizard", async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/integrations/vendors/bambu-lab/found',
      headers: { authorization: await bearer('device:read') },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toEqual([
      DISCOVERED_PRINTER.id,
    ]);
  });

  it('needs a model for a device recognised without one, from the connection’s models', async () => {
    const authorization = await bearer('device:write');
    const none = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${TYPED_PRINTER.id}/adopt`,
      headers: { authorization },
      payload: { name: 'Workshop' },
    });
    const other = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${TYPED_PRINTER.id}/adopt`,
      headers: { authorization },
      payload: { name: 'Workshop', model: 'A1 mini' },
    });

    expect(none.statusCode).toBe(400);
    expect(none.json()).toMatchObject({ error: { details: { choices: ['X1C', 'P1S'] } } });
    expect(other.statusCode).toBe(400);
  });

  it('adds a device typed in the wizard only with what the hub keeps, and checks its options', async () => {
    const authorization = await bearer('device:write');
    const typed = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${TYPED_PRINTER.id}/adopt`,
      headers: { authorization },
      payload: { name: 'Workshop', model: 'X1C', transportConfig: { url: 'mqtt://10.0.0.9:1883' } },
    });
    const options = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${TYPED_PRINTER.id}/adopt`,
      headers: { authorization },
      payload: { name: 'Workshop', model: 'X1C', options: { pollMs: 5 } },
    });

    expect(typed.statusCode).toBe(400);
    expect(typed.json()).toMatchObject({
      error: { details: { issues: [{ path: 'transportConfig' }] } },
    });
    expect(options.statusCode).toBe(400);
    expect(options.json()).toMatchObject({ error: { details: { issues: [{ path: 'options' }] } } });
  });

  it('asks the hub to look now for one vendor, and says for how long', async () => {
    scanned.length = 0;

    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/discovery/scan',
      headers: { authorization: await bearer('device:write') },
      payload: { vendorId: 'acme' },
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ vendors: ['acme'], lookingForMs: 24_000 });
    expect(scanned).toEqual(['acme']);
  });

  it('refuses to look for every vendor at once', async () => {
    // Looking is per vendor: a page asks for the vendor it shows.
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/discovery/scan',
      headers: { authorization: await bearer('device:write') },
      payload: {},
    });

    expect(response.statusCode).toBe(400);
  });

  it('keeps looking from somebody who may only read devices', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/discovery/scan',
      headers: { authorization: await bearer('device:read') },
      payload: { vendorId: 'acme' },
    });

    expect(response.statusCode).toBe(403);
  });

  it('keeps the list from somebody who may not see devices', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/discovery',
      headers: { authorization: await bearer('entity:read') },
    });

    expect(response.statusCode).toBe(403);
  });

  it('keeps adopting from somebody who may only read', async () => {
    const response = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${DISCOVERED_PRINTER.id}/adopt`,
      headers: { authorization: await bearer('device:read') },
      payload: { name: 'Workshop' },
    });

    expect(response.statusCode).toBe(403);
  });

  it('refuses a device the hub no longer proposes', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/discovery/aaaaaaaaaaaaaaaa/adopt',
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'Workshop' },
    });

    expect(response.statusCode).toBe(404);
  });

  it('refuses a model the device could not be, before touching the database', async () => {
    const response = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${DISCOVERED_PRINTER.id}/adopt`,
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'Workshop', model: 'P1S' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { details: { choices: ['X1C'] } } });
  });

  it('asks for what the driver needs and discovery could not fill', async () => {
    // The printer's access code is not something it announces.
    const response = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${DISCOVERED_PRINTER.id}/adopt`,
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'Workshop' },
    });

    expect(response.statusCode).toBe(400);
    expect(JSON.stringify(response.json())).toContain('transportConfig.password');
  });
});

describe('with a vendor nobody has set up', () => {
  beforeAll(async () => {
    server = await buildTestServer(true, emptyDatabase());
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('refuses to adopt a device of it until it is set up', async () => {
    const response = await server.inject({
      method: 'POST',
      url: `/api/v1/discovery/${DISCOVERED_ACME.id}/adopt`,
      headers: { authorization: await bearer('device:write') },
      payload: {
        name: 'Workshop',
        transportConfig: { password: '12345678' },
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { details: { reason: 'needs-setup' } } });
  });
});

describe('with no hub on the bus', () => {
  beforeAll(async () => {
    server = await buildTestServer(false);
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('lists nothing rather than failing the page', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/discovery',
      headers: { authorization: await bearer('device:read') },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [] });
  });
});
