/**
 * The backup key: what every archive is encrypted with.
 *
 * Generated on the service's first start - the installation's first - into `secrets/` of the data
 * directory, mode 0600, and never generated again while the file is there (ARCHITECTURE.md 14,
 * "The instance keys"). `NEBULA_BACKUP_KEY` in the environment takes precedence, as it does for
 * every instance key. The owner downloads the file from the Backup page: without it, an archive
 * on another machine opens nothing.
 *
 * A restore may make another installation's key this one's. The key it takes the place of stays beside
 * it, under its id: the archives made until then - the safety backup taken a moment before, which is
 * the way back, first of all - open with nothing else.
 *
 * The key's id is a hash of the key, so an archive can say which key it needs without saying
 * anything about the key.
 */
import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { backupKeyFileSchema, type BackupKeyFile } from '@nebulahome/contracts';

/** The key file's name in `secrets/`. */
export const BACKUP_KEY_FILE = 'backup-key.json';

/** What a key the installation had before is called: its id in place. */
const FORMER_KEY_FILE = /^backup-key-[0-9a-f]{32}\.json$/u;

/** The installation's backup key, and where it came from. */
export type BackupKey = {
  readonly key: Buffer;
  readonly keyId: string;
  readonly source: 'file' | 'environment';
  readonly createdAt: Date | null;

  /** The file the owner downloads. */
  readonly file: BackupKeyFile;
};

/**
 * The id of a key: the first half of a hash of it, which says which key without saying anything
 * about it.
 *
 * @param key - The key.
 * @returns 32 hex characters.
 */
export function keyIdOf(key: Buffer): string {
  return createHash('sha256')
    .update('nebulahome-backup-key-id\0')
    .update(key)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Writes a key as its file.
 *
 * @param key - The key.
 * @param createdAt - When it was made.
 * @returns The file's contents.
 */
export function keyFileOf(key: Buffer, createdAt: Date): BackupKeyFile {
  return {
    format: 'nebulahome-backup-key',
    version: 1,
    keyId: keyIdOf(key),
    key: key.toString('hex'),
    createdAt: createdAt.toISOString(),
  };
}

/**
 * Reads a key file, as the owner uploads it or as it is on disk.
 *
 * @param text - The file's text.
 * @returns The file.
 * @throws {Error} When it is not a key file, or its id does not belong to its key.
 */
export function parseKeyFile(text: string): BackupKeyFile {
  const parsed = backupKeyFileSchema.safeParse(JSON.parse(text));

  if (!parsed.success) {
    throw new Error('Not a NebulaHome backup key file');
  }

  if (keyIdOf(Buffer.from(parsed.data.key, 'hex')) !== parsed.data.keyId) {
    throw new Error('The backup key file is damaged: its id does not match its key');
  }

  return parsed.data;
}

/**
 * Writes a key file, whole or not at all.
 *
 * @param secretsDir - The data directory's `secrets/`.
 * @param file - The file.
 * @param name - What it is called: the installation's own key, when absent.
 */
export async function writeKeyFile(
  secretsDir: string,
  file: BackupKeyFile,
  name: string = BACKUP_KEY_FILE,
): Promise<void> {
  await mkdir(secretsDir, { recursive: true, mode: 0o700 });

  const target = path.join(secretsDir, name);
  const partial = `${target}.partial`;

  await writeFile(partial, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
  await chmod(partial, 0o600);
  await rename(partial, target);
}

/**
 * Keeps a key the installation is about to lose, for the archives made with it.
 *
 * @param secretsDir - The data directory's `secrets/`.
 * @param file - The key's file.
 */
export async function keepFormerKey(secretsDir: string, file: BackupKeyFile): Promise<void> {
  await writeKeyFile(secretsDir, file, `backup-key-${file.keyId}.json`);
}

/**
 * Reads the keys the installation had before.
 *
 * @param secretsDir - The data directory's `secrets/`.
 * @returns Each key by its id; a file that is damaged is left out.
 */
export async function loadFormerKeys(secretsDir: string): Promise<Map<string, Buffer>> {
  const keys = new Map<string, Buffer>();

  for (const name of await readdir(secretsDir).catch(() => [])) {
    if (FORMER_KEY_FILE.test(name)) {
      try {
        // eslint-disable-next-line no-await-in-loop -- one or two small files.
        const file = parseKeyFile(await readFile(path.join(secretsDir, name), 'utf8'));

        keys.set(file.keyId, Buffer.from(file.key, 'hex'));
      } catch {
        // Its archives ask for its key file, as they would without it.
      }
    }
  }

  return keys;
}

/**
 * Loads the backup key, making it on the first start.
 *
 * @param options - Where the file is, and the environment's key if it gives one.
 * @param options.secretsDir - The data directory's `secrets/`.
 * @param options.environmentKey - `NEBULA_BACKUP_KEY`, when set.
 * @param options.now - The clock, for a new key's date.
 * @returns The key.
 */
export async function loadBackupKey(options: {
  readonly secretsDir: string;
  readonly environmentKey?: string | undefined;
  readonly now: () => Date;
}): Promise<BackupKey & { readonly isNew: boolean }> {
  if (options.environmentKey !== undefined) {
    const key = Buffer.from(options.environmentKey, 'hex');

    return {
      key,
      keyId: keyIdOf(key),
      source: 'environment',
      createdAt: null,
      file: keyFileOf(key, new Date(0)),
      isNew: false,
    };
  }

  const target = path.join(options.secretsDir, BACKUP_KEY_FILE);

  try {
    const file = parseKeyFile(await readFile(target, 'utf8'));

    return {
      key: Buffer.from(file.key, 'hex'),
      keyId: file.keyId,
      source: 'file',
      createdAt: new Date(file.createdAt),
      file,
      isNew: false,
    };
  } catch (error: unknown) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }

  const file = keyFileOf(randomBytes(32), options.now());

  await writeKeyFile(options.secretsDir, file);

  return {
    key: Buffer.from(file.key, 'hex'),
    keyId: file.keyId,
    source: 'file',
    createdAt: new Date(file.createdAt),
    file,
    isNew: true,
  };
}
