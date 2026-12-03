/**
 * The platform's local folders: releases put there by hand, to try a package or an integration
 * before it is released (PACKAGES_DOCS.md 10, INTEGRATIONS_DOCS.md).
 *
 * Each `<id>-<version>.tgz` there - what `nebulahome-package pack` or `nebulahome-integration pack`
 * writes - is a release like the index's: its manifest is read out of the archive, and its size
 * and SHA-256 are counted here, so it is installed, checked and unpacked by the same code a
 * downloaded one is. What a folder holds is read again each time it is asked, which costs a
 * directory listing: a file's manifest and digest are kept while its size and time stay what they
 * were.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

import { list } from 'tar';
import type { z } from 'zod';

import {
  compareVersions,
  packageManifestSchema,
  type IntegrationIndexEntry,
  type IntegrationRelease,
  type PackageIndexEntry,
  type PackageManifest,
  type PackageRelease,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';
import {
  ACCOUNT_FILE,
  bundleHasCode,
  CARD_FILE,
  cardFileSchema,
  CARDS_DIRECTORY,
  CONNECTION_FILE,
  connectionFileSchema,
  connectionModulesOf,
  CONNECTIONS_DIRECTORY,
  DRIVER_FILE,
  driverManifestSchema,
  DRIVERS_DIRECTORY,
  vendorManifestSchema,
  type VendorManifest,
} from '@nebulahome/package-runtime';

import { VENDOR_MANIFEST_FILE } from './installer.js';
import { MANIFEST_FILE } from './package-files.js';

/** One file of a folder, read. */
type LocalArchive<TManifest> = {
  readonly size: number;
  readonly mtimeMs: number;
  readonly manifest: TManifest;
  readonly sha256: string;

  /** The other files asked for, parsed, by their path beside the manifest: `drivers/plug/driver.json`. */
  readonly files: ReadonlyMap<string, unknown>;
};

/**
 * Says whether an archive's entry is the manifest: at its root, or in its one folder.
 *
 * @param entryPath - The entry's path in the archive.
 * @param manifestFile - The manifest's name.
 * @returns True for the manifest.
 */
function isManifestEntry(entryPath: string, manifestFile: string): boolean {
  const parts = entryPath.replace(/^\.\//u, '').split('/');

  return parts.at(-1) === manifestFile && parts.length <= 2;
}

/**
 * The files of an archive with one of some names, read out of it without unpacking it.
 *
 * @param file - The archive.
 * @param names - The file names to read, wherever they are.
 * @returns Each one's text, by its path in the archive (no leading `./`).
 */
async function readArchive(file: string, names: ReadonlySet<string>): Promise<Map<string, string>> {
  const found = new Map<string, Buffer[]>();

  await list({
    file,

    /**
     * Reads the entries with one of the names.
     *
     * @param entryPath - The entry's path.
     * @returns Whether to read it.
     */
    filter: (entryPath) => names.has(path.posix.basename(entryPath)),

    /**
     * Keeps an entry's bytes as they are read.
     *
     * @param entry - The entry.
     */
    onReadEntry: (entry) => {
      const chunks: Buffer[] = [];

      found.set(entry.path.replace(/^\.\//u, ''), chunks);
      entry.on('data', (chunk: Buffer) => chunks.push(chunk));
    },
  });

  return new Map(
    [...found].map(([name, chunks]) => [name, Buffer.concat(chunks).toString('utf8')]),
  );
}

/**
 * The manifest of an archive - at its root, or in its one folder - read without unpacking it.
 *
 * @param file - The archive.
 * @param manifestFile - The manifest's name: `nebula.package.json`.
 * @returns Its JSON; undefined when the archive has none.
 */
export async function manifestIn(file: string, manifestFile: string): Promise<unknown> {
  const texts = await readArchive(file, new Set([manifestFile]));
  const found = [...texts].find(([name]) => isManifestEntry(name, manifestFile));

  return found === undefined ? undefined : jsonOf(found[1]);
}

/**
 * A file's JSON, without the `$schema` an editor reads at its top.
 *
 * @param text - The file.
 * @returns What it holds.
 */
function jsonOf(text: string): unknown {
  const parsed = JSON.parse(text) as unknown;

  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== '$schema'))
    : parsed;
}

/**
 * The SHA-256 of a file.
 *
 * @param file - The file.
 * @returns Its digest, in hexadecimal.
 */
async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');

  await pipeline(createReadStream(file), hash);

  return hash.digest('hex');
}

/** One local folder's archives, read when asked. */
class LocalArchives<TManifest> {
  readonly #folder: string | undefined;
  readonly #logger: PlatformLogger;
  readonly #schema: z.ZodType<TManifest>;
  readonly #manifestFile: string;
  readonly #files: ReadonlySet<string>;
  readonly #what: string;
  readonly #read = new Map<string, LocalArchive<TManifest>>();

  /**
   * Keeps where the folder is.
   *
   * @param folder - The folder; undefined when the platform has none.
   * @param logger - Where a file that is no release is said.
   * @param manifest - Its archives' manifest: its name, and what it holds.
   * @param manifest.file - The manifest's name.
   * @param manifest.schema - What it holds.
   * @param what - What a release is of, for a message: "a package's".
   * @param files - The names of the other files to read beside the manifest, wherever they are.
   */
  public constructor(
    folder: string | undefined,
    logger: PlatformLogger,
    manifest: { readonly file: string; readonly schema: z.ZodType<TManifest> },
    what: string,
    files: readonly string[] = [],
  ) {
    this.#folder = folder;
    this.#logger = logger;
    this.#schema = manifest.schema;
    this.#manifestFile = manifest.file;
    this.#files = new Set(files);
    this.#what = what;
  }

  /**
   * Every archive of the folder that is a release, by name.
   *
   * @returns Each file's path and what it is; none when there is no folder.
   */
  public async archives(): Promise<[string, LocalArchive<TManifest>][]> {
    const folder = this.#folder;

    if (folder === undefined) {
      return [];
    }

    let names: string[];

    try {
      names = await readdir(folder);
    } catch {
      return [];
    }

    const files = await Promise.all(
      names
        .filter((name) => name.endsWith('.tgz'))
        .sort()
        .map(async (name) => this.#fileOf(path.join(folder, name))),
    );

    return files.flatMap((each) => (each === undefined ? [] : [each]));
  }

  /**
   * One archive, read - or as it was read, while it is unchanged.
   *
   * @param file - The archive.
   * @returns It, with what it is; undefined when it is no release.
   */
  async #fileOf(file: string): Promise<[string, LocalArchive<TManifest>] | undefined> {
    try {
      const { size, mtimeMs } = await stat(file);
      const known = this.#read.get(file);

      if (known?.size === size && known.mtimeMs === mtimeMs) {
        return [file, known];
      }

      const texts = await readArchive(file, new Set([this.#manifestFile, ...this.#files]));
      const manifestPath = [...texts.keys()].find((name) =>
        isManifestEntry(name, this.#manifestFile),
      );
      const text = manifestPath === undefined ? undefined : texts.get(manifestPath);
      const parsed = this.#schema.safeParse(text === undefined ? undefined : jsonOf(text));

      if (!parsed.success) {
        this.#logger.warn(
          { file, issues: parsed.error.issues.slice(0, 5) },
          `A local file is not ${this.#what} release: it has no ${this.#manifestFile} that holds together`,
        );

        return undefined;
      }

      // The bundle is the manifest's folder: its other files by their path in it.
      const root = manifestPath === undefined ? '' : path.posix.dirname(manifestPath);
      const prefix = root === '.' ? '' : `${root}/`;
      const read: LocalArchive<TManifest> = {
        size,
        mtimeMs,
        manifest: parsed.data,
        sha256: await sha256Of(file),
        files: new Map(
          [...texts]
            .filter(([name]) => name !== manifestPath && name.startsWith(prefix))
            .map(([name, each]) => [name.slice(prefix.length), jsonOf(each)]),
        ),
      };

      this.#read.set(file, read);

      return [file, read];
    } catch (error: unknown) {
      this.#logger.warn({ err: error, file }, 'A local file could not be read');

      return undefined;
    }
  }
}

/**
 * The archives of a folder grouped by what they are a release of.
 *
 * @param archives - The folder's archives.
 * @param idOf - What an archive is a release of.
 * @returns For each id, its first manifest and every archive of it.
 */
function grouped<TManifest>(
  archives: readonly [string, LocalArchive<TManifest>][],
  idOf: (manifest: TManifest) => string,
): Map<string, { manifest: TManifest; files: [string, LocalArchive<TManifest>][] }> {
  const byId = new Map<
    string,
    { manifest: TManifest; files: [string, LocalArchive<TManifest>][] }
  >();

  for (const [file, read] of archives) {
    const id = idOf(read.manifest);
    const found = byId.get(id) ?? { manifest: read.manifest, files: [] };

    found.files.push([file, read]);
    byId.set(id, found);
  }

  return byId;
}

/** The local packages folder, read when asked. */
export class LocalPackageReleases {
  readonly #archives: LocalArchives<PackageManifest>;

  /**
   * Keeps where the folder is.
   *
   * @param folder - The folder; undefined when the platform has none.
   * @param logger - Where a file that is no release is said.
   */
  public constructor(folder: string | undefined, logger: PlatformLogger) {
    this.#archives = new LocalArchives(
      folder,
      logger,
      { file: MANIFEST_FILE, schema: packageManifestSchema },
      "a package's",
    );
  }

  /**
   * The packages the folder holds, each with its releases, newest first, in the index's shape.
   *
   * @returns The packages; none when there is no folder.
   */
  public async entries(): Promise<PackageIndexEntry[]> {
    const byId = grouped(await this.#archives.archives(), (manifest) => manifest.id);

    return [...byId.values()].map(({ manifest, files }) => ({
      id: manifest.id,
      name: manifest.name,
      description: manifest.description,
      repository: manifest.repository ?? `local/${manifest.id}`,
      category: manifest.category,
      versions: files
        .map(([file, read]): PackageRelease => ({
          version: read.manifest.version,
          platform: read.manifest.platform,
          sdk: read.manifest.sdk,
          requires: read.manifest.requires,
          provides: read.manifest.provides,
          artifact: { url: pathToFileURL(file).href, sha256: read.sha256, size: read.size },
          publishedAt: new Date(read.mtimeMs),
        }))
        .sort((left, right) => compareVersions(right.version, left.version)),
    }));
  }
}

/**
 * The files of a folder of a bundle - `drivers/<id>/driver.json` - parsed by their schema.
 *
 * @param files - The bundle's files read out of its archive.
 * @param directory - The folder: `drivers`.
 * @param name - The file each of its folders holds: `driver.json`.
 * @param schema - What the file must be.
 * @returns Each one parsed, null for one that does not hold.
 */
function filesIn<TParsed>(
  files: ReadonlyMap<string, unknown>,
  directory: string,
  name: string,
  schema: z.ZodType<TParsed>,
): (TParsed | null)[] {
  return [...files]
    .filter(([file]) => {
      const parts = file.split('/');

      return parts.length === 3 && parts[0] === directory && parts[2] === name;
    })
    .map(([, json]) => {
      const parsed = schema.safeParse(json);

      return parsed.success ? parsed.data : null;
    });
}

/**
 * What a local release of an integration holds that its index entry says: whether it runs code of
 * its own (`bundleHasCode`), and its cards.
 *
 * @param files - The bundle's files read out of its archive.
 * @returns Whether it has code, and its cards' ids.
 */
function bundleFactsOf(files: ReadonlyMap<string, unknown>): {
  readonly hasCode: boolean;
  readonly cards: string[];
} {
  const drivers = filesIn(files, DRIVERS_DIRECTORY, DRIVER_FILE, driverManifestSchema);
  const connections = filesIn(files, CONNECTIONS_DIRECTORY, CONNECTION_FILE, connectionFileSchema);
  const cards = filesIn(files, CARDS_DIRECTORY, CARD_FILE, cardFileSchema);
  // A file that does not hold may name anything: it is taken for code, which asks for trust.
  const isBroken = [...drivers, ...connections, ...cards].includes(null);

  return {
    hasCode:
      isBroken ||
      bundleHasCode({
        driverKinds: drivers.flatMap((driver) => (driver === null ? [] : [driver.kind])),
        connectionModules: connections.reduce(
          (count, connection) =>
            count + (connection === null ? 0 : connectionModulesOf(connection).length),
          0,
        ),
        hasAccountModule: files.has(ACCOUNT_FILE),
        cards: cards.length,
      }),
    cards: cards.flatMap((card) => (card === null ? [] : [card.id])),
  };
}

/** The local integrations folder, read when asked. */
export class LocalIntegrationReleases {
  readonly #archives: LocalArchives<VendorManifest>;

  /**
   * Keeps where the folder is.
   *
   * @param folder - The folder; undefined when the platform has none.
   * @param logger - Where a file that is no release is said.
   */
  public constructor(folder: string | undefined, logger: PlatformLogger) {
    this.#archives = new LocalArchives(
      folder,
      logger,
      { file: VENDOR_MANIFEST_FILE, schema: vendorManifestSchema },
      "an integration's",
      [ACCOUNT_FILE, CONNECTION_FILE, DRIVER_FILE, CARD_FILE],
    );
  }

  /**
   * The integrations the folder holds, each with its releases, newest first, in the index's shape.
   *
   * @returns The integrations; none when there is no folder.
   */
  public async entries(): Promise<IntegrationIndexEntry[]> {
    const byId = grouped(await this.#archives.archives(), (manifest) => manifest.id);

    return [...byId.values()].map(({ manifest, files }) => ({
      id: manifest.id,
      name: manifest.name,
      ...(manifest.description === undefined ? {} : { description: manifest.description }),
      repository: `local/${manifest.id}`,
      ...(manifest.color === undefined ? {} : { color: manifest.color }),
      internetRequired: manifest.internetRequired,
      models: [],
      versions: files
        .map(([file, read]): IntegrationRelease => {
          const facts = bundleFactsOf(read.files);

          return {
            version: read.manifest.version,
            sdk: read.manifest.sdk,
            requires: read.manifest.requires,
            bundleKind: facts.hasCode ? 'code' : 'declarative',
            cards: facts.cards,
            artifact: { url: pathToFileURL(file).href, sha256: read.sha256, size: read.size },
            publishedAt: new Date(read.mtimeMs),
          };
        })
        .sort((left, right) => compareVersions(right.version, left.version)),
    }));
  }
}
