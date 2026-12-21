/**
 * How much may be written to the data volume before it has to be refused.
 *
 * A backup coming in or going out is gigabytes, and the disk it passes through mostly holds the
 * database too, which stops when it cannot write: whoever is about to write one asks here first.
 */
import { statfs } from 'node:fs/promises';

/** What is always left free on the data volume: enough for the database to go on writing. */
export const DATA_ROOM_KEPT_BYTES = 512 * 1024 * 1024;

/**
 * How many bytes may still be written to a folder's file system.
 *
 * @param directory - The folder, which must exist.
 * @param keptBytes - What has to stay free after.
 * @returns The bytes, never less than zero; null when the file system cannot say.
 */
export async function roomIn(
  directory: string,
  keptBytes: number = DATA_ROOM_KEPT_BYTES,
): Promise<number | null> {
  const info = await statfs(directory).catch(() => null);

  return info === null ? null : Math.max(0, info.bavail * info.bsize - keptBytes);
}
