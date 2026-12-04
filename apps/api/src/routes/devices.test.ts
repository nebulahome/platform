/**
 * The device routes against a hub that answers on a bus in memory.
 *
 * The database is a stub that rejects everything, which is exactly right for what is asserted:
 * a configuration is checked against the bundle before a row is touched, an icon against the
 * catalogue. What the hub is given and what comes back from it is the whole of the interest here.
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bearer,
  buildTestServer,
  emptyDatabase,
  forgotten,
  stopHub,
  unregistered,
} from '../testing/hub-harness.js';

let server: FastifyInstance;

/** "Add it anyway" as the wizard sends it, for tests that vary one field. */
const NEW_PRINTER = {
  vendorId: 'bambu-lab',
  connectionId: 'lan',
  model: 'X1C',
  name: 'X1C',
  values: { url: 'mqtt://localhost:1883', password: '12345678' },
};

describe('with the hub answering', () => {
  beforeAll(async () => {
    server = await buildTestServer(true);
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('keeps adding a device from somebody who may only read', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:read') },
      payload: NEW_PRINTER,
    });

    expect(response.statusCode).toBe(403);
  });

  it('needs a name for the device', async () => {
    const { name, ...withoutName } = NEW_PRINTER;
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: withoutName,
    });

    expect(name).toBe('X1C');
    expect(response.statusCode).toBe(400);
  });

  it("refuses a model none of the connection's drivers offers before touching the database", async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: { ...NEW_PRINTER, model: 'A1' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        code: 'VALIDATION',
        details: { issues: [{ path: 'model' }], choices: ['X1C', 'P1S'] },
      },
    });
  });

  it('refuses an icon the catalogue does not have, naming the field', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: { ...NEW_PRINTER, icon: 'no-such-icon' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: 'VALIDATION', details: { issues: [{ path: 'icon' }] } },
    });
  });

  it('checks a new device against the bundle before touching the database', async () => {
    // The database in this test rejects every query. A 400 rather than a 500 is the proof that
    // the check came first.
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: {
        ...NEW_PRINTER,
        values: { url: 'mqtt://localhost:1883', password: 'short', username: 'me' },
      },
    });

    expect(response.statusCode).toBe(400);

    const body = response.json<{ error: { details: { issues: { path: string }[] } } }>();

    expect(body.error.details.issues.map((issue) => issue.path).sort()).toEqual([
      'values',
      'values.password',
    ]);
  });

  it('says when the vendor has no such connection', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: { ...NEW_PRINTER, connectionId: 'cloud' },
    });

    expect(response.statusCode).toBe(404);
  });

  it("refuses a device's transport configuration, naming the route that changes it", async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/devices/bambu-lab-x1c',
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'Workshop', transportConfig: { url: 'mqtt://10.0.0.2:1883' } },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: {
        details: {
          issues: [
            {
              path: 'transportConfig',
              message: 'Changed through POST /api/v1/devices/:deviceId/connection/pairing',
            },
          ],
        },
      },
    });
  });

  it('refuses an empty change', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/devices/bambu-lab-x1c',
      headers: { authorization: await bearer('device:write') },
      payload: {},
    });

    expect(response.statusCode).toBe(400);
  });

  it('takes tags only by id, naming the field otherwise', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/devices/bambu-lab-x1c',
      headers: { authorization: await bearer('device:write') },
      payload: { tagIds: ['exterior'] },
    });

    expect(response.statusCode).toBe(400);
    expect(JSON.stringify(response.json())).toContain('tagIds');
  });

  it('takes a room only by id, naming the field otherwise', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/devices/bambu-lab-x1c',
      headers: { authorization: await bearer('device:write') },
      payload: { areaId: 'kitchen' },
    });

    expect(response.statusCode).toBe(400);
    expect(JSON.stringify(response.json())).toContain('areaId');
  });

  it('refuses to change a connection the system device does not have, naming the fields', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/devices/system',
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'Rack', isEnabled: false, options: {} },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { details: { fields: ['isEnabled', 'options'] } },
    });
  });

  it('refuses to remove the system device, without asking the hub or core', async () => {
    const before = [forgotten.length, unregistered.length];
    const response = await server.inject({
      method: 'DELETE',
      url: '/api/v1/devices/system',
      headers: { authorization: await bearer('device:delete') },
    });

    expect(response.statusCode).toBe(409);
    expect([forgotten.length, unregistered.length]).toEqual(before);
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

  it('lists no devices when none has been added', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:read') },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [] });
  });

  it('refuses a room that is not an area, naming the field', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: { ...NEW_PRINTER, areaId: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: 'VALIDATION', details: { issues: [{ path: 'areaId' }] } },
    });
  });

  it('keeps removing a device from somebody who may only change one', async () => {
    const response = await server.inject({
      method: 'DELETE',
      url: '/api/v1/devices/bambu-lab-x1c',
      headers: { authorization: await bearer('device:write') },
    });

    expect(response.statusCode).toBe(403);
  });

  it('says when there is no such device to remove, without asking the hub or core', async () => {
    forgotten.length = 0;
    unregistered.length = 0;

    const response = await server.inject({
      method: 'DELETE',
      url: '/api/v1/devices/bambu-lab-x1c',
      headers: { authorization: await bearer('device:delete') },
    });

    expect(response.statusCode).toBe(404);
    expect([forgotten, unregistered]).toEqual([[], []]);
  });

  it('says when there is no such device', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/devices/bambu-lab-x1c',
      headers: { authorization: await bearer('device:read') },
    });

    expect(response.statusCode).toBe(404);
  });

  it('refuses to add a device of a vendor whose account nobody signed in to', async () => {
    // The devices of an account come with it; without one there is nothing they could reach.
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: {
        vendorId: 'cloudy',
        connectionId: 'cloud',
        model: 'Robot',
        name: 'Robot',
        values: {},
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: 'CONFLICT', details: { vendorId: 'cloudy', reason: 'needs-account' } },
    });
  });

  it('adds a Matter device of a vendor whose account nobody signed in to', async () => {
    // It is reached through the house's fabric: the account is not what it runs on.
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: {
        vendorId: 'cloudy',
        connectionId: 'matter',
        model: 'Matter device',
        name: 'Plug',
        values: {},
      },
    });

    // Nothing is saved here, so reading it back finds nothing: what matters is it was not refused.
    expect(response.statusCode).not.toBe(409);
  });

  it('refuses to add a device of a vendor while a package it needs does not run, naming it', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: {
        vendorId: 'relay',
        connectionId: 'lan',
        model: 'Switch',
        name: 'Kitchen',
        values: {},
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        code: 'CONFLICT',
        message: 'Relay needs the MQTT package, which is not running',
        details: { vendorId: 'relay', reason: 'needs-package' },
      },
    });
  });

  it('adds a serial driver’s device only with its port and line, and nobody else’s', async () => {
    const meter = {
      vendorId: 'relay',
      connectionId: 'serial',
      model: 'Meter',
      name: 'Meter',
      values: {},
    };
    const serial = { portId: '5b0e2f6a-1c3d-4e5f-8a9b-0c1d2e3f4a5b', line: { baudRate: 2400 } };
    const authorization = await bearer('device:write');
    const portless = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization },
      payload: meter,
    });
    // Past the check, the vendor's missing package refuses it: the port and line were taken.
    const ported = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization },
      payload: { ...meter, values: { serial } },
    });
    const printer = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization },
      payload: { ...NEW_PRINTER, values: { ...NEW_PRINTER.values, serial } },
    });

    expect(portless.statusCode).toBe(400);
    expect(portless.json()).toMatchObject({
      error: { details: { issues: [{ path: 'values.serial' }] } },
    });
    expect(ported.statusCode).toBe(409);
    expect(printer.statusCode).toBe(400);
  });

  it('refuses to add a device of a vendor nobody has set up, and says so', async () => {
    // The address may be right; the key is missing. The reply sends the owner to the vendor
    // page rather than back to the device form.
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: {
        vendorId: 'acme',
        connectionId: 'lan',
        model: 'Printer',
        name: 'Printer',
        values: { url: 'mqtt://localhost:1883', password: '12345678' },
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { code: 'CONFLICT', details: { vendorId: 'acme', reason: 'needs-setup' } },
    });
  });

  it('says a device that is not there cannot be changed', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/devices/bambu-lab-x1c',
      headers: { authorization: await bearer('device:write') },
      payload: { name: 'Studio printer' },
    });

    expect(response.statusCode).toBe(404);
  });
});

describe('with the bus away', () => {
  beforeAll(async () => {
    server = await buildTestServer(false, emptyDatabase());
  });

  afterAll(async () => {
    stopHub();
    await server.close();
  });

  it('still lists devices, without the drivers names', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:read') },
    });

    expect(response.statusCode).toBe(200);
  });

  it('cannot add a device, and says which dependency is missing', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/devices',
      headers: { authorization: await bearer('device:write') },
      payload: NEW_PRINTER,
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { code: 'DEVICE_UNAVAILABLE' } });
  });
});
