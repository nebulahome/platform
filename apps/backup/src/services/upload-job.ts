/**
 * Taking in an archive the owner uploaded from their computer: `api` received the bytes into
 * `cache/transfers/in/`, and this reads what the file is, checks it fits, and writes it to the
 * location like a backup would - whole or not at all - and keeps it, because it was brought here
 * on purpose.
 *
 * One made with this installation's key is read to its end first: a file cut short on its way to
 * that computer is found out now, not on the day it is needed. Another key's cannot be, without it.
 *
 * The file in `transfers/in/` is `api`'s to remove, whatever happens here.
 */
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';

import { ConflictError, ValidationError, type BackupPhase } from '@nebulahome/contracts';

import { verifyArchive } from '../archive/archive.js';
import {
  headerFactsOf,
  readHead,
  startsLikeArchive,
  type HeaderFacts,
} from '../archive/header-facts.js';
import { MAX_HEADER_LENGTH } from '../archive/stream-cipher.js';
import { archiveNameFor, parseArchiveName } from '../domain/archive-name.js';
import {
  readArchives,
  upsertArchive,
  writeLocationSpace,
  type StoredArchive,
  type StoredLocation,
} from '../persistence/backup-store.js';
import { openLocation, targetOf, type OpenDependencies } from '../transports/open-location.js';
import { COPY_PIECE_BYTES } from '../transports/session.js';

import { unpluggedProblem, type CatalogContext } from './catalog.js';

/** What an upload needs from the service around it. */
export type UploadContext = CatalogContext & {
  /** Where `api` puts what it received: `cache/transfers/in/`. */
  readonly transfersIn: string;

  /** The installation's backup key, whose id the catalog's context has. */
  readonly backupKey: Buffer;
  readonly open: OpenDependencies;

  /** Says what the run is doing, for the status. */
  readonly progress: (phase: BackupPhase, bytesDone?: number, bytesTotal?: number | null) => void;
  readonly signal: AbortSignal;
};

/**
 * Where an uploaded file is: inside the transfers folder, whatever its name says.
 *
 * @param transfersIn - The folder.
 * @param tempName - The name `api` gave it.
 * @returns Its path.
 * @throws {ValidationError} With `details.reason` `unreadable` when the name is not one file there.
 */
function uploadedFile(transfersIn: string, tempName: string): string {
  const file = path.resolve(transfersIn, tempName);

  if (path.dirname(file) !== path.resolve(transfersIn)) {
    throw new ValidationError('The uploaded file cannot be found', {
      details: { reason: 'unreadable' },
    });
  }

  return file;
}

/**
 * Reads the header of the uploaded file.
 *
 * @param file - Its path.
 * @returns What the header says.
 * @throws {ValidationError} With `details.reason` `not-a-backup` for a file that is not an
 * archive, and `unreadable` for one cut short or damaged.
 */
async function readUploaded(file: string): Promise<HeaderFacts> {
  let head: Buffer;

  try {
    head = await readHead(createReadStream(file, { start: 0, end: MAX_HEADER_LENGTH - 1 }));
  } catch (error: unknown) {
    throw new ValidationError('The uploaded file cannot be read', {
      cause: error,
      details: { reason: 'unreadable' },
    });
  }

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
 * Reads an uploaded archive of this installation to its end.
 *
 * @param context - See {@link UploadContext}.
 * @param file - Its path.
 * @throws {ValidationError} With `details.reason` `unreadable` when it is damaged or cut short.
 */
async function verifyUploaded(context: UploadContext, file: string): Promise<void> {
  try {
    await verifyArchive({
      source: createReadStream(file, { highWaterMark: COPY_PIECE_BYTES }),
      /**
       * The one key it is read with: whose archive it is was asked before.
       *
       * @returns The key.
       */
      keyFor: () => context.backupKey,
      signal: context.signal,
    });
  } catch (error: unknown) {
    if (context.signal.aborted) {
      throw error;
    }

    throw new ValidationError('The backup is damaged or cut short', {
      cause: error,
      details: { reason: 'unreadable' },
    });
  }
}

/**
 * Writes an uploaded archive to a location and notes it in the catalog, kept.
 *
 * @param context - See {@link UploadContext}.
 * @param location - Where it goes.
 * @param upload - What `api` received.
 * @param upload.fileName - Its name on the owner's computer.
 * @param upload.tempName - Its name in the transfers folder.
 * @returns The archive as the catalog now has it.
 * @throws {ValidationError} When it is not an archive (`not-a-backup`) or cannot be read
 * (`unreadable`).
 * @throws {ConflictError} When the location has it (`exists`) or no room for it (`no-room`), or
 * looks unplugged (`disconnected`).
 */
export async function ingestArchive(
  context: UploadContext,
  location: StoredLocation,
  upload: { readonly fileName: string; readonly tempName: string },
): Promise<StoredArchive> {
  const file = uploadedFile(context.transfersIn, upload.tempName);

  context.progress('verifying');

  const facts = await readUploaded(file);

  if (facts.keyId === context.keyId) {
    await verifyUploaded(context, file);
  }

  const bytes = (await stat(file)).size;
  // The owner's own name when it is ours, else one made from when the archive was made.
  const name =
    parseArchiveName(upload.fileName) === null
      ? archiveNameFor(randomUUID(), facts.madeAt)
      : upload.fileName;
  const session = await openLocation(targetOf(location, context.secretsKey), context.open);

  try {
    const [catalog, listed] = await Promise.all([
      readArchives(context.db, location.id),
      session.list(),
    ]);

    if (catalog.some((row) => row.name === name) || listed.some((each) => each.name === name)) {
      throw new ConflictError('That backup is already in this location', {
        details: { reason: 'exists' },
      });
    }

    const unplugged = unpluggedProblem(location, listed.length, catalog.length);

    if (unplugged !== null) {
      throw new ConflictError(unplugged, { details: { reason: 'disconnected' } });
    }

    const free = await session.freeBytes();

    if (free !== null && free < bytes) {
      throw new ConflictError('There is not enough room in this location for that backup', {
        details: { reason: 'no-room', freeBytes: free, bytes },
      });
    }

    context.progress('uploading', 0, bytes);

    const written = await session.write(
      name,
      createReadStream(file, { highWaterMark: COPY_PIECE_BYTES }),
      context.signal,
    );

    // It is only kept on the word of a copy that arrived whole.
    if (written !== bytes) {
      await session.remove(name).catch(() => undefined);

      throw new Error(
        `The location holds ${String(written)} bytes of the backup instead of ${String(bytes)}: it was not written whole`,
      );
    }

    context.progress('uploading', bytes, bytes);

    const row: StoredArchive = {
      locationId: location.id,
      name,
      bytes,
      isReadable: true,
      // Brought here on purpose: retention leaves it alone until the owner says otherwise.
      isKept: true,
      ...facts,
    };

    await upsertArchive(context.db, row);
    await writeLocationSpace(
      context.db,
      location.id,
      { freeBytes: await session.freeBytes(), totalBytes: await session.totalBytes() },
      context.now(),
    ).catch((error: unknown) => {
      context.logger.warn({ location: location.name, err: error }, 'Could not note the room left');
    });

    return row;
  } finally {
    await session.close();
  }
}
