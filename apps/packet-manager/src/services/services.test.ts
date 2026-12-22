/**
 * The installer against archives made here, the index client against a fake of its server and a
 * local folder, the Community Hub's client against a fake of the Hub, and a package's process
 * against a runner that stands in for the SDK's.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { Header } from 'tar';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { UpdateChannel } from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';

import { packageIndexUrlOf, type PacketManagerConfig } from '../config.js';
import { RestartPolicy } from '../domain/restart-policy.js';
import { PackageProcess, type ProcessState } from '../packages/package-process.js';
import { archiveOf, fakeRunner, manifest, scratch, writePackage } from '../testing/fixtures.js';

import { ArchiveStore, type DownloadOptions } from './archives.js';
import { CommunityHubClient } from './hub-client.js';
import { PackageIndexClient } from './index-client.js';
import { installPackageRelease, removeInstallLeftovers } from './installer.js';
import { LocalPackageReleases } from './local-releases.js';

const logger = createLogger({ service: 'packet-manager', version: '0.0.0', level: 'fatal' });
const folders: string[] = [];

afterEach(async () => {
  await Promise.all(folders.map(async (folder) => rm(folder, { recursive: true, force: true })));
  folders.length = 0;
});

/**
 * A scratch folder, removed after the test.
 *
 * @returns Its path.
 */
async function folder(): Promise<string> {
  const made = await scratch();

  folders.push(made);

  return made;
}

/**
 * A fetch that answers one address with some bytes.
 *
 * @param url - The address.
 * @param bytes - What it answers.
 * @returns The fetch.
 */
function serving(url: string, bytes: Buffer): typeof fetch {
  return async (input) =>
    Promise.resolve(
      String(input instanceof Request ? input.url : input) === url
        ? new Response(new Uint8Array(bytes))
        : new Response('not found', { status: 404 }),
    );
}

/**
 * The archives of a test, kept in its folder.
 *
 * @param work - The folder.
 * @param options - The HTTP client, and a token.
 * @returns The store.
 */
function archivesIn(work: string, options: Partial<DownloadOptions> = {}): ArchiveStore {
  return new ArchiveStore(path.join(work, 'archives'), { timeoutMs: 5000, ...options });
}

describe('installing a release', () => {
  it('unpacks an archive whose size and digest are the index’s into its folder', async () => {
    const work = await folder();
    const source = await writePackage(
      path.join(work, 'source'),
      manifest({ id: 'nvr', version: '1.4.0' }),
    );
    const archive = await archiveOf(source, path.join(work, 'nvr.tgz'));
    const url = 'https://github.com/nebulahome/pkg-nvr/releases/download/v1.4.0/nvr-1.4.0.tgz';
    const packages = path.join(work, 'packages');

    const files = await installPackageRelease(
      {
        id: 'nvr',
        version: '1.4.0',
        artifact: { url, size: archive.size, sha256: archive.sha256 },
      },
      packages,
      archivesIn(work, { fetch: serving(url, archive.bytes) }),
    );

    expect(files.root).toBe(path.join(packages, 'nvr', '1.4.0'));
    expect(files.manifest.name).toBe('NVR');
    expect(existsSync(path.join(files.root, 'ui', 'index.js'))).toBe(true);
    // Installed, its archive is of no more use.
    await expect(readdir(path.join(work, 'archives'))).resolves.toEqual([]);
  });

  it('reads a private release asset through GitHub’s API with the token, not past its redirect', async () => {
    const work = await folder();
    const source = await writePackage(path.join(work, 'source'), manifest({ id: 'nvr' }));
    const archive = await archiveOf(source, path.join(work, 'nvr.tgz'));
    const url = 'https://github.com/nebulahome/pkg-nvr/releases/download/v1.0.0-alpha.1/nvr.tgz';
    const asset = 'https://api.github.com/repos/nebulahome/pkg-nvr/releases/assets/7';
    const storage = 'https://objects.githubusercontent.com/nvr.tgz?sig=x';
    const seen: { readonly url: string; readonly auth: string | null }[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const address = input instanceof Request ? input.url : String(input);
      const auth = new Headers(init?.headers).get('authorization');

      seen.push({ url: address, auth });

      if (address.endsWith('/releases/tags/v1.0.0-alpha.1') && auth === 'Bearer secret') {
        return Promise.resolve(Response.json({ assets: [{ name: 'nvr.tgz', url: asset }] }));
      }

      if (address === asset && auth === 'Bearer secret') {
        return Promise.resolve(new Response(null, { status: 302, headers: { location: storage } }));
      }

      return Promise.resolve(
        address === storage
          ? new Response(new Uint8Array(archive.bytes))
          : new Response('', { status: 404 }),
      );
    };

    const files = await installPackageRelease(
      {
        id: 'nvr',
        version: '1.0.0',
        artifact: { url, size: archive.size, sha256: archive.sha256 },
      },
      path.join(work, 'packages'),
      archivesIn(work, { fetch, githubToken: 'secret' }),
    );

    expect(files.manifest.id).toBe('nvr');
    expect(seen.find((each) => each.url === storage)?.auth).toBeNull();
    expect(seen.some((each) => each.url === url)).toBe(false);
  });

  it('refuses an archive whose digest is not the index’s, and one of another package', async () => {
    const work = await folder();
    const source = await writePackage(path.join(work, 'source'), manifest({ id: 'nvr' }));
    const archive = await archiveOf(source, path.join(work, 'nvr.tgz'));
    const url = 'https://example.com/nvr.tgz';
    const packages = path.join(work, 'packages');
    const fetch = serving(url, archive.bytes);

    await expect(
      installPackageRelease(
        {
          id: 'nvr',
          version: '1.0.0',
          artifact: { url, size: archive.size, sha256: 'a'.repeat(64) },
        },
        packages,
        archivesIn(work, { fetch }),
      ),
    ).rejects.toThrow(/not the one the index names/u);
    await expect(
      installPackageRelease(
        {
          id: 'mqtt',
          version: '1.0.0',
          artifact: { url, size: archive.size, sha256: archive.sha256 },
        },
        packages,
        archivesIn(work, { fetch }),
      ),
    ).rejects.toThrow(/is nvr 1\.0\.0, not mqtt 1\.0\.0/u);
    expect(existsSync(path.join(packages, 'nvr', '1.0.0'))).toBe(false);
    expect(existsSync(path.join(packages, 'mqtt', '1.0.0'))).toBe(false);
  });

  it('installs a local file with the same checks', async () => {
    const work = await folder();
    const source = await writePackage(path.join(work, 'source'), manifest({ id: 'nvr' }));
    const file = path.join(work, 'nvr-1.0.0.tgz');
    const archive = await archiveOf(source, file);
    const url = pathToFileURL(file).href;
    const packages = path.join(work, 'packages');

    const files = await installPackageRelease(
      {
        id: 'nvr',
        version: '1.0.0',
        artifact: { url, size: archive.size, sha256: archive.sha256 },
      },
      packages,
      archivesIn(work),
    );

    expect(files.manifest.id).toBe('nvr');

    // The file changed after it was read: its bytes are not the ones that were offered.
    const changed = Buffer.from(archive.bytes);

    changed[20] = (changed[20] ?? 0) ^ 0xff;
    await writeFile(file, changed);
    await expect(
      installPackageRelease(
        {
          id: 'nvr',
          version: '1.0.0',
          artifact: { url, size: archive.size, sha256: archive.sha256 },
        },
        packages,
        archivesIn(work),
      ),
    ).rejects.toThrow(/not the one the index names/u);
  });

  it('stops an archive that unpacks to more than a release could need, at its header', async () => {
    const work = await folder();
    const header = new Header({ path: 'nvr/huge.bin', type: 'File', size: 9 * 1024 ** 3 });

    header.encode();

    const bytes = Buffer.concat([header.block ?? Buffer.alloc(0), Buffer.alloc(1024)]);
    const file = path.join(work, 'nvr-1.0.0.tgz');

    await writeFile(file, bytes);
    await expect(
      installPackageRelease(
        {
          id: 'nvr',
          version: '1.0.0',
          artifact: {
            url: pathToFileURL(file).href,
            size: bytes.length,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          },
        },
        path.join(work, 'packages'),
        archivesIn(work),
      ),
    ).rejects.toThrow(/unpacks to more than 8 GB/u);
    expect(await readdir(path.join(work, 'packages', 'nvr'))).toEqual([]);
  });

  it('downloads an archive once, however many ask, and again when its file is not it', async () => {
    const work = await folder();
    const source = await writePackage(path.join(work, 'source'), manifest({ id: 'nvr' }));
    const { bytes, size, sha256 } = await archiveOf(source, path.join(work, 'nvr.tgz'));
    const url = 'https://example.com/nvr.tgz';
    const fetch = vi.fn(serving(url, bytes));
    const archives = archivesIn(work, { fetch });
    const artifact = { url, size, sha256 };

    // The owner is told what the release holds, and installs it.
    const [file] = await Promise.all([archives.fetch(artifact), archives.fetch(artifact)]);

    await archives.fetch(artifact);

    expect(fetch).toHaveBeenCalledTimes(1);

    await writeFile(file, 'something a package wrote over it');
    await archives.fetch(artifact);

    expect(fetch).toHaveBeenCalledTimes(2);
    await expect(readFile(file)).resolves.toEqual(bytes);
  });

  it('removes what a crash left of an install at start, and nothing else', async () => {
    const work = await folder();
    const packages = path.join(work, 'packages');
    const cache = path.join(work, 'cache');
    const kept = [
      path.join(packages, 'nvr', '1.0.0', 'manifest.json'),
      path.join(packages, 'nvr', 'data', 'nvr-db.tgz'),
      path.join(cache, 'notes.tgz'),
    ];
    const left = [
      path.join(packages, 'nvr', 'nvr-1.1.0.tgz'),
      path.join(packages, 'nvr', '1.1.0.partial-42-1790668800000', 'manifest.json'),
      path.join(cache, 'shelly-2.5.0-0a1b2c3d.tgz'),
      path.join(cache, 'shelly-2.5.0-0a1b2c3d.partial', 'manifest.json'),
    ];

    for (const file of [...kept, ...left]) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, '{}');
    }

    await removeInstallLeftovers(packages, cache);

    expect(kept.filter((file) => existsSync(file))).toEqual(kept);
    expect(left.filter((file) => existsSync(file))).toEqual([]);
    expect((await readdir(packages)).sort()).toEqual(['nvr']);
    expect((await readdir(path.join(packages, 'nvr'))).sort()).toEqual(['1.0.0', 'data']);
  });
});

describe('the local folder', () => {
  it('offers each archive as a release, read out of the archive, and skips what is not one', async () => {
    const work = await folder();
    const local = path.join(work, 'local');

    await mkdir(local);

    for (const version of ['0.2.0', '0.3.0']) {
      const source = await writePackage(
        path.join(work, `weather-${version}`),
        manifest({ id: 'weather', version, provides: ['forecast'] }),
      );

      await archiveOf(source, path.join(local, `weather-${version}.tgz`));
    }

    await writeFile(path.join(local, 'broken.tgz'), 'not an archive');
    await writeFile(path.join(local, 'notes.txt'), 'not even one');

    const entries = await new LocalPackageReleases(local, logger).entries();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'weather',
      name: 'WEATHER',
      repository: 'local/weather',
      category: 'other',
    });
    expect(entries[0]?.versions.map((release) => release.version)).toEqual(['0.3.0', '0.2.0']);
    expect(entries[0]?.versions[0]).toMatchObject({
      provides: ['forecast'],
      artifact: { url: pathToFileURL(path.join(local, 'weather-0.3.0.tgz')).href },
    });
    expect(await new LocalPackageReleases(path.join(work, 'missing'), logger).entries()).toEqual(
      [],
    );
    expect(await new LocalPackageReleases(undefined, logger).entries()).toEqual([]);
  });
});

describe('the package index', () => {
  it('reads the index once for a while, and keeps the last good one through a failure', async () => {
    let now = 1_000_000;
    let isBroken = false;
    const fetch = vi.fn(async () =>
      Promise.resolve(
        isBroken
          ? new Response('nope', { status: 500 })
          : Response.json({ generatedAt: '2026-09-29T08:00:00Z', packages: [] }),
      ),
    );
    const client = new PackageIndexClient({
      url: 'https://example.com/index.json',
      ttlMs: 60_000,
      logger,
      fetch,
      now: () => now,
    });

    expect((await client.read()).index?.packages).toEqual([]);
    await client.read();
    expect(fetch).toHaveBeenCalledTimes(1);

    isBroken = true;
    now += 120_000;

    const failed = await client.read();

    expect(failed.error).toMatch(/HTTP 500/u);
    expect(failed.index?.packages).toEqual([]);
  });

  it('tries a failed read again a minute later, and revalidates the index with its ETag', async () => {
    let now = 1_000_000;
    let isDown = true;
    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
      Promise.resolve(
        isDown
          ? new Response('nope', { status: 503 })
          : new Headers(init?.headers).get('if-none-match') === '"one"'
            ? new Response(null, { status: 304 })
            : Response.json(
                { generatedAt: '2026-09-29T08:00:00Z', packages: [] },
                { headers: { etag: '"one"' } },
              ),
      ),
    );
    const client = new PackageIndexClient({
      url: 'https://example.com/index.json',
      ttlMs: 21_600_000,
      logger,
      fetch,
      now: () => now,
    });

    expect((await client.read()).error).toMatch(/HTTP 503/u);

    isDown = false;
    now += 30_000;
    expect((await client.read()).error).toMatch(/HTTP 503/u);

    now += 31_000;
    expect((await client.read()).index?.packages).toEqual([]);
    expect(await client.read(true)).toMatchObject({ error: null, index: { packages: [] } });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(new Headers(fetch.mock.calls[2]?.[1]?.headers).get('if-none-match')).toBe('"one"');
  });

  it('reads the index of a new channel at once, and never keeps the old one', async () => {
    const hub: Pick<PacketManagerConfig, 'COMMUNITY_HUB_URL'> = {
      COMMUNITY_HUB_URL: 'https://hub.example',
    };
    let channel: UpdateChannel = 'dev';
    const fetch = vi.fn(async (input: string | URL | Request) =>
      Promise.resolve(
        typeof input === 'string' && input.includes('/dev/')
          ? Response.json({ generatedAt: '2026-09-29T08:00:00Z', packages: [] })
          : new Response('nope', { status: 503 }),
      ),
    );
    const client = new PackageIndexClient({
      url: async () => Promise.resolve(packageIndexUrlOf(hub, channel)),
      ttlMs: 60_000,
      logger,
      fetch,
    });

    expect((await client.read()).index?.packages).toEqual([]);

    channel = 'stable';

    const moved = await client.read();

    expect(fetch.mock.calls.map(([input]) => input)).toEqual([
      'https://hub.example/v1/index/dev/packages.json',
      'https://hub.example/v1/index/packages.json',
    ]);
    expect(moved).toMatchObject({
      index: null,
      error: expect.stringMatching(/HTTP 503/u) as unknown,
    });
  });

  it('says why nothing is offered when no index is set', async () => {
    const client = new PackageIndexClient({ url: undefined, ttlMs: 60_000, logger });

    expect(await client.read()).toMatchObject({
      index: null,
      error: expect.stringMatching(/COMMUNITY_HUB_URL/u) as unknown,
    });
  });

  it('puts the local folder’s releases in, winning over the index’s of the same version', async () => {
    /**
     * A release.
     *
     * @param version - Its version.
     * @param url - Its archive's address.
     * @returns The release.
     */
    const release = (version: string, url: string) => ({
      version,
      platform: '^1.0.0',
      sdk: '^2.0.0',
      requires: { packages: {}, services: [] },
      provides: [],
      artifact: { url, size: 1, sha256: 'a'.repeat(64) },
      publishedAt: new Date('2026-10-02T08:00:00Z'),
    });
    const entry = {
      id: 'weather',
      name: 'Weather',
      description: 'The weather.',
      repository: 'nebulahome/pkg-weather',
      category: 'other' as const,
    };
    const indexed = {
      generatedAt: '2026-09-29T08:00:00Z',
      packages: [
        {
          ...entry,
          versions: [
            { ...release('0.3.0', 'https://example.com/w-0.3.0.tgz'), publishedAt: undefined },
            { ...release('0.2.0', 'https://example.com/w-0.2.0.tgz'), publishedAt: undefined },
          ].map((each) => ({ ...each, publishedAt: '2026-09-28T08:00:00Z' })),
        },
      ],
    };
    const local = async () =>
      Promise.resolve([{ ...entry, versions: [release('0.3.0', 'file:///local/w-0.3.0.tgz')] }]);
    const merged = await new PackageIndexClient({
      url: 'https://example.com/index.json',
      ttlMs: 60_000,
      logger,
      fetch: async () => Promise.resolve(Response.json(indexed)),
      local,
    }).read();

    expect(
      merged.index?.packages[0]?.versions.map((each) => [each.version, each.artifact.url]),
    ).toEqual([
      ['0.3.0', 'file:///local/w-0.3.0.tgz'],
      ['0.2.0', 'https://example.com/w-0.2.0.tgz'],
    ]);

    const alone = await new PackageIndexClient({
      url: undefined,
      ttlMs: 60_000,
      logger,
      local,
    }).read();

    expect(alone.error).toBeNull();
    expect(alone.index?.packages.map((each) => each.id)).toEqual(['weather']);
  });
});

describe("a package's process", () => {
  it('runs until stopped, its output kept as its log', async () => {
    const work = await folder();
    const states: ProcessState[] = [];
    const process = new PackageProcess(
      {
        id: 'mqtt',
        runner: await fakeRunner(work),
        entry: path.join(work, 'server.js'),
        cwd: work,
        env: { NEBULA_PACKAGE_ID: 'mqtt' },
      },
      { logger, onState: (state) => states.push(state) },
    );

    process.start();

    await vi.waitFor(() => {
      expect(process.logs.read(10).lines.map((line) => line.text)).toContain(
        `started mqtt ${path.join(work, 'server.js')}`,
      );
    });

    await process.stop();

    expect(states.map((state) => state.kind)).toEqual(['starting', 'stopped']);
    expect(process.isRunning).toBe(false);
  });

  it('runs one child however often it is started', async () => {
    const work = await folder();
    const states: ProcessState[] = [];
    const process = new PackageProcess(
      {
        id: 'mqtt',
        runner: await fakeRunner(work),
        entry: 'server.js',
        cwd: work,
        env: { NEBULA_PACKAGE_ID: 'mqtt' },
      },
      { logger, onState: (state) => states.push(state) },
    );

    process.start();
    process.start();
    await vi.waitFor(() => {
      expect(process.logs.read(10).lines.map((line) => line.text)).toContain(
        'started mqtt server.js',
      );
    });
    await process.stop();

    expect(states.map((state) => state.kind)).toEqual(['starting', 'stopped']);
  });

  it('starts one that exits again, and gives up on one that keeps exiting', async () => {
    const work = await folder();
    const states: ProcessState[] = [];
    const process = new PackageProcess(
      { id: 'nvr', runner: await fakeRunner(work, 3), entry: 'server.js', cwd: work, env: {} },
      {
        logger,
        onState: (state) => states.push(state),
        policy: new RestartPolicy({
          baseDelayMs: 10,
          maximumDelayMs: 20,
          maximumExits: 3,
          windowMs: 60_000,
          stableMs: 60_000,
        }),
      },
    );

    process.start();

    await vi.waitFor(
      () => {
        expect(states.at(-1)).toEqual({ kind: 'failed', reason: 'something went wrong' });
      },
      { timeout: 10_000 },
    );

    expect(states.filter((state) => state.kind === 'exited')).toHaveLength(2);
  });
});

describe('the Community Hub client', () => {
  /**
   * A client over a fake Hub.
   *
   * @param answer - What the Hub answers each call.
   * @returns The client.
   */
  const clientOf = (answer: (url: string) => Response | Promise<Response>): CommunityHubClient =>
    new CommunityHubClient({
      url: 'https://hub.example',
      logger,

      /**
       * The fake Hub.
       *
       * @param input - What is asked.
       * @returns Its answer.
       */
      fetch: async (input) => answer(String(input instanceof Request ? input.url : input)),
    });

  it('says why it cannot search: no Hub set, none reachable, or what the Hub refused', async () => {
    await expect(
      new CommunityHubClient({ url: undefined, logger }).search('package', { limit: 30 }),
    ).rejects.toThrow('No Community Hub is set: COMMUNITY_HUB_URL');
    await expect(
      clientOf(() => {
        throw new TypeError('getaddrinfo ENOTFOUND hub.example');
      }).search('package', { limit: 30 }),
    ).rejects.toThrow(
      'The Community Hub could not be reached at https://hub.example: getaddrinfo ENOTFOUND hub.example',
    );
    await expect(
      clientOf(() =>
        Response.json(
          { error: { code: 'MAINTENANCE', message: 'Upgrading the catalogue' } },
          { status: 503 },
        ),
      ).search('package', { limit: 30 }),
    ).rejects.toThrow('The Community Hub answered HTTP 503: Upgrading the catalogue');
  });

  it('tells a search what the Hub is like, and asks that once a minute', async () => {
    const asked: string[] = [];
    const maintenance = {
      active: true,
      message: 'Upgrading the catalogue',
      startedAt: '2026-12-22T15:00:00.000Z',
      plannedEndAt: '2026-12-22T15:45:00.000Z',
    };

    /**
     * What a search says of a Hub.
     *
     * @param answer - What the Hub answers each call.
     * @returns The notice.
     */
    const noticeOf = async (answer: (url: string) => Response) =>
      (await clientOf(answer).searchWithNotice('package', { limit: 30 })).notice;

    const client = clientOf((url) => {
      asked.push(new URL(url).pathname);

      return Response.json(url.endsWith('/v1/status') ? { maintenance } : { items: [] });
    });

    // Under maintenance the catalogue is still served.
    expect(await client.searchWithNotice('package', { limit: 30 })).toEqual({
      page: { items: [], nextCursor: null },
      notice: {
        state: 'maintenance',
        message: 'Upgrading the catalogue',
        plannedEndAt: new Date('2026-12-22T15:45:00.000Z'),
      },
    });
    await client.searchWithNotice('integration', { limit: 30 });
    expect(asked.filter((path) => path === '/v1/status')).toHaveLength(1);

    // One that does not say how it is, or says something else, is searched like any other.
    expect(
      await noticeOf((url) =>
        url.endsWith('/v1/status')
          ? new Response('not found', { status: 404 })
          : Response.json({ items: [] }),
      ),
    ).toBeNull();
    expect(await noticeOf(() => Response.json({ items: [] }))).toBeNull();

    // Broken is not the same as out of reach.
    expect(await noticeOf(() => new Response('bad gateway', { status: 502 }))).toEqual({
      state: 'failing',
      reason: 'The Community Hub answered HTTP 502',
    });
    expect(
      await noticeOf(() => {
        throw new TypeError('fetch failed');
      }),
    ).toEqual({
      state: 'unreachable',
      reason: 'The Community Hub could not be reached at https://hub.example: fetch failed',
    });
  });

  it('asks the Hub for what the house’s channel offers', async () => {
    const asked: string[] = [];
    const client = new CommunityHubClient({
      url: 'https://hub.example',
      logger,
      channelOf: async (kind) => Promise.resolve(kind === 'package' ? 'beta' : 'stable'),

      /**
       * The fake Hub.
       *
       * @param input - What is asked.
       * @returns An empty page, or a bare item.
       */
      fetch: async (input) => {
        asked.push(String(input instanceof Request ? input.url : input));

        return Promise.resolve(Response.json({ items: [], latest: null }));
      },
    });

    await client.search('package', { q: 'nvr', limit: 30 });
    await client.detail('integration', 'acme');

    expect(asked).toEqual([
      'https://hub.example/v1/packages?limit=30&channel=beta&q=nvr',
      'https://hub.example/v1/integrations/acme?channel=stable',
    ]);
  });

  it("reads an integration's transports from its description, or from its release on an older Hub", async () => {
    const asked: string[] = [];

    /**
     * A Hub that says the transports in a description, or not.
     *
     * @param inDetail - Whether the description says them.
     * @returns The client.
     */
    const hubSaying = (inDetail: boolean): CommunityHubClient =>
      clientOf((url) => {
        asked.push(url);

        return url.includes('/versions/')
          ? Response.json({ drivers: [{ transport: 'http' }, { transport: 'http' }] })
          : Response.json({
              latest: { version: '2.0.0' },
              ...(inDetail ? { transports: ['bluetooth', 'http'] } : {}),
            });
      });

    expect((await hubSaying(true).detail('integration', 'acme')).transports).toEqual([
      'bluetooth',
      'http',
    ]);
    expect(asked).toEqual(['https://hub.example/v1/integrations/acme']);

    expect((await hubSaying(false).detail('integration', 'acme')).transports).toEqual(['http']);
    expect(asked.at(-1)).toBe('https://hub.example/v1/integrations/acme/versions/2.0.0');
  });

  it('leaves out a package the Hub describes wrongly, not the page', async () => {
    const page = await clientOf(() =>
      Response.json({
        items: [
          { kind: 'package', slug: 'nvr', name: 'Recorder', description: 'Records.' },
          {
            kind: 'package',
            slug: 'nvr',
            name: 'Recorder',
            description: 'Records.',
            category: 'security',
            official: true,
            color: '#123456',
            logoUrl: null,
            latestVersion: '1.4.0',
            downloads: 3,
            stars: 1,
          },
        ],
      }),
    ).search('package', { q: 'rec', limit: 30 });

    expect(page).toEqual({
      items: [
        {
          id: 'nvr',
          name: 'Recorder',
          description: 'Records.',
          category: 'security',
          isOfficial: true,
          color: '#123456',
          logo: null,
          latestVersion: '1.4.0',
          publishedAt: null,
          downloads: 3,
          stars: 1,
        },
      ],
      nextCursor: null,
    });
  });

  it('refuses a logo whose bytes are not the digest a search showed', async () => {
    const bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const sha = createHash('sha256').update(bytes).digest('hex');
    const client = clientOf((url) =>
      url.includes('/v1/assets/')
        ? new Response('<svg>another</svg>', { headers: { 'content-type': 'image/svg+xml' } })
        : Response.json({
            items: [
              {
                kind: 'package',
                slug: 'nvr',
                name: 'Recorder',
                description: '',
                category: null,
                official: false,
                color: null,
                logoUrl: `https://assets.example/v1/assets/${sha}`,
                latestVersion: null,
                downloads: 0,
                stars: 0,
              },
            ],
          }),
    );

    await client.search('package', { limit: 30 });

    await expect(client.logo(sha)).rejects.toThrow(/not the one asked for/u);
  });
});
