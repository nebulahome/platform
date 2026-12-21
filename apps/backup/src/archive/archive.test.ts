/**
 * An archive written and opened again: the manifest, the dump and the folders come back where
 * they belong, and nothing an archive may not carry is ever written.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  createReadStream,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import {
  extractArchive,
  isRestorableEntry,
  readManifest,
  verifyArchive,
  writeArchive,
  type ArchiveManifest,
} from './archive.js';
import { readArchiveHeader } from './stream-cipher.js';

const KEY = randomBytes(32);
const KEY_ID = '12'.repeat(16);
const directories: string[] = [];

/**
 * A fresh folder.
 *
 * @returns Its path.
 */
function folder(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'nebula-archive-'));

  directories.push(directory);

  return directory;
}

/**
 * Writes a file, making its folders.
 *
 * @param file - The file.
 * @param text - What it says.
 */
function put(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const MANIFEST: ArchiveManifest = {
  format: 'nebulahome-backup',
  formatVersion: 2,
  runId: '1a2b3c4d-0000-4000-8000-000000000000',
  createdAt: '2026-09-27T03:00:00.000Z',
  platformVersion: '0.0.0',
  sections: ['configuration', 'packages'],
  schema: { version: 1, latestHash: 'abc' },
  database: {
    postgresVersion: '16.15',
    timescaledbVersion: '2.29.2',
    historyIncluded: false,
    roles: ['nebula_api'],
    bytes: 11,
    tableBytes: 20,
  },
  files: [{ path: 'packages', bytes: 4 }],
  volumes: [{ name: 'web_data', bytes: 5 }],
  sectionBytes: { configuration: 1, history: 0, packages: 2, containers: 0 },
  instanceKeys: { secretsKey: '00'.repeat(32), totpKey: null },
};

describe('an archive', () => {
  it('carries the manifest, the dump, the folders and the volumes, and gives them back', async () => {
    const data = folder();
    const staging = folder();
    const restored = folder();

    put(path.join(data, 'hub/integrations/shelly/bundle.json'), '{"vendor":"shelly"}');
    put(path.join(data, 'proxy/tls/self-signed.crt'), 'certificate');
    put(path.join(data, 'packages/cameras/data/clip.bin'), 'clip');
    put(path.join(data, 'secrets/secrets-key'), 'never taken');
    put(path.join(staging, 'database/toc.dat'), 'PGDMP dump');
    put(path.join(staging, 'database/4711.dat.zst'), 'rows');
    put(path.join(staging, 'volumes/web_data.tar'), 'a tar');

    const output = path.join(staging, 'archive.nhbk');

    await writeArchive({
      output,
      stagingDir: staging,
      manifest: MANIFEST,
      databaseDump: path.join(staging, 'database'),
      dataDir: data,
      folders: ['hub/integrations', 'proxy/tls', 'packages'],
      volumesDir: path.join(staging, 'volumes'),
      backupKey: KEY,
      keyId: KEY_ID,
    });

    expect(readArchiveHeader(readFileSync(output)).public).toMatchObject({
      sections: ['configuration', 'packages'],
      schema: { version: 1, latestHash: 'abc' },
      unpackedBytes: 20,
    });

    await extractArchive({
      source: createReadStream(output),
      keyFor: (keyId) => (keyId === KEY_ID ? KEY : null),
      destination: restored,
    });

    expect(await readManifest(restored)).toEqual(MANIFEST);
    expect(readFileSync(path.join(restored, 'database/toc.dat'), 'utf8')).toBe('PGDMP dump');
    expect(readFileSync(path.join(restored, 'database/4711.dat.zst'), 'utf8')).toBe('rows');
    expect(
      readFileSync(path.join(restored, 'files/hub/integrations/shelly/bundle.json'), 'utf8'),
    ).toBe('{"vendor":"shelly"}');
    expect(readFileSync(path.join(restored, 'files/proxy/tls/self-signed.crt'), 'utf8')).toBe(
      'certificate',
    );
    expect(readFileSync(path.join(restored, 'files/packages/cameras/data/clip.bin'), 'utf8')).toBe(
      'clip',
    );
    expect(readFileSync(path.join(restored, 'volumes/web_data.tar'), 'utf8')).toBe('a tar');
    expect(() => readFileSync(path.join(restored, 'files/secrets/secrets-key'))).toThrow();
  });

  it('gives back hard-linked files, which tar writes as links to the first copy', async (context) => {
    const data = folder();
    const staging = folder();
    const restored = folder();
    // pnpm's way: the same files under several names. An empty one last is what made tar end twice.
    const packages = ['music', 'cameras', 'weather'];

    try {
      for (const [index, name] of packages.entries()) {
        put(path.join(data, `packages/${name}/a/index.js`), index === 2 ? '' : 'shared');
        mkdirSync(path.join(data, `packages/${name}/b`), { recursive: true });
        linkSync(
          path.join(data, `packages/${name}/a/index.js`),
          path.join(data, `packages/${name}/b/index.js`),
        );
      }
    } catch {
      context.skip();
    }

    const output = path.join(staging, 'archive.nhbk');

    await writeArchive({
      output,
      stagingDir: staging,
      manifest: MANIFEST,
      databaseDump: null,
      dataDir: data,
      folders: ['packages'],
      backupKey: KEY,
      keyId: KEY_ID,
    });
    await extractArchive({
      source: createReadStream(output),
      keyFor: () => KEY,
      destination: restored,
    });

    for (const [index, name] of packages.entries()) {
      for (const copy of ['a', 'b']) {
        expect(
          readFileSync(path.join(restored, `files/packages/${name}/${copy}/index.js`), 'utf8'),
        ).toBe(index === 2 ? '' : 'shared');
      }
    }
  });

  // mkfifo is Linux's, where the platform runs.
  it.skipIf(process.platform === 'win32')(
    'leaves out a named pipe instead of waiting on it',
    async () => {
      const data = folder();
      const staging = folder();
      const restored = folder();

      put(path.join(data, 'containers/music/state/settings.json'), '{}');
      execFileSync('mkfifo', [path.join(data, 'containers/music/state/output.pcm')]);
      // Entries after the pipe are what made tar wait.
      put(path.join(data, 'packages/music/index.js'), 'code');

      const output = path.join(staging, 'archive.nhbk');

      await writeArchive({
        output,
        stagingDir: staging,
        manifest: MANIFEST,
        databaseDump: null,
        dataDir: data,
        folders: ['containers', 'packages'],
        backupKey: KEY,
        keyId: KEY_ID,
      });
      await extractArchive({
        source: createReadStream(output),
        keyFor: () => KEY,
        destination: restored,
      });

      expect(readFileSync(path.join(restored, 'files/packages/music/index.js'), 'utf8')).toBe(
        'code',
      );
      expect(() =>
        readFileSync(path.join(restored, 'files/containers/music/state/output.pcm')),
      ).toThrow();
    },
  );
});

describe('verifyArchive', () => {
  it('finds an archive cut short or altered, and passes a whole one', async () => {
    const staging = folder();
    const output = path.join(staging, 'archive.nhbk');

    put(path.join(staging, 'data/packages/a/index.js'), 'code');
    await writeArchive({
      output,
      stagingDir: staging,
      manifest: MANIFEST,
      databaseDump: null,
      dataDir: path.join(staging, 'data'),
      folders: ['packages'],
      backupKey: KEY,
      keyId: KEY_ID,
    });

    /**
     * Reads bytes as an archive to their end.
     *
     * @param bytes - The bytes.
     * @returns Once read.
     */
    const verify = async (bytes: Buffer): Promise<void> =>
      verifyArchive({
        source: Readable.from([bytes]),
        keyFor: () => KEY,
        signal: new AbortController().signal,
      });
    const whole = readFileSync(output);
    const altered = Buffer.from(whole);

    altered.writeUInt8((whole.at(-20) ?? 0) ^ 1, whole.length - 20);

    await expect(verify(whole)).resolves.toBeUndefined();
    await expect(verify(whole.subarray(0, whole.length - 1))).rejects.toThrow(/damaged/u);
    await expect(verify(altered)).rejects.toThrow(/damaged/u);
  });

  it('comes to a fraction for files that compress', async () => {
    const staging = folder();
    const output = path.join(staging, 'archive.nhbk');

    put(path.join(staging, 'data/packages/a/index.js'), 'export const a = 1;\n'.repeat(50_000));
    await writeArchive({
      output,
      stagingDir: staging,
      manifest: MANIFEST,
      databaseDump: null,
      dataDir: path.join(staging, 'data'),
      folders: ['packages'],
      backupKey: KEY,
      keyId: KEY_ID,
    });

    expect(readFileSync(output).length).toBeLessThan(20_000);
  });
});

describe('isRestorableEntry', () => {
  it.each([
    ['manifest.json', true],
    ['database/', true],
    ['database/toc.dat', true],
    ['database/4711.dat.zst', true],
    ['database/inside/4711.dat', false],
    ['files/', true],
    ['files/hub/', true],
    ['files/hub/integrations/shelly/bundle.json', true],
    ['files/containers/zigbee2mqtt/data/configuration.yaml', true],
    ['files/proxy/tls/self-signed.key', true],
    ['files/packages/cameras/artefact/package.tgz', true],
    ['volumes/', true],
    ['volumes/web_data.tar', true],
    ['volumes/volumes.json', true],
    ['volumes/web_data/inside', false],
    ['files/secrets/secrets-key', false],
    ['files/cache/maps/1/2/3.png', false],
    ['files/hub/integrations/../../../etc/passwd', false],
    ['/etc/passwd', false],
    ['somewhere/else', false],
  ])('%s: %s', (entry, expected) => {
    expect(isRestorableEntry(entry)).toBe(expected);
  });
});
