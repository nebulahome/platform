/**
 * Adding and changing devices through each kind of connection, as the pairing engine runs them:
 * a vendor built in the test, a fake transport answering the probe, and discovery keeping the
 * typed candidates.
 */
import { Writable } from 'node:stream';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import {
  resolveField,
  type DiscoveredDevice,
  type JsonObject,
  type PairingOwner,
  type PairingStep,
} from '@nebulahome/contracts';
import { isSealed, openSecrets, secretsKeyFrom } from '@nebulahome/db';
import { createLogger, type PlatformLogger } from '@nebulahome/logging';
import {
  bundleManifestSchema,
  composeDiscovery,
  connectionFileSchema,
  createDeclarativeIntegration,
  defineTransport,
  integrationProfileSchema,
  Registry,
  resolveDiscovery,
  transportsOf,
  type ConnectionModule,
  type Discovered,
  type Integration,
  type Transport,
} from '@nebulahome/package-runtime';

import { NOTHING_TAKEN, type TakenDevice } from '../domain/taken.js';
import type { EditedDevice } from '../persistence/devices.js';
import type { AccountService } from '../services/accounts.js';
import type { LoadedConnection, LoadedVendor } from '../services/bundles.js';
import { discoveryVendorsOf, DiscoveryService } from '../services/discovery.js';
import { PairingService, type PairingRunner } from '../services/pairing.js';

import { createPairingResolver } from './resolver.js';

/** The installation's key, as the tests seal with it. */
const KEY = secretsKeyFrom('0'.repeat(64));

/**
 * A logger that writes nowhere.
 *
 * @returns The logger.
 */
function silent(): PlatformLogger {
  return createLogger(
    { service: 'hub-connections', version: '0.0.0', level: 'fatal' },
    new Writable({
      /**
       * Discards a chunk.
       *
       * @param chunk - Ignored.
       * @param encoding - Ignored.
       * @param done - Called to accept the write.
       */
      write(chunk, encoding, done): void {
        done();
      },
    }),
  );
}

/** What the plugs answer `GET /info` with, by the address typed. */
const PLUGS = new Map<string, JsonObject>([
  ['192.168.1.60', { kind: 'plug', id: 'p1', name: 'Kitchen', model: 'AP-1', auth: true }],
  [
    '192.168.1.61',
    { kind: 'plug', id: 'p2', name: 'Hall', model: 'AP-2', mac: 'AA:BB:CC:00:11:22' },
  ],
]);

/** The platform's HTTP transport, as far as a probe goes. */
const HTTP: Transport = defineTransport({
  id: 'http',
  configSchema: z.object({ host: z.string() }).loose(),
  sessionKey: (config) => config.host,
  open: () => Promise.reject(new Error('unused')),
  scan: async function* scan(config): AsyncGenerator<Discovered> {
    await Promise.resolve();

    const answer = PLUGS.get(config.host);

    if (answer !== undefined) {
      yield { deviceKey: config.host, payload: answer };
    }
  },
  probe: () => Promise.resolve('ok'),
});

/** The plug driver, claiming what says it is a plug. */
const PLUG: Integration = createDeclarativeIntegration(
  bundleManifestSchema.parse({
    id: 'acme/plug',
    version: '1.0.0',
    sdk: '^2.0.0',
    name: 'Acme Plug',
    vendor: { id: 'acme', name: 'Acme' },
    transport: 'http',
    models: ['Plug S', 'Plug M'],
    kind: 'declarative',
    profile: './profile.json',
  }),
  integrationProfileSchema.parse({
    discovery: { claim: [{ path: 'kind', equals: 'plug' }], identity: { externalId: 'id' } },
    entities: [{ key: 'switch', domain: 'switch', capabilities: { on_off: {} }, state: {} }],
  }),
);

/** The vendor's drivers, as discovery reads them. */
const DRIVERS = [
  {
    id: 'plug',
    name: 'Plug',
    transport: 'http',
    models: ['Plug S', 'Plug M'],
    modelCodes: { 'AP-1': 'Plug S', 'AP-2': 'Plug M' },
  },
  { id: 'forecast', name: 'Forecast', transport: 'weather', models: ['Forecast'] },
];

/**
 * One connection, loaded as the loader loads it.
 *
 * @param file - Its `connection.json`.
 * @param identifyModule - Its identify module, when `identify` names one.
 * @returns The connection.
 */
function connectionOf(
  file: Record<string, unknown>,
  identifyModule?: ConnectionModule,
): LoadedConnection {
  const parsed = connectionFileSchema.parse(file);
  const transports = transportsOf('acme', parsed);
  const reached = DRIVERS.filter((driver) => transports.includes(driver.transport));
  const discovery = composeDiscovery(parsed);

  return {
    file: parsed,
    fields: parsed.fields.map(resolveField),
    constants: parsed.constants,
    transports,
    driverIds: reached.map((driver) => driver.id),
    ...(discovery === undefined ? {} : { plan: resolveDiscovery('acme', discovery, reached) }),
    sources: [],
    ...(identifyModule === undefined ? {} : { identifyModule }),
  };
}

/** A bridge whose module recognises it: no password, its code the cloud's. */
const BRIDGE_MODULE: ConnectionModule = {
  identify: (values) =>
    Promise.resolve({
      kind: 'connected',
      devices: [
        {
          externalId: `bridge-${typeof values['host'] === 'string' ? values['host'] : '?'}`,
          modelCode: values['host'] === '192.168.1.70' ? 'AP-2' : 'UNKNOWN',
          name: 'Bridge',
        },
      ],
    }),
  answer: () => Promise.reject(new Error('unused')),
};

/** Acme: a plug on the network, a bridge, a weather service, a cloud and a Matter broker. */
const VENDOR = {
  manifest: { id: 'acme', name: 'Acme', twins: ['mac'] },
  drivers: [
    { driverId: 'plug', driverName: 'Plug', manifest: { models: ['Plug S', 'Plug M'] } },
    { driverId: 'forecast', driverName: 'Forecast', manifest: { models: ['Forecast'] } },
  ],
  connections: [
    connectionOf({
      id: 'lan',
      kind: 'device',
      transports: ['http'],
      fields: [
        { key: 'host', use: 'host', isRequired: true },
        { key: 'password', use: 'password', fromAccount: true },
      ],
      identify: {
        probe: { transport: 'http', op: 'get', args: { path: '/info' } },
        identity: { externalId: 'id', name: 'name', model: 'model', mac: 'mac' },
        ask: [{ when: { path: 'auth', equals: true }, fields: ['password'], message: 'Locked' }],
      },
    }),
    connectionOf(
      {
        id: 'bridge',
        kind: 'gateway',
        transports: ['http'],
        fields: [{ key: 'host', use: 'host', isRequired: true }],
        identify: { module: './identify.js' },
        children: { find: [{ module: './children.js', lan: false }] },
      },
      BRIDGE_MODULE,
    ),
    connectionOf({
      id: 'weather',
      kind: 'service',
      transports: ['weather'],
      fields: [{ key: 'latitude', use: 'latitude', isRequired: true }],
    }),
    connectionOf({
      id: 'cloud',
      kind: 'cloud',
      transports: ['http'],
      find: [{ module: './cloud.js', lan: false }],
    }),
    connectionOf({
      id: 'matter',
      kind: 'broker',
      use: 'matter',
      match: { match: [{ path: 'vendorId', equals: 5264 }] },
    }),
    connectionOf({
      id: 'zigbee',
      kind: 'device',
      isAddable: false,
      transports: ['http'],
      find: [{ mdns: '_acme._tcp' }],
      identify: { identity: { model: 'model' } },
    }),
  ],
} as unknown as LoadedVendor;

/** A runner of the account's own, which the cloud connection must hand out. */
const SIGN_IN: PairingRunner = {
  vendorId: 'acme',
  canAddAnywayOnError: false,
  begin: () => Promise.resolve({ kind: 'failed', message: 'Signed in elsewhere' }),
  answer: () => Promise.reject(new Error('unused')),
};

/**
 * The engine over the resolver, with discovery keeping the candidates.
 *
 * @param options - What the house holds.
 * @param options.devices - The devices in the house, as discovery reads them.
 * @param options.edited - The devices whose connection may be changed, by id.
 * @returns The engine, discovery, and how to begin a flow.
 */
function harness(
  options: {
    readonly devices?: readonly TakenDevice[];
    readonly edited?: ReadonlyMap<string, EditedDevice>;
  } = {},
) {
  const logger = silent();
  const transports = new Registry<Transport>('transport');
  const integrations = new Registry<Integration>('integration');

  transports.register(HTTP);
  integrations.register(PLUG);

  const discovery = new DiscoveryService({
    vendors: discoveryVendorsOf(VENDOR),
    mdns: { start: () => undefined, query: () => undefined, stop: () => Promise.resolve() },
    transports,
    integrations,
    logger,
    vendorSettings: () => Promise.resolve({}),
    taken: () => Promise.resolve({ ...NOTHING_TAKEN, devices: options.devices ?? [] }),
    publishChanged: () => undefined,
    queryIntervalMs: 60_000,
    ttlMs: 60_000,
    probeIntervalMs: 60_000,
  });
  const accounts = {
    runner: () => SIGN_IN,
    filler: (vendorId: string, accountId: string) =>
      accountId === 'uid-42'
        ? Promise.resolve((request: { readonly field: { readonly key: string } }) =>
            Promise.resolve(request.field.key === 'password' ? 'hunter2' : null),
          )
        : Promise.reject(new Error('No such account of this integration')),
  } as unknown as AccountService;
  const engine = new PairingService({
    client: new BusClient({ transport: new FakeTransport(), source: 'hub', logger }),
    logger,
    secretsKey: KEY,
    resolve: createPairingResolver({
      vendors: () => [VENDOR],
      discovery: () => discovery,
      accounts,
      secretsKey: KEY,
      device: (deviceId) => Promise.resolve(options.edited?.get(deviceId)),
    }),
  });

  /**
   * Begins a flow.
   *
   * @param target - Whose flow.
   * @param values - What the owner typed, in the clear.
   * @param fromAccount - The fields to take from an account.
   * @returns The first step.
   */
  const begin = async (
    target: PairingOwner,
    values: JsonObject,
    fromAccount: Record<string, string> = {},
  ): Promise<PairingStep> => engine.begin({ target, values, fromAccount });

  return { engine, discovery, begin };
}

/**
 * The candidates a flow ended in.
 *
 * @param step - The last step.
 * @returns Its candidates.
 * @throws {Error} When it did not end in candidates.
 */
function candidatesOf(step: PairingStep): DiscoveredDevice[] {
  if (step.kind !== 'connected' || step.result.type !== 'candidates') {
    throw new Error(`Expected candidates, got ${JSON.stringify(step)}`);
  }

  return step.result.candidates;
}

/** The plug connection, as a flow's target. */
const LAN = { owner: 'connection', vendorId: 'acme', connectionId: 'lan' } as const;

describe('adding a device through its connection', () => {
  it('probes the address typed, asks the password the plug wants, and keeps a typed candidate', async () => {
    const { engine, discovery, begin } = harness();
    const first = await begin(LAN, { host: '192.168.1.60' });

    expect(first).toMatchObject({ kind: 'ask', message: 'Locked', fields: [{ key: 'password' }] });

    const last = await engine.answer(first.kind === 'ask' ? first.flowId : '', {
      password: 'hunter2',
    });
    const [candidate] = candidatesOf(last);

    expect(candidate).toMatchObject({
      vendorId: 'acme',
      connectionId: 'lan',
      kind: 'acme/plug',
      origin: 'typed',
      isListed: false,
      externalId: 'p1',
      name: 'Kitchen',
      model: 'Plug S',
      transportConfig: { host: '192.168.1.60' },
      existingDevice: null,
    });

    // The Found list never shows it; adopting it reads the password, sealed.
    expect(discovery.list().map((device) => device.isListed)).toEqual([false]);

    const config = discovery.adoptionConfig(candidate?.id ?? '')?.config ?? {};

    expect(isSealed(config['password'])).toBe(true);
    expect(openSecrets(config, KEY)).toEqual({ host: '192.168.1.60', password: 'hunter2' });
  });

  it('says nothing answered, and lets the owner add it anyway', async () => {
    const { begin } = harness();

    expect(await begin(LAN, { host: '192.168.1.99' })).toEqual({
      kind: 'failed',
      message: 'Nothing answered at 192.168.1.99',
      canAddAnyway: true,
    });
  });

  it('says the device already in the house, and the one it is a twin of', async () => {
    const { begin } = harness({
      devices: [
        {
          instanceId: 'hall-plug',
          vendorId: 'acme',
          connectionId: 'lan',
          externalId: 'p2',
          name: 'Hall plug',
          mac: null,
          serialNumber: null,
        },
        {
          instanceId: 'hall-matter',
          vendorId: 'acme',
          connectionId: 'matter',
          externalId: '7:1',
          name: 'Hall plug (Matter)',
          mac: 'aa:bb:cc:00:11:22',
          serialNumber: null,
        },
      ],
    });
    const [candidate] = candidatesOf(await begin(LAN, { host: '192.168.1.61' }));

    expect(candidate).toMatchObject({
      model: 'Plug M',
      existingDevice: { deviceId: 'hall-plug', name: 'Hall plug' },
      twinOf: { deviceId: 'hall-matter', name: 'Hall plug (Matter)' },
    });
  });

  it('takes a field from an account, and says when the account has none', async () => {
    const { discovery, begin } = harness();
    const [candidate] = candidatesOf(
      await begin(LAN, { host: '192.168.1.60' }, { password: 'uid-42' }),
    );

    expect(openSecrets(discovery.adoptionConfig(candidate?.id ?? '')?.config ?? {}, KEY)).toEqual({
      host: '192.168.1.60',
      password: 'hunter2',
    });
    await expect(begin(LAN, { host: '192.168.1.60' }, { host: 'uid-42' })).rejects.toThrow(
      'host is not a field this connection takes from an account',
    );
  });

  it("runs a gateway's own module, naming the model by its code or leaving it to the owner", async () => {
    const { begin } = harness();
    const bridge = { owner: 'connection', vendorId: 'acme', connectionId: 'bridge' } as const;
    const [known] = candidatesOf(await begin(bridge, { host: '192.168.1.70' }));
    const [unknown] = candidatesOf(await begin(bridge, { host: '192.168.1.71' }));

    expect(known).toMatchObject({
      externalId: 'bridge-192.168.1.70',
      connectionId: 'bridge',
      model: 'Plug M',
    });
    expect(unknown).toMatchObject({ model: null, modelChoices: ['Plug S', 'Plug M'] });
  });

  it("adds a service's device at once, its one driver and model, an id of its own each time", async () => {
    const { begin } = harness();
    const weather = { owner: 'connection', vendorId: 'acme', connectionId: 'weather' } as const;
    const [first] = candidatesOf(await begin(weather, { latitude: 45.07 }));
    const [second] = candidatesOf(await begin(weather, { latitude: 45.07 }));

    expect(first).toMatchObject({ kind: 'acme/forecast', model: 'Forecast', origin: 'typed' });
    expect(first?.externalId).not.toBe(second?.externalId);
  });

  it("signs in to the account for a cloud, refuses a broker's and one whose devices arrive alone", async () => {
    const { begin } = harness();

    expect(await begin({ ...LAN, connectionId: 'cloud' }, {})).toMatchObject({
      kind: 'failed',
      message: 'Signed in elsewhere',
    });
    await expect(begin({ ...LAN, connectionId: 'matter' }, {})).rejects.toThrow(
      'This connection is added from the Matter page',
    );
    await expect(begin({ ...LAN, connectionId: 'zigbee' }, {})).rejects.toThrow(
      'arrive by themselves',
    );
    await expect(begin({ ...LAN, connectionId: 'nowhere' }, {})).rejects.toThrow(
      'no such connection',
    );
  });
});

describe("changing a device's connection", () => {
  const edited = new Map<string, EditedDevice>([
    [
      'kitchen-plug',
      {
        deviceId: 'kitchen-plug',
        kind: 'acme/plug',
        connectionId: 'lan',
        externalId: 'p2',
        name: 'Kitchen plug',
      },
    ],
  ]);

  it('saves nothing itself and says the device was updated when the same hardware answers', async () => {
    const { begin, discovery } = harness({ edited });

    expect(
      await begin({ owner: 'edit', deviceId: 'kitchen-plug' }, { host: '192.168.1.61' }),
    ).toEqual({
      kind: 'connected',
      result: { type: 'updated', deviceId: 'kitchen-plug', values: {} },
    });
    expect(discovery.list()).toEqual([]);
  });

  it('hands back, sealed, what it filled from an account, for api to save', async () => {
    const { begin } = harness({ edited });
    const step = await begin(
      { owner: 'edit', deviceId: 'kitchen-plug' },
      { host: '192.168.1.61' },
      { password: 'uid-42' },
    );
    const values =
      step.kind === 'connected' && step.result.type === 'updated' ? step.result.values : {};

    expect(Object.keys(values)).toEqual(['password']);
    expect(isSealed(values['password'])).toBe(true);
    expect(openSecrets(values, KEY)).toEqual({ password: 'hunter2' });
  });

  it('refuses an address that is another device', async () => {
    const { begin, engine } = harness({ edited });
    const first = await begin(
      { owner: 'edit', deviceId: 'kitchen-plug' },
      { host: '192.168.1.60' },
    );

    expect(
      await engine.answer(first.kind === 'ask' ? first.flowId : '', { password: 'hunter2' }),
    ).toEqual({
      kind: 'failed',
      message: 'This address is another device (Kitchen)',
      canAddAnyway: false,
    });
    await expect(begin({ owner: 'edit', deviceId: 'nobody' }, {})).rejects.toThrow(
      'No integration device has that id',
    );
  });
});
