/**
 * Installing integrations against a bus in memory standing in for `hub`, the local integrations
 * folder and a Hub faked over fetch: a local bundle listed and installed, a build `hub` does not
 * load taken away with the copy before left running, a rebuild reinstalled in place of the build
 * before, a release of the index installed and reported, and a removal.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { create } from 'tar';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import {
  busSubjects,
  HUB_CATALOGUE_METHOD,
  HUB_SERVICE,
  HUB_VENDOR_LOAD_METHOD,
  INTEGRATION_INDEX_FORMAT_VERSION,
  SUPERVISOR_METHODS,
  SUPERVISOR_SERVICE,
  vendorLoadRequestSchema,
  type VendorLoadReply,
  type VendorLoadRequest,
} from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';
import { INSTALL_MARKER_FILE } from '@nebulahome/package-runtime';

import { ArchiveStore } from '../services/archives.js';
import type { HubInstallEvent } from '../services/hub-client.js';
import { CommunityHubClient } from '../services/hub-client.js';
import { IntegrationIndexClient } from '../services/index-client.js';
import { LocalIntegrationReleases } from '../services/local-releases.js';
import { scratch } from '../testing/fixtures.js';

import { IntegrationManager } from './integration-manager.js';

const logger = createLogger({ service: 'packet-manager', version: '0.0.0', level: 'fatal' });
const folders: string[] = [];

afterEach(async () => {
  await Promise.all(folders.map(async (folder) => rm(folder, { recursive: true, force: true })));
  folders.length = 0;
});

/**
 * Writes a vendor's bundle and packs it as `nebulahome-integration pack` does: under a
 * `<vendor>/` folder.
 *
 * @param work - A scratch folder.
 * @param file - Where the archive goes.
 * @param manifest - What its manifest says.
 * @param manifest.id - The vendor.
 * @param manifest.version - The release.
 * @param manifest.containers - The containers it declares.
 * @param note - Something that makes two archives of one version differ.
 * @param files - More files of the bundle, by their path in it: `cards/duo/card.json`.
 * @returns Its bytes, size and SHA-256.
 */
async function packVendor(
  work: string,
  file: string,
  manifest: { id: string; version: string; containers?: unknown[] },
  note = 'first',
  files: Record<string, unknown> = {},
): Promise<{ bytes: Buffer; size: number; sha256: string }> {
  const staging = path.join(work, `staging-${note}`);
  const root = path.join(staging, manifest.id);
  const driver = {
    id: 'plug',
    name: `Plug ${note}`,
    transport: 'http',
    kind: 'declarative',
    profile: './profile.json',
  };

  await mkdir(path.join(root, 'drivers', 'plug'), { recursive: true });
  await writeFile(
    path.join(root, 'manifest.json'),
    JSON.stringify({ ...manifest, sdk: '^1.0.0', name: 'Acme', description: 'Plugs.' }),
  );
  await writeFile(path.join(root, 'drivers', 'plug', 'driver.json'), JSON.stringify(driver));

  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), JSON.stringify(content));
  }

  await mkdir(path.dirname(file), { recursive: true });
  await create({ gzip: true, file, cwd: staging }, [manifest.id]);

  const bytes = await readFile(file);

  return { bytes, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/**
 * A manager over a local folder, a bus standing in for `hub`, and optionally a Hub.
 *
 * @param options - How `hub` answers, and whether a Hub is set.
 * @param options.load - What `hub` answers a load; it loads whatever is asked when not said.
 * @param options.hubFetch - The Hub, faked; none set when not said.
 * @returns The manager and what it was handed.
 */
async function setUp(
  options: {
    load?: (request: VendorLoadRequest) => VendorLoadReply | Promise<VendorLoadReply>;
    hubFetch?: typeof fetch;
  } = {},
): Promise<{
  manager: IntegrationManager;
  work: string;
  integrationsDir: string;
  localDir: string;
  loads: VendorLoadRequest[];
  reported: HubInstallEvent[];
  removed: unknown[];
}> {
  const work = await scratch();

  folders.push(work);

  const integrationsDir = path.join(work, 'data', 'hub', 'integrations');
  const localDir = path.join(work, 'local');
  const transport = new FakeTransport();
  const hub = new BusClient({ transport, source: 'hub', logger });
  const loads: VendorLoadRequest[] = [];
  const reported: HubInstallEvent[] = [];

  hub.serve(
    busSubjects.service(HUB_SERVICE, HUB_VENDOR_LOAD_METHOD),
    vendorLoadRequestSchema,
    (request) => {
      loads.push(request);

      return (
        options.load?.(request) ?? {
          isLoaded: request.install !== undefined,
          version: request.install?.version ?? null,
          origin: request.install === undefined ? null : 'installed',
          failures: [],
          isRestartNeeded: false,
        }
      );
    },
  );
  hub.serve(busSubjects.service(HUB_SERVICE, HUB_CATALOGUE_METHOD), z.unknown(), () => ({
    vendors: [],
  }));

  const removed: unknown[] = [];

  hub.serve(
    busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.removeManaged),
    z.unknown(),
    (request) => {
      // After `hub` let go of the vendor, or it would declare them again.
      expect(loads.at(-1)?.install).toBeUndefined();
      removed.push(request);

      return { ok: true };
    },
  );

  const local = new LocalIntegrationReleases(localDir, logger);
  const hubUrl = options.hubFetch === undefined ? undefined : 'https://hub.example';
  const manager = new IntegrationManager({
    index: new IntegrationIndexClient({
      url: hubUrl === undefined ? undefined : `${hubUrl}/v1/index/integrations.json`,
      ttlMs: 60_000,
      logger,
      ...(options.hubFetch === undefined ? {} : { fetch: options.hubFetch }),

      /**
       * The local folder's releases.
       *
       * @returns Them.
       */
      local: async () => local.entries(),
    }),
    hub: new CommunityHubClient({
      url: hubUrl,
      logger,
      ...(options.hubFetch === undefined ? {} : { fetch: options.hubFetch }),
    }),
    client: new BusClient({ transport, source: 'packet-manager', logger, requestTimeoutMs: 500 }),
    logger,
    integrationsDir,
    cacheDir: path.join(work, 'data', 'cache', 'integrations'),
    runtimeVersion: '1.6.0',
    archives: new ArchiveStore(path.join(work, 'data', 'cache', 'packages', '.archives'), {
      timeoutMs: 10_000,
      ...(options.hubFetch === undefined ? {} : { fetch: options.hubFetch }),
    }),
    reporter: { report: (event) => reported.push(event) },
    loadTimeoutMs: 500,
  });

  return { manager, work, integrationsDir, localDir, loads, reported, removed };
}

/**
 * The build folders of a vendor.
 *
 * @param integrationsDir - The data directory's `hub/integrations/`.
 * @param vendorId - The vendor.
 * @returns Their names.
 */
async function buildsOf(integrationsDir: string, vendorId: string): Promise<string[]> {
  const entries = await readdir(path.join(integrationsDir, vendorId), { withFileTypes: true });

  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

// Real tar + fs work: well under a second alone, past the 5 s default under `turbo run test` load.
describe('local releases', { timeout: 30_000 }, () => {
  it('says a bundle has code by what its files name, and lists its cards', async () => {
    const work = await scratch();

    folders.push(work);

    const local = path.join(work, 'local');
    const card = {
      id: 'duo',
      name: 'Duo',
      icon: 'light',
      sizes: ['small'],
      component: './card.js',
    };

    await packVendor(work, path.join(local, 'acme-1.0.0.tgz'), { id: 'acme', version: '1.0.0' });
    await packVendor(
      work,
      path.join(local, 'acme-1.1.0.tgz'),
      { id: 'acme', version: '1.1.0' },
      'carded',
      {
        'cards/duo/card.json': card,
      },
    );
    await packVendor(
      work,
      path.join(local, 'acme-1.2.0.tgz'),
      { id: 'acme', version: '1.2.0' },
      'listening',
      {
        'connections/lan/connection.json': {
          id: 'lan',
          kind: 'device',
          isAddable: false,
          transports: ['http'],
          find: [{ module: './discovery.js' }],
        },
      },
    );

    const [entry] = await new LocalIntegrationReleases(local, logger).entries();

    expect(
      entry?.versions.map(({ version, bundleKind, cards }) => [version, bundleKind, cards]),
    ).toEqual([
      ['1.2.0', 'code', []],
      ['1.1.0', 'code', ['duo']],
      ['1.0.0', 'declarative', []],
    ]);
  });
});

describe('installing integrations', { timeout: 30_000 }, () => {
  it('lists a bundle of the local folder, installs it, and names its build current', async () => {
    const { manager, work, integrationsDir, localDir, loads, reported } = await setUp();

    await packVendor(work, path.join(localDir, 'acme-1.0.0.tgz'), { id: 'acme', version: '1.0.0' });

    const found = await manager.search({});

    expect(found.hubNotice).toEqual({
      state: 'unset',
      reason: 'No Community Hub is set: COMMUNITY_HUB_URL',
    });
    expect(found.items).toMatchObject([
      {
        id: 'acme',
        name: 'Acme',
        origin: 'local',
        installedVersion: null,
        latest: { version: '1.0.0', source: 'local', bundleKind: 'declarative' },
        unavailableReason: null,
      },
    ]);

    const installed = await manager.install(
      'acme',
      undefined,
      '0192a6f0-0000-7000-8000-00000000000a',
    );
    const marker = JSON.parse(
      await readFile(path.join(integrationsDir, 'acme', INSTALL_MARKER_FILE), 'utf8'),
    ) as Record<string, unknown>;

    expect(installed).toMatchObject({ vendorId: 'acme', action: 'installed', warnings: [] });
    expect(marker).toMatchObject({
      build: installed.install.build,
      version: '1.0.0',
      source: 'local',
      installedBy: '0192a6f0-0000-7000-8000-00000000000a',
    });
    expect(loads).toEqual([{ vendorId: 'acme', install: installed.install }]);
    expect(
      (
        await stat(path.join(integrationsDir, 'acme', installed.install.build, 'manifest.json'))
      ).isFile(),
    ).toBe(true);
    // A file of the local folder is not the Hub's to count.
    expect(reported).toEqual([]);
    expect((await manager.search({ q: 'acme' })).items[0]?.installedVersion).toBe('1.0.0');
  });

  it("says what the release an install takes holds, for the owner's trust", async () => {
    const { manager, work, localDir } = await setUp();
    const card = {
      id: 'duo',
      name: 'Duo',
      icon: 'light',
      sizes: ['small'],
      component: './card.js',
    };

    await packVendor(work, path.join(localDir, 'acme-1.0.0.tgz'), { id: 'acme', version: '1.0.0' });
    await packVendor(
      work,
      path.join(localDir, 'acme-1.1.0.tgz'),
      { id: 'acme', version: '1.1.0' },
      'carded',
      { 'cards/duo/card.json': card },
    );

    // A file of the local folder is never official, whatever it holds.
    await expect(manager.releaseFacts('acme')).resolves.toEqual({
      version: '1.1.0',
      isOfficial: false,
      hasCode: true,
      cards: ['duo'],
    });
    await expect(manager.releaseFacts('acme', '1.0.0')).resolves.toEqual({
      version: '1.0.0',
      isOfficial: false,
      hasCode: false,
      cards: [],
    });

    await manager.install('acme');

    // Refused as the install would be: nothing newer than what is installed.
    await expect(manager.releaseFacts('acme')).rejects.toThrow('Acme 1.1.0 is the newest release');
  });

  it('takes away a build hub did not load, and leaves the one before current', async () => {
    let isBroken = false;
    const { manager, work, integrationsDir, localDir } = await setUp({
      load: (request) =>
        isBroken
          ? {
              isLoaded: true,
              version: '1.0.0',
              origin: 'installed',
              failures: ['acme/plug: driver.json is not a driver'],
              isRestartNeeded: false,
            }
          : {
              isLoaded: true,
              version: request.install?.version ?? null,
              origin: 'installed',
              failures: [],
              isRestartNeeded: false,
            },
    });

    await packVendor(work, path.join(localDir, 'acme-1.0.0.tgz'), { id: 'acme', version: '1.0.0' });

    const first = await manager.install('acme');

    await packVendor(work, path.join(localDir, 'acme-1.1.0.tgz'), { id: 'acme', version: '1.1.0' });
    isBroken = true;

    await expect(manager.install('acme')).rejects.toThrow(
      'Acme 1.1.0 did not load: acme/plug: driver.json is not a driver',
    );
    expect(await buildsOf(integrationsDir, 'acme')).toEqual([first.install.build]);
    expect((await manager.updates()).items).toMatchObject([
      { id: 'acme', installedVersion: '1.0.0', latest: { version: '1.1.0' }, hasUpdate: true },
    ]);
  });

  it('reinstalls a rebuild of the version installed, in place of the build before', async () => {
    const { manager, work, integrationsDir, localDir } = await setUp();
    const file = path.join(localDir, 'acme-1.0.0.tgz');

    await packVendor(work, file, { id: 'acme', version: '1.0.0' });

    const first = await manager.install('acme');

    await packVendor(work, file, { id: 'acme', version: '1.0.0' }, 'second');

    expect((await manager.updates()).items[0]?.hasNewBuild).toBe(true);

    const again = await manager.install('acme');

    expect(again.action).toBe('reinstalled');
    expect(again.install.build).not.toBe(first.install.build);
    expect(await buildsOf(integrationsDir, 'acme')).toEqual([again.install.build]);
    expect((await manager.updates()).items[0]?.hasNewBuild).toBe(false);
  });

  it('updates to nothing older than, nor the same as, the release installed', async () => {
    const { manager, work, integrationsDir, localDir, loads } = await setUp();
    const beta = path.join(localDir, 'acme-1.1.0-beta.1.tgz');

    await packVendor(work, beta, { id: 'acme', version: '1.1.0-beta.1' });

    const first = await manager.install('acme');

    // The house left the beta channel: only 1.0.0 is offered now.
    await rm(beta);
    await packVendor(work, path.join(localDir, 'acme-1.0.0.tgz'), { id: 'acme', version: '1.0.0' });

    await expect(manager.install('acme')).rejects.toThrow(
      'Acme 1.1.0-beta.1 is the newest release',
    );
    expect(loads).toHaveLength(1);
    expect(await buildsOf(integrationsDir, 'acme')).toEqual([first.install.build]);
  });

  it('keeps a build hub may still be loading when it does not answer in time', async () => {
    const { manager, work, integrationsDir, localDir } = await setUp({
      load: () => new Promise<VendorLoadReply>(() => undefined),
    });

    await packVendor(work, path.join(localDir, 'acme-1.0.0.tgz'), { id: 'acme', version: '1.0.0' });

    await expect(manager.install('acme')).rejects.toThrow(/No reply/u);
    expect(await buildsOf(integrationsDir, 'acme')).toHaveLength(1);
    await expect(stat(path.join(integrationsDir, 'acme', INSTALL_MARKER_FILE))).rejects.toThrow();
  });

  it('removes what it installed, and nothing it did not', async () => {
    const { manager, work, integrationsDir, localDir, loads } = await setUp();

    await packVendor(work, path.join(localDir, 'acme-1.0.0.tgz'), { id: 'acme', version: '1.0.0' });
    await manager.install('acme');

    expect(await manager.remove('acme')).toEqual({ isRestartNeeded: false });
    expect(loads.at(-1)).toEqual({ vendorId: 'acme' });
    await expect(stat(path.join(integrationsDir, 'acme'))).rejects.toThrow();
    await expect(manager.remove('acme')).rejects.toThrow('acme was not installed by the platform');
  });

  it('has the containers of a removed integration removed, and their data only when asked', async () => {
    const { manager, work, localDir, removed } = await setUp();
    const containers = [
      { id: 'bridge', name: 'Bridge', image: 'example/bridge', minVersion: '1.0.0' },
    ];

    await packVendor(work, path.join(localDir, 'acme-1.0.0.tgz'), {
      id: 'acme',
      version: '1.0.0',
      containers,
    });

    const request = { ownerKind: 'vendor', vendorId: 'acme', dependencyIds: ['bridge'] };

    await manager.install('acme');
    await manager.remove('acme');
    await manager.install('acme');
    await manager.remove('acme', true);

    expect(removed).toEqual([
      { ...request, isDataRemoved: false },
      { ...request, isDataRemoved: true },
    ]);
  });

  it('installs a release of the index, checked against its digest, and reports it', async () => {
    const served: { archive?: { bytes: Buffer; size: number; sha256: string } } = {};
    const artifactUrl =
      'https://github.com/nebulahome/integration-acme/releases/download/v2.0.0/acme-2.0.0.tgz';

    /**
     * The Hub and GitHub.
     *
     * @param input - What is asked.
     * @returns Their answer.
     */
    const hubFetch: typeof fetch = async (input) => {
      const url = String(input instanceof Request ? input.url : input);

      if (url === 'https://hub.example/v1/index/integrations.json') {
        return Promise.resolve(
          Response.json({
            formatVersion: INTEGRATION_INDEX_FORMAT_VERSION,
            generatedAt: '2026-10-06T08:00:00Z',
            integrations: [
              {
                id: 'acme',
                name: 'Acme',
                repository: 'nebulahome/integration-acme',
                internetRequired: false,
                models: ['AP-100'],
                versions: [
                  {
                    version: '2.0.0',
                    sdk: '^1.0.0',
                    requires: { packages: {}, services: [] },
                    bundleKind: 'declarative',
                    artifact: {
                      url: artifactUrl,
                      size: served.archive?.size,
                      sha256: served.archive?.sha256,
                    },
                    publishedAt: '2026-10-01T08:00:00Z',
                  },
                  {
                    version: '3.0.0',
                    sdk: '^2.0.0',
                    requires: { packages: {}, services: [] },
                    bundleKind: 'code',
                    artifact: { url: artifactUrl, size: 1, sha256: 'f'.repeat(64) },
                    publishedAt: '2026-10-05T08:00:00Z',
                  },
                ],
              },
              { id: 'Not A Vendor', versions: [] },
            ],
          }),
        );
      }

      if (url.startsWith('https://hub.example/v1/integrations?')) {
        return Promise.resolve(
          Response.json({
            items: [
              {
                kind: 'integration',
                slug: 'acme',
                name: 'Acme',
                description: 'Plugs and bulbs.',
                category: null,
                official: true,
                color: '#112233',
                logoUrl: null,
                latestVersion: '3.0.0',
                publishedAt: '2026-10-05T08:00:00Z',
                downloads: 41,
                stars: 3,
              },
            ],
            nextCursor: null,
          }),
        );
      }

      if (url.startsWith('https://hub.example/v1/integrations/acme')) {
        return Promise.resolve(Response.json({ official: true, transports: [] }));
      }

      return Promise.resolve(
        url === artifactUrl && served.archive !== undefined
          ? new Response(new Uint8Array(served.archive.bytes))
          : new Response('not found', { status: 404 }),
      );
    };
    const { manager, work, reported } = await setUp({ hubFetch });

    served.archive = await packVendor(work, path.join(work, 'acme-2.0.0.tgz'), {
      id: 'acme',
      version: '2.0.0',
    });

    const found = await manager.search({ q: 'plug' });

    expect(found.hubNotice).toBeNull();
    expect(found.items).toMatchObject([
      {
        id: 'acme',
        origin: 'hub',
        isOfficial: true,
        downloads: 41,
        stars: 3,
        internetRequired: false,
        newestVersion: '3.0.0',
        // 3.0.0 is built for an SDK this platform's hub does not implement.
        latest: { version: '2.0.0', source: 'index' },
      },
    ]);

    // The Hub marks it official: its release asks no trust.
    await expect(manager.releaseFacts('acme')).resolves.toEqual({
      version: '2.0.0',
      isOfficial: true,
      hasCode: false,
      cards: [],
    });

    const installed = await manager.install('acme');

    expect(installed.install).toMatchObject({ version: '2.0.0', source: 'index' });
    expect(reported).toEqual([
      { kind: 'integration', slug: 'acme', version: '2.0.0', action: 'install' },
    ]);
    await expect(manager.install('acme', '3.0.0')).rejects.toThrow(
      'Its newest release, 3.0.0, is built for the integration SDK ^2.0.0; this NebulaHome has 1.6.0',
    );
  });
});
