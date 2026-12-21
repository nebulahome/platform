/**
 * Installing one release - a package's, or a vendor's bundle: unpacking its archive, downloaded and
 * checked (`archives.ts`), where it runs from.
 *
 * It is unpacked beside the folder it goes to, and moved into place only once whole, so a failure halfway leaves
 * no half-installed release where the packet-manager or `hub` would find it. Links are not
 * unpacked: an archive of files is all a release needs, and a link is the one entry that could
 * point outside its folder.
 *
 * A package's release replaces the folder of its version; a vendor's bundle goes into a folder of
 * its own build, beside the one `hub` runs, which it swaps for only once the new one loaded.
 */
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import { Unpack } from 'tar';
import { z } from 'zod';

import {
  DEPENDENCY_ID_PATTERN,
  ValidationError,
  type PackageArtifact,
} from '@nebulahome/contracts';

import type { ArchiveStore } from './archives.js';
import {
  isPackageFolder,
  MANIFEST_FILE,
  readPackageFiles,
  type PackageFiles,
} from './package-files.js';

/**
 * Where a package's files are in an unpacked archive: its root, or the one folder it holds.
 *
 * @param folder - Where it was unpacked.
 * @returns The package's root.
 * @throws {ValidationError} When neither holds a manifest.
 */
async function packageRootIn(folder: string): Promise<string> {
  if (await isPackageFolder(folder)) {
    return folder;
  }

  const names = await readdir(folder);

  if (names.length === 1 && names[0] !== undefined) {
    const inner = path.join(folder, names[0]);

    if ((await stat(inner)).isDirectory() && (await isPackageFolder(inner))) {
      return inner;
    }
  }

  throw new ValidationError(`The archive has no ${MANIFEST_FILE} at its root`);
}

/** The most an archive may unpack to: the 512 MB download cap says nothing of a gzip bomb. */
const MAXIMUM_UNPACKED_BYTES = 8 * 1024 ** 3;

/** The most entries an archive may hold. */
const MAXIMUM_UNPACKED_ENTRIES = 300_000;

/**
 * Unpacks an archive into a folder: files and folders, never a link, and no more than a release
 * could need.
 *
 * @param file - The archive, checked.
 * @param folder - Where it goes, made empty first.
 * @returns Once it is unpacked.
 * @throws {ValidationError} When it unpacks to more bytes or entries than the ceilings.
 */
async function extractInto(file: string, folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });

  let bytes = 0;
  let entries = 0;
  const unpack = new Unpack({
    cwd: folder,
    strict: true,
    preservePaths: false,
    /**
     * Keeps files and folders, never a link; stops the archive at a ceiling, by the sizes its
     * headers say before their bytes are read.
     *
     * @param entryPath - The entry's path.
     * @param entry - The entry.
     * @returns Whether to write it.
     */
    filter: (entryPath, entry) => {
      const type = 'type' in entry ? entry.type : undefined;

      bytes += entry.size;
      entries += 1;

      if (bytes > MAXIMUM_UNPACKED_BYTES || entries > MAXIMUM_UNPACKED_ENTRIES) {
        unpack.abort(
          new ValidationError(
            `The archive unpacks to more than ${String(MAXIMUM_UNPACKED_BYTES / 1024 ** 3)} GB or ${String(MAXIMUM_UNPACKED_ENTRIES)} entries`,
          ),
        );

        return false;
      }

      return type !== 'SymbolicLink' && type !== 'Link';
    },
  });
  const source = createReadStream(file);

  try {
    await new Promise<void>((resolve, reject) => {
      unpack.on('error', reject);
      unpack.on('close', resolve);
      source.on('error', reject);
      source.pipe(unpack);
    });
  } finally {
    source.destroy();
  }
}

/**
 * Unpacks an archive into the folder of its release.
 *
 * @param file - The archive, checked.
 * @param target - `packages/<id>/<version>/`.
 * @param expected - The package and release it must be, by its manifest.
 * @param expected.id - The package.
 * @param expected.version - The release.
 * @returns The release, read.
 * @throws {ValidationError} When the archive is not that package, or not a package.
 */
export async function unpackArchive(
  file: string,
  target: string,
  expected: { readonly id: string; readonly version: string },
): Promise<PackageFiles> {
  const partial = `${target}.partial-${String(process.pid)}-${String(Date.now())}`;

  try {
    await extractInto(file, partial);

    const root = await packageRootIn(partial);
    const read = await readPackageFiles(root);

    if (read.manifest.id !== expected.id || read.manifest.version !== expected.version) {
      throw new ValidationError(
        `The archive is ${read.manifest.id} ${read.manifest.version}, not ${expected.id} ${expected.version}`,
      );
    }

    await rm(target, { recursive: true, force: true });
    await rename(root, target);

    return { ...read, root: target };
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
}

/**
 * Unpacks a release into its folder, its archive downloaded first when it is not kept already.
 *
 * @param release - Which package, which version, which archive.
 * @param release.id - The package.
 * @param release.version - The release.
 * @param release.artifact - Its archive, as the index names it.
 * @param packagesDir - The data directory's `packages/`.
 * @param archives - The archives; this one is deleted once used.
 * @returns The release, read, at `packages/<id>/<version>/`.
 */
export async function installPackageRelease(
  release: { readonly id: string; readonly version: string; readonly artifact: PackageArtifact },
  packagesDir: string,
  archives: ArchiveStore,
): Promise<PackageFiles> {
  const folder = path.join(packagesDir, release.id);
  const archive = await archives.fetch(release.artifact);

  await mkdir(folder, { recursive: true });

  try {
    return await unpackArchive(archive, path.join(folder, release.version), release);
  } finally {
    await archives.discard(release.artifact);
  }
}

/** A vendor's manifest, at its bundle's root. */
export const VENDOR_MANIFEST_FILE = 'manifest.json';

/** What a vendor's manifest is read for here: who it is, and which release. */
const vendorIdentitySchema = z.looseObject({
  id: z.string().min(1).max(64),
  version: z.string().min(1).max(64),
});

/** What a vendor's manifest is read for when it is removed: the containers it declares. */
const vendorContainersSchema = z.looseObject({
  containers: z.array(z.looseObject({ id: z.string().regex(DEPENDENCY_ID_PATTERN) })).default([]),
});

/**
 * The ids of the containers an installed vendor declares.
 *
 * @param folder - Its build's folder.
 * @returns Them; none when the manifest does not read.
 */
export async function readContainerIds(folder: string): Promise<string[]> {
  try {
    const text = await readFile(path.join(folder, VENDOR_MANIFEST_FILE), 'utf8');

    return vendorContainersSchema.parse(JSON.parse(text)).containers.map((each) => each.id);
  } catch {
    // Its bundle is broken: it is removed all the same.
    return [];
  }
}

/**
 * Says whether a path exists.
 *
 * @param file - The path.
 * @returns True when it does.
 */
async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);

    return true;
  } catch {
    return false;
  }
}

/**
 * Where a vendor's bundle is in an unpacked archive: its root, or the one folder it holds - the
 * `<vendor>/` folder `nebulahome-integration pack` writes.
 *
 * @param folder - Where it was unpacked.
 * @returns The bundle's root.
 * @throws {ValidationError} When neither holds a manifest.
 */
async function vendorRootIn(folder: string): Promise<string> {
  if (await exists(path.join(folder, VENDOR_MANIFEST_FILE))) {
    return folder;
  }

  const names = await readdir(folder);

  if (names.length === 1 && names[0] !== undefined) {
    const inner = path.join(folder, names[0]);

    if (
      (await stat(inner)).isDirectory() &&
      (await exists(path.join(inner, VENDOR_MANIFEST_FILE)))
    ) {
      return inner;
    }
  }

  throw new ValidationError(`The archive has no ${VENDOR_MANIFEST_FILE} at its root`);
}

/**
 * Unpacks a vendor's bundle, its archive downloaded first when it is not kept already, into a folder of its own build, beside the
 * builds already there: `hub/integrations/<vendor>/<build>/`. Nothing names it current yet - the
 * marker that does is written once `hub` has loaded it.
 *
 * @param release - Which vendor, which version, which archive.
 * @param release.id - The vendor.
 * @param release.version - The release.
 * @param release.artifact - Its archive, as the index names it.
 * @param integrationsDir - The data directory's `hub/integrations/`.
 * @param cacheDir - Where it is unpacked first: the data directory's cache, on the same volume, so
 *   the bundle is moved into place rather than copied.
 * @param archives - The archives; this one is deleted once used.
 * @returns The build's folder name, and its path.
 * @throws {ValidationError} When the archive is not that vendor's release, or not a bundle.
 */
export async function installIntegrationRelease(
  release: { readonly id: string; readonly version: string; readonly artifact: PackageArtifact },
  integrationsDir: string,
  cacheDir: string,
  archives: ArchiveStore,
): Promise<{ build: string; folder: string }> {
  const build = `${release.version}-${randomBytes(4).toString('hex')}`;
  const archive = await archives.fetch(release.artifact);
  const partial = path.join(cacheDir, `${release.id}-${build}.partial`);
  const folder = path.join(integrationsDir, release.id, build);

  await mkdir(cacheDir, { recursive: true });

  try {
    await extractInto(archive, partial);

    const root = await vendorRootIn(partial);
    const manifest = vendorIdentitySchema.safeParse(
      JSON.parse(await readFile(path.join(root, VENDOR_MANIFEST_FILE), 'utf8')) as unknown,
    );

    if (!manifest.success) {
      throw new ValidationError(
        `The archive's ${VENDOR_MANIFEST_FILE} names no vendor and version`,
      );
    }

    if (manifest.data.id !== release.id || manifest.data.version !== release.version) {
      throw new ValidationError(
        `The archive is ${manifest.data.id} ${manifest.data.version}, not ${release.id} ${release.version}`,
      );
    }

    await mkdir(path.dirname(folder), { recursive: true });
    await rename(root, folder);

    return { build, folder };
  } finally {
    await archives.discard(release.artifact);
    await rm(partial, { recursive: true, force: true });
  }
}

/**
 * A package's unpacking, `<version>.partial-<pid>-<ms>`; before archives were kept apart its download
 * was beside it, `<id>-<version>.tgz`.
 */
const PACKAGE_PARTIAL = /^.+\.partial-\d+-\d{13}$/u;

/** A vendor's unpacking, or its download then: `<id>-<version>-<8 hex>.partial` or `.tgz`. */
const VENDOR_LEFTOVER = /^.+-[0-9a-f]{8}\.(?:tgz|partial)$/u;

/**
 * The names in a folder; none when it is not there.
 *
 * @param folder - The folder.
 * @returns Its entries' names.
 */
async function namesIn(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch {
    return [];
  }
}

/**
 * Deletes what an install cut short by a crash left: archives and half-unpacked folders. Run once
 * at start, before anything installs. Only those names go - never a release's folder, its data,
 * nor a file of a local folder, which is not under these.
 *
 * @param packagesDir - The data directory's `packages/`: `<id>/<id>-<version>.tgz` and
 *   `<id>/<version>.partial-*` in each package's folder.
 * @param vendorCacheDir - Where vendors' bundles are unpacked first: the data directory's
 *   `cache/integrations/`.
 * @returns Once they are gone.
 */
export async function removeInstallLeftovers(
  packagesDir: string,
  vendorCacheDir: string,
): Promise<void> {
  const leftovers = [
    ...(await Promise.all(
      (await namesIn(packagesDir)).map(async (id) =>
        (await namesIn(path.join(packagesDir, id)))
          .filter(
            (name) =>
              (name.startsWith(`${id}-`) && name.endsWith('.tgz')) || PACKAGE_PARTIAL.test(name),
          )
          .map((name) => path.join(packagesDir, id, name)),
      ),
    )),
    (await namesIn(vendorCacheDir))
      .filter((name) => VENDOR_LEFTOVER.test(name))
      .map((name) => path.join(vendorCacheDir, name)),
  ].flat();

  await Promise.all(
    leftovers.map(async (leftover) => rm(leftover, { recursive: true, force: true })),
  );
}
