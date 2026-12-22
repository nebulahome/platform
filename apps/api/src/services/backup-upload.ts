/**
 * Receiving a backup file: its bytes streamed to the transfers folder, then handed to the backup
 * service, which checks it and writes it to a location. For the signed-in upload and the first
 * run's alike: one at a time between them.
 */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { FastifyInstance, FastifyRequest } from 'fastify';

import { resolveDataLayout, roomIn } from '@nebulahome/config';
import {
  BACKUP_ARCHIVE_MAGIC,
  BACKUP_METHODS,
  ConflictError,
  ValidationError,
  type BackupArchive,
} from '@nebulahome/contracts';

import type { ApiContext } from '../context.js';

import { askBackup, BACKUP_REPLIES, uploadTimeoutMs } from './backup.js';

/** How long an upload may send nothing before its place is given to another. */
const IDLE_TIMEOUT_MS = 60_000;

/** How often an upload that may lose its right to go on is asked whether it still has it. */
const RECHECK_MS = 5000;

/** What every archive starts with, as bytes. */
const MAGIC = Buffer.from(BACKUP_ARCHIVE_MAGIC, 'ascii');

/** What is received, where it goes, and who sends it. */
export type BackupUpload = {
  readonly request: FastifyRequest;
  readonly locationId: string;

  /** Its name on the owner's computer. */
  readonly fileName: string;
  readonly requestedBy: { readonly id: string; readonly username: string } | null;

  /** Whether it takes the place of one of the same name. */
  readonly isReplacing?: boolean;

  /**
   * Refuses the upload once it may no longer go on, by throwing: asked while it arrives, and once
   * more before the backup service has it. For one let in without a credential.
   */
  readonly recheck?: () => Promise<void>;
};

/** What takes uploads in. */
export type UploadReceiver = {
  /**
   * How large a backup may be uploaded now: what the configuration allows, and what this machine's
   * disk has room for - it is received here whole before it goes to its location.
   *
   * @returns The bytes.
   */
  readonly maxBytes: () => Promise<number>;

  /**
   * Writes a request's body to a file in the transfers folder, has the backup service check it and
   * write it to the location, and removes the file whatever happened.
   *
   * @param upload - See {@link BackupUpload}.
   * @returns The archive, as the catalog now knows it.
   */
  readonly receive: (upload: BackupUpload) => Promise<BackupArchive>;
};

/**
 * A refusal with an HTTP status of its own, which the error handler keeps (`http/errors.ts`).
 *
 * @param statusCode - The status: 408, 411, 413.
 * @param message - Why.
 * @returns The error to throw.
 */
function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

/**
 * Looks at an upload's first bytes and puts them back: a file that is no backup is refused before
 * gigabytes of it arrive, and while there is still a connection to say so on.
 *
 * @param body - The upload.
 * @throws {ValidationError} With `details.reason` `not-a-backup`.
 */
async function requireArchive(body: Readable): Promise<void> {
  try {
    await once(body, 'readable', { signal: AbortSignal.timeout(IDLE_TIMEOUT_MS) });
  } catch {
    throw httpError(408, 'The upload stopped arriving');
  }

  const first = body.read() as Buffer | null;

  if (first === null) {
    return;
  }

  body.unshift(first);

  // As many as came: a first piece shorter than the word itself is judged by the backup service.
  const start = first.subarray(0, MAGIC.length);

  if (!start.equals(MAGIC.subarray(0, start.length))) {
    throw new ValidationError('This is not a Nebula backup', {
      details: { reason: 'not-a-backup' },
    });
  }
}

/**
 * Passes an upload's bytes on, and fails it the moment more arrive than it declared - the stream
 * parser has no body limit of its own - or when none do for a while: nothing else ends one whose
 * sender went away without a word.
 *
 * @param declared - The `Content-Length`.
 * @returns The stream.
 */
function countingUpTo(declared: number): Transform {
  let received = 0;
  const stream = new Transform({
    /**
     * Counts a piece and passes it on.
     *
     * @param chunk - The piece.
     * @param encoding - Unused: bytes.
     * @param callback - Passes it on, or fails the upload.
     */
    transform(chunk: Buffer, encoding, callback): void {
      idle.refresh();
      received += chunk.length;
      callback(
        received > declared ? httpError(400, 'More bytes arrived than the upload declared') : null,
        chunk,
      );
    },

    /**
     * Fails an upload that stopped short of what it declared.
     *
     * @param callback - Ends the stream, or fails it.
     */
    flush(callback): void {
      callback(
        received < declared
          ? httpError(400, 'The upload stopped before the end of the file')
          : null,
      );
    },

    /**
     * Stops watching for silence.
     *
     * @param error - Why it ends, if it failed.
     * @param callback - Ends it.
     */
    destroy(error, callback): void {
      clearTimeout(idle);
      callback(error);
    },
  });
  const idle = setTimeout(() => {
    stream.destroy(httpError(408, 'The upload stopped arriving'));
  }, IDLE_TIMEOUT_MS);

  return stream;
}

/**
 * Makes the receiver both upload routes share.
 *
 * @param context - The service's collaborators.
 * @returns See {@link UploadReceiver}.
 */
export function createUploadReceiver(context: ApiContext): UploadReceiver {
  const layout = resolveDataLayout(context.config);

  /**
   * Whether an upload is being received: the backup service takes one at a time, and two side by
   * side would each be let in by a disk with room for one.
   */
  let isReceiving = false;

  /**
   * See {@link UploadReceiver.maxBytes}.
   *
   * @returns The bytes.
   */
  const maxBytes = async (): Promise<number> =>
    Math.min(
      context.config.BACKUP_UPLOAD_MAX_BYTES,
      (await roomIn(layout.root)) ?? Number.POSITIVE_INFINITY,
    );

  return {
    maxBytes,

    /**
     * See {@link UploadReceiver.receive}.
     *
     * @param upload - What is received.
     * @returns The archive.
     */
    receive: async (upload): Promise<BackupArchive> => {
      const { request, recheck } = upload;
      const declared = Number(request.headers['content-length']);

      if (!Number.isSafeInteger(declared) || declared <= 0) {
        throw httpError(411, 'An upload needs a Content-Length');
      }

      if (declared > context.config.BACKUP_UPLOAD_MAX_BYTES) {
        throw httpError(413, 'The file is larger than a backup upload may be');
      }

      if (declared > (await maxBytes())) {
        throw new ConflictError('This machine has not enough room to receive that file', {
          details: { reason: 'no-room-here' },
        });
      }

      if (isReceiving) {
        throw new ConflictError('Another backup is being uploaded', {
          details: { reason: 'busy' },
        });
      }

      isReceiving = true;

      const id = randomUUID();
      const partial = path.join(layout.transfersIn, `${id}.part`);
      const whole = path.join(layout.transfersIn, `${id}.nhbk`);
      const body = request.body as Readable;
      const watch =
        recheck === undefined
          ? undefined
          : setInterval(() => {
              recheck().catch((error: unknown) => {
                body.destroy(error instanceof Error ? error : new Error(String(error)));
              });
            }, RECHECK_MS);

      try {
        await requireArchive(body);
        await mkdir(layout.transfersIn, { recursive: true });
        await pipeline(body, countingUpTo(declared), createWriteStream(partial, { flags: 'wx' }));
        await rename(partial, whole);
        await recheck?.();

        return await askBackup(
          { bus: context.bus, traceId: request.traceId },
          BACKUP_METHODS.ingestUpload,
          {
            locationId: upload.locationId,
            fileName: upload.fileName,
            tempName: `${id}.nhbk`,
            isReplacing: upload.isReplacing ?? false,
            requestedBy: upload.requestedBy,
          },
          BACKUP_REPLIES.archive,
          uploadTimeoutMs(declared),
        );
      } finally {
        clearInterval(watch);
        isReceiving = false;
        await rm(partial, { force: true });
        await rm(whole, { force: true });
      }
    },
  };
}

/**
 * Registers routes whose body is a file, streamed: a scope of its own takes it as it comes, where
 * the rest of the API parses JSON within the body limit.
 *
 * @param server - The server.
 * @param register - Defines them, on the scope it is given.
 */
export function registerUploadScope(
  server: FastifyInstance,
  register: (scope: FastifyInstance) => void,
): void {
  void server.register((scope, options, done) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('application/octet-stream', (request, payload, parsed) => {
      parsed(null, payload);
    });
    register(scope);
    done();
  });
}
