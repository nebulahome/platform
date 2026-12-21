/**
 * A folder's archives: one that went away meanwhile is not there, one that cannot be asked about is
 * not said to be gone.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type * as Files from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openFolder } from './filesystem.js';

/** What asking about one file fails with. */
const disk = vi.hoisted(() => ({ error: null as { name: string; code: string } | null }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof Files>();

  return {
    ...real,
    stat: async (file: string): Promise<unknown> => {
      if (disk.error !== null && file.endsWith(disk.error.name)) {
        throw Object.assign(new Error(`${disk.error.code}: stat`), { code: disk.error.code });
      }

      return real.stat(file);
    },
  };
});

const FIRST = 'nebulahome-20261201T030000Z-aaaaaaaa.nhbk';
const SECOND = 'nebulahome-20261202T030000Z-bbbbbbbb.nhbk';
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'nebula-folder-'));
  writeFileSync(path.join(root, FIRST), 'sealed');
  writeFileSync(path.join(root, SECOND), 'sealed');
  disk.error = null;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('a folder', () => {
  it('lists its archives without one removed meanwhile', async () => {
    disk.error = { name: SECOND, code: 'ENOENT' };

    expect(await (await openFolder(root)).list()).toEqual([{ name: FIRST, bytes: 6 }]);
  });

  it('fails to list rather than say one is gone when the share does not answer about it', async () => {
    disk.error = { name: SECOND, code: 'EIO' };

    await expect((await openFolder(root)).list()).rejects.toThrow(/EIO/u);
  });
});
