/**
 * What an archive's plain header says, and whether this machine could restore it.
 *
 * The header is readable without the key: when it was made, which parts, by which version, with
 * which key. The catalog stores those facts so a location's list needs no reading of the
 * location, and {@link restorabilityOf} turns the stored facts into the answer the list shows.
 */
import type { Readable } from 'node:stream';

import {
  BACKUP_ARCHIVE_MAGIC,
  BACKUP_SECTIONS,
  ValidationError,
  type ARCHIVE_RESTORABILITY,
  type BackupSection,
} from '@nebulahome/contracts';

import { MAX_HEADER_LENGTH, readArchiveHeader } from './stream-cipher.js';

/** What the header of an archive says. */
export type HeaderFacts = {
  /** The backup key's id: 32 hex characters. */
  readonly keyId: string;

  /** When it was made, as it says itself. */
  readonly madeAt: Date;
  readonly sections: readonly BackupSection[];
  readonly platformVersion: string | null;
  readonly schemaVersion: number | null;
  readonly schemaHash: string | null;
  readonly timescaledbVersion: string | null;

  /** What it takes on disk once opened; null when it does not say. */
  readonly unpackedBytes: number | null;
};

/** How an archive can be restored here: the answer a location's list shows. */
export type Restorability = (typeof ARCHIVE_RESTORABILITY)[number];

/** The facts a catalog row stores, enough to tell if the archive could be restored. */
export type StoredFacts = {
  readonly isReadable: boolean;
  readonly keyId: string | null;
  readonly schemaVersion: number | null;
  readonly schemaHash: string | null;
  readonly timescaledbVersion: string | null;
};

/** What this machine is, to compare an archive with. */
export type RestoreContext = {
  /** The database schema this server runs. */
  readonly schema: { readonly version: number; readonly latestHash: string | null };

  /**
   * Whether this installation has a backup key.
   *
   * @param keyId - The key's id.
   * @returns True when an archive made with it opens here.
   */
  readonly hasKey: (keyId: string) => boolean;

  /**
   * Whether this server can install a TimescaleDB version.
   *
   * @param version - The version, or null for an archive without one.
   * @returns True when it can.
   */
  readonly canInstallTimescale: (version: string | null) => Promise<boolean>;
};

/** What every archive starts with, as bytes. */
const MAGIC = Buffer.from(BACKUP_ARCHIVE_MAGIC, 'ascii');

/**
 * Whether bytes begin like an archive: with its first word, or with the start of it when they
 * are fewer than that.
 *
 * @param bytes - The first bytes of a file.
 * @returns False for a file that is not an archive, whatever else it is.
 */
export function startsLikeArchive(bytes: Buffer): boolean {
  return MAGIC.subarray(0, bytes.length).equals(bytes.subarray(0, MAGIC.length));
}

/**
 * Reads the first bytes of a stream, and lets it go.
 *
 * @param stream - A file, or its first bytes.
 * @param limit - How many bytes at most.
 * @returns What was read.
 */
export async function readHead(
  stream: Readable,
  limit: number = MAX_HEADER_LENGTH,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let length = 0;

  try {
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk as Buffer));
      length += (chunk as Buffer).length;

      if (length >= limit) {
        break;
      }
    }
  } finally {
    stream.destroy();
  }

  return Buffer.concat(chunks).subarray(0, limit);
}

/**
 * Reads the facts out of an archive's first bytes.
 *
 * @param bytes - The first bytes of an archive: all of its header.
 * @returns What the header says.
 * @throws {Error} When they are not a whole header of an archive, or it lacks when it was made.
 */
export function headerFactsOf(bytes: Buffer): HeaderFacts {
  const header = readArchiveHeader(bytes);
  const publicData = header.public as {
    createdAt?: unknown;
    sections?: unknown;
    platformVersion?: unknown;
    schema?: { version?: unknown; latestHash?: unknown } | null;
    timescaledbVersion?: unknown;
    unpackedBytes?: unknown;
  };
  const madeAt = new Date(typeof publicData.createdAt === 'string' ? publicData.createdAt : NaN);

  if (Number.isNaN(madeAt.getTime())) {
    throw new Error('The backup header does not say when it was made');
  }

  return {
    keyId: header.keyId,
    madeAt,
    sections: Array.isArray(publicData.sections)
      ? BACKUP_SECTIONS.filter((section) => (publicData.sections as unknown[]).includes(section))
      : [],
    platformVersion:
      typeof publicData.platformVersion === 'string' ? publicData.platformVersion : null,
    schemaVersion:
      typeof publicData.schema?.version === 'number' ? publicData.schema.version : null,
    schemaHash:
      typeof publicData.schema?.latestHash === 'string' ? publicData.schema.latestHash : null,
    timescaledbVersion:
      typeof publicData.timescaledbVersion === 'string' ? publicData.timescaledbVersion : null,
    unpackedBytes: typeof publicData.unpackedBytes === 'number' ? publicData.unpackedBytes : null,
  };
}

/**
 * Reads the facts of a file somebody chose, which may be anything.
 *
 * @param head - Its first bytes.
 * @returns What its header says.
 * @throws {ValidationError} With `details.reason` `not-a-backup` for a file that is not an
 * archive, and `unreadable` for one cut short or damaged.
 */
export function chosenFileFacts(head: Buffer): HeaderFacts {
  // One that starts otherwise is not ours at all; one that is cut short is damaged.
  if (!startsLikeArchive(head)) {
    throw new ValidationError('This is not a Nebula backup', {
      details: { reason: 'not-a-backup' },
    });
  }

  try {
    return headerFactsOf(head);
  } catch (error: unknown) {
    throw new ValidationError('The backup is damaged: its header cannot be read', {
      cause: error,
      details: { reason: 'unreadable' },
    });
  }
}

/**
 * Says whether an archive could be restored here, from the facts stored about it.
 *
 * In this order, as each blocks the next: a header that could not be read; a database schema
 * other than this server's; a TimescaleDB this server cannot install; a backup key this
 * installation does not have (which a restore asks the key file for).
 *
 * @param facts - What the catalog stores.
 * @param context - What this machine is.
 * @returns Whether, and if not why.
 */
export async function restorabilityOf(
  facts: StoredFacts,
  context: RestoreContext,
): Promise<Restorability> {
  if (!facts.isReadable) {
    return 'unreadable';
  }

  if (
    facts.schemaVersion !== context.schema.version ||
    facts.schemaHash !== context.schema.latestHash
  ) {
    return 'schema-mismatch';
  }

  if (!(await context.canInstallTimescale(facts.timescaledbVersion))) {
    return 'timescale-mismatch';
  }

  return facts.keyId !== null && context.hasKey(facts.keyId) ? 'ok' : 'needs-key';
}
