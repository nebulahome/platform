/**
 * The packet-manager's packages: every installed package, installed, started in order, kept
 * running, and removed (PACKAGES.md 11, ARCHITECTURE.md 4.5). The integrations' bundles are
 * installed by `integrations/integration-manager.ts`.
 *
 * **Where packages come from.** Releases of the package index, and files of the platform's local
 * folder beside them, unpacked into `packages/<id>/<version>/` of the data directory and read from
 * there on start.
 *
 * **What the platform runs itself.** The house's MQTT broker is the hub's: a package may require
 * `mqtt-broker` and always has it, and a package that provides it is refused at install
 * (`dependencies.ts`).
 *
 * **Running.** A `node` package is a child process ({@link PackageProcess}), `starting` until it
 * announces the RPC methods it registered - or until a while has passed and it still runs - then
 * `running`. A `container` package is its containers, handed to the supervisor as the package's
 * (`ownerKind: package`); a `none` package runs nothing. They start in dependency order; one whose
 * requirement is missing or not running is `waiting-dependency`, and starts once it runs. One that
 * leaves `running` takes what depends on it with it, back to waiting.
 *
 * **Changing them.** Installing plans with the dependency resolver - what the package needs first,
 * or why it cannot be installed - downloads and checks each archive, and starts them. Updating is
 * refused when a dependent's range excludes the new release, and rolled back to the release before
 * when the new one fails. Removing is refused while something needs the package; it takes the
 * package's devices and containers with it, and its data only when asked.
 * Every change is announced on `nebula.v1.pkg.<event>`, which is how the interface shows a
 * package's page and cards without a reload, and how `hub` holds and releases the vendors that
 * need it. Nothing else restarts.
 *
 * Operations are queued one after another: two installs racing over one row are not a case to
 * handle, only to rule out.
 */
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { satisfies } from 'semver';
import { z } from 'zod';

import type { BusClient } from '@nebulahome/bus';
import {
  blockedUpdate,
  busSubjects,
  catalogueReplySchema,
  compareVersions,
  composeVariableOf,
  ConflictError,
  CORE_REMOVE_PACKAGE_METHOD,
  CORE_SERVICE,
  dependentsOf,
  describeDependencyProblem,
  errorMessage,
  HUB_CATALOGUE_METHOD,
  HUB_SEARCH_PAGE_SIZE,
  HUB_SERVICE,
  managedReplySchema,
  NotFoundError,
  PACKAGE_CATEGORIES,
  PACKAGE_SETTINGS_METHOD,
  packageIdSchema,
  packageManifestSchema,
  packageTrustFactsOf,
  planInstall,
  removePackageReplySchema,
  semverSchema,
  startOrder,
  SUPERVISOR_METHODS,
  SUPERVISOR_SERVICE,
  unmetRequirements,
  ValidationError,
  type AvailablePackage,
  type Candidate,
  type HubDetail,
  type HubItemKind,
  type Dependent,
  type DependencyNode,
  type InstalledNode,
  type InstalledPackage,
  type JsonObject,
  type PackageAnnounceRequest,
  type PackageDetail,
  type HubLogoReply,
  type PackageIndex,
  type PackageIndexEntry,
  type PackageListing,
  type PackagePlanReply,
  type PackageRelation,
  type PackageRelease,
  type PackageRpcMethod,
  type PackageSearchReply,
  type HubSearchRequest,
  type PackageState,
  type PackageManifest,
  type PackageReleaseFactsReply,
  type ReleaseFacts,
} from '@nebulahome/contracts';
import { maskSealed, openSecrets } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';
import { renderContainers } from '@nebulahome/package-runtime';
import { SDK_VERSION } from '@nebulahome/package-sdk';

import type { PacketManagerConfig } from '../config.js';
import type { LineRelay } from '../domain/line-relay.js';
import {
  clipped,
  INDEX_RECHECK_MS,
  LOCAL_LISTINGS_LIMIT,
  messageOf,
  sourceOf,
} from '../domain/listing.js';
import { LogRing } from '../domain/log-ring.js';
import type { PackageRow, PackageStore } from '../persistence/packages.js';
import type { ArchiveStore } from '../services/archives.js';
import type { CommunityHubClient, HubItem } from '../services/hub-client.js';
import type { InstallReporter } from '../services/hub-reporter.js';
import type { PackageIndexRead, PackageIndexClient } from '../services/index-client.js';
import { installPackageRelease } from '../services/installer.js';
import { manifestIn } from '../services/local-releases.js';
import { MANIFEST_FILE, readPackageFiles, type PackageFiles } from '../services/package-files.js';
import { removeManaged } from '../services/remove-managed.js';

import { PackageProcess, type ProcessState } from './package-process.js';

/** How long the supervisor and `core` have to answer. */
const CALL_TIMEOUT_MS = 10_000;

/** How long a new release has to run before an update counts as done and cannot roll back. */
const ROLLBACK_WINDOW_MS = 120_000;

/** What the package manager needs. */
export type PackageManagerOptions = {
  readonly config: PacketManagerConfig;
  readonly store: PackageStore;
  readonly client: BusClient;
  readonly logger: PlatformLogger;
  readonly index: PackageIndexClient;

  /** The Community Hub, searched for what to install. */
  readonly hub: CommunityHubClient;

  /** Where an install of a release of the index is reported to the Hub; none in a test. */
  readonly reporter?: InstallReporter;

  readonly secretsKey: Buffer;

  /** The runner a `node` package is started with. */
  readonly runner: string;

  /**
   * Makes what takes a package's lines beside its Log tab; none in development.
   *
   * @param packageId - The package.
   * @returns What takes them.
   */
  readonly relayOf?: (packageId: string) => LineRelay;

  /** The data directory's `packages/` and `cache/packages/`. */
  readonly packagesDir: string;
  readonly cacheDir: string;

  /** The releases' archives, downloaded and not installed yet. */
  readonly archives: ArchiveStore;
};

/** One installed package, as the service holds it. */
type Entry = {
  row: PackageRow;
  files: PackageFiles;
  process: PackageProcess | undefined;
  rpcMethods: PackageRpcMethod[];
  announce: NodeJS.Timeout | undefined;

  /** What the platform itself says about a package with no process of its own. */
  readonly notes: LogRing;

  /** The release to go back to if the one just updated to fails, until it has run a while. */
  rollbackTo: { readonly version: string; readonly untilMs: number } | undefined;

  /** Whether its update was announced and its end not yet: it ends once the package runs again. */
  isUpdating: boolean;
};

/**
 * A package's settings as its compose file's variables: `NEBULA_SETUP_<KEY>`, each value as text.
 *
 * @param settings - The settings, secrets opened.
 * @returns The variables.
 */
function composeValuesOf(settings: JsonObject): Record<string, string> {
  return Object.fromEntries(
    Object.entries(settings).map(([key, value]) => [
      composeVariableOf(key),
      typeof value === 'string' ? value : JSON.stringify(value),
    ]),
  );
}

/**
 * Says whether a value is the mask a sealed secret is served as.
 *
 * @param value - The value.
 * @returns True for `{ "$sealed": true }`.
 */
function isMask(value: unknown): boolean {
  return (
    typeof value === 'object' && value !== null && '$sealed' in value && value.$sealed === true
  );
}

/**
 * Says whether everything needing a package takes a version of it: an update out of a dependent's
 * range is refused ({@link blockedUpdate}), so it is never offered.
 *
 * @param packageId - The package.
 * @param version - The version.
 * @param dependents - The packages and vendors that could need it.
 * @returns True when every range takes it.
 */
function isAccepted(packageId: string, version: string, dependents: readonly Dependent[]): boolean {
  return blockedUpdate(packageId, version, dependents, satisfies).length === 0;
}

/**
 * A package's build: its version and the archive it was unpacked from.
 *
 * @param row - Its row.
 * @returns `<version>+<first 8 of the archive's SHA-256>`, or the version alone without one.
 */
function buildOf(row: Pick<PackageRow, 'version' | 'artifactSha256'>): string {
  return row.artifactSha256 === null
    ? row.version
    : `${row.version}+${row.artifactSha256.slice(0, 8)}`;
}

/** What installing a package would take here, as the index and the store say it. */
type Availability = Pick<
  PackageListing,
  'latest' | 'installedVersion' | 'hasUpdate' | 'hasNewBuild' | 'unavailableReason'
> & {
  /** The newest release of the index's, compatible or not; null when it has none. */
  readonly newestVersion: string | null;
};

/**
 * Says whether a package of the index is one a search asked for: the words in its id, name or
 * description, whatever their case.
 *
 * @param entry - The package.
 * @param q - The words; every package when not said.
 * @returns True when it matches.
 */
function matchesSearch(entry: PackageIndexEntry, q: string | undefined): boolean {
  if (q === undefined) {
    return true;
  }

  const wanted = q.toLowerCase();

  return [entry.id, entry.name, entry.description].some((text) =>
    text.toLowerCase().includes(wanted),
  );
}

/**
 * Says whether a package is up, or on its way: started again, it would run twice.
 *
 * @param entry - The package.
 * @returns True while it runs or starts.
 */
function isUp(entry: Entry): boolean {
  return entry.row.state === 'running' || entry.row.state === 'starting';
}

/** The packages: the twin of `IntegrationManager`, which installs the integrations. */
export class PackageManager {
  readonly #options: PackageManagerOptions;
  readonly #entries = new Map<string, Entry>();
  #queue: Promise<unknown> = Promise.resolve();

  /**
   * Makes the service, holding nothing until {@link start}.
   *
   * @param options - Its collaborators.
   */
  public constructor(options: PackageManagerOptions) {
    this.#options = options;
  }

  /**
   * Reads every installed package, and starts them in order.
   *
   * @returns Once they have been started, or found waiting.
   */
  public async start(): Promise<void> {
    await this.#serially(async () => {
      await mkdir(this.#options.packagesDir, { recursive: true });
      await this.#load();
      await this.#reconcileContainers();

      const order = startOrder(this.#nodes());

      for (const problem of order.problems) {
        this.#options.logger.error(
          { problem: describeDependencyProblem(problem) },
          'Some packages need each other and none of them can start',
        );
      }

      for (const id of order.order) {
        const entry = this.#entries.get(id);

        if (
          entry !== undefined &&
          entry.row.state !== 'stopped' &&
          entry.row.state !== 'disabled'
        ) {
          // One after another: each may be what the next one needs.
          // eslint-disable-next-line no-await-in-loop -- see above
          await this.#startOne(entry);
        }
      }
    });
  }

  /**
   * Stops every package's process, on shutdown. Their rows keep the state they had, so each starts
   * again with the service.
   *
   * @returns Once every process has exited.
   */
  public async stop(): Promise<void> {
    await Promise.all(
      [...this.#entries.values()].map(async (entry) => {
        clearTimeout(entry.announce);
        await entry.process?.stop();
        // Nothing here will start it again: core is not left holding its commands.
        this.#announceUpdate(entry, false);
      }),
    );
  }

  /**
   * Every installed package.
   *
   * @returns Their views.
   */
  public async list(): Promise<InstalledPackage[]> {
    const vendors = await this.#vendors();

    return [...this.#entries.values()]
      .sort((left, right) => left.row.id.localeCompare(right.row.id))
      .map((entry) => this.#viewOf(entry, vendors));
  }

  /**
   * One installed package, with its setup and what is saved, secrets masked.
   *
   * @param packageId - The package.
   * @returns Its view.
   * @throws {NotFoundError} When it is not installed.
   */
  public async get(packageId: string): Promise<PackageDetail> {
    const entry = this.#require(packageId);

    return {
      ...this.#viewOf(entry, await this.#vendors()),
      setup: entry.files.setup,
      config: maskSealed(entry.row.config),
      root: entry.files.root,
    };
  }

  /**
   * What the index offers, each with its newest release that works with this platform.
   *
   * @param check - Whether to read the index again now, whatever its age.
   * @returns The packages, and whether the index could be read.
   */
  public async available(check = false): Promise<{
    items: AvailablePackage[];
    checkedAt: Date | null;
    error: string | null;
  }> {
    const [read, dependents] = await Promise.all([
      this.#options.index.read(check),
      this.#dependents(),
    ]);

    return {
      items: (read.index?.packages ?? []).map((entry): AvailablePackage => {
        const availability = this.#availabilityOf(entry.id, entry, read, dependents);

        return {
          id: entry.id,
          name: entry.name,
          description: entry.description,
          category: entry.category,
          repository: entry.repository,
          icon: entry.icon ?? null,
          latest: availability.latest,
          newestVersion: availability.newestVersion ?? '0.0.0',
          installedVersion: availability.installedVersion,
          hasUpdate: availability.hasUpdate,
          hasNewBuild: availability.hasNewBuild,
        };
      }),
      checkedAt: read.checkedAt,
      error: read.error,
    };
  }

  /**
   * Searches the Community Hub's packages, each with what installing it here would take - from
   * the package index, which says which release fits and where its archive is. On the first
   * page the local folder's packages that match come first, those the Hub does not list: they
   * are what is being tried before a release. A Hub that cannot be asked says why, and the local
   * folder's files are listed still.
   *
   * @param request - What to look for, and from which page on.
   * @returns What was found.
   */
  public async search(request: HubSearchRequest): Promise<PackageSearchReply> {
    const [first, asked, dependents] = await Promise.all([
      this.#options.index.read(),
      this.#options.hub
        .search('package', {
          q: request.q,
          cursor: request.cursor,
          limit: HUB_SEARCH_PAGE_SIZE,
        })
        .then(
          (page) => ({ page, error: null }),
          (error: unknown) => ({ page: null, error: messageOf(error) }),
        ),
      this.#dependents(),
    ]);
    let read = first;
    let entries = new Map((read.index?.packages ?? []).map((entry) => [entry.id, entry]));
    const listed = (asked.page?.items ?? []).filter(
      (item) => packageIdSchema.safeParse(item.id).success,
    );

    // A package published since the index was read: read it again, once, rather than call it
    // not installable for the hours the index is trusted.
    if (
      listed.some((item) => !entries.has(item.id)) &&
      Date.now() - (read.checkedAt?.getTime() ?? 0) > INDEX_RECHECK_MS
    ) {
      read = await this.#options.index.read(true);
      entries = new Map((read.index?.packages ?? []).map((entry) => [entry.id, entry]));
    }

    const hubIds = new Set(listed.map((item) => item.id));
    const local =
      request.cursor === undefined
        ? [...entries.values()]
            .filter(
              (entry) =>
                !hubIds.has(entry.id) &&
                entry.versions.some((release) => sourceOf(release.artifact.url) === 'local') &&
                matchesSearch(entry, request.q),
            )
            .slice(0, LOCAL_LISTINGS_LIMIT)
        : [];

    return {
      items: [
        ...local.map((entry) => this.#listingOfLocal(entry, read, dependents)),
        ...listed.map((item) => this.#listingOfHub(item, entries.get(item.id), read, dependents)),
      ],
      nextCursor: asked.page?.nextCursor ?? null,
      hubError: asked.error,
    };
  }

  /**
   * A logo the Hub showed in a search, relayed: the interface loads images from its own origin
   * only.
   *
   * @param sha256 - Its digest.
   * @returns Its bytes in base64, and their type.
   */
  public async hubLogo(sha256: string): Promise<HubLogoReply> {
    return this.#options.hub.logo(sha256);
  }

  /**
   * What the Hub says of one package or integration beyond its search row, for its page in the
   * install dialog.
   *
   * @param kind - Which the Hub lists.
   * @param id - The item.
   * @returns What it says.
   */
  public async hubDetail(kind: HubItemKind, id: string): Promise<HubDetail> {
    const detail = await this.#options.hub.detail(kind, id);

    return { kind, id, ...detail, models: [...detail.models], transports: [...detail.transports] };
  }

  /**
   * A package of the Hub, with what installing it here would take.
   *
   * @param item - What the Hub says of it.
   * @param entry - What the index says of it, when it has it.
   * @param read - The index, as read.
   * @param dependents - The packages and vendors whose ranges an update must be in.
   * @returns The listing.
   */
  #listingOfHub(
    item: HubItem,
    entry: PackageIndexEntry | undefined,
    read: PackageIndexRead,
    dependents: readonly Dependent[],
  ): PackageListing {
    const availability = this.#availabilityOf(item.id, entry, read, dependents);
    const category = PACKAGE_CATEGORIES.find(
      (candidate) => candidate === (item.category ?? entry?.category),
    );
    const latestVersion = semverSchema.safeParse(item.latestVersion);

    return {
      id: item.id,
      name: clipped(entry?.name ?? item.name, 64),
      description: clipped(entry?.description ?? item.description, 512),
      category: category ?? 'other',
      repository: entry?.repository ?? null,
      icon: entry?.icon ?? null,
      color: item.color,
      logo: item.logo,
      isOfficial: item.isOfficial,
      downloads: item.downloads,
      stars: item.stars,
      origin: 'hub',
      ...availability,
      newestVersion:
        availability.newestVersion ?? (latestVersion.success ? latestVersion.data : null),
    };
  }

  /**
   * A package only the local folder has, with what installing it here would take.
   *
   * @param entry - The folder's releases of it, as the index holds them.
   * @param read - The index, as read.
   * @param dependents - The packages and vendors whose ranges an update must be in.
   * @returns The listing.
   */
  #listingOfLocal(
    entry: PackageIndexEntry,
    read: PackageIndexRead,
    dependents: readonly Dependent[],
  ): PackageListing {
    return {
      id: entry.id,
      name: entry.name,
      description: entry.description,
      category: entry.category,
      repository: entry.repository,
      icon: entry.icon ?? null,
      color: null,
      logo: null,
      isOfficial: false,
      downloads: 0,
      stars: 0,
      origin: 'local',
      ...this.#availabilityOf(entry.id, entry, read, dependents),
    };
  }

  /**
   * What installing a package would take here: the newest release of the index's that fits this
   * platform - for one installed, the newest that everything needing it accepts, which is what
   * an update takes - whether one is installed and something newer is out, and why it cannot be
   * installed when it cannot.
   *
   * @param id - The package.
   * @param entry - What the index says of it; undefined when it lacks it.
   * @param read - The index, as read.
   * @param dependents - The packages and vendors whose ranges an update must be in.
   * @returns Its availability.
   */
  #availabilityOf(
    id: string,
    entry: PackageIndexEntry | undefined,
    read: PackageIndexRead,
    dependents: readonly Dependent[],
  ): Availability {
    const versions = [...(entry?.versions ?? [])].sort((left, right) =>
      compareVersions(right.version, left.version),
    );
    const fitting = versions.filter((release) => this.#fits(release));
    const newest = versions[0];
    const row = this.#entries.get(id)?.row;
    const installed = row?.version ?? null;
    const accepted =
      installed === null
        ? fitting[0]
        : fitting.find((release) => isAccepted(id, release.version, dependents));
    const latest = accepted ?? fitting[0];

    return {
      latest:
        latest === undefined
          ? null
          : {
              version: latest.version,
              requires: latest.requires,
              provides: latest.provides,
              publishedAt: latest.publishedAt,
              changelogUrl: latest.changelogUrl ?? null,
              source: sourceOf(latest.artifact.url),
            },
      newestVersion: newest?.version ?? null,
      installedVersion: installed,
      hasUpdate:
        installed !== null &&
        accepted !== undefined &&
        compareVersions(accepted.version, installed) > 0,
      hasNewBuild: row !== undefined && this.#newBuild(read.index, row) !== undefined,
      unavailableReason:
        installed !== null || latest !== undefined
          ? null
          : clipped(this.#whyUnavailable(newest, read), 512),
    };
  }

  /**
   * Why no release of a package can be installed here.
   *
   * @param newest - Its newest release in the index; undefined when the index lacks it.
   * @param read - The index, as read.
   * @returns The reason, in a sentence.
   */
  #whyUnavailable(newest: PackageRelease | undefined, read: PackageIndexRead): string {
    if (newest === undefined) {
      return read.error === null
        ? 'No release of it is in the package index yet'
        : `The package index could not be read: ${read.error}`;
    }

    return satisfies(this.platformVersion, newest.platform)
      ? `Its newest release, ${newest.version}, is built for the package SDK ${newest.sdk}; this NebulaHome has ${this.sdkVersion}`
      : `Its newest release, ${newest.version}, needs NebulaHome ${newest.platform}; this is ${this.platformVersion}`;
  }

  /**
   * What installing a package would take.
   *
   * @param packageId - The package.
   * @param version - A release; the newest that fits when not said.
   * @returns What would be installed, or why it cannot be.
   */
  public async plan(packageId: string, version?: string): Promise<PackagePlanReply> {
    const read = await this.#options.index.read();
    const plan = this.#planWith(read.index, packageId, version);
    const names = this.#namesFrom(read.index);

    return {
      install: plan.install.map((candidate) => ({
        id: candidate.id,
        version: candidate.version,
        name: names.get(candidate.id) ?? candidate.id,
      })),
      problems: plan.problems.map((problem) =>
        describeDependencyProblem(problem, (id) => names.get(id) ?? id),
      ),
    };
  }

  /**
   * Installs a package and what it needs, and starts them.
   *
   * @param packageId - The package.
   * @param version - A release; the newest that fits when not said.
   * @param requestedBy - The account that asked, kept as each new package's `installed_by`.
   * @returns The packages installed, the one asked for last.
   * @throws {ConflictError} When it cannot be installed, saying why.
   */
  public async install(
    packageId: string,
    version?: string,
    requestedBy?: string,
  ): Promise<InstalledPackage[]> {
    // Before its turn: a slow download holds up no package that is stopped, started or announced.
    const { index } = await this.#options.index.read(true);

    await Promise.all(
      this.#installablePlan(index, packageId, version).install.map(async (candidate) => {
        const existing = this.#entries.get(candidate.id);

        if (existing?.row.version !== candidate.version || !isUp(existing)) {
          await this.#options.archives.fetch(
            this.#releaseIn(index, candidate.id, candidate.version).artifact,
          );
        }
      }),
    );

    return this.#serially(async () => {
      const read = await this.#options.index.read();
      const plan = this.#installablePlan(read.index, packageId, version);
      const installed: Entry[] = [];

      for (const candidate of plan.install) {
        const existing = this.#entries.get(candidate.id);

        // A second click, or a retry after a timeout: the release that runs is left running.
        if (existing?.row.version === candidate.version && isUp(existing)) {
          installed.push(existing);
        } else {
          // One after another: a download each, and each the next one's requirement.
          // eslint-disable-next-line no-await-in-loop -- see above
          installed.push(await this.#installCandidate(read.index, candidate, requestedBy));
        }
      }

      await this.#reconcileContainers();

      for (const entry of installed.filter((each) => !isUp(each))) {
        // eslint-disable-next-line no-await-in-loop -- in order, see above
        await this.#startOne(entry);
      }

      const vendors = await this.#vendors();

      return installed.map((entry) => this.#viewOf(entry, vendors));
    });
  }

  /**
   * Updates a package to the newest release that fits and that everything needing it accepts,
   * rolling back if it fails to run.
   *
   * @param packageId - The package.
   * @param isIndexReadAgain - Whether to read the index again first; a round of updates reads it
   *   once for all its packages.
   * @returns It, as it now stands.
   * @throws {ConflictError} When there is no newer release, or a dependent's range excludes it.
   */
  public async update(packageId: string, isIndexReadAgain = true): Promise<InstalledPackage> {
    // Before its turn, as an install does.
    const { index } = await this.#options.index.read(isIndexReadAgain);
    const offered = this.#updateRelease(this.#require(packageId), index, await this.#dependents());

    await this.#options.archives.fetch(offered.release.artifact);

    return this.#serially(async () => {
      const entry = this.#require(packageId);
      const read = await this.#options.index.read();
      const { release, isRebuild } = this.#updateRelease(
        entry,
        read.index,
        await this.#dependents(),
      );

      if (isRebuild) {
        await this.#whileUpdating(entry, async () => this.#reinstall(entry, release));

        return this.#viewOf(entry, await this.#vendors());
      }

      const files = await installPackageRelease(
        { id: packageId, version: release.version, artifact: release.artifact },
        this.#options.packagesDir,
        this.#options.archives,
      );
      const previous = entry.row.version;

      // From the stop until it runs again its entities say so, and commands to them wait (core).
      await this.#whileUpdating(entry, async () => {
        await this.#stopProcess(entry);
        await this.#options.store.update(packageId, {
          version: files.manifest.version,
          runtime: files.manifest.runtime,
          manifest: files.manifest,
          previousVersion: previous,
          source: sourceOf(release.artifact.url),
          artifactSha256: release.artifact.sha256,
          state: 'installed',
          lastError: null,
        });
        entry.row = {
          ...entry.row,
          version: files.manifest.version,
          runtime: files.manifest.runtime,
          previousVersion: previous,
          source: sourceOf(release.artifact.url),
          artifactSha256: release.artifact.sha256,
          state: 'installed',
        };
        entry.files = files;
        entry.process = undefined;
        entry.rollbackTo = { version: previous, untilMs: Date.now() + ROLLBACK_WINDOW_MS };
        await this.#removeOldReleases(packageId, [files.manifest.version, previous]);
        this.#publish('installed', entry);
        this.#report(release.artifact.url, packageId, files.manifest.version, 'update');
        await this.#reconcileContainers();
        await this.#startOne(entry);
      });

      return this.#viewOf(entry, await this.#vendors());
    });
  }

  /**
   * What the release an install or update would take holds, for the owner's trust (ROOT
   * PLAN_INTEGRATIONS_V2.md §5.12): the release {@link install} or {@link update} takes, from the
   * index read again as they read it, and the packages an install brings in with it. Whether one is
   * official is the Community Hub's word, asked now; a file of the local folder, or a Hub that does
   * not answer, is not official.
   *
   * @param packageId - The package.
   * @param version - For an install, a release; the newest that fits when not said.
   * @param isUpdate - Whether the release is the one an update takes.
   * @returns The release, whether it is official, whether it has code, and its cards; the same of
   *   what goes in with it.
   * @throws {ConflictError} As the install or update would, before anything is installed.
   * @throws {NotFoundError} For an update of a package not installed.
   */
  public async releaseFacts(
    packageId: string,
    version: string | undefined,
    isUpdate: boolean,
  ): Promise<PackageReleaseFactsReply> {
    const read = await this.#options.index.read(true);

    if (isUpdate) {
      const { release } = this.#updateRelease(
        this.#require(packageId),
        read.index,
        await this.#dependents(),
      );

      return { ...(await this.#factsOf(packageId, release)), others: [] };
    }

    const { install } = this.#installablePlan(read.index, packageId, version);
    const names = this.#namesFrom(read.index);
    const planned = install.find((candidate) => candidate.id === packageId);
    const [facts, others] = await Promise.all([
      this.#factsOf(packageId, this.#releaseIn(read.index, packageId, planned?.version ?? '')),
      Promise.all(
        install
          .filter((candidate) => candidate.id !== packageId)
          .map(async ({ id, version: taken }) => ({
            id,
            name: names.get(id) ?? id,
            ...(await this.#factsOf(id, this.#releaseIn(read.index, id, taken))),
          })),
      ),
    ]);

    return { ...facts, others };
  }

  /**
   * What one release holds that trust reads.
   *
   * @param packageId - The package.
   * @param release - The release.
   * @returns Its version, whether it is official, whether it has code, and its cards.
   */
  async #factsOf(packageId: string, release: PackageRelease): Promise<ReleaseFacts> {
    const entry = this.#entries.get(packageId);
    // The bytes installed: their manifest is at hand, and nothing is downloaded.
    const manifest =
      entry?.row.artifactSha256 === release.artifact.sha256
        ? entry.files.manifest
        : await this.#manifestOf(packageId, release);
    const isOfficial =
      sourceOf(release.artifact.url) === 'index' &&
      (await this.#options.hub.detail('package', packageId).then(
        (detail) => detail.isOfficial,
        () => false,
      ));

    return { version: release.version, isOfficial, ...packageTrustFactsOf(manifest) };
  }

  /**
   * Runs work while saying a package is being updated. The update ends once the package runs
   * again or cannot (`#setState`), not when its process is spawned: until it serves its commands,
   * those core holds for it would fail.
   *
   * @param entry - The package.
   * @param work - What replaces its process.
   * @returns What the work returned.
   */
  async #whileUpdating<T>(entry: Entry, work: () => Promise<T>): Promise<T> {
    this.#announceUpdate(entry, true);

    try {
      const result = await work();

      if (entry.row.state !== 'starting') {
        this.#announceUpdate(entry, false);
      }

      return result;
    } catch (error: unknown) {
      this.#announceUpdate(entry, false);

      throw error;
    }
  }

  /**
   * Says a package's update starts or ends (`nebula.v1.event.update`), once each.
   *
   * @param entry - The package, whose id is the source core routes its commands by.
   * @param isUpdating - Whether it starts.
   */
  #announceUpdate(entry: Entry, isUpdating: boolean): void {
    if (entry.isUpdating === isUpdating) {
      return;
    }

    entry.isUpdating = isUpdating;
    this.#options.client.publish(busSubjects.updateEvent(), {
      sources: [entry.row.id],
      phase: isUpdating ? 'start' : 'end',
    });
  }

  /**
   * Removes a package: its process, its containers, its devices, its release - and its data when
   * asked.
   *
   * @param packageId - The package.
   * @param isDataRemoved - Whether what it and its containers kept goes too.
   * @returns Once it is gone.
   * @throws {ConflictError} For a package something needs, or whose entities an alias reads.
   */
  public async remove(packageId: string, isDataRemoved: boolean): Promise<void> {
    await this.#serially(async () => {
      const entry = this.#require(packageId);
      const needing = dependentsOf(packageId, this.#nodes(), await this.#dependents());

      if (needing.length > 0) {
        throw new ConflictError(
          `${entry.files.manifest.name} is needed by ${needing.map((each) => each.id).join(', ')}`,
          {
            details: {
              reason: 'required-by',
              packageId,
              dependents: needing.map((each) => ({ kind: each.kind, id: each.id })),
            },
          },
        );
      }

      const wasUp = isUp(entry);

      // Stopped first, so that it cannot hand its devices over again once they are released.
      await this.#stopProcess(entry);

      try {
        // Before the row: the database keeps it while a device or an entity names it.
        await this.#options.client.request(
          busSubjects.service(CORE_SERVICE, CORE_REMOVE_PACKAGE_METHOD),
          { packageId },
          removePackageReplySchema,
          { timeoutMs: CALL_TIMEOUT_MS },
        );
        await this.#options.store.remove(packageId);
      } catch (error: unknown) {
        // Not removed, so it carries on as it was; it hands its devices over again as it starts.
        if (wasUp) {
          await this.#startOne(entry);
        }

        throw error;
      }

      // Gone, it will not run again: the commands core held for it fail now.
      this.#announceUpdate(entry, false);
      this.#entries.delete(packageId);

      // Before the others are handed over again: left out of them, its compose project would be
      // taken down with its data kept, whatever was asked.
      if (entry.files.manifest.containers.length > 0 || entry.files.compose !== null) {
        await removeManaged(this.#options, {
          ownerKind: 'package',
          vendorId: packageId,
          dependencyIds: entry.files.manifest.containers.map((container) => container.id),
          isDataRemoved,
        });
      }

      await this.#reconcileContainers();

      const folder = path.join(this.#options.packagesDir, packageId);

      if (isDataRemoved) {
        await rm(folder, { recursive: true, force: true });
        await rm(path.join(this.#options.cacheDir, packageId), { recursive: true, force: true });
      } else {
        await this.#removeOldReleases(packageId, []);
      }

      this.#options.client.publish(busSubjects.packageEvent('removed'), {
        packageId,
        version: entry.row.version,
        state: entry.row.state,
      });
      this.#options.logger.info({ packageId, isDataRemoved }, 'Removed a package');
    });
  }

  /**
   * Starts a package the owner stopped, or that failed; one that runs or starts is left as it is.
   *
   * @param packageId - The package.
   * @returns It, as it now stands.
   */
  public async startPackage(packageId: string): Promise<InstalledPackage> {
    return this.#serially(async () => {
      const entry = this.#require(packageId);

      if (!isUp(entry)) {
        await this.#startOne(entry);
      }

      return this.#viewOf(entry, await this.#vendors());
    });
  }

  /**
   * Stops a package, and what depends on it; it stays stopped until started.
   *
   * @param packageId - The package.
   * @returns It, as it now stands.
   * @throws {ConflictError} For the last package that provides a service the house must have.
   */
  public async stopPackage(packageId: string): Promise<InstalledPackage> {
    return this.#serially(async () => {
      const entry = this.#require(packageId);

      await this.#stopProcess(entry);
      await this.#setState(entry, 'stopped', null);
      await this.#reconcileContainers();

      return this.#viewOf(entry, await this.#vendors());
    });
  }

  /**
   * Restarts a package.
   *
   * @param packageId - The package.
   * @returns It, as it now stands.
   */
  public async restartPackage(packageId: string): Promise<InstalledPackage> {
    return this.#serially(async () => {
      const entry = this.#require(packageId);

      await this.#stopProcess(entry);
      await this.#startOne(entry);

      return this.#viewOf(entry, await this.#vendors());
    });
  }

  /**
   * Saves what the owner configured, and starts the package again with it - or, when every
   * field that changed is live and the package runs, hands it the settings instead.
   *
   * @param packageId - The package.
   * @param values - The settings, secrets sealed by `api`.
   * @returns It, as it now stands.
   */
  public async configure(packageId: string, values: JsonObject): Promise<InstalledPackage> {
    return this.#serially(async () => {
      const entry = this.#require(packageId);
      const previous = entry.row.config;
      // A secret the owner left as it was comes back as the mask it was served as: the sealed
      // value kept here is the one that holds.
      const kept: JsonObject = Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
          key,
          isMask(value) && previous[key] !== undefined ? previous[key] : value,
        ]),
      );
      const changed = [...new Set([...Object.keys(previous), ...Object.keys(kept)])].filter(
        (key) => !isDeepStrictEqual(previous[key], kept[key]),
      );
      const live = new Set(
        [
          ...(entry.files.setup?.transport.fields ?? []),
          ...(entry.files.setup?.options.fields ?? []),
        ]
          .filter((field) => field.isLive === true)
          .map((field) => field.key),
      );

      await this.#options.store.update(packageId, { config: kept });
      entry.row = { ...entry.row, config: kept };

      if (
        entry.row.state === 'running' &&
        changed.length > 0 &&
        changed.every((key) => live.has(key)) &&
        (await this.#tellSettings(entry, changed))
      ) {
        this.#publish('configured', entry);

        return this.#viewOf(entry, await this.#vendors());
      }

      if (entry.row.state !== 'stopped' && entry.row.state !== 'disabled') {
        await this.#stopProcess(entry);
        await this.#reconcileContainers();
        await this.#startOne(entry);
      }

      return this.#viewOf(entry, await this.#vendors());
    });
  }

  /**
   * A package's log.
   *
   * @param packageId - The package.
   * @param tail - How many lines at most.
   * @param since - Only after this cursor.
   * @returns The lines.
   */
  public logs(packageId: string, tail: number, since?: string): ReturnType<LogRing['read']> {
    const entry = this.#require(packageId);

    return (entry.process?.logs ?? entry.notes).read(tail, since);
  }

  /**
   * Takes a package process's announcement: it runs, with these methods.
   *
   * @param request - Which package, which release, which methods.
   * @returns Once recorded.
   */
  public async announce(request: PackageAnnounceRequest): Promise<void> {
    await this.#serially(async () => {
      const entry = this.#require(request.packageId);

      entry.rpcMethods = request.rpcMethods;
      clearTimeout(entry.announce);

      if (entry.row.state === 'starting') {
        await this.#running(entry);
      }
    });
  }

  /**
   * This platform's release, which each package's range is checked against.
   *
   * @returns The version.
   */
  public get platformVersion(): string {
    return this.#options.config.NEBULA_PLATFORM_VERSION;
  }

  /**
   * The package SDK version this platform implements, without a prerelease: a platform that
   * implements `1.0.0-rc.2` runs what was built against `^1.0.0`.
   *
   * @returns The version.
   */
  public get sdkVersion(): string {
    return SDK_VERSION.split('-')[0] ?? SDK_VERSION;
  }

  /**
   * Says whether a release works with this platform: its NebulaHome range, and the SDK it was
   * built with.
   *
   * @param release - Its ranges.
   * @param release.platform - The NebulaHome versions it works with.
   * @param release.sdk - The SDK versions it was built against.
   * @returns True when both are met.
   */
  #fits(release: { readonly platform: string; readonly sdk: string }): boolean {
    return (
      satisfies(this.platformVersion, release.platform) && satisfies(this.sdkVersion, release.sdk)
    );
  }

  // --- loading ------------------------------------------------------------------------------

  /** Reads the installed packages into the entries. */
  async #load(): Promise<void> {
    const { store, logger } = this.#options;
    const rows = await store.list();

    for (const row of rows) {
      const root = path.join(this.#options.packagesDir, row.id, row.version);

      try {
        // eslint-disable-next-line no-await-in-loop -- one folder per installed package
        this.#entries.set(row.id, this.#entryOf(row, await readPackageFiles(root)));
      } catch (error: unknown) {
        const parsed = packageManifestSchema.safeParse(row.manifest);

        logger.error(
          { err: error, packageId: row.id, root },
          'An installed package’s files are missing',
        );

        if (parsed.success) {
          const entry = this.#entryOf(row, {
            root,
            manifest: parsed.data,
            setup: null,
            compose: null,
          });

          this.#entries.set(row.id, entry);
          // eslint-disable-next-line no-await-in-loop -- see above
          await this.#setState(
            entry,
            'failed',
            'Its files are missing from the data directory: install it again',
          );
        }
      }
    }
  }

  /**
   * An entry for a row and its files.
   *
   * @param row - The row.
   * @param files - The folder, read.
   * @returns The entry.
   */
  #entryOf(row: PackageRow, files: PackageFiles): Entry {
    return {
      row,
      files,
      process: undefined,
      rpcMethods: [],
      announce: undefined,
      notes: new LogRing(200),
      rollbackTo: undefined,
      isUpdating: false,
    };
  }

  // --- running ------------------------------------------------------------------------------

  /**
   * Starts one package, or records why it waits.
   *
   * @param entry - The package.
   * @returns Once started, or found waiting.
   */
  async #startOne(entry: Entry): Promise<void> {
    const { manifest } = entry.files;

    if (!satisfies(this.platformVersion, manifest.platform)) {
      await this.#setState(
        entry,
        'failed',
        `It needs NebulaHome ${manifest.platform}; this is ${this.platformVersion}`,
      );

      return;
    }

    if (!satisfies(this.sdkVersion, manifest.sdk)) {
      await this.#setState(
        entry,
        'failed',
        describeDependencyProblem(
          { kind: 'sdk', by: manifest.id, range: manifest.sdk, version: this.sdkVersion },
          () => manifest.name,
        ),
      );

      return;
    }

    const problems = unmetRequirements(manifest.id, manifest.requires, this.#nodes(), {
      platformVersion: this.platformVersion,
      satisfies,
    });

    if (problems.length > 0) {
      const names = this.#installedNames();

      await this.#setState(
        entry,
        'waiting-dependency',
        problems
          .map((problem) => describeDependencyProblem(problem, (id) => names.get(id) ?? id))
          .join('; '),
      );

      return;
    }

    if (manifest.runtime !== 'node' || manifest.server === undefined) {
      entry.notes.push(
        'stdout',
        `${manifest.name} ${manifest.version} started: it runs no process of its own`,
      );
      await this.#running(entry);

      return;
    }

    const { dataDir, cacheDir } = this.#foldersOf(manifest.id);

    try {
      await mkdir(dataDir, { recursive: true });
      await mkdir(cacheDir, { recursive: true });
    } catch (error: unknown) {
      await this.#setState(
        entry,
        'failed',
        `${manifest.name}'s folders could not be made: ${errorMessage(error)}`,
      );

      return;
    }

    entry.process ??= new PackageProcess(
      {
        id: manifest.id,
        runner: this.#options.runner,
        entry: path.resolve(entry.files.root, manifest.server.entry),
        cwd: entry.files.root,
        env: this.#environmentOf(entry),
      },
      {
        logger: this.#options.logger,
        relay: this.#options.relayOf?.(manifest.id),

        /**
         * Follows the process, one change after another with the operations.
         *
         * @param state - Where it stands.
         */
        onState: (state) => {
          void this.#serially(async () => this.#processState(entry, state));
        },
      },
    );
    await this.#setState(entry, 'starting', null);
    entry.process.start();
    clearTimeout(entry.announce);
    entry.announce = setTimeout(() => {
      // Running without announcing - a package with no methods, run by an older runner - is running.
      void this.#serially(async () => {
        if (entry.row.state === 'starting' && entry.process?.isRunning === true) {
          await this.#running(entry);
        }
      });
    }, this.#options.config.PACKET_MANAGER_ANNOUNCE_TIMEOUT_MS);
    entry.announce.unref();
  }

  /**
   * Where a package keeps what it keeps, and what it can make again.
   *
   * @param packageId - The package.
   * @returns `packages/<id>/data/` and `cache/packages/<id>/` of the data directory.
   */
  #foldersOf(packageId: string): { dataDir: string; cacheDir: string } {
    return {
      dataDir: path.join(this.#options.packagesDir, packageId, 'data'),
      cacheDir: path.join(this.#options.cacheDir, packageId),
    };
  }

  /**
   * What a package's process environment is.
   *
   * @param entry - The package.
   * @returns The environment: only what the package is given.
   */
  #environmentOf(entry: Entry): Record<string, string> {
    const { manifest } = entry.files;
    const { config } = this.#options;
    const { dataDir, cacheDir } = this.#foldersOf(manifest.id);

    return {
      ...(config.PATH === undefined ? {} : { PATH: config.PATH }),
      ...(config.TZ === undefined ? {} : { TZ: config.TZ }),
      NODE_ENV: config.NODE_ENV,
      LOG_LEVEL: config.LOG_LEVEL,
      HOME: dataDir,
      NATS_URL: config.NATS_URL,
      NEBULA_PACKAGE_ID: manifest.id,
      NEBULA_PACKAGE_VERSION: manifest.version,
      NEBULA_PACKAGE_DATA_DIR: dataDir,
      NEBULA_PACKAGE_CACHE_DIR: cacheDir,
      NEBULA_PACKAGE_SETTINGS: JSON.stringify(this.#settingsOf(entry)),
      NEBULA_PLATFORM_VERSION: this.platformVersion,
    };
  }

  /**
   * A package's settings, secrets opened, over its setup's constants and its fields' defaults:
   * a default holds until the owner saves another value.
   *
   * @param entry - The package.
   * @returns The settings.
   */
  #settingsOf(entry: Entry): JsonObject {
    const setup = entry.files.setup;
    const defaults = Object.fromEntries(
      [...(setup?.transport.fields ?? []), ...(setup?.options.fields ?? [])].flatMap(
        (field): [string, JsonObject[string]][] =>
          'default' in field && field.default !== undefined ? [[field.key, field.default]] : [],
      ),
    );

    return {
      ...(setup?.transport.constants ?? {}),
      ...(setup?.options.constants ?? {}),
      ...defaults,
      ...openSecrets(entry.row.config, this.#options.secretsKey),
    };
  }

  /**
   * Follows what a package's process says.
   *
   * @param entry - The package.
   * @param state - Where its process stands.
   * @returns Once recorded.
   */
  async #processState(entry: Entry, state: ProcessState): Promise<void> {
    switch (state.kind) {
      case 'starting': {
        if (entry.row.state !== 'starting') {
          await this.#setState(entry, 'starting', entry.row.lastError);
        }

        return;
      }

      case 'exited': {
        entry.rpcMethods = [];
        await this.#setState(entry, 'starting', `${state.reason} - starting again`);

        return;
      }

      case 'failed': {
        entry.rpcMethods = [];

        if (entry.rollbackTo !== undefined && Date.now() < entry.rollbackTo.untilMs) {
          await this.#rollBack(entry, state.reason);

          return;
        }

        await this.#setState(entry, 'failed', state.reason);

        return;
      }

      case 'stopped': {
        entry.rpcMethods = [];
      }
    }
  }

  /**
   * Goes back to the release before an update that fails to run.
   *
   * @param entry - The package.
   * @param reason - Why the new one failed.
   * @returns Once the old one is starting.
   */
  async #rollBack(entry: Entry, reason: string): Promise<void> {
    const target = entry.rollbackTo;

    entry.rollbackTo = undefined;

    if (target === undefined) {
      return;
    }

    const failedVersion = entry.row.version;

    // Like the update itself: commands wait until the release gone back to runs.
    await this.#whileUpdating(entry, async () => {
      const files = await readPackageFiles(
        path.join(this.#options.packagesDir, entry.row.id, target.version),
      );

      this.#options.logger.warn(
        { packageId: entry.row.id, failed: failedVersion, back: target.version, reason },
        'An updated package failed to run; going back to the release before',
      );
      await this.#options.store.update(entry.row.id, {
        version: target.version,
        runtime: files.manifest.runtime,
        manifest: files.manifest,
        previousVersion: failedVersion,
        // The archive of the release gone back to is not kept: its build is its version.
        artifactSha256: null,
        lastError: `${failedVersion} failed to run (${reason}); went back to ${target.version}`,
      });
      entry.row = {
        ...entry.row,
        version: target.version,
        previousVersion: failedVersion,
        artifactSha256: null,
      };
      entry.files = files;
      entry.process = undefined;
      // Its containers go back with it: they were made as the release that failed declares them.
      await this.#reconcileContainers();
      await this.#startOne(entry);
    });
  }

  /**
   * Records that a package runs, and starts what was waiting for it.
   *
   * @param entry - The package.
   * @returns Once they are started.
   */
  async #running(entry: Entry): Promise<void> {
    await this.#setState(entry, 'running', null, { lastStartedAt: new Date() });

    for (const waiting of this.#entries.values()) {
      if (waiting.row.state === 'waiting-dependency') {
        // eslint-disable-next-line no-await-in-loop -- one after another, each maybe the next's need
        await this.#startOne(waiting);
      }
    }
  }

  /**
   * Stops a package's process, when it has one.
   *
   * @param entry - The package.
   * @returns Once it has exited.
   */
  async #stopProcess(entry: Entry): Promise<void> {
    clearTimeout(entry.announce);
    entry.announce = undefined;
    await entry.process?.stop();
    entry.rpcMethods = [];
  }

  /**
   * Changes a package's state, records it, says it, and stops what depended on it when it no
   * longer runs.
   *
   * @param entry - The package.
   * @param state - Its new state.
   * @param lastError - Why, when it did not go well; null otherwise.
   * @param extra - Anything else to record.
   * @param extra.lastStartedAt - When it started, once it runs.
   * @returns Once recorded.
   */
  async #setState(
    entry: Entry,
    state: PackageState,
    lastError: string | null,
    extra: { readonly lastStartedAt?: Date } = {},
  ): Promise<void> {
    const was = entry.row.state;

    entry.row = { ...entry.row, state, lastError, ...extra };
    await this.#options.store.update(entry.row.id, { state, lastError, ...extra });

    // Running again, or not going to: its update ends, and the commands core held go through.
    if (state !== 'starting') {
      this.#announceUpdate(entry, false);
    }

    if (state === 'running' && was !== 'running') {
      this.#publish('started', entry);
    }

    if (was === 'running' && state !== 'running') {
      this.#publish('stopped', entry);

      for (const dependent of this.#entries.values()) {
        const needs =
          dependent.row.id !== entry.row.id &&
          (entry.row.id in dependent.files.manifest.requires.packages ||
            dependent.files.manifest.requires.services.some((service) =>
              entry.files.manifest.provides.includes(service),
            ));

        if (needs && (dependent.row.state === 'running' || dependent.row.state === 'starting')) {
          // eslint-disable-next-line no-await-in-loop -- one after another, as they started
          await this.#stopProcess(dependent);
          // eslint-disable-next-line no-await-in-loop -- see above
          await this.#setState(
            dependent,
            'waiting-dependency',
            `${entry.files.manifest.name} is not running`,
          );
        }
      }
    }
  }

  /**
   * Hands a running package a live change of its settings.
   *
   * @param entry - The package.
   * @param changed - The keys that changed.
   * @returns Whether it took them; when it did not, it is started again instead.
   */
  async #tellSettings(entry: Entry, changed: readonly string[]): Promise<boolean> {
    try {
      await this.#options.client.request(
        busSubjects.service(entry.row.id, PACKAGE_SETTINGS_METHOD),
        { values: this.#settingsOf(entry), changed },
        z.unknown(),
      );

      return true;
    } catch (error: unknown) {
      this.#options.logger.warn(
        { err: error, packageId: entry.row.id },
        'A package did not take its settings live; starting it again',
      );

      return false;
    }
  }

  /**
   * Says a package's event.
   *
   * @param event - What happened.
   * @param entry - The package.
   */
  #publish(event: 'installed' | 'started' | 'stopped' | 'configured', entry: Entry): void {
    this.#options.client.publish(busSubjects.packageEvent(event), {
      packageId: entry.row.id,
      version: entry.row.version,
      state: entry.row.state,
    });
  }

  // --- containers ---------------------------------------------------------------------------

  /**
   * Hands the supervisor every container the packages that should run declare, and every
   * compose project they run, whole.
   */
  async #reconcileContainers(): Promise<void> {
    const vendors = [...this.#entries.values()]
      .filter(
        (entry) =>
          entry.files.manifest.containers.length > 0 &&
          entry.row.state !== 'stopped' &&
          entry.row.state !== 'disabled',
      )
      .flatMap((entry) => {
        try {
          return [
            {
              vendorId: entry.row.id,
              containers: renderContainers(
                entry.row.id,
                entry.files.manifest.containers,
                this.#settingsOf(entry),
                'package',
              ),
            },
          ];
        } catch (error: unknown) {
          entry.notes.push('stderr', errorMessage(error));

          return [];
        }
      });

    const composeProjects = [...this.#entries.values()].flatMap((entry) =>
      entry.files.compose === null ||
      entry.row.state === 'stopped' ||
      entry.row.state === 'disabled'
        ? []
        : [
            {
              packageId: entry.row.id,
              file: entry.files.compose,
              values: composeValuesOf(this.#settingsOf(entry)),
            },
          ],
    );

    try {
      await this.#options.client.request(
        busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.reconcile),
        { ownerKind: 'package', vendors, composeProjects },
        managedReplySchema,
        { timeoutMs: CALL_TIMEOUT_MS },
      );
    } catch (error: unknown) {
      // No supervisor - development without Docker - is no container, not a failure of the rest.
      this.#options.logger.debug({ err: error }, 'Could not hand the packages’ containers over');
    }
  }

  // --- installing ---------------------------------------------------------------------------

  /**
   * Plans an install against the index.
   *
   * @param index - The index; null when it could not be read.
   * @param packageId - The package.
   * @param version - A release, or the newest.
   * @returns The plan.
   */
  #planWith(
    index: PackageIndex | null,
    packageId: string,
    version: string | undefined,
  ): ReturnType<typeof planInstall> {
    const available = new Map<string, Candidate[]>(
      (index?.packages ?? []).map((entry) => [
        entry.id,
        entry.versions.map((release) => ({
          id: entry.id,
          version: release.version,
          platform: release.platform,
          sdk: release.sdk,
          requires: release.requires,
          provides: release.provides,
        })),
      ]),
    );

    return planInstall(packageId, version, {
      installed: this.#nodes(),
      available,
      platformVersion: this.platformVersion,
      sdkVersion: this.sdkVersion,
      satisfies,
    });
  }

  /**
   * Plans an install that can be done.
   *
   * @param index - The index; null when it could not be read.
   * @param packageId - The package.
   * @param version - A release, or the newest.
   * @returns The plan, without problems.
   * @throws {ConflictError} When it cannot be installed, saying why.
   */
  #installablePlan(
    index: PackageIndex | null,
    packageId: string,
    version: string | undefined,
  ): ReturnType<typeof planInstall> {
    const plan = this.#planWith(index, packageId, version);

    if (plan.problems.length > 0) {
      const names = this.#namesFrom(index);

      throw new ConflictError(
        plan.problems
          .map((problem) => describeDependencyProblem(problem, (id) => names.get(id) ?? id))
          .join('; '),
        { details: { reason: 'cannot-install', packageId } },
      );
    }

    return plan;
  }

  /**
   * One release of the index.
   *
   * @param index - The index.
   * @param packageId - The package.
   * @param version - The release.
   * @returns It.
   * @throws {NotFoundError} When the index does not have it.
   */
  #releaseIn(index: PackageIndex | null, packageId: string, version: string): PackageRelease {
    const release = index?.packages
      .find((entry) => entry.id === packageId)
      ?.versions.find((each) => each.version === version);

    if (release === undefined) {
      throw new NotFoundError(`The index has no ${packageId} ${version}`);
    }

    return release;
  }

  /**
   * The manifest of a release not installed, read out of its archive - which is kept, for the
   * install that follows.
   *
   * @param packageId - The package.
   * @param release - The release.
   * @returns Its manifest.
   * @throws {ValidationError} When the archive is not the one the index names, or has no manifest
   *   that holds together.
   */
  async #manifestOf(packageId: string, release: PackageRelease): Promise<PackageManifest> {
    // shortcut: the package index names neither code nor cards, so the archive is downloaded to
    // answer; drop once the index carries them as the integrations index does.
    const file = await this.#options.archives.fetch(release.artifact);
    const parsed = packageManifestSchema.safeParse(await manifestIn(file, MANIFEST_FILE));

    if (!parsed.success) {
      throw new ValidationError(
        `${packageId} ${release.version} has no ${MANIFEST_FILE} that holds together`,
      );
    }

    return parsed.data;
  }

  /**
   * The release an update takes: another build of the version installed, unless a newer release
   * everything needing the package accepts is out; else that newer release.
   *
   * @param entry - The package.
   * @param index - The index.
   * @param dependents - The packages and vendors whose ranges it must be in.
   * @returns The release, and whether it is a rebuild of the version installed.
   * @throws {ConflictError} When there is no newer release, or a dependent's range excludes it.
   */
  #updateRelease(
    entry: Entry,
    index: PackageIndex | null,
    dependents: readonly Dependent[],
  ): { release: PackageRelease; isRebuild: boolean } {
    const packageId = entry.row.id;
    const release = this.#newestRelease(index, packageId, dependents);
    const rebuilt = this.#newBuild(index, entry.row);

    if (
      rebuilt !== undefined &&
      (release === undefined || compareVersions(release.version, entry.row.version) <= 0)
    ) {
      return { release: rebuilt, isRebuild: true };
    }

    // shortcut: a house moved to a narrower channel keeps a newer prerelease until a release of
    // its channel passes it; offer a downgrade here if owners ask for one.
    if (release === undefined || compareVersions(release.version, entry.row.version) <= 0) {
      const newest = this.#newestRelease(index, packageId);

      // A newer release is out, and something needing this package would not take it.
      if (newest !== undefined && compareVersions(newest.version, entry.row.version) > 0) {
        throw new ConflictError(
          blockedUpdate(packageId, newest.version, dependents, satisfies)
            .map((problem) => describeDependencyProblem(problem))
            .join('; '),
          {
            details: { reason: 'required-by', packageId },
          },
        );
      }

      throw new ConflictError(
        `${entry.files.manifest.name} ${entry.row.version} is the newest release`,
        {
          details: { reason: 'up-to-date', packageId },
        },
      );
    }

    return { release, isRebuild: false };
  }

  /**
   * Installs one release of a plan: downloads, checks, unpacks and records it.
   *
   * @param index - The index it is in.
   * @param candidate - The release.
   * @param requestedBy - The account that asked, written on a new row.
   * @returns Its entry.
   * @throws {NotFoundError} When the index does not have it after all.
   */
  async #installCandidate(
    index: PackageIndex | null,
    candidate: Candidate,
    requestedBy: string | undefined,
  ): Promise<Entry> {
    const release = this.#releaseIn(index, candidate.id, candidate.version);

    const files = await installPackageRelease(
      { id: candidate.id, version: candidate.version, artifact: release.artifact },
      this.#options.packagesDir,
      this.#options.archives,
    );
    const existing = this.#entries.get(candidate.id);

    if (existing === undefined) {
      await this.#options.store.insert({
        id: candidate.id,
        manifest: files.manifest,
        source: sourceOf(release.artifact.url),
        state: 'installed',
        artifactSha256: release.artifact.sha256,
        installedBy: requestedBy ?? null,
      });
    } else {
      await this.#options.store.update(candidate.id, {
        version: files.manifest.version,
        runtime: files.manifest.runtime,
        manifest: files.manifest,
        source: sourceOf(release.artifact.url),
        artifactSha256: release.artifact.sha256,
        state: 'installed',
      });
    }

    const row = (await this.#options.store.list()).find((each) => each.id === candidate.id);

    if (row === undefined) {
      throw new Error(`${candidate.id} was installed and its row is not there`);
    }

    const entry = this.#entryOf(row, files);

    // The entry replaced takes its process with it: left running, nothing could stop it again.
    if (existing !== undefined) {
      await this.#stopProcess(existing);
    }

    this.#entries.set(candidate.id, entry);
    this.#publish('installed', entry);

    if (existing?.row.version !== candidate.version) {
      this.#report(
        release.artifact.url,
        candidate.id,
        candidate.version,
        existing === undefined ? 'install' : 'update',
      );
    }

    this.#options.logger.info(
      { packageId: candidate.id, version: candidate.version },
      'Installed a package',
    );

    return entry;
  }

  /**
   * Reports an install of a release of the index to the Community Hub; a local file's is not.
   *
   * @param url - The archive's address, which says where the release came from.
   * @param packageId - The package.
   * @param version - The release.
   * @param action - Whether it is new to the house, or an update.
   */
  #report(url: string, packageId: string, version: string, action: 'install' | 'update'): void {
    if (sourceOf(url) === 'index') {
      this.#options.reporter?.report({ kind: 'package', slug: packageId, version, action });
    }
  }

  /**
   * The newest release of a package that works with this platform and its SDK - and, when said,
   * that everything needing the package accepts.
   *
   * @param index - The index.
   * @param packageId - The package.
   * @param dependents - The packages and vendors whose ranges it must be in; any when not said.
   * @returns The release, or undefined.
   */
  #newestRelease(
    index: PackageIndex | null,
    packageId: string,
    dependents?: readonly Dependent[],
  ): PackageRelease | undefined {
    return index?.packages
      .find((entry) => entry.id === packageId)
      ?.versions.filter(
        (release) =>
          this.#fits(release) &&
          (dependents === undefined || isAccepted(packageId, release.version, dependents)),
      )
      .sort((left, right) => compareVersions(right.version, left.version))[0];
  }

  /**
   * Another build of the version a package has installed, in the local folder: the same version,
   * other bytes.
   *
   * @param index - The index, the local folder's releases in it.
   * @param row - The package's row.
   * @returns The release, or undefined when there is none.
   */
  #newBuild(index: PackageIndex | null, row: PackageRow): PackageRelease | undefined {
    return index?.packages
      .find((entry) => entry.id === row.id)
      ?.versions.find(
        (release) =>
          release.version === row.version &&
          sourceOf(release.artifact.url) === 'local' &&
          release.artifact.sha256 !== row.artifactSha256 &&
          this.#fits(release),
      );
  }

  /**
   * Installs another build of the version a package runs: its process stopped, the archive
   * unpacked over the release's folder, and started again. There is no going back to the build
   * before - it is a build being tried.
   *
   * @param entry - The package.
   * @param release - The build, from the local folder.
   * @returns Once it is starting.
   */
  async #reinstall(entry: Entry, release: PackageRelease): Promise<void> {
    await this.#stopProcess(entry);

    const files = await installPackageRelease(
      { id: entry.row.id, version: release.version, artifact: release.artifact },
      this.#options.packagesDir,
      this.#options.archives,
    );

    await this.#options.store.update(entry.row.id, {
      runtime: files.manifest.runtime,
      manifest: files.manifest,
      source: 'local',
      artifactSha256: release.artifact.sha256,
      state: 'installed',
      lastError: null,
    });
    entry.row = {
      ...entry.row,
      runtime: files.manifest.runtime,
      source: 'local',
      artifactSha256: release.artifact.sha256,
      state: 'installed',
    };
    entry.files = files;
    entry.process = undefined;
    entry.rollbackTo = undefined;
    this.#publish('installed', entry);
    this.#options.logger.info(
      { packageId: entry.row.id, version: release.version, build: buildOf(entry.row) },
      'Installed another build of a package',
    );
    await this.#reconcileContainers();
    await this.#startOne(entry);
  }

  /**
   * Deletes the unpacked releases of a package but some.
   *
   * @param packageId - The package.
   * @param keep - The versions to keep, and `data`.
   * @returns Once deleted.
   */
  async #removeOldReleases(packageId: string, keep: readonly string[]): Promise<void> {
    const folder = path.join(this.#options.packagesDir, packageId);
    let names: string[];

    try {
      names = await readdir(folder);
    } catch {
      return;
    }

    await Promise.all(
      names
        .filter((name) => name !== 'data' && !keep.includes(name))
        .map(async (name) => rm(path.join(folder, name), { recursive: true, force: true })),
    );
  }

  // --- dependencies and views ---------------------------------------------------------------

  /**
   * The installed packages, as the resolver reads them.
   *
   * @returns One node per package.
   */
  #nodes(): InstalledNode[] {
    return [...this.#entries.values()].map((entry) => ({
      id: entry.row.id,
      version: entry.row.version,
      requires: entry.files.manifest.requires,
      provides: entry.files.manifest.provides,
      isRunning: entry.row.state === 'running',
    }));
  }

  /**
   * The vendors the hub has loaded, with what each requires.
   *
   * @returns Them; none when the hub does not answer.
   */
  async #vendors(): Promise<Dependent[]> {
    try {
      const reply = await this.#options.client.request(
        busSubjects.service(HUB_SERVICE, HUB_CATALOGUE_METHOD),
        {},
        catalogueReplySchema,
        { timeoutMs: 3000 },
      );

      return reply.vendors.map((vendor) => ({
        kind: 'vendor' as const,
        id: vendor.id,
        requires: vendor.requires,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Everything with requirements: the installed packages and the vendors.
   *
   * @returns The dependents.
   */
  async #dependents(): Promise<Dependent[]> {
    return [
      ...[...this.#entries.values()].map((entry) => ({
        kind: 'package' as const,
        id: entry.row.id,
        requires: entry.files.manifest.requires,
      })),
      ...(await this.#vendors()),
    ];
  }

  /**
   * The installed packages' names, by id.
   *
   * @returns The names.
   */
  #installedNames(): Map<string, string> {
    return new Map(
      [...this.#entries.values()].map((entry) => [entry.row.id, entry.files.manifest.name]),
    );
  }

  /**
   * The names the index and the installed packages give, by id.
   *
   * @param index - The index.
   * @returns The names.
   */
  #namesFrom(index: PackageIndex | null): Map<string, string> {
    return new Map([
      ...(index?.packages ?? []).map((entry): [string, string] => [entry.id, entry.name]),
      ...this.#installedNames(),
    ]);
  }

  /**
   * One package's view.
   *
   * @param entry - The package.
   * @param vendors - The vendors, with their requirements.
   * @returns The view.
   */
  #viewOf(entry: Entry, vendors: readonly Dependent[]): InstalledPackage {
    const { manifest } = entry.files;
    const nodes: DependencyNode[] = this.#nodes();
    const names = this.#installedNames();
    const packages = [...this.#entries.values()].map((each) => ({
      kind: 'package' as const,
      id: each.row.id,
      requires: each.files.manifest.requires,
    }));
    const usedBy: PackageRelation[] = dependentsOf(manifest.id, nodes, [
      ...packages,
      ...vendors,
    ]).map((dependent) => ({
      kind: dependent.kind,
      id: dependent.id,
      name: names.get(dependent.id) ?? dependent.id,
    }));
    const dependsOn: PackageRelation[] = [
      ...Object.keys(manifest.requires.packages),
      ...manifest.requires.services.flatMap((service) =>
        nodes
          .filter((node) => node.id !== manifest.id && node.provides.includes(service))
          .map((node) => node.id),
      ),
    ]
      .filter((id, index, all) => all.indexOf(id) === index)
      .map((id) => ({ kind: 'package' as const, id, name: names.get(id) ?? id }));
    const problems =
      entry.row.state === 'running'
        ? []
        : unmetRequirements(manifest.id, manifest.requires, this.#nodes(), {
            platformVersion: this.platformVersion,
            satisfies,
          }).map((problem) => describeDependencyProblem(problem, (id) => names.get(id) ?? id));

    return {
      id: manifest.id,
      version: entry.row.version,
      build: buildOf(entry.row),
      name: manifest.name,
      description: manifest.description,
      category: manifest.category,
      runtime: manifest.runtime,
      state: entry.row.state,
      source: entry.row.source,
      repository: manifest.repository ?? null,
      url: manifest.url ?? null,
      color: manifest.color ?? null,
      hasLogo: manifest.logo !== undefined,
      ui: manifest.ui ?? null,
      entityTypes: manifest.entityTypes,
      requires: manifest.requires,
      provides: manifest.provides,
      hasSetup: entry.files.setup !== null,
      previousVersion: entry.row.previousVersion,
      lastStartedAt: entry.row.lastStartedAt,
      lastError: entry.row.lastError,
      installedAt: entry.row.installedAt,
      updatedAt: entry.row.updatedAt,
      rpcMethods: entry.rpcMethods,
      problems,
      usedBy,
      dependsOn,
    };
  }

  /**
   * One package, or a refusal.
   *
   * @param packageId - The package.
   * @returns Its entry.
   * @throws {NotFoundError} When it is not installed.
   */
  #require(packageId: string): Entry {
    const entry = this.#entries.get(packageId);

    if (entry === undefined) {
      throw new NotFoundError(`No package ${packageId} is installed`, { details: { packageId } });
    }

    return entry;
  }

  /**
   * Runs an operation after the ones already queued.
   *
   * @param operation - The operation.
   * @returns What it gives.
   */
  async #serially<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(operation, operation);

    this.#queue = next.catch(() => undefined);

    return next;
  }
}
