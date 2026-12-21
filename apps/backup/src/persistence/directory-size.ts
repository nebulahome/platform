/**
 * How much a folder's files take, counted one folder at a time, the files of each together.
 *
 * What it counts is what `core`'s disk count does (apps/core/src/persistence/disk-usage.ts): links
 * are not followed, and a folder that is not there - or may not be read - counts as empty.
 */
import type { Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Lists a folder, or nothing when it cannot be read.
 *
 * @param path - The folder.
 * @returns Its entries.
 */
async function entriesOf(path: string): Promise<Dirent[]> {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch {
    return [];
  }
}

/**
 * Adds up every file under a folder.
 *
 * @param path - The folder.
 * @returns The bytes its files take.
 */
export async function directorySize(path: string): Promise<number> {
  let total = 0;
  const pending = [path];

  while (pending.length > 0) {
    const current = pending.pop();

    if (current === undefined) {
      break;
    }

    const files: string[] = [];

    // eslint-disable-next-line no-await-in-loop -- one folder at a time, as core counts.
    for (const entry of await entriesOf(current)) {
      const child = join(current, entry.name);

      if (entry.isDirectory()) {
        pending.push(child);
      } else if (entry.isFile()) {
        files.push(child);
      }
    }

    // eslint-disable-next-line no-await-in-loop -- as above.
    const sizes = await Promise.all(
      files.map(async (file) => (await lstat(file).catch(() => ({ size: 0 }))).size),
    );

    total += sizes.reduce((sum, size) => sum + size, 0);
  }

  return total;
}
