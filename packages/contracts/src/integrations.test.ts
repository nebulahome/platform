import { describe, expect, it } from 'vitest';

import {
  cardViewSchema,
  catalogueReplySchema,
  forgetReplySchema,
  forgetRequestSchema,
  INTEGRATION_STATES,
  integrationIdSchema,
  integrationInstallSchema,
  integrationKindIdSchema,
  integrationKindSchema,
  integrationVendorSchema,
  modelChoicesOf,
  probeReplySchema,
  probeRequestSchema,
  reloadReplySchema,
  vendorUiReplySchema,
  vendorUiRequestSchema,
  type IntegrationVendor,
} from './integrations.js';
import { packageIdSchema } from './package-manifest.js';

/**
 * A vendor as the hub lists it, with one driver that drives several models and one that
 * drives one, for tests about the choices an owner is offered.
 *
 * @returns The catalogue entry.
 */
function vendor(): IntegrationVendor {
  return integrationVendorSchema.parse({
    id: 'bambu-lab',
    version: '1.0.0',
    name: 'Bambu Lab',
    internetRequired: false,
    transports: ['mqtt'],
    settings: { fields: [] },
    connections: [],
    drivers: [
      {
        id: 'bambu-lab/printer',
        vendorId: 'bambu-lab',
        driverId: 'printer',
        name: 'Printer',
        transport: 'mqtt',
        models: ['X1C', 'P1S'],
        modelSeries: { X1C: 'X series' },
        options: { fields: [] },
      },
      {
        id: 'bambu-lab/scanner',
        vendorId: 'bambu-lab',
        driverId: 'scanner',
        name: 'Scanner',
        transport: 'mqtt',
        models: [],
        options: { fields: [] },
      },
    ],
  });
}

describe('integrationKindIdSchema', () => {
  it('names a driver by its vendor and itself', () => {
    expect(integrationKindIdSchema.safeParse('bambu-lab/printer').success).toBe(true);
  });

  it('refuses the old, unqualified shape', () => {
    // A row or a client still saying `bambu-lab` fails here, at the boundary, with a message
    // about the kind - rather than in the hub, with a message about a bundle that is not there.
    expect(integrationKindIdSchema.safeParse('bambu-lab').success).toBe(false);
  });
});

describe('modelChoicesOf', () => {
  it('offers every model of every driver, in the order the bundle lists them', () => {
    expect(modelChoicesOf(vendor()).map((choice) => choice.model)).toEqual([
      'X1C',
      'P1S',
      'Scanner',
    ]);
  });

  it('names the driver each choice selects', () => {
    // The pick decides two things at once: which driver's form to show, and which label to
    // keep on the row. Carrying the kind beside the model is what lets the form follow the pick.
    expect(modelChoicesOf(vendor())[0]).toEqual({
      kind: 'bambu-lab/printer',
      driverId: 'printer',
      model: 'X1C',
      series: 'X series',
    });
  });

  it('puts a model in the series its driver names, and in none when it names none', () => {
    expect(modelChoicesOf(vendor()).map((choice) => choice.series)).toEqual([
      'X series',
      null,
      null,
    ]);
  });

  it('offers a driver that lists no model under its own name', () => {
    expect(modelChoicesOf(vendor())[2]).toEqual({
      kind: 'bambu-lab/scanner',
      driverId: 'scanner',
      model: 'Scanner',
      series: null,
    });
  });
});

describe('integrationIdSchema', () => {
  it('accepts and rejects exactly what a package id does', () => {
    // The two share one namespace: both become `entities.source`, the subject token `core`
    // routes a command on. If one pattern drifted, a collision would get through that nothing
    // downstream could tell apart, and two owners would answer the same subject.
    for (const value of [
      'zigbee2mqtt',
      'shelly-lab',
      'a1',
      'Upper',
      '1leading',
      '-dash',
      'x',
      '',
    ]) {
      expect(integrationIdSchema.safeParse(value).success).toBe(
        packageIdSchema.safeParse(value).success,
      );
    }
  });
});

describe('the management methods', () => {
  it('describes a vendor with its drivers and what each form asks, so the interface never reads a bundle', () => {
    const reply = catalogueReplySchema.parse({
      vendors: [
        {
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
              constants: { username: 'bblp' },
              fields: [{ key: 'url', type: 'text', label: 'Printer address', isRequired: true }],
              transports: ['mqtt'],
              driverIds: ['printer'],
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
              models: ['P1S'],
              options: {
                fields: [{ key: 'night', type: 'boolean', label: 'Night mode', default: false }],
              },
            },
          ],
        },
      ],
    });

    expect(reply.vendors[0]?.connections[0]?.fields[0]?.key).toBe('url');
    expect(reply.vendors[0]?.drivers[0]?.options.fields[0]?.key).toBe('night');
    expect(reply.vendors[0]?.settings).toEqual({ constants: {}, fields: [] });
    expect(reply.vendors[0]?.cards).toEqual([]);
    expect(reply.vendors[0]?.ui).toBeNull();
  });

  it('lists the cards a vendor draws, and the build their files are served under', () => {
    const card = {
      id: 'nozzle',
      name: 'Nozzle',
      description: null,
      icon: 'printer',
      sizes: ['small'],
      padding: 'default',
      options: [{ key: 'device', type: 'device', label: 'Printer', isRequired: true }],
      preview: null,
    };
    const parsed = integrationVendorSchema.parse({
      ...vendor(),
      cards: [card],
      ui: { build: '1.0.0-abc' },
    });

    expect(parsed.cards[0]?.options[0]?.type).toBe('device');
    expect(parsed.ui).toEqual({ build: '1.0.0-abc' });
    expect(cardViewSchema.safeParse({ ...card, sizes: ['huge'] }).success).toBe(false);
    expect(cardViewSchema.safeParse({ ...card, sizes: [] }).success).toBe(false);
    expect(integrationVendorSchema.safeParse({ ...vendor(), ui: { build: '../x' } }).success).toBe(
      false,
    );
  });

  it("asks where a vendor's browser files are, and hears none for a vendor without cards", () => {
    expect(vendorUiRequestSchema.parse({ vendorId: 'bambu-lab' })).toEqual({
      vendorId: 'bambu-lab',
    });
    expect(vendorUiRequestSchema.safeParse({ vendorId: 'Bambu' }).success).toBe(false);
    expect(vendorUiReplySchema.parse(null)).toBeNull();
    expect(
      vendorUiReplySchema.parse({ build: 'dev-abc', root: '/data/hub/integrations/x/ui' }),
    ).toEqual({ build: 'dev-abc', root: '/data/hub/integrations/x/ui' });
    expect(vendorUiReplySchema.safeParse({ build: 'a b', root: '/x' }).success).toBe(false);
  });

  it('carries a logo only as a data URL of an image', () => {
    // The interface puts it straight into an `img`, so anything else here is either a broken
    // image or a way to load a script from a bundle. Both are refused at the boundary.
    const svg = 'data:image/svg+xml;base64,PHN2Zy8+';

    expect(integrationVendorSchema.parse({ ...vendor(), logo: svg }).logo).toBe(svg);
    expect(
      integrationVendorSchema.safeParse({ ...vendor(), logo: 'https://example.com/logo.svg' })
        .success,
    ).toBe(false);
  });

  it('bounds a probe even when the caller says nothing', () => {
    expect(
      probeRequestSchema.parse({ kind: 'bambu-lab/printer', transportConfig: {} }).timeoutMs,
    ).toBe(8000);
    expect(
      probeRequestSchema.safeParse({
        kind: 'bambu-lab/printer',
        transportConfig: {},
        timeoutMs: 120_000,
      }).success,
    ).toBe(false);
  });

  it('answers a probe with a verdict and a sentence, never a throw', () => {
    expect(probeReplySchema.parse({ isReachable: false, detail: 'ECONNREFUSED' })).toEqual({
      isReachable: false,
      detail: 'ECONNREFUSED',
    });
  });

  it('asks the hub to forget an instance by id, and hears whether it was running', () => {
    // The last thing the API asks before `core` drops the rows: an instance still running
    // against rows that are gone would report into nothing, and be told so, forever.
    expect(forgetRequestSchema.parse({ integrationId: 'shelly-bench' })).toEqual({
      integrationId: 'shelly-bench',
    });
    expect(forgetRequestSchema.safeParse({ integrationId: 'Not An Id' }).success).toBe(false);
    expect(forgetReplySchema.parse({ wasRunning: true }).wasRunning).toBe(true);
  });

  it('answers a reload with the state the hub recorded', () => {
    expect(reloadReplySchema.parse({ state: 'running', lastError: null }).state).toBe('running');
    expect(reloadReplySchema.safeParse({ state: 'sleeping', lastError: null }).success).toBe(false);
  });

  it('lists identifying among the states, between starting and running', () => {
    // An instance whose transport is open but whose device has not answered yet is neither
    // starting nor running, and the interface says so rather than showing a running device
    // with nothing under it.
    expect(INTEGRATION_STATES).toEqual([
      'stopped',
      'starting',
      'identifying',
      'running',
      'failed',
      'disabled',
    ]);
  });

  it('lets a driver name the icon its devices start with', () => {
    const driver = { ...vendor().drivers[0], defaultIcon: 'printer' };

    expect(integrationKindSchema.parse(driver).defaultIcon).toBe('printer');
    expect(integrationKindSchema.parse(vendor().drivers[0]).defaultIcon).toBeUndefined();
    expect(integrationKindSchema.safeParse({ ...driver, defaultIcon: 'Printer!' }).success).toBe(
      false,
    );
  });

  it('carries the padding a vendor asks around its logo, none when it says nothing', () => {
    expect(integrationVendorSchema.parse(vendor()).logoPadding).toBe(0);
    expect(integrationVendorSchema.parse({ ...vendor(), logoPadding: 6 }).logoPadding).toBe(6);
    expect(integrationVendorSchema.safeParse({ ...vendor(), logoPadding: 40 }).success).toBe(false);
  });
});

describe('integrationInstallSchema', () => {
  /**
   * Checks a build folder name against the install marker.
   *
   * @param build - The build folder name.
   * @returns True when the marker accepts it.
   */
  const accepts = (build: string): boolean =>
    integrationInstallSchema.safeParse({
      build,
      version: '1.2.3',
      source: 'index',
      artifactSha256: 'a'.repeat(64),
      installedAt: '2026-11-14T10:00:00.000Z',
      installedBy: null,
    }).success;

  it('accepts a version followed by a nonce', () => {
    expect(accepts('1.0.0-a1b2c3d4')).toBe(true);
    expect(accepts('1.2.3-alpha.1+build.5')).toBe(true);
  });

  it('refuses a build that would name a folder outside the vendor', () => {
    // Builds are folder names under hub/integrations/<vendor>/.
    expect(accepts('.')).toBe(false);
    expect(accepts('..')).toBe(false);
    expect(accepts('1.0..0')).toBe(false);
    expect(accepts('..1.0.0')).toBe(false);
  });
});
