/**
 * What adopting a candidate is added as - its connection, its model, its model's driver - decided
 * before anything is written.
 */
import { describe, expect, it } from 'vitest';

import {
  discoveredDeviceSchema,
  integrationVendorSchema,
  NotFoundError,
  ValidationError,
  type DiscoveredDevice,
  type IntegrationVendor,
} from '@nebulahome/contracts';

import { adoptionOf, splitListed } from './discovery.js';

/** A printer vendor: one local connection reaching two drivers of two models each. */
const VENDOR: IntegrationVendor = integrationVendorSchema.parse({
  id: 'bambu-lab',
  version: '1.0.0',
  name: 'Bambu Lab',
  internetRequired: false,
  transports: ['mqtt'],
  settings: { fields: [] },
  connections: [
    {
      id: 'lan',
      kind: 'device',
      name: null,
      isAddable: true,
      account: null,
      broker: null,
      constants: {},
      fields: [{ key: 'url', type: 'text', label: 'Address', isRequired: true }],
      transports: ['mqtt'],
      driverIds: ['printer', 'a-series'],
      adoption: 'owner',
    },
  ],
  drivers: [
    {
      id: 'bambu-lab/printer',
      vendorId: 'bambu-lab',
      driverId: 'printer',
      name: 'Printer',
      transport: 'mqtt',
      models: ['X1C', 'P1S'],
      options: { fields: [] },
    },
    {
      id: 'bambu-lab/a-series',
      vendorId: 'bambu-lab',
      driverId: 'a-series',
      name: 'A series',
      transport: 'mqtt',
      models: ['A1', 'A1 mini'],
      options: { fields: [] },
    },
  ],
});

/**
 * A printer discovery heard, varied by the test.
 *
 * @param change - What to change.
 * @returns The candidate, as the hub lists it.
 */
function candidate(change: Record<string, unknown> = {}): DiscoveredDevice {
  return discoveredDeviceSchema.parse({
    id: '0123456789abcdef',
    connectionId: 'lan',
    vendorId: 'bambu-lab',
    driverId: 'printer',
    kind: 'bambu-lab/printer',
    source: 'mdns',
    address: '192.168.1.70',
    externalId: '01P00A000000001',
    name: 'Workshop',
    model: 'X1C',
    modelChoices: ['X1C'],
    modelCode: 'BL-P001',
    swVersion: null,
    transportConfig: { url: 'mqtts://192.168.1.70:8883' },
    firstSeenAt: '2026-09-23T10:00:00.000Z',
    lastSeenAt: '2026-09-23T10:00:00.000Z',
    ...change,
  });
}

describe('adoptionOf', () => {
  it('adds the driver and the model the device said, through its connection', () => {
    const adoption = adoptionOf(VENDOR, candidate(), undefined);

    expect([adoption.driver.id, adoption.connection.id, adoption.model]).toEqual([
      'bambu-lab/printer',
      'lan',
      'X1C',
    ]);
  });

  it('takes the model the owner picked from a family the device named, with its driver', () => {
    const adoption = adoptionOf(VENDOR, candidate({ modelChoices: ['X1C', 'P1S'] }), 'P1S');

    expect([adoption.driver.id, adoption.model]).toEqual(['bambu-lab/printer', 'P1S']);
  });

  it('takes the driver that lists the model picked when the device named none', () => {
    // Recognised with no model, the candidate's driver is the connection's first: only a guess.
    const unknown = candidate({ model: null, modelChoices: ['X1C', 'P1S', 'A1', 'A1 mini'] });

    expect(adoptionOf(VENDOR, unknown, 'A1 mini').driver.id).toBe('bambu-lab/a-series');
    expect(adoptionOf(VENDOR, { ...unknown, kind: 'bambu-lab/ghost' }, 'X1C').driver.id).toBe(
      'bambu-lab/printer',
    );
  });

  it('asks for a pick when the device named a family and the owner picked nothing', () => {
    expect(() =>
      adoptionOf(VENDOR, candidate({ model: null, modelChoices: ['X1C', 'P1S'] }), undefined),
    ).toThrow(ValidationError);
  });

  it('refuses a model outside what the device could be', () => {
    expect(() => adoptionOf(VENDOR, candidate(), 'A1 mini')).toThrow(ValidationError);
  });

  it('refuses a candidate of a connection the vendor no longer has', () => {
    expect(() => adoptionOf(VENDOR, candidate({ connectionId: 'cloud' }), undefined)).toThrow(
      NotFoundError,
    );
  });
});

describe('splitListed', () => {
  it("checks the connection's own keys and keeps what else the hub listed", () => {
    expect(
      splitListed(
        { host: '192.168.1.20', part: 'eps', serial: 'H34A' },
        { constants: { serial: 'x' }, fields: [{ key: 'host' }] },
      ),
    ).toEqual({ asked: { host: '192.168.1.20', serial: 'H34A' }, kept: { part: 'eps' } });
  });
});
