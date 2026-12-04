import { describe, expect, it } from 'vitest';

import {
  deviceCreateSchema,
  deviceUpdateSchema,
  deviceViewSchema,
  integrationVendorConfigUpdateSchema,
  integrationVendorViewSchema,
} from './api-registry.js';

/**
 * A device as the API serves it, for tests that vary one field.
 *
 * @returns The row.
 */
function device(): Record<string, unknown> {
  return {
    id: 'bambu-lab-x1c',
    name: 'X1C',
    icon: 'printer',
    kind: 'bambu-lab/printer',
    kindVersion: '1.0.0',
    vendorId: 'bambu-lab',
    driverId: 'printer',
    driverName: 'Printer',
    model: 'X1C',
    reportedModel: 'X1C',
    connectionId: 'lan',
    transport: 'mqtt',
    transportConfig: { url: 'mqtts://192.168.1.60:8883', password: { $sealed: true } },
    options: {},
    isEnabled: true,
    state: 'running',
    lastError: null,
    lastStartedAt: null,
    lastUpdatedAt: '2026-09-17T08:00:00.000Z',
    externalId: '01P00A000000000',
    manufacturer: 'Bambu Lab',
    swVersion: null,
    hwVersion: null,
    areaId: null,
    areaKey: null,
    areaName: null,
    entityIds: ['light.bambu_lab_x1c_chamber_light'],
  };
}

describe('deviceViewSchema', () => {
  it('serves the connection half and the identity half as one device', () => {
    // The vendor page wants the state and the pick; the devices page wants the name, the icon
    // and the entities. One row answers both, under the one id an entity carries as its source.
    const parsed = deviceViewSchema.parse(device());

    expect([parsed.id, parsed.name, parsed.icon, parsed.state, parsed.vendorId]).toEqual([
      'bambu-lab-x1c',
      'X1C',
      'printer',
      'running',
      'bambu-lab',
    ]);
  });

  it('allows a device not yet identified: no serial, nothing heard, no entities', () => {
    const parsed = deviceViewSchema.parse({
      ...device(),
      state: 'identifying',
      externalId: null,
      lastUpdatedAt: null,
      entityIds: [],
    });

    expect(parsed.externalId).toBeNull();
  });

  it('allows a device with no icon', () => {
    expect(deviceViewSchema.parse({ ...device(), icon: null }).icon).toBeNull();
  });

  it('lists the tags on a device by id, none until some are put on it', () => {
    // Ids rather than names and colours: the tags page and the devices page already read the
    // tags once, and a row that repeated each tag would say the same thing twice per device.
    expect(deviceViewSchema.parse(device()).tagIds).toEqual([]);
    expect(
      deviceViewSchema.parse({ ...device(), tagIds: ['018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f'] })
        .tagIds,
    ).toEqual(['018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f']);
  });

  it('carries a sealed secret as a marker, so the form knows one is kept', () => {
    expect(deviceViewSchema.parse(device()).transportConfig['password']).toEqual({
      $sealed: true,
    });
  });
});

/** "Add it anyway" as the wizard sends it, for tests that vary one field. */
const ADD_ANYWAY = {
  vendorId: 'bambu-lab',
  connectionId: 'lan',
  model: 'X1C',
  name: 'X1C',
  values: { url: 'mqtts://192.168.1.60:8883', password: '12345678' },
};

describe('deviceCreateSchema', () => {
  it('needs a vendor, a connection, a model, a name and the values; no id, no kind', () => {
    const parsed = deviceCreateSchema.parse({ ...ADD_ANYWAY, id: 'mine', kind: 'bambu-lab/x' });

    expect([parsed.options, parsed.icon, parsed.tagIds, 'id' in parsed, 'kind' in parsed]).toEqual([
      {},
      undefined,
      [],
      false,
      false,
    ]);
  });

  it('holds the vendor and the connection to their id patterns', () => {
    expect(deviceCreateSchema.safeParse({ ...ADD_ANYWAY, vendorId: 'Bambu Lab' }).success).toBe(
      false,
    );
    expect(deviceCreateSchema.safeParse({ ...ADD_ANYWAY, connectionId: 'L A N' }).success).toBe(
      false,
    );
  });

  it('requires a name, trimmed', () => {
    // The name is what both pages show for the row. A blank one would be a device listed as
    // nothing, and a padded one would sort apart from its neighbours.
    expect(deviceCreateSchema.safeParse({ ...ADD_ANYWAY, name: '   ' }).success).toBe(false);
    expect(deviceCreateSchema.parse({ ...ADD_ANYWAY, name: '  Studio printer ' }).name).toBe(
      'Studio printer',
    );
  });

  it('holds the icon to the catalogue id shape', () => {
    expect(deviceCreateSchema.safeParse({ ...ADD_ANYWAY, icon: 'Printer Icon' }).success).toBe(
      false,
    );
  });

  it('lets a device be added straight into a room, tagged', () => {
    const id = '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f';
    const parsed = deviceCreateSchema.parse({ ...ADD_ANYWAY, areaId: id, tagIds: [id] });

    expect([parsed.areaId, parsed.tagIds]).toEqual([id, [id]]);
  });
});

describe('deviceUpdateSchema', () => {
  it('refuses an empty change', () => {
    expect(deviceUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('takes a rename on its own', () => {
    expect(deviceUpdateSchema.parse({ name: 'Studio printer' })).toEqual({
      name: 'Studio printer',
    });
  });

  it('refuses a transport configuration, naming the route that changes it', () => {
    const parsed = deviceUpdateSchema.safeParse({ transportConfig: { host: '192.168.1.2' } });

    expect(parsed.error?.issues[0]?.message).toContain('/connection/pairing');
  });

  it('lets the owner clear the icon', () => {
    expect(deviceUpdateSchema.parse({ icon: null }).icon).toBeNull();
  });

  it('lets the owner correct the model they picked', () => {
    expect(deviceUpdateSchema.parse({ model: 'P1S' }).model).toBe('P1S');
  });

  it('puts the device in a room by its id, or takes it out of one', () => {
    const areaId = '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f';

    expect(deviceUpdateSchema.parse({ areaId }).areaId).toBe(areaId);
    expect(deviceUpdateSchema.parse({ areaId: null }).areaId).toBeNull();
    expect(deviceUpdateSchema.safeParse({ areaId: 'kitchen' }).success).toBe(false);
  });

  it('takes the whole set of tags the device should carry, by id', () => {
    const tagIds = ['018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f'];

    expect(deviceUpdateSchema.parse({ tagIds }).tagIds).toEqual(tagIds);
    expect(deviceUpdateSchema.parse({ tagIds: [] }).tagIds).toEqual([]);
    expect(deviceUpdateSchema.safeParse({ tagIds: ['exterior'] }).success).toBe(false);
  });
});

/**
 * A vendor as the API serves it, for tests that vary one field.
 *
 * @returns The row.
 */
function vendorView(): Record<string, unknown> {
  return {
    id: 'bambu-lab',
    version: '1.0.0',
    name: 'Bambu Lab',
    internetRequired: false,
    transports: ['mqtt'],
    settings: { fields: [] },
    connections: [],
    drivers: [],
    needsSetup: false,
    isConfigured: false,
    transportConfig: {},
    options: {},
    configuredAt: null,
    deviceCount: 1,
    entityCount: 12,
  };
}

describe('integrationVendorViewSchema', () => {
  it('says whether the vendor still needs setting up, and what it holds once it is', () => {
    const parsed = integrationVendorViewSchema.parse({
      ...vendorView(),
      needsSetup: true,
      transportConfig: { apiKey: { $sealed: true } },
    });

    expect([parsed.needsSetup, parsed.transportConfig['apiKey']]).toEqual([
      true,
      { $sealed: true },
    ]);
  });

  it('counts the devices under the vendor and the entities they expose', () => {
    const parsed = integrationVendorViewSchema.parse(vendorView());

    expect([parsed.deviceCount, parsed.entityCount]).toEqual([1, 12]);
    expect('instanceCount' in parsed).toBe(false);
  });
});

describe('integrationVendorConfigUpdateSchema', () => {
  it('refuses an empty change', () => {
    expect(integrationVendorConfigUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('takes either group on its own', () => {
    expect(
      integrationVendorConfigUpdateSchema.parse({ transportConfig: { apiKey: 'k' } }).options,
    ).toBeUndefined();
  });
});
