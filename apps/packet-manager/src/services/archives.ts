/**
 * The archives of releases: downloaded, checked, and kept until they are installed.
 *
 * An archive is a GitHub release asset, fetched over HTTPS - following GitHub's redirect to where it
 * keeps the bytes - or a file of one of the platform's local folders (`file:`, which only the
 * packet-manager itself names: the indexes take HTTPS alone). Either is copied to a file, its
 * SHA-256 and its size counted as it arrives. Only an archive whose size and digest are the index's
 * is handed out; any other is deleted and refused, naming the two digests.
 *
 * It is kept between the question and the install: what a release holds is read out of its archive
 * for the owner's trust, and the install that follows takes the same file. And it is downloaded
 * before the install's turn comes, so that a slow download holds up nothing that waits behind it.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { ValidationError, type PackageArtifact } from '@nebulahome/contracts';

/** What downloading needs. */
export type DownloadOptions = {
  readonly fetch?: typeof fetch;
  readonly timeoutMs: number;

  /** Reads release assets of private GitHub repositories through GitHub's API. */
  readonly githubToken?: string | undefined;
};

/** A GitHub release asset's public address: owner, repository, tag, file. */
const RELEASE_ASSET =
  /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/([^/?#]+)$/u;

/**
 * A private GitHub release asset, read through GitHub's API: its public address answers 404 to
 * anyone, token or not. The token goes to api.github.com only, never to the host GitHub
 * redirects to for the bytes.
 *
 * @param url - The asset's public address.
 * @param token - A token that may read the repository's contents.
 * @param options - The HTTP client and how long it may take.
 * @returns The response with the bytes, or undefined when the address is not a release asset.
 * @throws {Error} When GitHub has no such release or asset, or refuses the token.
 */
async function githubAsset(
  url: string,
  token: string,
  options: DownloadOptions,
): Promise<Response | undefined> {
  const match = RELEASE_ASSET.exec(url);

  if (match === null) {
    return undefined;
  }

  const [, owner = '', repo = '', tag = '', name = ''] = match;
  const call = options.fetch ?? globalThis.fetch;
  const signal = AbortSignal.timeout(options.timeoutMs);
  const headers = { authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' };
  const release = await call(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${tag}`, {
    headers: { ...headers, accept: 'application/vnd.github+json' },
    signal,
  });

  if (!release.ok) {
    throw new Error(
      `GitHub answered HTTP ${String(release.status)} for the release ${decodeURIComponent(tag)} of ${owner}/${repo}: the token cannot read it, or it does not exist`,
    );
  }

  const { assets } = z
    .object({ assets: z.array(z.object({ name: z.string(), url: z.url() })) })
    .parse(await release.json());
  const asset = assets.find((each) => each.name === decodeURIComponent(name));

  if (asset === undefined) {
    throw new Error(
      `The release ${decodeURIComponent(tag)} of ${owner}/${repo} has no ${decodeURIComponent(name)}`,
    );
  }

  const answer = await call(asset.url, {
    headers: { ...headers, accept: 'application/octet-stream' },
    redirect: 'manual',
    signal,
  });
  const location = answer.headers.get('location');

  return answer.status >= 300 && answer.status < 400 && location !== null
    ? call(location, { redirect: 'follow', signal })
    : answer;
}

/**
 * The bytes of an archive: a local file's, or what its address answers.
 *
 * @param artifact - Where it is.
 * @param options - The HTTP client and how long it may take.
 * @returns A stream of its bytes.
 * @throws {Error} When it cannot be downloaded.
 */
async function bytesOf(artifact: PackageArtifact, options: DownloadOptions): Promise<Readable> {
  if (artifact.url.startsWith('file:')) {
    return createReadStream(fileURLToPath(artifact.url));
  }

  const response =
    (options.githubToken === undefined
      ? undefined
      : await githubAsset(artifact.url, options.githubToken, options)) ??
    (await (options.fetch ?? globalThis.fetch)(artifact.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(options.timeoutMs),
    }));

  if (!response.ok || response.body === null) {
    throw new Error(`The archive answered HTTP ${String(response.status)}: ${artifact.url}`);
  }

  return Readable.fromWeb(response.body as WebReadableStream<Uint8Array>);
}

/**
 * Downloads an archive to a file, checking its size and digest.
 *
 * @param artifact - Where it is, how large, its SHA-256.
 * @param file - Where it goes.
 * @param options - The HTTP client and how long it may take.
 * @returns Once it is there and checked.
 * @throws {ValidationError} When it is larger than said, or its size or digest differ.
 * @throws {Error} When it cannot be downloaded.
 */
async function downloadArtifact(
  artifact: PackageArtifact,
  file: string,
  options: DownloadOptions,
): Promise<void> {
  const source = await bytesOf(artifact, options);
  const hash = createHash('sha256');
  let size = 0;
  const counter = new Transform({
    /**
     * Counts and hashes a chunk, refusing one past the size said.
     *
     * @param chunk - The bytes.
     * @param encoding - Ignored.
     * @param done - Called with the chunk, or an error.
     */
    transform(chunk: Buffer, encoding, done): void {
      size += chunk.length;

      if (size > artifact.size) {
        done(
          new ValidationError(
            `The archive is larger than the index says: ${String(artifact.size)} bytes`,
          ),
        );

        return;
      }

      hash.update(chunk);
      done(null, chunk);
    },
  });

  try {
    await pipeline(source, counter, createWriteStream(file));
  } catch (error: unknown) {
    await rm(file, { force: true });

    throw error;
  }

  const digest = hash.digest('hex');

  if (size !== artifact.size || digest !== artifact.sha256) {
    await rm(file, { force: true });

    throw new ValidationError('The archive is not the one the index names', {
      details: {
        url: artifact.url,
        size,
        expectedSize: artifact.size,
        digest,
        expected: artifact.sha256,
      },
    });
  }
}

/**
 * The SHA-256 of a file.
 *
 * @param file - The file.
 * @returns It in hex, or null when there is no such file.
 */
async function digestOf(file: string): Promise<string | null> {
  const hash = createHash('sha256');

  try {
    await pipeline(createReadStream(file), hash);
  } catch {
    return null;
  }

  return hash.digest('hex');
}

/** The archives downloaded and not installed yet, one file per digest. */
export class ArchiveStore {
  readonly #folder: string;
  readonly #options: DownloadOptions;
  readonly #downloads = new Map<string, Promise<string>>();

  /**
   * Makes the store; its folder is made with the first archive.
   *
   * @param folder - Where the archives are kept: under the cache, as they can be fetched again.
   * @param options - The HTTP client and how long a download may take.
   */
  public constructor(folder: string, options: DownloadOptions) {
    this.#folder = folder;
    this.#options = options;
  }

  /**
   * An archive's file: the one kept, or downloaded now. Asked twice at once, it is downloaded once.
   *
   * @param artifact - Where it is, how large, its SHA-256.
   * @returns The file, checked.
   * @throws {ValidationError} When what was downloaded is not the archive the index names.
   * @throws {Error} When it cannot be downloaded.
   */
  public async fetch(artifact: PackageArtifact): Promise<string> {
    const running = this.#downloads.get(artifact.sha256);

    if (running !== undefined) {
      return running;
    }

    const download = this.#fetch(artifact).finally(() => {
      this.#downloads.delete(artifact.sha256);
    });

    this.#downloads.set(artifact.sha256, download);

    return download;
  }

  /**
   * Deletes an archive, once installed or refused.
   *
   * @param artifact - Which.
   */
  public async discard(artifact: PackageArtifact): Promise<void> {
    await rm(this.#fileOf(artifact), { force: true });
  }

  /** Deletes every archive: at start, those of installs nobody went on with. */
  public async clear(): Promise<void> {
    await rm(this.#folder, { recursive: true, force: true });
  }

  /**
   * See {@link fetch}.
   *
   * @param artifact - The archive.
   * @returns The file.
   */
  async #fetch(artifact: PackageArtifact): Promise<string> {
    const file = this.#fileOf(artifact);

    // Checked again: the folder is the packages' to write too, which run as the same user.
    if ((await digestOf(file)) !== artifact.sha256) {
      const partial = `${file}.partial`;

      await mkdir(this.#folder, { recursive: true });
      await downloadArtifact(artifact, partial, this.#options);
      await rename(partial, file);
    }

    return file;
  }

  /**
   * Where an archive is kept.
   *
   * @param artifact - The archive.
   * @returns The file, named after its digest.
   */
  #fileOf(artifact: PackageArtifact): string {
    return path.join(this.#folder, `${artifact.sha256}.tgz`);
  }
}
