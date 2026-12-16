import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { defineConnection } from './connection-module.js';
import { INSTALL_MARKER_FILE, type InstallMarker } from './install-marker.js';
import {
  findVendorFolder,
  loadBundleDirectory,
  loadVendorFolder,
  readVendorDirectory,
  type LoadBundleDirectoryOptions,
} from './loader.js';
import type { BundleSdk } from './sdk.js';
import { defineTransport } from './transport.js';

let root = '';

/** The smallest vendor there is. */
const VENDOR = { id: 'acme', version: '1.0.0', sdk: '^1.0.0', name: 'Acme' };

/** Its local network: an address typed, the device asked who it is. */
const LAN = {
  id: 'lan',
  kind: 'device',
  transports: ['http'],
  fields: [{ key: 'host', use: 'host', isRequired: true }],
  identify: {
    probe: { transport: 'http', op: 'get', args: { path: '/status' } },
    identity: { externalId: 'id', model: 'model' },
  },
};

/** The same, carrying its devices over a transport of the vendor's own as well. */
const LAN_WIRE = {
  ...LAN,
  transports: ['http', { name: 'wire', module: './wire.js', wires: ['udp'] }],
};

/** One declarative driver of it. */
const DRIVER = {
  id: 'relay',
  name: 'Relay',
  transport: 'http',
  kind: 'declarative',
  profile: './profile.json',
  options: './options.json',
};

/** What a relay's owner may set on it, and how often it is read. */
const OPTIONS = {
  fields: [{ key: 'inverted', type: 'boolean', label: 'Inverted' }],
  polling: { default: 10, min: 2 },
};

/** The relay's profile. */
const PROFILE = {
  entities: [
    {
      key: 'switch',
      domain: 'switch',
      capabilities: { on_off: {} },
      state: { on_off: { isOn: 'relay.on' } },
      commands: { 'on_off.turn_on': { op: 'get', args: { path: '/on' } } },
    },
  ],
};

/** A transport module of the vendor's own. */
const TRANSPORT = `
export default (sdk) => sdk.defineTransport({
  id: 'acme/wire',
  configSchema: sdk.z.object({}),
  sessionKey: () => 'one',
  connect: () => Promise.reject(new Error('unused')),
  scan: async function* scan() {},
});
`;

/**
 * Writes files under the temporary root.
 *
 * @param folder - The folder, relative to the root.
 * @param files - What to put in it; a string as is, anything else as JSON.
 * @returns A promise that settles once they are on disk.
 */
async function write(folder: string, files: Record<string, unknown>): Promise<void> {
  const directory = path.join(root, folder);

  await mkdir(directory, { recursive: true });

  for (const [file, content] of Object.entries(files)) {
    await writeFile(
      path.join(directory, file),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  }
}

/**
 * Writes the vendor with its local network and its relay into a folder.
 *
 * @param folder - The vendor's folder, relative to the root.
 * @param manifest - Its manifest.
 * @param connection - Its one connection.
 * @returns A promise that settles once it is on disk.
 */
async function writeVendor(
  folder: string,
  manifest: Record<string, unknown> = VENDOR,
  connection: Record<string, unknown> = LAN,
): Promise<void> {
  await write(folder, { 'manifest.json': manifest });
  await write(`${folder}/connections/lan`, { 'connection.json': connection });
  await write(`${folder}/drivers/relay`, {
    'driver.json': DRIVER,
    'options.json': OPTIONS,
    'profile.json': PROFILE,
  });
}

/**
 * Loader options with an SDK that has what the fixtures' code uses.
 *
 * @param released - Counts each release.
 * @param released.count - How many so far.
 * @returns The options, without the directory.
 */
function options(
  released: { count: number } = { count: 0 },
): Omit<LoadBundleDirectoryOptions, 'directory'> {
  return {
    runtimeVersion: '1.0.0',
    createSdk: () => ({
      sdk: { version: '1.0.0', z, defineTransport, defineConnection } as unknown as BundleSdk,
      release: async () => {
        released.count += 1;

        return Promise.resolve();
      },
    }),
  };
}

/** A marker naming a build. */
const MARKER: InstallMarker = {
  build: '1.0.0-a1b2c3d4',
  version: '1.0.0',
  source: 'local',
  artifactSha256: 'a'.repeat(64),
  installedAt: '2026-10-04T10:00:00.000Z',
  installedBy: null,
};

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'nebula-loader-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('readVendorDirectory', () => {
  it('reads every file and imports nothing', async () => {
    await writeVendor('acme', VENDOR, LAN_WIRE);
    await write('acme/connections/lan', { 'wire.js': 'throw new Error("imported");' });

    const declaration = await readVendorDirectory(path.join(root, 'acme'), {
      runtimeVersion: '1.0.0',
    });

    expect(declaration.failures).toEqual([]);
    expect(declaration.drivers.map((driver) => [driver.driverId, driver.connectionIds])).toEqual([
      ['relay', ['lan']],
    ]);
    expect(declaration.transports).toEqual([
      {
        name: 'wire',
        path: path.join(root, 'acme', 'connections', 'lan', 'wire.js'),
        wires: ['udp'],
      },
    ]);
    expect(
      declaration.connections.map(({ file, transports, driverIds }) => [
        file.id,
        transports,
        driverIds,
      ]),
    ).toEqual([['lan', ['http', 'acme/wire'], ['relay']]]);
  });

  it('spells out standard fields, and serves polling as the option it stands for', async () => {
    await writeVendor('acme');

    const declaration = await readVendorDirectory(path.join(root, 'acme'));
    const [host] = declaration.connections[0]?.fields ?? [];

    expect(host).toMatchObject({ key: 'host', type: 'text', label: 'Address', isRequired: true });
    expect(declaration.drivers[0]?.options.fields.map((field) => field.key)).toEqual([
      'inverted',
      'pollInterval',
    ]);
    expect(declaration.settings).toEqual({ constants: {}, fields: [] });
  });

  it('reads settings.json and account.json by their names', async () => {
    await writeVendor('acme');
    await write('acme', {
      'settings.json': { fields: [{ key: 'region', type: 'text', label: 'Region' }] },
      'account.json': {
        name: 'Acme account',
        fields: { fields: [{ key: 'email', type: 'text', label: 'Email' }] },
        identity: 'email',
        module: './account.js',
      },
      'account.js': 'throw new Error("imported");',
    });

    const declaration = await readVendorDirectory(path.join(root, 'acme'));

    expect(declaration.settings.fields.map((field) => field.key)).toEqual(['region']);
    expect(declaration.account?.module).toBe(path.join(root, 'acme', 'account.js'));
  });

  it('reads a modbus driver’s template, reached through the Modbus broker', async () => {
    await writeVendor('acme');
    await write('acme/connections/modbus', {
      'connection.json': {
        id: 'modbus',
        kind: 'broker',
        use: 'modbus',
        match: { match: [{ path: 'values.serial', exists: true }] },
      },
    });
    await write('acme/drivers/meter', {
      'driver.json': {
        id: 'meter',
        name: 'Meter',
        transport: 'modbus',
        kind: 'modbus',
        template: './template.json',
      },
      'template.json': {
        name: 'Meter',
        entities: [
          {
            name: 'Power',
            domain: 'sensor',
            capabilities: { sensor_numeric: { read: { function: 4, address: 12, type: 'f32' } } },
          },
        ],
      },
    });

    const declaration = await readVendorDirectory(path.join(root, 'acme'), {
      runtimeVersion: '1.0.0',
    });
    const meter = declaration.drivers.find((driver) => driver.driverId === 'meter');

    expect(declaration.failures).toEqual([]);
    expect(meter?.connectionIds).toEqual(['modbus']);
    expect(meter?.modbusTemplate?.entities).toHaveLength(1);
  });

  it('drops the $schema an editor reads at the top of each file', async () => {
    await writeVendor(
      'acme',
      { $schema: './manifest.schema.json', ...VENDOR },
      {
        $schema: '../../connection.schema.json',
        ...LAN,
      },
    );
    await write('acme/drivers/relay', {
      'driver.json': { $schema: '../driver.schema.json', ...DRIVER },
      'profile.json': { $schema: '../profile.schema.json', ...PROFILE },
    });

    const declaration = await readVendorDirectory(path.join(root, 'acme'));

    expect(declaration.failures).toEqual([]);
    expect(declaration.drivers).toHaveLength(1);
  });

  it('says which module a connection names is not in the bundle, and what it leaves unreached', async () => {
    await writeVendor('acme', VENDOR, LAN_WIRE);

    const declaration = await readVendorDirectory(path.join(root, 'acme'));

    expect(declaration.failures.map((failure) => failure.message)).toEqual([
      "acme's connection lan names ./wire.js, which is not in the bundle",
      'acme/relay runs on http, which no connection lists',
    ]);
  });

  it('finds modules where it is told: a source tree written in TypeScript', async () => {
    await writeVendor('acme', VENDOR, LAN_WIRE);
    await write('acme/connections/lan', { 'wire.ts': 'export default () => null;' });

    const declaration = await readVendorDirectory(path.join(root, 'acme'), {
      resolveModule: async (directory, file) =>
        Promise.resolve(path.join(directory, file.replace(/\.js$/u, '.ts'))),
    });

    expect(declaration.transports[0]?.path).toBe(
      path.join(root, 'acme', 'connections', 'lan', 'wire.ts'),
    );
  });

  it('reads a source manifest with the version and range the build writes', async () => {
    const { version, sdk, ...source } = VENDOR;

    await writeVendor('acme', source);

    const declaration = await readVendorDirectory(path.join(root, 'acme'), {
      stamp: { version, sdk },
      runtimeVersion: '1.0.0',
    });

    expect([declaration.manifest.version, declaration.manifest.sdk]).toEqual(['1.0.0', '^1.0.0']);
  });

  it('refuses a source manifest that says what the build writes', async () => {
    await writeVendor('acme');

    await expect(
      readVendorDirectory(path.join(root, 'acme'), { stamp: { version: '1.0.0', sdk: '^1.0.0' } }),
    ).rejects.toThrow('manifest.json says version and sdk, which the build writes: remove them');
  });

  it('checks the id against the name it is given rather than the folder', async () => {
    await writeVendor('acme/1.0.0-a1b2c3d4');

    const declaration = await readVendorDirectory(path.join(root, 'acme', '1.0.0-a1b2c3d4'), {
      expectedId: 'acme',
    });

    expect(declaration.vendorId).toBe('acme');
  });
});

describe('readVendorDirectory, across files', () => {
  it('refuses a transport of its own declared by two connections', async () => {
    await writeVendor('acme', VENDOR, LAN_WIRE);
    await write('acme/connections/lan', { 'wire.js': TRANSPORT });
    await write('acme/connections/local', {
      'connection.json': { ...LAN_WIRE, id: 'local' },
      'wire.js': TRANSPORT,
    });

    await expect(readVendorDirectory(path.join(root, 'acme'))).rejects.toThrow(
      'The transport acme/wire is declared by both lan and local',
    );
  });

  it('lets another connection name a transport of its own by its id, and refuses one nobody declares', async () => {
    await writeVendor('acme', VENDOR, LAN_WIRE);
    await write('acme/connections/lan', { 'wire.js': TRANSPORT });
    await write('acme/connections/local', {
      'connection.json': {
        id: 'local',
        kind: 'device',
        isAddable: false,
        transports: ['acme/wire'],
      },
    });
    await write('acme/connections/ghost', {
      'connection.json': {
        id: 'ghost',
        kind: 'device',
        isAddable: false,
        transports: ['acme/ghost'],
      },
    });

    const declaration = await readVendorDirectory(path.join(root, 'acme'));

    expect(declaration.connections.map((connection) => connection.file.id)).toEqual([
      'lan',
      'local',
    ]);
    expect(declaration.failures).toEqual([
      {
        directory: path.join(root, 'acme', 'connections', 'ghost'),
        message: 'ghost names acme/ghost, which no connection of the vendor declares',
        vendorId: 'acme',
      },
    ]);
  });

  it('reaches a driver from every connection that lists its transport, and refuses one none does', async () => {
    await writeVendor('acme');
    await write('acme/connections/local', {
      'connection.json': { id: 'local', kind: 'device', isAddable: false, transports: ['http'] },
    });
    await write('acme/drivers/bulb', {
      'driver.json': { id: 'bulb', name: 'Bulb', transport: 'matter', kind: 'matter' },
    });

    const declaration = await readVendorDirectory(path.join(root, 'acme'));

    expect(declaration.drivers.map((driver) => [driver.driverId, driver.connectionIds])).toEqual([
      ['relay', ['lan', 'local']],
    ]);
    expect(declaration.failures.map((failure) => failure.message)).toEqual([
      'acme/bulb runs on matter, which no connection lists',
    ]);
  });

  it('refuses a service connection that reaches more than one driver', async () => {
    await writeVendor('acme');
    await write('acme/connections/api', {
      'connection.json': { id: 'api', kind: 'service', transports: ['http'] },
    });
    await write('acme/drivers/plug', {
      'driver.json': { ...DRIVER, id: 'plug', name: 'Plug' },
      'options.json': OPTIONS,
      'profile.json': PROFILE,
    });

    const declaration = await readVendorDirectory(path.join(root, 'acme'));

    expect(declaration.failures.map((failure) => failure.message)).toEqual([
      'A service connection reaches exactly one driver, and api reaches 2',
    ]);
  });

  it("checks each connection's discovery against the drivers it reaches", async () => {
    await writeVendor('acme');
    await write('acme/connections/hub', {
      'connection.json': {
        ...LAN,
        id: 'hub',
        kind: 'gateway',
        children: { find: [{ mdns: '_acme._tcp' }] },
        pairing: { driver: 'ghost', open: 'open', close: 'close', state: 'state' },
      },
    });

    const declaration = await readVendorDirectory(path.join(root, 'acme'));

    expect(declaration.failures.map((failure) => failure.message)).toEqual([
      'acme pairs through ghost, which is not one of its drivers',
    ]);
  });

  it('refuses twinsPrefer naming something that is not one of its connections', async () => {
    await writeVendor('acme', { ...VENDOR, twins: ['mac'], twinsPrefer: ['cloud'] });

    await expect(readVendorDirectory(path.join(root, 'acme'))).rejects.toThrow(
      "twinsPrefer names cloud, which is not one of acme's connections",
    );
  });

  it('reads cards, and reports one that calls itself after another folder', async () => {
    const card = {
      id: 'duo',
      name: 'Duo',
      icon: 'light',
      sizes: ['small'],
      component: './card.js',
    };

    await writeVendor('acme');
    await write('acme/cards/duo', { 'card.json': card });
    await write('acme/cards/trio', { 'card.json': card });

    const declaration = await readVendorDirectory(path.join(root, 'acme'));

    expect(declaration.cards.map((each) => each.file.id)).toEqual(['duo']);
    expect(declaration.failures.map((failure) => failure.message)).toEqual([
      'The card in trio calls itself duo; the two must agree',
    ]);
  });
});

describe('findVendorFolder', () => {
  it('reads a vendor from its own folder when the manifest is there', async () => {
    await writeVendor('acme');

    await expect(findVendorFolder(root, 'acme')).resolves.toEqual({
      vendorId: 'acme',
      directory: path.join(root, 'acme'),
    });
  });

  it('reads an installed vendor from the build its marker names', async () => {
    await writeVendor(`acme/${MARKER.build}`);
    await writeVendor('acme/0.9.0-old');
    await write('acme', { [INSTALL_MARKER_FILE]: MARKER });

    await expect(findVendorFolder(root, 'acme')).resolves.toEqual({
      vendorId: 'acme',
      directory: path.join(root, 'acme', MARKER.build),
      install: MARKER,
    });
  });

  it('passes over a folder that is no vendor, and names a marker whose build is gone', async () => {
    await write('notes', { 'readme.txt': 'nothing' });
    await write('acme', { [INSTALL_MARKER_FILE]: MARKER });

    await expect(findVendorFolder(root, 'notes')).resolves.toBeNull();
    await expect(findVendorFolder(root, 'acme')).rejects.toThrow(
      /names the build 1\.0\.0-a1b2c3d4/u,
    );
  });
});

describe('loadBundleDirectory', () => {
  it('loads flat vendors and installed builds side by side, saying how each was installed', async () => {
    await writeVendor('acme');
    await writeVendor(`other/${MARKER.build}`, { ...VENDOR, id: 'other', name: 'Other' });
    await write('other', { [INSTALL_MARKER_FILE]: MARKER });

    const { vendors, failures } = await loadBundleDirectory({ directory: root, ...options() });

    expect(failures).toEqual([]);
    expect(vendors.map((vendor) => [vendor.manifest.id, vendor.install?.build ?? null])).toEqual([
      ['acme', null],
      ['other', MARKER.build],
    ]);
  });

  it('gives a vendor the roles its profiles declare, and each driver what it declares', async () => {
    await writeVendor('acme');
    await write('acme/drivers/blaster', {
      'driver.json': { ...DRIVER, id: 'blaster', name: 'Blaster' },
      'options.json': OPTIONS,
      'profile.json': {
        ...PROFILE,
        infrared: { signals: ['ir'], receives: true },
        bluetoothProxy: { modes: ['active'] },
      },
    });

    const { vendors, failures } = await loadBundleDirectory({ directory: root, ...options() });
    const [acme] = vendors;

    expect(failures).toEqual([]);
    expect(acme?.roles).toEqual(['ir-blaster', 'bluetooth-proxy']);
    expect(acme?.drivers.map(({ driverId, infrared }) => [driverId, infrared ?? null])).toEqual(
      expect.arrayContaining([
        ['blaster', { signals: ['ir'], receives: true }],
        ['relay', null],
      ]),
    );
  });

  it('gives a code driver the roles its driver.json declares', async () => {
    await writeVendor('acme', VENDOR, LAN_WIRE);
    await write('acme/connections/lan', { 'wire.js': TRANSPORT });
    await write('acme/drivers/node', {
      'driver.json': {
        id: 'node',
        name: 'Node',
        transport: 'acme/wire',
        kind: 'code',
        entry: './index.js',
        bluetoothProxy: { modes: ['passive', 'active'] },
      },
      'index.js': "export default { transport: 'acme/wire' };",
    });

    const { vendors, failures } = await loadBundleDirectory({ directory: root, ...options() });
    const node = vendors[0]?.drivers.find(({ driverId }) => driverId === 'node');

    expect(failures).toEqual([]);
    expect(vendors[0]?.roles).toEqual(['bluetooth-proxy']);
    expect(vendors[0]?.wires).toEqual(['http', 'udp']);
    expect(node?.bluetoothProxy).toEqual({ modes: ['passive', 'active'] });
    expect(node?.infrared).toBeUndefined();
    expect(node?.connectionIds).toEqual(['lan']);
  });

  it('runs a driver of kind infrared as the platform’s remote, through the infrared broker', async () => {
    await write('acme', { 'manifest.json': VENDOR });
    await write('acme/connections/ir', {
      'connection.json': { id: 'ir', kind: 'broker', use: 'infrared' },
    });
    await write('acme/drivers/remote', {
      'driver.json': { id: 'remote', name: 'Remote', transport: 'infrared', kind: 'infrared' },
    });

    const { vendors, failures } = await loadBundleDirectory({ directory: root, ...options() });

    expect(failures).toEqual([]);
    expect(vendors[0]?.roles).toEqual([]);
    expect(vendors[0]?.drivers[0]?.integration.transport).toBe('infrared');
    expect(vendors[0]?.connections[0]?.transports).toEqual(['infrared']);
  });

  it('builds the transports a vendor ships with the SDK it is handed', async () => {
    await writeVendor('acme', VENDOR, LAN_WIRE);
    await write('acme/connections/lan', { 'wire.js': TRANSPORT });

    const { vendors } = await loadBundleDirectory({ directory: root, ...options() });

    expect(vendors[0]?.ownTransports.map((transport) => transport.id)).toEqual(['acme/wire']);
    expect(vendors[0]?.hasCode).toBe(true);
  });

  it('takes the transport spoken over a serial port from the serial broker connection itself', async () => {
    await write('acme', { 'manifest.json': VENDOR });
    await write('acme/connections/usb', {
      'connection.json': {
        id: 'usb',
        kind: 'broker',
        use: 'serial',
        match: { match: [{ path: 'vendorId', equals: '0665' }] },
        transports: [{ name: 'line', module: './line.js' }],
      },
      'line.js': TRANSPORT.replace("'acme/wire'", "'acme/line'"),
    });
    await write('acme/drivers/ups', {
      'driver.json': {
        id: 'ups',
        name: 'UPS',
        transport: 'acme/line',
        kind: 'serial',
        serial: { baudRate: 2400 },
        entry: './index.js',
      },
      'index.js': "export default { transport: 'acme/line' };",
    });

    const { vendors, failures } = await loadBundleDirectory({ directory: root, ...options() });

    expect(failures).toEqual([]);
    expect(vendors[0]?.ownTransports.map((transport) => transport.id)).toEqual(['acme/line']);
    expect(vendors[0]?.connections.map(({ file, transports }) => [file.id, transports])).toEqual([
      ['usb', ['acme/line']],
    ]);
    expect(vendors[0]?.drivers[0]?.connectionIds).toEqual(['usb']);
  });

  it('loads each connection: its plan, where it listens, its judge and its identify module', async () => {
    await writeVendor('acme', VENDOR, {
      ...LAN,
      find: [{ mdns: '_acme._tcp' }, { module: './listen.js' }],
      identify: { module: './identify.js' },
      adopt: { module: './judge.js' },
    });
    await write('acme/connections/lan', {
      'listen.js': 'export default () => ({ listen: async function* listen() {} });',
      'judge.js': "export default () => ({ judge: async () => ({ adopt: 'owner' }) });",
      'identify.js': `export default (sdk) => sdk.defineConnection({
  identify: async () => ({ kind: 'connected', devices: [{ externalId: 'a1', modelCode: null }] }),
  answer: async () => ({ kind: 'failed', message: 'unused', canAddAnyway: false }),
});`,
    });

    const { vendors, failures } = await loadBundleDirectory({ directory: root, ...options() });
    const [lan] = vendors[0]?.connections ?? [];

    expect(failures).toEqual([]);
    expect(lan?.plan?.drivers.map((driver) => driver.id)).toEqual(['relay']);
    expect(lan?.sources.map((source) => source.kind)).toEqual(['mdns', 'module']);
    expect(lan?.judge).toBeDefined();
    await expect(
      lan?.identifyModule?.identify({}, { signal: AbortSignal.timeout(1000) }),
    ).resolves.toEqual({ kind: 'connected', devices: [{ externalId: 'a1', modelCode: null }] });
  });

  it("hears a gateway's children through a plan of their own, every one added by itself", async () => {
    await writeVendor('acme', VENDOR, {
      ...LAN,
      kind: 'gateway',
      find: [{ mdns: '_acme._tcp' }],
      children: { find: [{ module: './children.js', lan: false }] },
    });
    await write('acme/connections/lan', {
      'children.js': 'export default () => ({ listen: async function* listen() {} });',
    });

    const { vendors, failures } = await loadBundleDirectory({ directory: root, ...options() });
    const [lan] = vendors[0]?.connections ?? [];

    expect(failures).toEqual([]);
    expect(lan?.sources.map((source) => source.kind)).toEqual(['mdns']);
    expect(lan?.plan?.discovery.adopt).toBe('owner');
    expect(lan?.children?.sources.map((source) => source.kind)).toEqual(['module']);
    expect(lan?.children?.plan.discovery.adopt).toBe('automatic');
    expect(lan?.children?.plan.drivers.map((driver) => driver.id)).toEqual(['relay']);
  });

  it("keeps the drivers of a device's parts apart from its own, and refuses one it does not reach", async () => {
    /**
     * Writes the vendor with a device connection whose parts have a driver of their own.
     *
     * @param drivers - What `children.drivers` names.
     * @returns The vendors loaded, and what failed.
     */
    const load = async (drivers: string[]): ReturnType<typeof loadBundleDirectory> => {
      await writeVendor('acme', VENDOR, {
        ...LAN,
        children: { find: [{ module: './children.js', lan: false }], drivers },
      });
      await write('acme/connections/lan', {
        'children.js': 'export default () => ({ listen: async function* listen() {} });',
      });
      await write('acme/drivers/channel', {
        'driver.json': { ...DRIVER, id: 'channel', name: 'Channel' },
        'options.json': OPTIONS,
        'profile.json': PROFILE,
      });

      return loadBundleDirectory({ directory: root, ...options() });
    };
    const { vendors, failures } = await load(['channel']);
    const [lan] = vendors[0]?.connections ?? [];

    expect(failures).toEqual([]);
    expect(lan?.file.kind).toBe('device');
    expect(lan?.plan?.drivers.map((driver) => driver.id)).toEqual(['relay']);
    expect(lan?.children?.plan.drivers.map((driver) => driver.id)).toEqual(['channel']);
    expect([...(lan?.driverIds ?? [])].sort()).toEqual(['channel', 'relay']);

    const refused = await load(['chanel']);

    expect(refused.failures.map((failure) => failure.message).join()).toContain(
      'children.drivers names chanel, which lan does not reach',
    );
  });

  it('reports a connection whose module builds nothing, and loads the vendor without it', async () => {
    await writeVendor('acme', VENDOR, { ...LAN, identify: { module: './identify.js' } });
    await write('acme/connections/lan', { 'identify.js': 'export default () => ({});' });

    const { vendors, failures } = await loadBundleDirectory({ directory: root, ...options() });

    expect(failures.map((failure) => failure.message)).toEqual([
      'acme identify module ./identify.js does not return an identify and an answer',
    ]);
    expect(vendors[0]?.connections).toEqual([]);
    expect(vendors[0]?.drivers[0]?.connectionIds).toEqual([]);
  });

  it('asks verifyVendor before importing any code of the vendor’s, an account module included', async () => {
    await writeVendor('acme');
    await write('acme', {
      'account.json': {
        name: 'Acme account',
        fields: { fields: [{ key: 'email', type: 'text', label: 'Email' }] },
        identity: 'email',
        module: './account.js',
      },
      'account.js': 'throw new Error("imported");',
    });

    const { vendors, failures } = await loadBundleDirectory({
      directory: root,
      ...options(),
      verifyVendor: () => {
        throw new Error('acme is not signed');
      },
    });

    expect(vendors).toEqual([]);
    expect(failures.map((failure) => failure.message)).toEqual(['acme is not signed']);
  });

  it('says a vendor of profiles has no code, and one with a card has', async () => {
    await writeVendor('acme');

    const plain = await loadBundleDirectory({ directory: root, ...options() });

    await write('acme/cards/duo', {
      'card.json': {
        id: 'duo',
        name: 'Duo',
        icon: 'light',
        sizes: ['small'],
        component: './card.js',
      },
    });

    const carded = await loadBundleDirectory({ directory: root, ...options() });

    expect(plain.vendors[0]?.hasCode).toBe(false);
    expect(carded.vendors[0]?.hasCode).toBe(true);
    expect(carded.vendors[0]?.cards.map((card) => card.file.id)).toEqual(['duo']);
  });

  it('lets go of what a vendor opened when its code does not build', async () => {
    const released = { count: 0 };

    await writeVendor('acme', VENDOR, LAN_WIRE);
    await write('acme/connections/lan', { 'wire.js': 'export default 42;' });

    const { vendors, failures } = await loadBundleDirectory({
      directory: root,
      ...options(released),
    });

    expect(vendors).toEqual([]);
    expect(failures).toEqual([
      {
        directory: path.join(root, 'acme'),
        message: 'acme transport wire does not default-export a factory',
        vendorId: 'acme',
      },
    ]);
    expect(released.count).toBe(1);
  });

  it('names the vendor of a driver that fails, for its page', async () => {
    await writeVendor('acme');
    await write('acme/drivers/broken', { 'driver.json': { ...DRIVER, id: 'broken' } });

    const { failures } = await loadBundleDirectory({ directory: root, ...options() });

    expect(failures.map((failure) => failure.vendorId)).toEqual(['acme']);
  });
});

describe('loadVendorFolder', () => {
  it('reads one vendor, and nothing for a folder that is not there', async () => {
    await writeVendor('acme');

    const found = await loadVendorFolder(root, 'acme', options());
    const missing = await loadVendorFolder(root, 'gone', options());

    expect(found?.vendor?.manifest.id).toBe('acme');
    expect(missing).toBeNull();
  });
});
