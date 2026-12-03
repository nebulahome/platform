import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import {
  busSubjects,
  catalogueReplySchema,
  discoveredConfigReplySchema,
  discoveredDeviceSchema,
  discoveredReplySchema,
  discoverReplySchema,
  forgetReplySchema,
  HUB_CATALOGUE_METHOD,
  HUB_DISCOVER_METHOD,
  HUB_DISCOVERED_CONFIG_METHOD,
  HUB_DISCOVERED_METHOD,
  HUB_FORGET_METHOD,
  HUB_PROBE_METHOD,
  HUB_RELOAD_METHOD,
  HUB_SERVICE,
  HUB_VENDOR_UI_METHOD,
  setupGroupSchema,
  NotFoundError,
  probeReplySchema,
  reloadReplySchema,
  vendorUiReplySchema,
  type DiscoveredDevice,
  type JsonObject,
  type DiscoverReply,
  type ForgetReply,
  type ReloadReply,
} from '@nebulahome/contracts';
import { isSealed, openSecrets, sealSecrets, secretsKeyFrom } from '@nebulahome/db';
import { createLogger } from '@nebulahome/logging';
import {
  bundleManifestSchema,
  cardFileSchema,
  composeDiscovery,
  connectionFileSchema,
  createDeclarativeIntegration,
  defineTransport,
  integrationProfileSchema,
  Registry,
  resolveDiscovery,
  type Discovered,
  type Transport,
} from '@nebulahome/package-runtime';

import type { LoadedBundle, LoadedVendor } from './bundles.js';
import type { Detected } from './discovery.js';
import { ManagementService } from './management.js';

/** The sealing key the API and the hub would share. */
const KEY = secretsKeyFrom('ab'.repeat(32));

/**
 * A transport whose probe records what it was given and answers as told.
 *
 * @param probed - Where the configurations it saw are collected.
 * @param outcome - What the probe does: succeed with a sentence, or throw.
 * @returns The transport.
 */
function fakeTransport(probed: unknown[], outcome: () => Promise<string>): Transport {
  return defineTransport({
    id: 'fake',
    configSchema: z.object({ url: z.string().min(1), password: z.string().optional() }),
    sessionKey: (config): string => `fake:${config.url}`,
    open: (): never => {
      throw new Error('not used by management');
    },
    scan: async function* scan(): AsyncGenerator<Discovered> {
      yield* await Promise.resolve([]);
    },
    probe: async (config): Promise<string> => {
      probed.push(config);

      return outcome();
    },
  });
}

/**
 * A loaded bundle on the fake transport, asking for an address and a password.
 *
 * @returns The bundle, as the loader would have produced it.
 */
function printerBundle(): LoadedBundle {
  const manifest = bundleManifestSchema.parse({
    id: 'acme/fake-printer',
    version: '1.2.0',
    sdk: '^1.0.0',
    name: 'ACME Fake printer',
    description: 'A printer that is not there',
    vendor: { id: 'acme', name: 'ACME' },
    transport: 'fake',
    models: ['P1'],
    modelSeries: { P1: 'P series' },
    defaultIcon: 'printer',
    webPagePort: 8080,
    webPagePath: '/web',
    kind: 'declarative',
    profile: './profile.json',
  });
  const profile = integrationProfileSchema.parse({
    discovery: {
      scan: { filter: 'device/+/report' },
      claim: [{ path: 'print', exists: true }],
      identity: { externalId: 'serial' },
    },
    entities: [
      {
        key: 'nozzle',
        domain: 'sensor',
        capabilities: { sensor_numeric: {} },
        state: { sensor_numeric: { value: 'print.nozzle' } },
      },
    ],
  });

  return {
    manifest,
    vendorId: 'acme',
    driverId: 'fake-printer',
    driverName: 'Fake printer',
    integration: createDeclarativeIntegration(manifest, profile),
    options: { constants: {}, fields: [] },
    connectionIds: ['lan'],
    directory: '/bundles/acme/fake-printer',
  };
}

/** The printer's cloud: a second way in, whose secret is not the local one's. */
const CLOUD = connectionFileSchema.parse({
  id: 'cloud',
  kind: 'cloud',
  transports: ['fake'],
  find: [{ module: './devices.js', lan: false }],
});

/**
 * The vendor that ships the fake printer, asking for an account key of its own.
 *
 * @param overrides - What a test changes of it.
 * @returns The vendor, as the loader would have produced it.
 */
function printerVendor(overrides: Partial<LoadedVendor> = {}): LoadedVendor {
  const driver = printerBundle();
  const cloudDiscovery = composeDiscovery(CLOUD);

  return {
    manifest: {
      id: 'acme',
      version: '1.2.0',
      sdk: '^1.0.0',
      name: 'ACME',
      description: 'A printer that is not there',
      url: 'https://acme.example',
      color: '#FF6A2B',
      logo: { path: './logo.svg', padding: 4 },
      internetRequired: true,
      containers: [],
      requires: { packages: {}, services: [] },
    },
    origin: 'installed',
    settings: setupGroupSchema.parse({
      fields: [{ key: 'apiKey', type: 'secret', label: 'API key', isRequired: true }],
    }),
    logo: 'data:image/svg+xml;base64,PHN2Zy8+',
    transports: ['fake'],
    wires: [],
    ownTransports: [],
    streams: [],
    connections: [
      {
        file: connectionFileSchema.parse({
          id: 'lan',
          kind: 'device',
          isAddable: false,
          transports: ['fake'],
        }),
        ...setupGroupSchema.parse({
          constants: { username: 'bblp' },
          fields: [
            { key: 'url', type: 'text', label: 'Address', isRequired: true },
            { key: 'password', type: 'secret', label: 'Access code', isRequired: true },
          ],
        }),
        transports: ['fake'],
        driverIds: [driver.driverId],
        sources: [],
      },
      {
        file: CLOUD,
        ...setupGroupSchema.parse({
          fields: [{ key: 'token', type: 'secret', label: 'Token', isRequired: true }],
        }),
        transports: ['fake'],
        driverIds: [driver.driverId],
        ...(cloudDiscovery === undefined
          ? {}
          : {
              plan: resolveDiscovery('acme', cloudDiscovery, [
                {
                  id: driver.driverId,
                  name: driver.driverName,
                  kind: 'declarative',
                  transport: 'fake',
                  models: ['P1'],
                },
              ]),
            }),
        sources: [],
      },
    ],
    drivers: [driver],
    cards: [],
    hasCode: false,
    directory: '/bundles/acme',
    release: () => Promise.resolve(),
    ...overrides,
  };
}

/** Everything one test needs. */
type Harness = {
  readonly caller: BusClient;
  readonly probed: unknown[];
  readonly detected: { kind: string; transportConfig: unknown }[];
  readonly reloaded: string[];
  readonly forgotten: string[];
  readonly rescanned: string[];
  readonly stop: () => void;
};

/** What discovery answers, as a test varies it. */
type DiscoveryAnswers = {
  readonly detect?: () => Promise<Detected | undefined>;
  readonly discovered?: readonly DiscoveredDevice[];
  readonly adoptionConfig?: {
    readonly kind: string;
    readonly connectionId: string;
    readonly config: JsonObject;
  };

  /** The vendor the bundles hold; the printer's when not said. */
  readonly vendor?: LoadedVendor;
};

/** A printer discovery proposed. */
const PROPOSED: DiscoveredDevice = discoveredDeviceSchema.parse({
  id: '0123456789abcdef',
  vendorId: 'acme',
  driverId: 'fake-printer',
  kind: 'acme/fake-printer',
  source: 'mdns',
  address: '192.168.1.70',
  externalId: 'SN-1',
  name: 'Workshop',
  model: 'P1',
  modelChoices: ['P1'],
  modelCode: 'P1-EU',
  swVersion: null,
  transportConfig: { host: '192.168.1.70' },
  connectionId: 'lan',
  firstSeenAt: '2026-09-23T10:00:00.000Z',
  lastSeenAt: '2026-09-23T10:00:00.000Z',
});

/**
 * Serves management over a fake bus, with a fake transport and one bundle.
 *
 * @param outcome - What the transport's probe does.
 * @param answers - What discovery answers.
 * @returns The harness.
 */
function harness(
  outcome: () => Promise<string> = () => Promise.resolve('fake answered'),
  answers: DiscoveryAnswers = {},
): Harness {
  const transport = new FakeTransport();
  const logger = createLogger({ service: 'hub', version: '0.0.0', level: 'fatal' });
  const client = new BusClient({ transport, source: 'hub', logger, requestTimeoutMs: 500 });
  const caller = new BusClient({ transport, source: 'api', logger, requestTimeoutMs: 500 });

  const probed: unknown[] = [];
  const transports = new Registry<Transport>('transport');
  transports.register(fakeTransport(probed, outcome));

  const reloaded: string[] = [];
  const forgotten: string[] = [];
  const rescanned: string[] = [];
  const detected: { kind: string; transportConfig: unknown }[] = [];
  const service = new ManagementService({
    client,
    transports,
    logger,
    secretsKey: KEY,
    vendors: (): readonly LoadedVendor[] => [answers.vendor ?? printerVendor()],
    discovered: (): readonly DiscoveredDevice[] => answers.discovered ?? [],
    adoptionConfig: (id) => (id === PROPOSED.id ? (answers.adoptionConfig ?? null) : null),
    hearing: () => ({ listener: null, passedOver: [] }),
    rescan: (vendorId): DiscoverReply => {
      rescanned.push(vendorId);

      return vendorId === 'acme'
        ? { vendors: ['acme'], lookingForMs: 24_000 }
        : { vendors: [], lookingForMs: 0 };
    },
    detect: (kind, transportConfig): Promise<Detected | undefined> => {
      detected.push({ kind, transportConfig });

      return answers.detect?.() ?? Promise.resolve(undefined);
    },
    reload: (integrationId): Promise<ReloadReply> => {
      reloaded.push(integrationId);

      return Promise.resolve({ state: 'running', lastError: null });
    },
    forget: (integrationId): Promise<ForgetReply> => {
      forgotten.push(integrationId);

      return Promise.resolve({ wasRunning: true });
    },
    vendorChanged: (vendorId): Promise<boolean> => Promise.resolve(vendorId === 'acme'),
    dismiss: (): Promise<number> => Promise.resolve(0),
  });
  const subscriptions = service.serve();

  return {
    caller,
    probed,
    detected,
    reloaded,
    forgotten,
    rescanned,
    stop: (): void => {
      for (const subscription of subscriptions) {
        subscription.unsubscribe();
      }
    },
  };
}

describe('the catalogue', () => {
  it('lists every loaded vendor with its drivers and what each form asks', async () => {
    const { caller, stop } = harness();

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_CATALOGUE_METHOD),
      {},
      catalogueReplySchema,
    );

    expect(reply.vendors).toHaveLength(1);
    expect(reply.vendors[0]).toMatchObject({
      id: 'acme',
      version: '1.2.0',
      name: 'ACME',
      description: 'A printer that is not there',
      url: 'https://acme.example',
      color: '#FF6A2B',
      logo: 'data:image/svg+xml;base64,PHN2Zy8+',
      logoPadding: 4,
      internetRequired: true,
      transports: ['fake'],
    });
    expect(reply.vendors[0]?.settings.fields.map((field) => field.key)).toEqual(['apiKey']);
    expect(reply.vendors[0]?.drivers[0]).toMatchObject({
      id: 'acme/fake-printer',
      vendorId: 'acme',
      driverId: 'fake-printer',
      name: 'Fake printer',
      transport: 'fake',
      models: ['P1'],
      modelSeries: { P1: 'P series' },
      defaultIcon: 'printer',
      webPagePort: 8080,
      webPagePath: '/web',
    });
    expect(reply.vendors[0]?.drivers[0]?.options).toEqual({ constants: {}, fields: [] });
    expect(reply.vendors[0]).not.toHaveProperty('adoption');
    stop();
  });

  it('lists each connection with what adding through it asks, and who adds what it finds', async () => {
    const { caller, stop } = harness();

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_CATALOGUE_METHOD),
      {},
      catalogueReplySchema,
    );

    expect(reply.vendors[0]?.connections).toEqual([
      {
        id: 'lan',
        kind: 'device',
        name: null,
        isAddable: false,
        account: null,
        broker: null,
        fields: [
          expect.objectContaining({ key: 'url', type: 'text' }),
          expect.objectContaining({ key: 'password', type: 'secret' }),
        ],
        constants: { username: 'bblp' },
        transports: ['fake'],
        driverIds: ['fake-printer'],
        adoption: 'owner',
      },
      {
        id: 'cloud',
        kind: 'cloud',
        name: null,
        isAddable: true,
        // A cloud needs its account even when its file does not say so (D29).
        account: 'required',
        broker: null,
        fields: [expect.objectContaining({ key: 'token', type: 'secret' })],
        constants: {},
        transports: ['fake'],
        driverIds: ['fake-printer'],
        // Every device on the account is added by itself (D25).
        adoption: 'automatic',
      },
    ]);
    stop();
  });
});

describe('the cards', () => {
  let root = '';

  afterEach(async () => {
    if (root !== '') {
      await rm(root, { recursive: true, force: true });
      root = '';
    }
  });

  /** A card that shows one printer, its device option a standard field. */
  const CARD = cardFileSchema.parse({
    id: 'nozzle',
    name: 'Nozzle',
    description: 'How hot the nozzle is',
    icon: 'printer',
    sizes: ['small', 'wide'],
    options: [{ key: 'device', type: 'device', label: 'Printer', isRequired: true }],
    preview: { options: { device: 'workshop' } },
    component: './card.js',
  });

  /**
   * A vendor folder with the card, and its browser files when told.
   *
   * @param files - The `ui/` files, relative to it, with their contents.
   * @returns The folder.
   */
  async function vendorFolder(files: Readonly<Record<string, string>>): Promise<string> {
    root = await mkdtemp(path.join(tmpdir(), 'hub-ui-'));

    for (const [file, contents] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, 'ui', file)), { recursive: true });
      await writeFile(path.join(root, 'ui', file), contents);
    }

    return root;
  }

  /**
   * Asks the catalogue and where the vendor's browser files are.
   *
   * @param vendor - The vendor the bundles hold.
   * @returns Both answers.
   */
  async function ask(vendor: LoadedVendor) {
    const { caller, stop } = harness(undefined, { vendor });
    const catalogue = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_CATALOGUE_METHOD),
      {},
      catalogueReplySchema,
    );
    const ui = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_VENDOR_UI_METHOD),
      { vendorId: 'acme' },
      vendorUiReplySchema,
    );

    stop();

    return { vendor: catalogue.vendors[0], ui };
  }

  it('lists each card with its options spelled out', async () => {
    const directory = await vendorFolder({});
    const { vendor } = await ask(
      printerVendor({
        directory,
        cards: [{ file: CARD, directory: path.join(directory, 'nozzle') }],
      }),
    );

    expect(vendor?.cards).toEqual([
      {
        id: 'nozzle',
        name: 'Nozzle',
        description: 'How hot the nozzle is',
        icon: 'printer',
        sizes: ['small', 'wide'],
        padding: 'default',
        options: [expect.objectContaining({ key: 'device', type: 'device', label: 'Printer' })],
        preview: { device: 'workshop' },
      },
    ]);
  });

  it('serves no build for cards whose browser files are not built yet', async () => {
    const directory = await vendorFolder({ 'chunks/a.js': '' });
    const { vendor, ui } = await ask(
      printerVendor({
        directory,
        cards: [{ file: CARD, directory: path.join(directory, 'nozzle') }],
      }),
    );

    expect(vendor?.ui).toBeNull();
    expect(ui).toBeNull();
  });

  it('serves an installed vendor under its build, from its folder', async () => {
    const directory = await vendorFolder({ 'index.js': 'export {};' });
    const { vendor, ui } = await ask(
      printerVendor({
        directory,
        cards: [{ file: CARD, directory: path.join(directory, 'nozzle') }],
        install: {
          build: '1.2.0-abc',
          version: '1.2.0',
          source: 'index',
          artifactSha256: '0'.repeat(64),
          installedAt: '2026-12-03T10:00:00.000Z',
          installedBy: null,
        },
      }),
    );

    expect(vendor?.ui).toEqual({ build: '1.2.0-abc' });
    expect(ui).toEqual({ build: '1.2.0-abc', root: path.join(directory, 'ui') });
  });

  it('names a development build after its newest file: the same until a file changes', async () => {
    const directory = await vendorFolder({ 'index.js': 'export {};', 'chunks/a.js': '' });
    const vendor = printerVendor({
      origin: 'development',
      directory,
      cards: [{ file: CARD, directory: path.join(directory, 'nozzle') }],
    });

    const first = await ask(vendor);
    const again = await ask(vendor);

    await utimes(
      path.join(directory, 'ui', 'chunks', 'a.js'),
      new Date(),
      new Date(Date.now() + 60_000),
    );
    const rebuilt = await ask(vendor);

    expect(first.vendor?.ui).toEqual(again.vendor?.ui);
    expect(first.ui?.build).toBe(first.vendor?.ui?.build);
    expect(rebuilt.vendor?.ui?.build).not.toBe(first.vendor?.ui?.build);
  });

  it('serves nothing for a vendor without cards, built files or not', async () => {
    const directory = await vendorFolder({ 'index.js': 'export {};' });
    const { vendor, ui } = await ask(printerVendor({ directory }));

    expect(vendor?.cards).toEqual([]);
    expect(vendor?.ui).toBeNull();
    expect(ui).toBeNull();
  });
});

describe('trying a configuration', () => {
  it('hands the configuration to the bundle transport and reports what it said', async () => {
    const { caller, probed, stop } = harness();

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_PROBE_METHOD),
      { kind: 'acme/fake-printer', transportConfig: { url: 'fake://1', password: 'pw' } },
      probeReplySchema,
    );

    expect(reply).toEqual({ isReachable: true, detail: 'fake answered' });
    expect(probed).toEqual([{ url: 'fake://1', password: 'pw' }]);
    stop();
  });

  it('opens a sealed secret first, so an instance can be tested without retyping it', async () => {
    const { caller, probed, stop } = harness();
    const stored = sealSecrets({ url: 'fake://1', password: 'pw' }, ['password'], KEY);

    await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_PROBE_METHOD),
      { kind: 'acme/fake-printer', transportConfig: stored },
      probeReplySchema,
    );

    expect(probed).toEqual([{ url: 'fake://1', password: 'pw' }]);
    stop();
  });

  it('reports a configuration that does not work as a verdict, not an error', async () => {
    const { caller, stop } = harness(() =>
      Promise.reject(new Error('fake://1 did not answer: ECONNREFUSED')),
    );

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_PROBE_METHOD),
      { kind: 'acme/fake-printer', transportConfig: { url: 'fake://1' } },
      probeReplySchema,
    );

    expect(reply).toEqual({ isReachable: false, detail: 'fake://1 did not answer: ECONNREFUSED' });
    stop();
  });

  it('names the field when the transport refuses the shape of the configuration', async () => {
    const { caller, probed, stop } = harness();

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_PROBE_METHOD),
      { kind: 'acme/fake-printer', transportConfig: { url: '' } },
      probeReplySchema,
    );

    expect(reply.isReachable).toBe(false);
    expect(reply.detail).toMatch(/url/u);
    expect(probed).toEqual([]);
    stop();
  });

  it('refuses a kind that is not loaded', async () => {
    const { caller, stop } = harness();

    await expect(
      caller.request(
        busSubjects.service(HUB_SERVICE, HUB_PROBE_METHOD),
        { kind: 'nothing/installed', transportConfig: {} },
        probeReplySchema,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    stop();
  });
});

describe('what the device says it is', () => {
  it('says which driver and model the device is, when discovery can tell', async () => {
    // The add form's Test preselects what the device reported, so the owner does not have to
    // know that the box says P1 and the firmware says P1-EU.
    const { caller, detected, stop } = harness(undefined, {
      detect: () =>
        Promise.resolve({ kind: 'acme/fake-printer', model: 'P1', modelChoices: ['P1'] }),
    });
    const stored = sealSecrets({ url: 'fake://1', password: 'pw' }, ['password'], KEY);

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_PROBE_METHOD),
      { kind: 'acme/fake-printer', transportConfig: stored },
      probeReplySchema,
    );

    expect(reply.detected).toEqual({
      kind: 'acme/fake-printer',
      model: 'P1',
      modelChoices: ['P1'],
    });
    expect(detected).toEqual([
      { kind: 'acme/fake-printer', transportConfig: { url: 'fake://1', password: 'pw' } },
    ]);
    stop();
  });

  it('still gives the verdict when discovery cannot tell, or fails', async () => {
    const { caller, stop } = harness(undefined, {
      detect: () => Promise.reject(new Error('the probe timed out')),
    });

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_PROBE_METHOD),
      { kind: 'acme/fake-printer', transportConfig: { url: 'fake://1' } },
      probeReplySchema,
    );

    expect(reply).toEqual({ isReachable: true, detail: 'fake answered' });
    stop();
  });

  it('does not ask what a device is at an address that did not answer', async () => {
    const { caller, detected, stop } = harness(() => Promise.reject(new Error('ECONNREFUSED')));

    await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_PROBE_METHOD),
      { kind: 'acme/fake-printer', transportConfig: { url: 'fake://1' } },
      probeReplySchema,
    );

    expect(detected).toEqual([]);
    stop();
  });
});

describe('the devices discovery proposes', () => {
  it('lists them, as discovery holds them', async () => {
    const { caller, stop } = harness(undefined, { discovered: [PROPOSED] });

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_METHOD),
      {},
      discoveredReplySchema,
    );

    expect(reply.items).toEqual([PROPOSED]);
    stop();
  });

  it('says what a judge gave one to be added with, sealing what its connection keeps secret', async () => {
    const { caller, stop } = harness(undefined, {
      adoptionConfig: {
        kind: 'acme/fake-printer',
        connectionId: 'lan',
        config: { url: 'mqtts://192.168.1.70:8883', password: '12345678' },
      },
    });
    const ask = (id: string) =>
      caller.request(
        busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_CONFIG_METHOD),
        { id },
        discoveredConfigReplySchema,
      );

    const reply = await ask(PROPOSED.id);

    expect(reply.transportConfig['url']).toBe('mqtts://192.168.1.70:8883');
    expect(isSealed(reply.transportConfig['password'])).toBe(true);
    expect(openSecrets(reply.transportConfig, KEY)['password']).toBe('12345678');
    expect(await ask('fedcba9876543210')).toEqual({ transportConfig: {} });
    stop();
  });

  it("seals the secrets of the candidate's own connection, not of the first one", async () => {
    const { caller, stop } = harness(undefined, {
      adoptionConfig: {
        kind: 'acme/fake-printer',
        connectionId: 'cloud',
        config: { token: 't-1', password: 'not-a-secret-here' },
      },
    });

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_DISCOVERED_CONFIG_METHOD),
      { id: PROPOSED.id },
      discoveredConfigReplySchema,
    );

    expect(isSealed(reply.transportConfig['token'])).toBe(true);
    expect(reply.transportConfig['password']).toBe('not-a-secret-here');
    stop();
  });

  it('asks discovery to look now for one vendor, and says for how long', async () => {
    const { caller, rescanned, stop } = harness();

    const one = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_DISCOVER_METHOD),
      { vendorId: 'acme' },
      discoverReplySchema,
    );
    const other = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_DISCOVER_METHOD),
      { vendorId: 'other' },
      discoverReplySchema,
    );

    expect(one).toEqual({ vendors: ['acme'], lookingForMs: 24_000 });
    expect(other).toEqual({ vendors: [], lookingForMs: 0 });
    expect(rescanned).toEqual(['acme', 'other']);
    stop();
  });
});

describe('reloading an instance', () => {
  it('asks the service to match the registry and reports where it ended up', async () => {
    const { caller, reloaded, stop } = harness();

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_RELOAD_METHOD),
      { integrationId: 'printer-lab' },
      reloadReplySchema,
    );

    expect(reply).toEqual({ state: 'running', lastError: null });
    expect(reloaded).toEqual(['printer-lab']);
    stop();
  });
});

describe('forgetting an instance', () => {
  it('asks the service to stop it and drop it, and says whether it was running', async () => {
    // The API asks this just before `core` deletes the rows, so the request names the instance
    // and nothing else: there is no row to re-read, and there will not be one.
    const { caller, forgotten, reloaded, stop } = harness();

    const reply = await caller.request(
      busSubjects.service(HUB_SERVICE, HUB_FORGET_METHOD),
      { integrationId: 'printer-lab' },
      forgetReplySchema,
    );

    expect(reply).toEqual({ wasRunning: true });
    expect(forgotten).toEqual(['printer-lab']);
    expect(reloaded).toEqual([]);
    stop();
  });

  it('refuses a request that does not name an instance', async () => {
    const { caller, forgotten, stop } = harness();

    await expect(
      caller.request(busSubjects.service(HUB_SERVICE, HUB_FORGET_METHOD), {}, forgetReplySchema),
    ).rejects.toThrow(/does not match its schema/u);
    expect(forgotten).toEqual([]);
    stop();
  });
});
