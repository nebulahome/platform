/**
 * Staging an archive for download: copied from its location, never linked, when it is
 * not, readable by `api`, gone once released or left too long.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { LocationSession } from '../transports/session.js';

import { emptyDownloads, releaseDownload, stageDownload, sweepDownloads } from './downloads.js';

const NAME = 'nebulahome-20261201T030000Z-aaaaaaaa.nhbk';
let root = '';
let outDir = '';

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'nebula-downloads-'));
  outDir = path.join(root, 'out');
  await emptyDownloads(outDir);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * A location that can only be read through its session, as a share or an FTP server.
 *
 * @param text - What the archive holds.
 * @returns The session.
 */
function sessionHolding(text: string): LocationSession {
  return {
    read: async (): Promise<Readable> => Promise.resolve(Readable.from([Buffer.from(text)])),
  } as unknown as LocationSession;
}

describe('stageDownload', () => {
  it('copies the archive from the session, readable by api', async () => {
    const staged = await stageDownload(outDir, {
      session: sessionHolding('from the share'),
      name: NAME,
      bytes: 14,
    });

    const target = path.join(outDir, staged.token, NAME);

    expect(staged.token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(readFileSync(target, 'utf8')).toBe('from the share');
    expect(staged.bytes).toBe('from the share'.length);

    if (process.platform !== 'win32') {
      expect(statSync(target).mode & 0o777).toBe(0o644);
      expect(statSync(path.join(outDir, staged.token)).mode & 0o777).toBe(0o755);
    }
  });

  it('leaves nothing behind when the copy fails', async () => {
    const session = {
      read: async (): Promise<Readable> =>
        Promise.resolve(
          new Readable({
            read(): void {
              this.destroy(new Error('the share went away'));
            },
          }),
        ),
    } as unknown as LocationSession;

    await expect(stageDownload(outDir, { session, name: NAME, bytes: 1 })).rejects.toThrow(
      'the share went away',
    );
    expect(readdirSync(outDir)).toEqual([]);
  });
});

describe('stageDownload, of a transfer that ends early', () => {
  it('hands over nothing: the end of the bytes looked like the end of the file', async () => {
    await expect(
      stageDownload(outDir, { session: sessionHolding('half'), name: NAME, bytes: 8 }),
    ).rejects.toThrow(/sent 4 bytes of the backup instead of 8/u);
    expect(readdirSync(outDir)).toEqual([]);
  });
});

describe('releaseDownload', () => {
  it('removes the staged folder', async () => {
    const staged = await stageDownload(outDir, {
      session: sessionHolding('x'),
      name: NAME,
      // A server whose listing has no sizes.
      bytes: 0,
    });

    await releaseDownload(outDir, staged.token);

    expect(existsSync(path.join(outDir, staged.token))).toBe(false);
  });

  it('refuses a token that is a path', async () => {
    await expect(releaseDownload(outDir, '../')).rejects.toThrow(/Not a staged download/u);
    await expect(releaseDownload(outDir, '.')).rejects.toThrow(/Not a staged download/u);
    await expect(releaseDownload(outDir, 'a/b')).rejects.toThrow(/Not a staged download/u);
    expect(existsSync(outDir)).toBe(true);
  });
});

describe('sweepDownloads', () => {
  it('removes only the folders older than they may be', async () => {
    const old = path.join(outDir, 'old');
    const fresh = path.join(outDir, 'fresh');
    const now = new Date('2026-12-21T12:00:00Z');

    mkdirSync(old);
    mkdirSync(fresh);
    utimesSync(old, now, new Date(now.getTime() - 31 * 60_000));
    utimesSync(fresh, now, new Date(now.getTime() - 5 * 60_000));

    expect(await sweepDownloads(outDir, now)).toBe(1);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it('leaves one that is still being copied, however long ago it began', async () => {
    const slow = path.join(outDir, 'slow');
    const file = path.join(slow, NAME);
    const now = new Date('2026-12-21T12:00:00Z');

    mkdirSync(slow);
    writeFileSync(file, 'the first gigabytes');
    utimesSync(file, now, new Date(now.getTime() - 1000));
    utimesSync(slow, now, new Date(now.getTime() - 45 * 60_000));

    expect(await sweepDownloads(outDir, now)).toBe(0);
    expect(existsSync(file)).toBe(true);
  });
});

describe('emptyDownloads', () => {
  it('clears what an earlier start staged', async () => {
    mkdirSync(path.join(outDir, 'left-over'));

    await emptyDownloads(outDir);

    expect(existsSync(path.join(outDir, 'left-over'))).toBe(false);
    expect(existsSync(outDir)).toBe(true);
  });
});
