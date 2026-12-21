/**
 * Staging an archive for download: the backup service copies it to `cache/transfers/out/<token>/`,
 * which `api` - a different user - streams from, and removes the folder once it is sent.
 *
 * It is always a copy, read once from the location's session: a link to an archive of this
 * machine would share its mode, and `api` reading it would leave the original readable by every
 * user (it is 0600, root's). A folder left behind - an abandoned download, a crash - is swept by
 * age, and the whole folder emptied when the service starts.
 */
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { UpstreamError } from '@nebulahome/contracts';

import { COPY_PIECE_BYTES, type LocationSession } from '../transports/session.js';

/** How old a staged download may get before it is swept. */
export const DOWNLOAD_MAX_AGE_MS = 30 * 60 * 1000;

/** How often the staging folder is swept. */
export const DOWNLOAD_SWEEP_MS = 5 * 60 * 1000;

/** The folder's mode: `api` has to enter it. */
const FOLDER_MODE = 0o755;

/** The file's mode: `api` has to read it. It is encrypted, and its header is plain by design. */
const FILE_MODE = 0o644;

/** A download, staged. */
export type StagedDownload = {
  /** The staging folder's name: what `release` takes. */
  readonly token: string;
  readonly fileName: string;
  readonly bytes: number;
};

/**
 * Empties the staging folder, making it when it is not there: nothing staged before a start is
 * still wanted, and the owner of what is staged is gone.
 *
 * @param outDir - The folder.
 */
export async function emptyDownloads(outDir: string): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true, mode: FOLDER_MODE });
  await chmod(outDir, FOLDER_MODE);
}

/**
 * The folder a token names, which is always inside the staging folder.
 *
 * @param outDir - The staging folder.
 * @param token - What the caller says.
 * @returns The folder.
 * @throws {Error} When the token is not a name of one folder.
 */
function folderOf(outDir: string, token: string): string {
  const folder = path.resolve(outDir, token);

  if (path.dirname(folder) !== path.resolve(outDir)) {
    throw new Error('Not a staged download');
  }

  return folder;
}

/**
 * Stages an archive.
 *
 * @param outDir - The staging folder.
 * @param archive - Which archive, and where it is.
 * @param archive.session - Its location, open.
 * @param archive.name - Its name.
 * @param archive.bytes - Its size as the location lists it; zero when it does not say.
 * @returns The token, the file's name and size.
 * @throws {UpstreamError} When the location sent less of it: a server that ends a transfer early
 * says so after the last byte, which looks like the end of the file.
 */
export async function stageDownload(
  outDir: string,
  archive: { readonly session: LocationSession; readonly name: string; readonly bytes: number },
): Promise<StagedDownload> {
  const token = randomBytes(32).toString('base64url');
  const folder = folderOf(outDir, token);
  const target = path.join(folder, archive.name);

  await mkdir(folder, { recursive: true, mode: FOLDER_MODE });

  try {
    await chmod(folder, FOLDER_MODE);
    await pipeline(
      await archive.session.read(archive.name),
      createWriteStream(target, { mode: FILE_MODE, highWaterMark: COPY_PIECE_BYTES }),
    );
    await chmod(target, FILE_MODE);

    const bytes = (await stat(target)).size;

    if (archive.bytes > 0 && bytes !== archive.bytes) {
      throw new UpstreamError(
        `The location sent ${String(bytes)} bytes of the backup instead of ${String(archive.bytes)}: try again`,
      );
    }

    return { token, fileName: archive.name, bytes };
  } catch (error: unknown) {
    await rm(folder, { recursive: true, force: true });

    throw error;
  }
}

/**
 * Removes a staged download.
 *
 * @param outDir - The staging folder.
 * @param token - Which one.
 */
export async function releaseDownload(outDir: string, token: string): Promise<void> {
  await rm(folderOf(outDir, token), { recursive: true, force: true });
}

/**
 * Removes the staged downloads that are older than they may be.
 *
 * @param outDir - The staging folder.
 * @param now - The moment.
 * @param maxAgeMs - How old one may be.
 * @returns How many were removed.
 */
export async function sweepDownloads(
  outDir: string,
  now: Date,
  maxAgeMs: number = DOWNLOAD_MAX_AGE_MS,
): Promise<number> {
  let swept = 0;

  for (const entry of await readdir(outDir).catch(() => [])) {
    const folder = path.join(outDir, entry);
    let lastWrite = 0;

    // The file's own time, not only its folder's: one still being copied is not left behind,
    // however long it takes.
    // eslint-disable-next-line no-await-in-loop -- a handful of folders.
    for (const name of ['.', ...(await readdir(folder).catch(() => []))]) {
      // eslint-disable-next-line no-await-in-loop -- as above, of one file.
      const info = await stat(path.join(folder, name)).catch(() => null);

      lastWrite = Math.max(lastWrite, info?.mtimeMs ?? 0);
    }

    if (lastWrite > 0 && now.getTime() - lastWrite > maxAgeMs) {
      // eslint-disable-next-line no-await-in-loop -- as above.
      await rm(folder, { recursive: true, force: true });
      swept += 1;
    }
  }

  return swept;
}
