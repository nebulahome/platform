/**
 * The SDK end to end, on a copy of `tests/fixture`: an integration written as an author writes
 * one - a declarative light over HTTP, a transport of its own in TypeScript importing a sibling,
 * `$schema` in every JSON file - checked, built, packed and loaded the way `hub` loads it.
 */
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as React from 'react';
import * as JsxRuntime from 'react/jsx-runtime';
import { list } from 'tar';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildIntegration } from '../src/build.js';
import { checkIntegration } from '../src/check.js';
import { run } from '../src/cli/index.js';
import type { ManagedSocket, ManagedSocketOptions } from '../src/index.js';
import { packIntegration } from '../src/pack.js';
import { IntegrationError } from '../src/project.js';
import { jsonSchemaOf } from '../src/schemas.js';
import {
  createFakeSdk,
  driverHarness,
  identify,
  identifyBluetooth,
  identifyMatter,
  identifyModbus,
  identifyMqtt,
  identifySerial,
  loadIntegration,
  type FakeSdk,
} from '../src/testing/index.js';
import { SDK_VERSION } from '../src/version.js';

const FIXTURE = fileURLToPath(new URL('fixture', import.meta.url));

let root = '';

/**
 * Reads a JSON file of the copy.
 *
 * @param file - The file, relative to the copy.
 * @returns What it holds.
 */
async function readJson(file: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path.join(root, file), 'utf8')) as Record<string, unknown>;
}

/**
 * Changes a JSON file of the copy.
 *
 * @param file - The file, relative to the copy.
 * @param change - What to make of what it holds.
 * @returns Once written.
 */
async function edit(
  file: string,
  change: (value: Record<string, unknown>) => Record<string, unknown>,
): Promise<void> {
  await writeFile(path.join(root, file), JSON.stringify(change(await readJson(file))));
}

/**
 * The problems a call throws.
 *
 * @param call - The call.
 * @returns Its problems.
 */
async function problemsOf(call: Promise<unknown>): Promise<readonly string[]> {
  try {
    await call;
  } catch (error: unknown) {
    if (error instanceof IntegrationError) {
      return error.problems;
    }

    throw error;
  }

  return [];
}

/**
 * Writes files of the copy's sources, each folder made on the way.
 *
 * @param files - What to write, by path under `src/`: an object as JSON, a string as is.
 * @returns Once written.
 */
async function writeSources(files: Record<string, unknown>): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, 'src', name);

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'nebula-integration-sdk-'));
  await cp(FIXTURE, root, { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('validate', () => {
  it('passes sources that hold together, the way the hub reads them', async () => {
    const { project, declaration } = await checkIntegration({ root });

    expect([project.vendorId, project.version, declaration.manifest.version]).toEqual([
      'fixture',
      '0.2.0',
      '0.2.0',
    ]);
    expect(declaration.manifest.sdk).toBe(`^${SDK_VERSION.split('.').slice(0, 2).join('.')}.0`);
    expect(declaration.transports.map((module) => path.basename(module.path))).toEqual([
      'transport.ts',
    ]);
  });

  it('names the file and the field of a driver that does not hold', async () => {
    await edit('src/drivers/light/driver.json', (driver) => ({ ...driver, kind: 'shiny' }));

    const problems = await problemsOf(checkIntegration({ root }));

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^src\/drivers\/light: driver\.json: kind: /u);
  });

  it('refuses a manifest that says what the build writes', async () => {
    await edit('src/manifest.json', (manifest) => ({ ...manifest, version: '9.9.9' }));

    expect((await problemsOf(checkIntegration({ root })))[0]).toMatch(/which the build writes/u);
  });

  it('says which module the bundle names is not there', async () => {
    await rm(path.join(root, 'src', 'connections', 'lan', 'transport.ts'));

    expect((await problemsOf(checkIntegration({ root })))[0]).toMatch(
      /^src\/connections\/lan: fixture's connection lan names \.\/transport\.js, which is not in the bundle/u,
    );
  });

  it('says what is wrong with a connection of its kind, and names an unknown standard field', async () => {
    await edit('src/connections/lan/connection.json', (connection) => ({
      ...connection,
      transports: [],
      fields: [{ key: 'host', use: 'hostname' }],
    }));

    const [problem] = await problemsOf(checkIntegration({ root }));

    expect(problem).toMatch(/^src\/connections\/lan: connection\.json: /u);
    expect(problem).toContain('transports: ');
    expect(problem).toMatch(/fields\.0\.use: Invalid option: expected one of "host"/u);
    expect(problem).not.toContain('Invalid input');
  });

  it('refuses the rules across files: ask fields, twinsPrefer, a service of two drivers', async () => {
    await edit('src/connections/lan/connection.json', (connection) => ({
      ...connection,
      identify: {
        ...(connection['identify'] as object),
        ask: [{ when: { path: 'auth', equals: true }, fields: ['pin'], message: 'The PIN.' }],
      },
    }));
    await edit('src/manifest.json', (manifest) => ({ ...manifest, twinsPrefer: ['cloud'] }));

    expect((await problemsOf(checkIntegration({ root })))[0]).toMatch(
      /twinsPrefer names cloud, which is not one of fixture's connections/u,
    );

    await edit('src/manifest.json', (manifest) => ({ ...manifest, twinsPrefer: ['lan'] }));

    // And the light, which no connection that holds reaches.
    expect((await problemsOf(checkIntegration({ root })))[0]).toBe(
      'src/connections/lan: connection.json: identify.ask.0.fields: pin is not a field of the connection',
    );

    await edit('src/connections/lan/connection.json', (connection) => ({
      ...connection,
      identify: { ...(connection['identify'] as object), ask: [] },
    }));
    await writeSources({
      'connections/weather/connection.json': {
        id: 'weather',
        kind: 'service',
        transports: ['http'],
      },
      'drivers/spot/driver.json': {
        id: 'spot',
        name: 'Spot',
        transport: 'http',
        kind: 'declarative',
        profile: './profile.json',
      },
      'drivers/spot/profile.json': await readJson('src/drivers/light/profile.json'),
    });

    expect(await problemsOf(checkIntegration({ root }))).toEqual([
      'src/connections/weather: A service connection reaches exactly one driver, and weather reaches 2',
    ]);
  });

  it('refuses a key twice without indexes in a profile', async () => {
    await edit('src/drivers/light/profile.json', (profile) => {
      const [entity] = profile['entities'] as object[];

      return { ...profile, entities: [entity, entity] };
    });

    expect((await problemsOf(checkIntegration({ root })))[0]).toMatch(
      /^src\/drivers\/light: profile\.json: entities: Key light repeats: give every one a distinct index/u,
    );
  });

  it('refuses a key of keys.lock.json the driver dropped, unless an entity is renamed from it', async () => {
    await writeFile(path.join(root, 'keys.lock.json'), '{ "light": ["light", "lamp#2"] }');

    expect(await problemsOf(checkIntegration({ root }))).toEqual([
      'src/drivers/light: lamp#2 is in keys.lock.json and no longer declared: put the key back, or list it in the renamedFrom of the entity that replaces it',
    ]);

    await edit('src/drivers/light/profile.json', (profile) => ({
      ...profile,
      entities: (profile['entities'] as object[]).map((entity) => ({
        ...entity,
        renamedFrom: ['lamp'],
      })),
    }));

    await expect(checkIntegration({ root })).resolves.toBeDefined();

    await writeFile(path.join(root, 'keys.lock.json'), '{ "light": ["light"], "spot": ["light"] }');

    expect((await problemsOf(checkIntegration({ root })))[0]).toMatch(
      /^keys\.lock\.json names the driver spot, which the bundle no longer has/u,
    );
  });

  it("refuses a declarative driver's keys.ts the build would not write", async () => {
    await edit('src/drivers/light/profile.json', (profile) => ({
      ...profile,
      entities: (profile['entities'] as object[]).map((entity) => ({ ...entity, key: 'lamp' })),
    }));

    expect(await problemsOf(checkIntegration({ root }))).toEqual([
      'src/drivers/light: keys.ts is not the one the profile makes: run nebulahome-integration build',
      'src/drivers/light: light is in keys.lock.json and no longer declared: put the key back, or list it in the renamedFrom of the entity that replaces it',
    ]);

    await rm(path.join(root, 'src/drivers/light/keys.ts'));

    expect((await problemsOf(checkIntegration({ root })))[0]).toMatch(/keys\.ts is missing/u);
  });

  it("reads a code driver's keys from its keys.ts, without running it", async () => {
    await writeSources({
      'drivers/panel/driver.json': {
        id: 'panel',
        name: 'Panel',
        transport: 'http',
        kind: 'code',
        entry: './index.js',
      },
      'drivers/panel/index.js': 'export default () => { throw new Error("never run"); };\n',
    });

    expect(await problemsOf(checkIntegration({ root }))).toEqual([
      'src/drivers/panel: a code driver spells its entity keys in keys.ts: export const KEYS = { … } as const',
    ]);

    await writeSources({
      'drivers/panel/keys.ts': "export const KEYS = { zone: 'zone_1' } as const;\n",
    });

    expect((await problemsOf(checkIntegration({ root })))[0]).toMatch(
      /^src\/drivers\/panel: keys\.ts: zone_1: Must not end in _<digits>/u,
    );

    await writeSources({
      'drivers/panel/keys.ts':
        '/** The panel\'s keys. */\nexport const KEYS = {\n  zone: \'zone\', // each zone, indexed\n  "siren": "siren",\n} as const;\n',
    });
    await writeFile(
      path.join(root, 'keys.lock.json'),
      '{ "light": ["light"], "panel": ["alarm"] }',
    );

    expect(await problemsOf(checkIntegration({ root }))).toEqual([
      'src/drivers/panel: alarm is in keys.lock.json and no longer declared: keep it in keys.ts, and list it in the renamedFrom of the entity that replaces it',
    ]);
  });

  it('refuses a connection that leans on an account the vendor has not, and gateway pairing keys', async () => {
    await writeSources({
      'connections/cloud/connection.json': {
        id: 'cloud',
        kind: 'cloud',
        transports: ['http'],
        find: [{ module: './find.js' }],
      },
      'connections/cloud/find.js': 'export default () => ({ listen: async function* () {} });\n',
      'connections/hub/connection.json': {
        id: 'hub',
        kind: 'gateway',
        transports: ['http'],
        identify: { module: './identify.js' },
        children: { find: [{ mdns: '_fixturechild._tcp' }] },
        pairing: { driver: 'light', open: 'open', close: 'light', state: 'light' },
      },
      'connections/hub/identify.js': 'export default () => ({});\n',
    });

    expect(await problemsOf(checkIntegration({ root }))).toEqual([
      'src/connections/hub: pairing.open names open, which is not a key of light',
      'src/connections/cloud: a cloud connection needs account.json, and the vendor has none',
    ]);
  });

  it("refuses a card without its code, or picking devices that are not the vendor's", async () => {
    await edit('src/cards/light/card.json', (card) => ({
      ...card,
      options: [
        { key: 'device', type: 'device', label: 'Light', vendor: 'other', drivers: ['spot'] },
      ],
    }));
    await rm(path.join(root, 'src/cards/light/card.tsx'));

    expect(await problemsOf(checkIntegration({ root }))).toEqual([
      "src/cards/light: card.tsx is missing: a card's component is built from it",
      "src/cards/light: device picks other's devices; an integration's card picks only its own",
      'src/cards/light: device names the driver spot, which the vendor has not',
    ]);
  });
});

describe('build', () => {
  it('writes the vendor as the hub loads it: stamped, without $schema, its code compiled', async () => {
    const result = await buildIntegration({ root });
    const manifest = await readJson('dist/fixture/manifest.json');
    const driver = await readJson('dist/fixture/drivers/light/driver.json');
    const transport = await readFile(
      path.join(root, 'dist/fixture/connections/lan/transport.js'),
      'utf8',
    );

    // manifest, logo, connection, driver, options, profile, card.json.
    expect([result.files, result.modules]).toEqual([7, 1]);
    expect(Object.keys(manifest).slice(0, 3)).toEqual(['id', 'version', 'sdk']);
    expect([manifest['version'], manifest['$schema'], driver['$schema']]).toEqual([
      '0.2.0',
      undefined,
      undefined,
    ]);
    // The sibling it imports is in it, and nothing of the SDK but what the types said.
    expect(transport).toContain('"hello"');
    expect(transport).not.toMatch(/from ["']\.\/packet/u);
    // Nothing of the author's disk: no comment naming where each part came from.
    expect(transport).not.toContain('#region');
    await expect(readdir(path.join(root, 'dist/fixture/connections/lan'))).resolves.toEqual([
      'connection.json',
      'transport.js',
    ]);
  });

  it('writes keys.ts and keys.lock.json, keeping the keys an entity is renamed from', async () => {
    await writeFile(path.join(root, 'keys.lock.json'), '{ "light": ["lamp", "light"] }');
    await edit('src/drivers/light/profile.json', (profile) => {
      const [entity] = profile['entities'] as Record<string, unknown>[];

      return {
        ...profile,
        entities: [
          { ...entity, renamedFrom: ['lamp'] },
          { ...entity, key: 'night', index: 1 },
          { ...entity, key: 'night', index: 2 },
        ],
      };
    });

    await buildIntegration({ root });

    expect(await readJson('keys.lock.json')).toEqual({
      light: ['lamp', 'light', 'night#1', 'night#2'],
    });
    expect(await readFile(path.join(root, 'src/drivers/light/keys.ts'), 'utf8')).toBe(
      "// generated by nebulahome-integration, do not edit\nexport const KEYS = {\n  light: 'light',\n  night: 'night',\n} as const;\n",
    );
    // What it wrote is what validate asks for.
    await expect(checkIntegration({ root })).resolves.toBeDefined();
  });

  it("refuses code that brings a zod of its own instead of the hub's", async () => {
    await writeFile(
      path.join(root, 'src/connections/lan/packet.ts'),
      "import { z } from 'zod';\nexport const PORT = 4003;\nexport const packetOf = (text: string): string => z.string().parse(text);\n",
    );

    expect((await problemsOf(buildIntegration({ root })))[0]).toMatch(/sdk\.z/u);
  });

  it('refuses an import nothing resolves, which an installed bundle could not load', async () => {
    const file = path.join(root, 'src/connections/lan/packet.ts');

    await writeFile(
      file,
      `import 'left-pad';
${await readFile(file, 'utf8')}`,
    );

    expect((await problemsOf(buildIntegration({ root })))[0]).toMatch(
      /left-pad.*a bundle carries what its code imports/su,
    );
  });

  it('refuses a transport that calls itself something else, once loaded back', async () => {
    const file = path.join(root, 'src/connections/lan/transport.ts');

    await writeFile(
      file,
      (await readFile(file, 'utf8')).replace("'fixture/lan'", "'fixture/wire'"),
    );

    expect((await problemsOf(buildIntegration({ root })))[0]).toMatch(
      /calls itself fixture\/wire; it must be fixture\/lan/u,
    );
  });
});

describe('cards', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, '__nebula');
  });

  it('builds them into ui/, loadable with the interface’s React, scoped to the vendor', async () => {
    await buildIntegration({ root });

    const ui = path.join(root, 'dist/fixture/ui');

    // What the hub reads of a card is its card.json; its code and the catalogues are in ui/.
    await expect(readdir(path.join(root, 'dist/fixture/cards/light'))).resolves.toEqual([
      'card.json',
    ]);
    await expect(readdir(path.join(root, 'dist/fixture'))).resolves.not.toContain('locales');
    expect((await readdir(ui)).sort()).toEqual(['chunks', 'index.css', 'index.js']);

    Reflect.set(globalThis, '__nebula', {
      contract: '2.0',
      modules: { react: React, 'react/jsx-runtime': JsxRuntime },
    });

    const entry = (await import(pathToFileURL(path.join(ui, 'index.js')).href)) as {
      default: Record<string, unknown>;
    };
    const cards = entry.default['cards'] as Record<string, () => Promise<unknown>>;
    const locales = entry.default['locales'] as Record<string, () => Promise<{ default: unknown }>>;

    expect(entry.default).toMatchObject({ kind: 'nebula.ui', contract: '2.0' });
    expect(Object.keys(cards)).toEqual(['light']);
    expect(typeof (await cards['light']?.())).toBe('function');
    expect((await locales['en']?.())?.default).toEqual({ cards: { light: { on: 'On' } } });

    const chunks = await readdir(path.join(ui, 'chunks'));
    const code = (
      await Promise.all(
        [path.join(ui, 'index.js'), ...chunks.map((chunk) => path.join(ui, 'chunks', chunk))].map(
          async (file) => readFile(file, 'utf8'),
        ),
      )
    ).join('\n');

    // React is the interface's, never bundled, and the author's disk is not named.
    expect(code).not.toContain('react.transitional.element');
    expect(code).not.toContain(root.replaceAll('\\', '/'));
    expect(await readFile(path.join(ui, 'index.css'), 'utf8')).toContain(
      ':where([data-nebula-extension="integration:fixture"]) .flex',
    );
  });

  it('writes no ui/ for a vendor without cards', async () => {
    await rm(path.join(root, 'src/cards'), { recursive: true });
    await buildIntegration({ root });

    await expect(readdir(path.join(root, 'dist/fixture'))).resolves.not.toContain('ui');
  });

  it("refuses a card that imports a package's SDK", async () => {
    const file = path.join(root, 'src/cards/light/card.tsx');

    await writeFile(
      file,
      // Used, or the import is dropped as a type's before anything resolves it.
      `import { usePackage } from '@nebulahome/package-sdk/ui';
export const usedPackage = usePackage;
${await readFile(file, 'utf8')}`,
    );

    expect((await problemsOf(buildIntegration({ root })))[0]).toMatch(
      /The cards do not build: .*@nebulahome\/package-sdk\/ui is not for a card/su,
    );
  });

  it('refuses a card without a default export, and a catalogue that does not hold', async () => {
    await writeFile(
      path.join(root, 'src/cards/light/card.tsx'),
      'export function LightCard() {\n  return <p>light</p>;\n}\n',
    );
    await writeFile(path.join(root, 'src/locales/it.json'), '{ "cards.light.on": "Acceso" }');

    expect(await problemsOf(checkIntegration({ root }))).toEqual([
      "src/cards/light: card.tsx has no default export: it default-exports the card's component",
      'src/locales/it.json: cards.light.on: a key has no dots of its own - nest it instead',
    ]);
  });
});

describe('pack', () => {
  it('packs the vendor folder into <vendor>-<version>.tgz, the same bytes every time', async () => {
    await buildIntegration({ root });

    const first = await packIntegration({ root, repository: null });
    const second = await packIntegration({ root, repository: null });
    const entries: string[] = [];

    await list({ file: first.archive, onReadEntry: (entry) => entries.push(entry.path) });

    expect(path.basename(first.archive)).toBe('fixture-0.2.0.tgz');
    expect(second.sha256).toBe(first.sha256);
    expect(entries).toContain('fixture/manifest.json');
    expect(entries).toContain('fixture/drivers/light/driver.json');
    expect(entries).toContain('fixture/ui/index.js');
    expect(entries.every((entry) => entry.startsWith('fixture/'))).toBe(true);
  });

  it('refuses a release from a repository the Community Hub would not import it from', async () => {
    await buildIntegration({ root });

    const problems = await problemsOf(
      packIntegration({
        root,
        repository: 'someone/fixture-plugin',
      }),
    );
    const named = await packIntegration({
      root,
      repository: 'someone/integration-fixture',
    });

    expect(problems[0]).toMatch(/one called integration-fixture/u);
    expect(named.size).toBeGreaterThan(0);
  });

  it('asks for a build of the version package.json says', async () => {
    expect((await problemsOf(packIntegration({ root, repository: null })))[0]).toMatch(
      /run nebulahome-integration build/u,
    );
  });
});

describe('the command', () => {
  it('ends with 0 when the sources hold, 1 with what does not', async () => {
    expect(await run(['validate', '--root', root])).toBe(0);

    await edit('src/manifest.json', (manifest) =>
      Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== 'name')),
    );

    expect(await run(['validate', '--root', root])).toBe(1);
    expect(await run(['explode', '--root', root])).toBe(1);
  });
});

describe('testing', () => {
  it('loads the sources as the hub loads a bundle, handing the code a fake SDK', async () => {
    const integration = await loadIntegration({ root });
    const [transport] = integration.vendor.ownTransports;

    await expect(transport?.probe({ host: '192.0.2.7' }, AbortSignal.timeout(1000))).resolves.toBe(
      '192.0.2.7 was greeted',
    );
    expect(integration.fake.udpSockets[0]?.sent).toEqual([
      { message: Buffer.from('{"msg":"hello"}'), port: 4003, address: '192.0.2.7' },
    ]);
    expect(integration.vendor.wires).toEqual(['http']);
  });

  it('loads the build too', async () => {
    await buildIntegration({ root });

    const integration = await loadIntegration({ root, from: 'build' });

    expect(integration.vendor.manifest.version).toBe('0.2.0');
  });

  it('drives a declarative driver: claim, describe, state and command', async () => {
    const integration = await loadIntegration({ root });
    const harness = driverHarness(integration.driver('light'), {
      options: { pollInterval: 10 },
      deviceId: 'hall',
    });
    const device = harness.add({
      deviceKey: '192.0.2.7',
      payload: { vendor: 'Fixture', id: 'fx-1', name: 'Hall', model: 'FX1' },
    });

    // Claimed through its connection, as the hub claims it: who it is, read by the lan's rules.
    expect(device.claim).toEqual({
      deviceKey: '192.0.2.7',
      externalId: 'fx-1',
      descriptor: { vendor: 'Fixture', id: 'fx-1', name: 'Hall', model: 'FX1' },
      identity: { name: 'Hall', model: 'Bulb' },
    });
    expect(device.device).toMatchObject({ name: 'Hall', model: 'Bulb', manufacturer: 'Fixture' });
    expect(harness.claim({ deviceKey: '192.0.2.8', payload: { vendor: 'Other' } })).toBeNull();
    expect(device.entityIds).toEqual(['light.hall']);
    expect(harness.receive({ on: true })).toEqual([
      expect.objectContaining({ entityId: 'light.hall', state: { on_off: { isOn: true } } }),
    ]);
    expect(harness.lastState('light.hall')).toEqual({ on_off: { isOn: true } });
    expect(harness.command('light.hall', 'on_off', { command: 'turn_off' })).toEqual({
      deviceKey: '192.0.2.7',
      op: 'post',
      args: { path: '/state', body: { on: false } },
    });
    expect(harness.subscriptions()[0]?.op).toBe('poll');
  });

  it('carries a command through the conversation a driver asks for', async () => {
    const loaded = await loadIntegration({ root });
    const light = loaded.driver('light').integration;
    const harness = driverHarness(
      {
        ...light,
        continueCommand: (target, step) =>
          step.answer === 'busy'
            ? { deviceKey: '192.0.2.7', op: 'post', args: { path: '/state/again' } }
            : null,
        // The light says it is off when it did it.
        fromAnswer: (target, step) =>
          step.answer === 'ok'
            ? [
                {
                  entityId: target.entityId,
                  state: { on_off: { isOn: false } },
                  attributes: {},
                  isAvailable: true,
                },
              ]
            : [],
      },
      { options: { pollInterval: 10 }, deviceId: 'hall', vendor: loaded.vendor },
    );

    harness.add({
      deviceKey: '192.0.2.7',
      payload: { vendor: 'Fixture', id: 'fx-1', name: 'Hall', model: 'FX1' },
    });

    const requests = harness.converse('light.hall', 'on_off', { command: 'turn_off' }, [
      'busy',
      'ok',
    ]);

    expect(requests.map((request) => request.args['path'])).toEqual(['/state', '/state/again']);
    // The states stay off the array's entries: a test comparing the requests sees only them.
    expect(Object.keys(requests)).toEqual(['0', '1']);
    expect(requests.states).toEqual([
      {
        entityId: 'light.hall',
        state: { on_off: { isOn: false } },
        attributes: {},
        isAvailable: true,
      },
    ]);
    expect(harness.lastState('light.hall')).toEqual({ on_off: { isOn: false } });
  });

  it("imports a device's past through the driver's history, leaving the state alone", async () => {
    const loaded = await loadIntegration({ root });
    const light = loaded.driver('light').integration;
    const harness = driverHarness(
      {
        ...light,
        history: {
          days: 7,
          request: (range, context) => ({
            deviceKey: context.claim.deviceKey,
            op: 'get',
            args: { path: '/log', query: { from: range.from, to: range.to } },
          }),
          toReadings: (answer, context) => [
            {
              entityId: context.entities.get('light') ?? ('light.unknown' as never),
              readings: (answer as { at: string; level: number }[]).map((row) => ({
                at: row.at,
                value: row.level,
              })),
            },
          ],
        },
      },
      { options: { pollInterval: 10 }, deviceId: 'hall', vendor: loaded.vendor },
    );

    harness.add({
      deviceKey: '192.0.2.7',
      payload: { vendor: 'Fixture', id: 'fx-1', name: 'Hall', model: 'FX1' },
    });

    const range = { from: '2026-11-09T00:00:00.000Z', to: '2026-11-16T00:00:00.000Z' };

    expect(harness.importHistory(range, [{ at: '2026-11-10T08:00:00.000Z', level: 40 }])).toEqual({
      request: { deviceKey: '192.0.2.7', op: 'get', args: { path: '/log', query: range } },
      readings: [
        { entityId: 'light.hall', readings: [{ at: '2026-11-10T08:00:00.000Z', value: 40 }] },
      ],
    });
    expect(harness.lastState('light.hall')).toBeUndefined();
    expect(() =>
      driverHarness(light, { options: { pollInterval: 10 } }).importHistory(range, []),
    ).toThrow('imports no past');
  });

  it('says what discovery makes of a device heard', async () => {
    const integration = await loadIntegration({ root });

    expect(
      identify(integration.vendor, {
        announcement: { instance: 'Hall', txt: { md: 'FX2', id: 'fx-2' } },
        probed: { vendor: 'Fixture', id: 'fx-2', name: 'Hall', model: 'FX2' },
      }),
    ).toEqual({
      matches: true,
      identity: {
        externalId: 'fx-2',
        name: 'Hall',
        modelCode: 'FX2',
        swVersion: null,
        mac: null,
        serialNumber: null,
        parent: null,
        hwVersion: null,
        manufacturer: null,
        needsPassword: false,
      },
      association: { driverId: 'light', model: 'Strip', modelChoices: ['Strip'] },
    });
  });

  it('claims a declarative driver’s device through a connection with an identify module', async () => {
    await writeSources({
      'connections/pair/connection.json': {
        id: 'pair',
        kind: 'gateway',
        transports: ['http'],
        fields: [{ key: 'host', use: 'host', isRequired: true }],
        identify: { module: './identify.js' },
        children: { find: [{ module: './children.js', lan: false }] },
      },
      'connections/pair/identify.js': `export default (sdk) => sdk.defineConnection({
  identify: async () => ({ kind: 'connected', devices: [] }),
  answer: async () => ({ kind: 'connected', devices: [] }),
});
`,
      'connections/pair/children.js': `export default () => ({ listen: async function* listen() {} });
`,
    });

    const integration = await loadIntegration({ root });
    // What the module answered `connected` with: the device is its descriptor.
    const bridge = { externalId: 'fx-9', modelCode: 'FX2', name: 'Bridge' };
    const child = { externalId: 'fx-10', modelCode: 'FX1', parent: 'fx-9' };

    expect(integration.failures).toEqual([]);
    expect(() =>
      driverHarness(integration.driver('light')).add({ deviceKey: '192.0.2.9', payload: bridge }),
    ).toThrow(/several connections \(lan, pair\)/u);
    expect(
      driverHarness(integration.driver('light'), { connection: 'pair' }).add({
        deviceKey: '192.0.2.9',
        payload: bridge,
      }).claim,
    ).toEqual({
      deviceKey: '192.0.2.9',
      externalId: 'fx-9',
      descriptor: bridge,
      identity: { name: 'Bridge', model: 'Strip' },
    });
    // A gateway's child is reached through it, by its id.
    expect(
      driverHarness(integration.driver('light'), { connection: 'pair', isChild: true }).add({
        deviceKey: '192.0.2.9',
        payload: child,
      }).claim,
    ).toMatchObject({ deviceKey: 'fx-10', identity: { model: 'Bulb', parent: 'fx-9' } });
  });

  it('runs a connection’s identify rules: no answer, a question, then the device', async () => {
    const integration = await loadIntegration({ root });
    const info = { vendor: 'Fixture', id: 'fx-1', name: 'Hall', model: 'FX1' };

    await expect(integration.connect({ host: '192.0.2.7' })).resolves.toEqual([
      {
        kind: 'failed',
        message: 'Nothing answered at this address.',
        field: 'host',
        canAddAnyway: true,
      },
    ]);
    await expect(integration.connect({ host: '192.0.2.7' }, { answer: info })).resolves.toEqual([
      { kind: 'connected', devices: [{ externalId: 'fx-1', modelCode: 'FX1', name: 'Hall' }] },
    ]);

    const asked: unknown[] = [];
    const steps = await integration.connect(
      { host: '192.0.2.7' },
      {
        // Locked until the password comes with the question.
        answer: (probe: unknown, values: Record<string, unknown>) => {
          asked.push(probe);

          return { ...info, auth: values['password'] === undefined };
        },
        answers: [{ password: 'secret' }],
      },
    );

    expect(steps.map((step) => step.kind)).toEqual(['ask', 'connected']);
    expect(steps[0]).toMatchObject({
      message: 'This light is protected by a password.',
      fields: [expect.objectContaining({ key: 'password', type: 'secret' })],
      pending: { host: '192.0.2.7' },
    });
    expect(asked[0]).toEqual({ transport: 'http', op: 'get', args: { path: '/info' } });
  });

  it('runs a connection’s identify module, and asks which connection when there are several', async () => {
    await writeSources({
      'connections/pair/connection.json': {
        id: 'pair',
        kind: 'device',
        transports: ['http'],
        fields: [{ key: 'host', use: 'host', isRequired: true }],
        identify: { module: './identify.js' },
      },
      'connections/pair/identify.js': `export default (sdk) => sdk.defineConnection({
  identify: async (values) => ({ kind: 'ask', message: 'Type the code on the box.', fields: [], pending: values }),
  answer: async (pending, answers) => ({ kind: 'connected', devices: [{ externalId: 'fx-' + answers.code, modelCode: null }] }),
});
`,
    });

    const integration = await loadIntegration({ root });

    expect(integration.failures).toEqual([]);
    await expect(
      integration.connect({ host: '192.0.2.7' }, { connection: 'pair', answers: [{ code: '42' }] }),
    ).resolves.toEqual([
      {
        kind: 'ask',
        message: 'Type the code on the box.',
        fields: [],
        pending: { host: '192.0.2.7' },
      },
      { kind: 'connected', devices: [{ externalId: 'fx-42', modelCode: null }] },
    ]);
    await expect(integration.connect({ host: '192.0.2.7' })).rejects.toThrow(
      /several connections that recognise a device \(lan, pair\)/u,
    );
  });

  it("says which of the house's Matter devices the vendor's rules take, and as which driver", async () => {
    await writeSources({
      'connections/matter/connection.json': {
        id: 'matter',
        kind: 'broker',
        use: 'matter',
        match: { match: [{ path: 'vendorId', equals: 5264 }] },
      },
      'drivers/matter/driver.json': {
        id: 'matter',
        name: 'Matter device',
        transport: 'matter',
        kind: 'matter',
      },
    });

    const { vendor, failures } = await loadIntegration({ root });

    expect(failures).toEqual([]);
    expect(identifyMatter(vendor, { vendorId: 5264, productId: 4121 })).toEqual({
      matches: true,
      association: { driverId: 'matter', model: 'Matter device', modelChoices: ['Matter device'] },
    });
    expect(identifyMatter(vendor, { vendorId: 4107, productId: 4121 })).toEqual({
      matches: false,
      association: null,
    });
  });

  it("says which devices the house's MQTT broker hears the vendor's rules take", async () => {
    await writeSources({
      'connections/mqtt/connection.json': {
        id: 'mqtt',
        kind: 'broker',
        use: 'mqtt',
        match: { match: [{ path: 'originName', equals: 'Tasmota' }] },
      },
      'drivers/tasmota/driver.json': {
        id: 'tasmota',
        name: 'Tasmota device',
        transport: 'mqtt-house',
        kind: 'mqtt',
      },
    });

    const { vendor, failures } = await loadIntegration({ root });

    expect(failures).toEqual([]);
    expect(identifyMqtt(vendor, { originName: 'Tasmota', model: 'Sonoff S26' })).toEqual({
      matches: true,
      association: {
        driverId: 'tasmota',
        model: 'Tasmota device',
        modelChoices: ['Tasmota device'],
      },
    });
    expect(identifyMqtt(vendor, { originName: 'ESPHome' })).toEqual({
      matches: false,
      association: null,
    });
  });

  it('reads a modbus driver from its template, and says which servers its rules take', async () => {
    await writeSources({
      'connections/modbus/connection.json': {
        id: 'modbus',
        kind: 'broker',
        use: 'modbus',
        match: {
          read: { serial: { function: 3, address: '0x0', type: 'string', count: 7 } },
          match: [{ path: 'values.serial', startsWith: 'H3' }],
        },
      },
      'drivers/meter/driver.json': {
        id: 'meter',
        name: 'Meter',
        transport: 'modbus',
        kind: 'modbus',
        template: './template.json',
      },
      'drivers/meter/template.json': {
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

    const { vendor, failures } = await loadIntegration({ root });

    expect(failures).toEqual([]);
    expect(vendor.drivers.find((driver) => driver.driverId === 'meter')?.modbusTemplate?.name).toBe(
      'Meter',
    );
    expect(identifyModbus(vendor, { values: { serial: 'H34A10I1234567' } })).toEqual({
      matches: true,
      association: { driverId: 'meter', model: 'Meter', modelChoices: ['Meter'] },
    });
    expect(identifyModbus(vendor, { values: { serial: null } })).toEqual({
      matches: false,
      association: null,
    });
  });

  it('says which serial ports and Bluetooth devices its rules take, and as which driver', async () => {
    // A code driver that maps nothing: enough for the loader to hold the driver.
    const module = (id: string, transport: string): string =>
      `export default (sdk) => ({ id: 'fixture/${id}', transport: '${transport}', optionsSchema: sdk.z.object({}), discovery: {}, claim: () => null, subscriptions: () => [], describe: () => { throw new Error('unused'); }, toState: () => [], toCommand: () => { throw new Error('unused'); } });\n`;

    await writeSources({
      'connections/usb/connection.json': {
        id: 'usb',
        kind: 'broker',
        use: 'serial',
        match: { match: [{ path: 'vendorId', equals: '0665' }] },
        transports: ['fixture/lan'],
      },
      'connections/ble/connection.json': {
        id: 'ble',
        kind: 'broker',
        use: 'bluetooth',
        match: { match: [{ path: "manufacturerData.'2985'", startsWith: '0A' }] },
      },
    });

    for (const [id, driver] of [
      [
        'ups',
        { transport: 'fixture/lan', kind: 'serial', serial: { baudRate: 2400 }, models: ['UPS'] },
      ],
      [
        'tag',
        {
          transport: 'bluetooth',
          kind: 'bluetooth',
          models: ['Tag', 'Tag Pro'],
          modelCodes: { 'ACME Tag Pro': 'Tag Pro' },
        },
      ],
    ] as const) {
      await writeSources({
        [`drivers/${id}/driver.json`]: { id, name: id, ...driver, entry: './index.js' },
        [`drivers/${id}/index.js`]: module(id, driver.transport),
      });
    }

    const { vendor, failures } = await loadIntegration({ root });
    const port = {
      vendorId: '0665',
      productId: '5161',
      serialNumber: null,
      manufacturer: 'INNO TECH',
      product: 'USB to Serial',
    };
    const advert = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'ACME Tag Pro',
      manufacturerData: { '2985': '0a01ff' },
    };

    expect(failures).toEqual([]);
    expect(identifySerial(vendor, port)).toEqual({
      matches: true,
      association: { driverId: 'ups', model: 'UPS', modelChoices: ['UPS'] },
    });
    expect(identifySerial(vendor, { ...port, vendorId: '10c4' })).toEqual({
      matches: false,
      association: null,
    });
    expect(identifyBluetooth(vendor, advert)).toEqual({
      matches: true,
      association: { driverId: 'tag', model: 'Tag Pro', modelChoices: ['Tag Pro'] },
    });
    expect(identifyBluetooth(vendor, { ...advert, manufacturerData: { '2985': '0b' } })).toEqual({
      matches: false,
      association: null,
    });
  });

  it("gives editors the new kinds, a profile's roles and the serial and Bluetooth rules", () => {
    const text = (name: Parameters<typeof jsonSchemaOf>[0]): string =>
      JSON.stringify(jsonSchemaOf(name));

    expect(text('driver')).toMatch(/"serial".*"bluetooth"/u);
    expect(text('driver')).toContain('"baudRate"');
    expect(text('profile')).toContain('"bluetoothProxy"');
    expect(text('profile')).toContain('"receives"');
    expect(text('connection')).toMatch(/"serial".*"bluetooth"/su);
    // Every kind of connection takes the `$schema` an editor reads, as every other file does.
    type Member = { properties?: object; oneOf?: Member[] };

    /**
     * The members a file of one kind matches, the brokers' among them.
     *
     * @param member - A member of the union.
     * @returns It, or the members of the union it is.
     */
    const leaves = (member: Member): Member[] => member.oneOf?.flatMap(leaves) ?? [member];

    const kinds = leaves(jsonSchemaOf('connection'));

    expect(kinds).toHaveLength(10);
    expect(kinds.every((member) => '$schema' in (member.properties ?? {}))).toBe(true);
  });

  it('hands the code the infrared codec, a code written out and read back the same', () => {
    const { codecs } = createFakeSdk().sdk;
    const nec = codecs.infrared.encodeInfraredProtocol({ name: 'nec', address: 4, command: 8 });

    expect(codecs.infrared.decodeBroadlink(codecs.infrared.encodeBroadlink(nec)).protocol).toEqual({
      name: 'nec',
      address: 4,
      command: 8,
    });
  });

  it('says which piece of the SDK a test did not fake', () => {
    const { sdk } = createFakeSdk();

    expect(() =>
      sdk.openMqtt({ url: 'mqtt://x', logger: sdk.logger, onMessage: () => undefined }),
    ).toThrow(/openMqtt is not faked/u);
  });
});

describe('fake WebSockets', () => {
  /** What a bundle's callbacks heard. */
  type Heard = { opens: number; messages: string[]; closes: [string, unknown][] };

  /**
   * Opens a WebSocket through a fake SDK, as a bundle would, recording what it hears.
   *
   * @param headers - The headers it opens with.
   * @returns The fake SDK, what the bundle holds, and what it heard.
   */
  function openThroughFake(headers?: ManagedSocketOptions['headers']): {
    fake: FakeSdk;
    socket: ManagedSocket;
    heard: Heard;
  } {
    const fake = createFakeSdk();
    const heard: Heard = { opens: 0, messages: [], closes: [] };
    const socket = fake.sdk.openWebSocket({
      url: 'wss://cloud.example/ws',
      ...(headers === undefined ? {} : { headers }),
      logger: fake.sdk.logger,
      onOpen: () => {
        heard.opens += 1;
      },
      onMessage: (text) => {
        heard.messages.push(text);
      },
      onClose: (reason, details) => {
        heard.closes.push([reason, details]);
      },
    });

    return { fake, socket, heard };
  }

  it('opens when the test says, carries frames both ways and keeps what was sent', async () => {
    const { fake, socket, heard } = openThroughFake({ username: 'access-id' });
    const [ws] = fake.webSockets;

    expect(ws?.url).toBe('wss://cloud.example/ws');
    expect(socket.isOpen).toBe(false);
    expect(() => {
      socket.send('too soon');
    }).toThrow(/not open/u);

    await ws?.open();
    ws?.deliver('{"messageId":"m1"}');
    socket.send('{"messageId":"m1"}');

    expect(ws?.headers).toEqual({ username: 'access-id' });
    expect(heard).toEqual({ opens: 1, messages: ['{"messageId":"m1"}'], closes: [] });
    expect(ws?.sent).toEqual(['{"messageId":"m1"}']);
  });

  it('drops and opens again, asking a header function each time', async () => {
    let calls = 0;
    const { fake, heard } = openThroughFake(async () => {
      calls += 1;

      return Promise.resolve({ authorization: `Bearer ${String(calls)}` });
    });
    const [ws] = fake.webSockets;

    await ws?.open();
    ws?.drop('connection lost', { code: 1006 });

    expect(ws?.isOpen).toBe(false);
    expect(() => ws?.deliver('late')).toThrow(/not open/u);

    await ws?.open();

    expect(ws?.headers).toEqual({ authorization: 'Bearer 2' });
    expect(heard.opens).toBe(2);
    expect(heard.closes).toEqual([['connection lost', { code: 1006 }]]);
  });

  it('refuses an attempt with its status, and stays closed when the bundle closes there', async () => {
    const fake = createFakeSdk();
    const socket = fake.sdk.openWebSocket({
      url: 'wss://cloud.example/ws',
      logger: fake.sdk.logger,
      onOpen: () => undefined,
      onMessage: () => undefined,
      onClose: (reason, details) => {
        if (details?.status === 401) {
          void socket.close();
        }
      },
    });
    const [ws] = fake.webSockets;

    ws?.drop('connection not accepted (HTTP 401 Unauthorized)', { code: 1006, status: 401 });

    expect(ws?.isClosed).toBe(true);
    await expect(ws?.open()).rejects.toThrow(/closed for good/u);
  });

  it('records a reset, and closes what the bundle left open on release', async () => {
    const { fake, socket, heard } = openThroughFake();
    const [ws] = fake.webSockets;

    await ws?.open();
    socket.reset('request timed out');

    expect(ws?.resets).toEqual(['request timed out']);
    expect(heard.closes).toEqual([['request timed out', {}]]);

    await ws?.open();
    await fake.release();

    expect(ws?.isClosed).toBe(true);
    expect(socket.isOpen).toBe(false);
  });

  it('gives way to a WebSocket the test passes itself', () => {
    const own: ManagedSocket = {
      isOpen: true,
      send: () => undefined,
      reset: () => undefined,
      close: () => Promise.resolve(),
    };
    const fake = createFakeSdk({ overrides: { openWebSocket: () => own } });

    expect(
      fake.sdk.openWebSocket({
        url: 'ws://x',
        logger: fake.sdk.logger,
        onOpen: () => undefined,
        onMessage: () => undefined,
        onClose: () => undefined,
      }),
    ).toBe(own);
    expect(fake.webSockets).toEqual([]);
  });
});

describe('fake serial ports', () => {
  it('opens at the line given, keeps what is written and hands over what the test feeds', async () => {
    const fake = createFakeSdk();
    const session = await fake.sdk.openSerial('port-1', { baudRate: 2400 });
    const heard: string[] = [];

    session.onData((bytes) => heard.push(Buffer.from(bytes).toString()));
    await session.write(Buffer.from('Q1\r'));
    fake.serialPorts[0]?.feed('(230.0 ');

    expect(fake.serialPorts[0]?.line).toEqual({
      baudRate: 2400,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      flowControl: 'none',
    });
    expect(fake.serialPorts[0]?.written.map(String)).toEqual(['Q1\r']);
    expect(heard).toEqual(['(230.0 ']);
  });

  it('holds a port once, and refuses a write once it is unplugged, as the broker does', async () => {
    const fake = createFakeSdk();
    const session = await fake.sdk.openSerial('port-1', { baudRate: 9600 });
    const closes: string[] = [];

    session.onClose((reason) => closes.push(reason));

    await expect(fake.sdk.openSerial('port-1', { baudRate: 9600 })).rejects.toMatchObject({
      name: 'SerialPortHeld',
    });
    await expect(fake.sdk.openSerial('port-2', { baudRate: 1 })).rejects.toThrow(/line/u);

    fake.serialPorts[0]?.unplug();

    expect(closes).toEqual(['Unplugged']);
    await expect(session.write(Buffer.from('x'))).rejects.toMatchObject({ name: 'SerialClosed' });
    await expect(fake.sdk.openSerial('port-1', { baudRate: 9600 })).resolves.toBeDefined();
  });
});

describe('fake Bluetooth scanners', () => {
  const advert = {
    address: 'aa:bb:cc:dd:ee:ff',
    addressType: 'random',
    rssi: -60,
    serviceData: { FCD2: '40' },
    at: '2026-10-28T10:00:00.000Z',
  } as const;

  it('keeps every report, and the advertisements the house would keep of it', () => {
    const fake = createFakeSdk();
    const scanner = fake.sdk.bluetooth.scanner({ key: 'plug.local', deviceKey: 'shellyplug-1' });

    scanner.report([advert, { ...advert, rssi: 99 }]);
    scanner.report([]);

    expect(fake.bluetoothScanners[0]?.reports).toHaveLength(2);
    expect(fake.bluetoothScanners[0]?.adverts).toEqual([
      {
        ...advert,
        address: 'AA:BB:CC:DD:EE:FF',
        serviceData: { fcd2: '40' },
        at: new Date(advert.at),
      },
    ]);
  });

  it('keeps what a proxy that connects reports on its links, read as the broker reads it', () => {
    const fake = createFakeSdk();
    const scanner = fake.sdk.bluetooth.scanner({ key: 'node.local', deviceKey: 'kitchen-node' });

    scanner.gatt({
      kind: 'notification',
      address: 'c4:be:84:12:34:56',
      service: 'cba20d00-224d-11e6-9fb8-0002a5d5c51b',
      characteristic: 'cba20003-224d-11e6-9fb8-0002a5d5c51b',
      data: '01FF',
    });
    scanner.gatt({ kind: 'slots', free: 2, limit: 3 });
    scanner.gatt({ kind: 'slots', free: 2, limit: -1 });

    expect(fake.bluetoothScanners[0]?.gattEvents).toEqual([
      {
        kind: 'notification',
        address: 'C4:BE:84:12:34:56',
        service: 'cba20d00-224d-11e6-9fb8-0002a5d5c51b',
        characteristic: 'cba20003-224d-11e6-9fb8-0002a5d5c51b',
        data: '01ff',
      },
      { kind: 'slots', free: 2, limit: 3 },
    ]);
  });

  it('closes the scanner a proxy had when it opens another, and takes nothing once closed', () => {
    const fake = createFakeSdk();
    const options = { key: 'plug.local', deviceKey: 'shellyplug-1' };
    const first = fake.sdk.bluetooth.scanner(options);

    fake.sdk.bluetooth.scanner(options);
    first.report([advert]);

    expect(fake.bluetoothScanners.map(({ isClosed }) => isClosed)).toEqual([true, false]);
    expect(fake.bluetoothScanners[0]?.reports).toEqual([]);
  });
});
