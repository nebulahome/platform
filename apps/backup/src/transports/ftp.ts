/**
 * A location on an FTP server, plain or over TLS.
 *
 * One control connection for the session. A header is read on a connection of its own and cut
 * off after the bytes it needs: FTP has no way to ask for the start of a file only, and closing
 * the transfer early leaves a control connection in no state to be used again.
 */
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { PassThrough, pipeline, Readable, Transform, Writable } from 'node:stream';

import { Client } from 'basic-ftp';

import { errorMessage } from '@nebulahome/contracts';

import { parseArchiveName, partialNameOf } from '../domain/archive-name.js';

import { joinRemote, type ArchiveFile, type LocationSession } from './session.js';

/** An FTP location's settings, with its password in clear. */
export type FtpTarget = {
  readonly host: string;
  readonly port: number | null;
  readonly security: 'none' | 'explicit' | 'implicit';
  readonly allowSelfSigned: boolean;
  readonly path: string;
  readonly username: string;
  readonly password: string;
};

/**
 * Says what a failed secure connection or sign-in means, keeping what the server said after.
 *
 * @param stage - Which step failed.
 * @param error - What it threw.
 * @returns The error to throw instead.
 */
function signInProblem(stage: 'tls' | 'login', error: unknown): Error {
  const said = errorMessage(error);

  if (stage === 'login') {
    return new Error(`The server turned down the user or password — ${said}`, { cause: error });
  }

  return new Error(
    /certificate|self[- ]signed|CERT_/iu.test(said)
      ? `The server's certificate is not trusted; allow a self-signed one if you trust it — ${said}`
      : `The secure connection could not be set up — ${said}`,
    { cause: error },
  );
}

/**
 * Connects and logs in: the steps of `client.access` one at a time, so a refused certificate and
 * a refused password are told apart.
 *
 * @param target - Where and who.
 * @param timeoutMs - How long any step may take.
 * @returns The client.
 */
async function connect(target: FtpTarget, timeoutMs: number): Promise<Client> {
  const client = new Client(timeoutMs);
  const port = target.port ?? (target.security === 'implicit' ? 990 : 21);
  const secureOptions = {
    rejectUnauthorized: !target.allowSelfSigned,
    // TLS names a server by its host name only, never by an address.
    servername: isIP(target.host) === 0 ? target.host : undefined,
    host: target.host,
  };

  try {
    if (target.security === 'implicit') {
      await client.connectImplicitTLS(target.host, port, secureOptions);
    } else {
      await client.connect(target.host, port);
    }

    if (target.security === 'explicit') {
      await client.useTLS(secureOptions).catch((error: unknown) => {
        throw signInProblem('tls', error);
      });
    }

    // Before the login, in case the user or password holds characters outside ASCII.
    await client.sendIgnoringError('OPTS UTF8 ON');
    await client
      .login(
        target.username === '' ? 'anonymous' : target.username,
        // Only a guest signs in as anonymous: a user with an empty password sends it empty.
        target.username === '' ? 'anonymous@' : target.password,
      )
      .catch((error: unknown) => {
        throw signInProblem('login', error);
      });
    await client.useDefaultSettings();
  } catch (error: unknown) {
    client.close();

    throw error;
  }

  return client;
}

/**
 * Opens an FTP location, making its folder when it is not there.
 *
 * @param target - Where and who.
 * @param timeoutMs - How long any step may take.
 * @param onLeftover - Told when a failed upload's partial file could not be removed.
 * @returns The session.
 */
export async function openFtp(
  target: FtpTarget,
  timeoutMs: number,
  onLeftover?: (file: string, error: unknown) => void,
): Promise<LocationSession> {
  // Replaced when an aborted upload closed it, so the session can tidy up and go on.
  let client = await connect(target, timeoutMs);
  const folder = `/${joinRemote(target.path)}`;

  try {
    await client.ensureDir(folder);
  } catch (error: unknown) {
    client.close();

    throw error;
  }

  /**
   * A file's path on the server.
   *
   * @param name - The file.
   * @returns Its path in the location's folder.
   */
  const remote = (name: string): string => `${folder === '/' ? '' : folder}/${name}`;

  /**
   * The archives on the server.
   *
   * @returns Each archive's name and size.
   */
  const list = async (): Promise<ArchiveFile[]> =>
    (await client.list(folder))
      .filter((entry) => entry.isFile && parseArchiveName(entry.name) !== null)
      .map((entry) => ({ name: entry.name, bytes: entry.size }));

  /**
   * Uploads an archive under a hidden name, and renames it when whole.
   *
   * @param name - Its name.
   * @param source - Its bytes.
   * @param signal - Stops the upload, by closing the connection.
   * @returns Its size, as the server lists it.
   */
  const write = async (name: string, source: Readable, signal?: AbortSignal): Promise<number> => {
    // The listener below never hears of what happened before it.
    signal?.throwIfAborted();

    const partial = remote(partialNameOf(name));

    /** Closes the connection, which is how an upload is stopped. */
    const onAbort = (): void => {
      client.close();
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    let counted = 0;
    const counting = new Transform({
      /**
       * Counts the bytes on their way.
       *
       * @param chunk - A piece of the archive.
       * @param encoding - Unused: bytes.
       * @param callback - Passes it on.
       */
      transform(chunk: Buffer, encoding, callback): void {
        counted += chunk.length;
        callback(null, chunk);
      },
    });

    // An error on either side reaches the upload through the destroyed stream.
    pipeline(source, counting, () => undefined);

    try {
      await client.uploadFrom(counting, partial);
      await client.rename(partial, remote(name));
    } catch (error: unknown) {
      await removePartial(partial);

      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }

    const found = (await client.list(folder)).find((entry) => entry.name === name);

    if (found !== undefined && found.size > 0) {
      return found.size;
    }

    // A server whose listing has no sizes: ask for this one, else trust what was sent.
    return client.size(remote(name)).catch(() => counted);
  };

  /**
   * Removes what an upload that failed left behind, on a new connection when the old one was
   * closed to stop it.
   *
   * @param partial - The hidden name it was written under.
   */
  const removePartial = async (partial: string): Promise<void> => {
    try {
      if (client.closed) {
        client = await connect(target, timeoutMs);
      }

      await client.remove(partial, true);
    } catch (error: unknown) {
      onLeftover?.(partial, error);
    }
  };

  /**
   * Downloads an archive, or its first bytes on a connection of its own.
   *
   * @param name - Its name.
   * @param limit - How many bytes; all of them when absent.
   * @returns The bytes.
   */
  const read = async (name: string, limit?: number): Promise<Readable> => {
    const output = new PassThrough();

    if (limit === undefined) {
      // The session's own connection: the whole file, for a restore.
      void client.downloadTo(output, remote(name)).catch((error: unknown) => {
        output.destroy(error instanceof Error ? error : new Error(String(error)));
      });

      return output;
    }

    // A connection of its own, cut off once the header is in.
    const reader = await connect(target, timeoutMs);
    let received = 0;
    const sink = new Writable({
      /**
       * Keeps what is needed, and stops the transfer after.
       *
       * @param chunk - A piece of the file.
       * @param encoding - Unused: bytes.
       * @param callback - Called when done.
       */
      write(chunk: Buffer, encoding, callback): void {
        const wanted = Math.max(0, limit - received);

        if (wanted > 0) {
          output.write(chunk.subarray(0, wanted));
        }

        received += chunk.length;

        if (received >= limit) {
          output.end();
          reader.close();
        }

        callback();
      },
    });

    void reader
      .downloadTo(sink, remote(name))
      .catch((error: unknown) => {
        // Closing the connection mid-transfer is how the read stops: an error only before that.
        if (received < limit) {
          output.destroy(error instanceof Error ? error : new Error(String(error)));
        }
      })
      .finally(() => {
        output.end();
        reader.close();
      });

    return output;
  };

  /**
   * Removes an archive; nothing else.
   *
   * @param name - Its name.
   */
  const remove = async (name: string): Promise<void> => {
    if (parseArchiveName(name) === null) {
      throw new Error(`Not an archive: ${name}`);
    }

    await client.remove(remote(name));
  };

  /** Uploads a small file and removes it. */
  const probe = async (): Promise<void> => {
    const file = remote(`.nebulahome-probe-${randomUUID()}`);

    await client.uploadFrom(Readable.from(['NebulaHome checks it can write here.\n']), file);
    await client.remove(file);
  };

  /**
   * FTP has no way to ask for the room left.
   *
   * @returns Null.
   */
  const freeBytes = async (): Promise<number | null> => Promise.resolve(null);

  /**
   * Nor the size of the disk.
   *
   * @returns Null.
   */
  const totalBytes = async (): Promise<number | null> => Promise.resolve(null);

  /**
   * Disconnects.
   *
   * @returns Once disconnected.
   */
  const close = async (): Promise<void> => {
    client.close();

    return Promise.resolve();
  };

  return { list, write, read, remove, probe, freeBytes, totalBytes, close };
}
