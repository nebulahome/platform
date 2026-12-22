/**
 * Replacing the platform's own container with one on a newer image (ARCHITECTURE.md 14), run by the
 * throwaway updater container - the supervisor lives inside the container being replaced, so it
 * cannot do this itself.
 *
 * The new image is tagged with the reference the old container runs, so compose sees no change.
 * The new container's image must say it is the version asked for before the container is started:
 * one that comes up healthy on the old version is an update that did not happen, and is undone.
 * The old container is stopped and its data and database volumes copied aside, because the new
 * version migrates the database and the old one refuses a database newer than itself. The new
 * container is made like the old (`domain/recreate.ts`) and must turn healthy - the image's
 * health check asks every service, not just the proxy; if it does not, it is removed, the volumes
 * are copied back (only when it started: before that nothing wrote to them), the old image takes
 * its name back and the old container starts again. Once the new one is healthy the old container
 * goes, and the old image with it when nothing else uses it. The outcome is written where the
 * page reads it, with what was done and, when the new version did not start, its last lines.
 *
 * Every stage is written down before it begins (`update-records.ts`). An updater cut short - the
 * machine lost power, Docker restarted - is started again by Docker, reads how far it had got, and
 * puts the old version back or goes on watching the new one: nobody has to start the platform by
 * hand.
 *
 * While it works a marker sits beside the outcome (`updates/current.json`): the version that comes
 * up - the new one, or the old one put back - reads it and tells the pages an update is being
 * checked. The outcome takes it away.
 */
import { setTimeout as delay } from 'node:timers/promises';

import {
  BACKUPS_DIRECTORY,
  CACHE_DIRECTORY,
  CONTAINERS_DIRECTORY,
  LOGS_DIRECTORY,
  LOGS_STATE_DIRECTORY,
  UPDATES_DIRECTORY,
} from '@nebulahome/config';
import {
  errorMessage,
  NotFoundError,
  PLATFORM_LABEL,
  type PlatformUpdateOutcome,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { InspectedContainer, InspectedImage } from '../docker/engine-schemas.js';
import type { DockerEngine } from '../docker/engine.js';
import { asideNameOf, containerNameOf, nameBeforeAside } from '../domain/container-name.js';
import { parseLogs } from '../domain/log-frames.js';
import { planRecreate } from '../domain/recreate.js';
import { VERSION_LABEL } from '../domain/versions.js';

import { runHelper, withHelper } from './helper-container.js';
import { removeUnusedImage } from './remove-unused-image.js';
import {
  readUpdateJournal,
  removeUpdateMarker,
  writeUpdateJournal,
  writeUpdateMarker,
  writeUpdateOutcome,
  type UpdateJournal,
} from './update-records.js';
import { waitUntilUp } from './wait-until-up.js';

/** One folder whose volume is copied aside. */
type SnapshotFolder = {
  /** Where the platform's container mounts it. */
  readonly folder: string;

  /** What ends the copy's name. */
  readonly suffix: string;

  /** Its folders left as they are, both ways. */
  readonly excludes: readonly string[];
};

/**
 * The folders copied aside: what a migration or the new version changes.
 *
 * Of the data directory, not the backups and the cache, which no version rewrites and which are the
 * bulk of it; nor the containers' own data: their containers run on while the platform is updated,
 * and swapping it under them would lose what they write. Nor the updater's own records, nor the
 * services' lines: put back, they would hide what the version that failed had to say.
 */
const SNAPSHOT_FOLDERS: readonly SnapshotFolder[] = [
  {
    folder: '/data',
    suffix: 'data',
    excludes: [
      BACKUPS_DIRECTORY,
      CACHE_DIRECTORY,
      CONTAINERS_DIRECTORY,
      LOGS_DIRECTORY,
      LOGS_STATE_DIRECTORY,
      UPDATES_DIRECTORY,
    ],
  },
  { folder: '/var/lib/postgresql/data', suffix: 'postgres', excludes: [] },
];

/** The variable older images gave the services their version in. */
const VERSION_ENV = 'NEBULA_VERSION';

/** Longer than the services' own shutdown, and PostgreSQL's after them (docker-compose.yml). */
export const PLATFORM_STOP_GRACE_SECONDS = 45;

/** What an update needs. */
export type PlatformUpdateOptions = {
  readonly engine: Pick<
    DockerEngine,
    | 'inspectContainer'
    | 'inspectImage'
    | 'tagImage'
    | 'control'
    | 'createVolume'
    | 'removeVolume'
    | 'createContainer'
    | 'connectNetwork'
    | 'renameContainer'
    | 'removeContainer'
    | 'wait'
    | 'logs'
    | 'listContainers'
    | 'removeImage'
  >;
  readonly logger: PlatformLogger;

  /** Which updater this is: started again, it goes on with the update its journal names. */
  readonly updaterId: string;

  /** The platform's container. */
  readonly targetId: string;

  /** The new image, `nebulahome/platform:2026.11.0`. */
  readonly image: string;
  readonly fromVersion: string;
  readonly toVersion: string;

  /** Where the outcome is written: the platform's data folder, as the updater mounts it. */
  readonly dataDir: string;

  /** How long the new container has to turn healthy. */
  readonly healthTimeoutMs?: number;

  /** How often its health is read; a second when not said. */
  readonly pollMs?: number;

  /** How long before putting the old version back is tried again; ten seconds when not said. */
  readonly restoreRetryMs?: number;

  /** The clock. */
  readonly now?: () => Date;
};

/**
 * Fifteen minutes: the image's health check gives a first start ten minutes, for a long
 * migration, and then fails after three checks thirty seconds apart.
 */
const HEALTH_TIMEOUT_MS = 15 * 60_000;

/** How many of a new version's last lines the outcome keeps when it did not start. */
const FAILED_LOG_LINES = 50;

/** How many times putting the old version back is tried: the house has no platform until it is. */
const RESTORE_ATTEMPTS = 3;

/** How long before it is tried again. */
const RESTORE_RETRY_MS = 10_000;

/**
 * What a mount is to `docker run -v`: a volume's name, or the host's folder.
 *
 * @param mount - The mount.
 * @returns It, or undefined for a mount that cannot be copied.
 */
function sourceOf(mount: InspectedContainer['Mounts'][number]): string | undefined {
  return mount.Type === 'volume' ? mount.Name : mount.Type === 'bind' ? mount.Source : undefined;
}

/**
 * The script that makes `/to` hold what `/from` holds.
 *
 * Entry by entry, rather than `cp -a /from/. /to/`, to leave some folders alone in both. It ends
 * with `sync`: a copy still in memory when the power goes is no copy.
 *
 * @param excludes - The names at the top left as they are, on both sides.
 * @returns It, for a POSIX shell.
 */
export function copyScript(excludes: readonly string[]): string {
  const skip =
    excludes.length === 0 ? '' : `case "$name" in ${excludes.join('|')}) continue ;; esac; `;

  /**
   * Does something to every entry of a folder, dot files included, but the ones left alone.
   *
   * @param folder - The folder.
   * @param command - What is done to `$name`.
   * @returns The loop.
   */
  const forEachIn = (folder: string, command: string): string =>
    `cd ${folder}; for name in * .[!.]* ..?*; do ` +
    // A pattern that matches nothing stays as it is written.
    `if [ ! -e "$name" ] && [ ! -L "$name" ]; then continue; fi; ${skip}${command}; done`;

  return [
    'set -e',
    forEachIn('/to', 'rm -rf -- "$name"'),
    forEachIn('/from', 'cp -a -- "$name" /to/'),
    'sync',
  ].join('; ');
}

/** One update, from the first stage or from where an updater before was cut short. */
class PlatformUpdate {
  readonly #options: PlatformUpdateOptions;
  #journal: UpdateJournal;

  /** How long putting the old version back took; null when nothing was put back. */
  #restoredInMs: number | null = null;

  /**
   * Prepares an update; nothing is touched until {@link run}.
   *
   * @param options - The engine, the container, the image and the versions.
   * @param journal - How far it has got.
   */
  public constructor(options: PlatformUpdateOptions, journal: UpdateJournal) {
    this.#options = options;
    this.#journal = journal;
  }

  /**
   * Carries the update out, or on.
   *
   * @param isResumed - Whether an updater before this one had begun it.
   * @returns How it ended.
   */
  public async run(isResumed: boolean): Promise<PlatformUpdateOutcome> {
    const { engine, logger, targetId, dataDir, fromVersion, toVersion } = this.#options;

    await writeUpdateMarker(dataDir, {
      fromVersion,
      toVersion,
      startedAt: this.#journal.startedAt,
    }).catch((error: unknown) => {
      logger.warn({ err: error }, 'Could not leave the marker of the update');
    });

    let old: InspectedContainer;
    let oldImage: InspectedImage | undefined;

    try {
      // Before anything is touched: without it, an update cut short could not be carried on.
      await writeUpdateJournal(dataDir, this.#journal);
      old = await engine.inspectContainer(targetId);
      oldImage = await engine.inspectImage(old.Image);
    } catch (error: unknown) {
      if (this.#journal.stage === 'finishing' && error instanceof NotFoundError) {
        // Cut short after the old container went: only what comes after it is left.
        return this.#finish(null);
      }

      logger.error({ err: error }, "Could not read the platform's container");

      return this.#end(
        'failed',
        isResumed
          ? `The update was cut short, and the platform's container could not be read: ${errorMessage(error)}`
          : `Nothing was changed: the platform's container could not be read: ${errorMessage(error)}`,
      );
    }

    if (this.#journal.stage === 'finishing') {
      return this.#finish(old);
    }

    try {
      if (isResumed) {
        this.#step('The updater was started again: the machine or Docker had restarted');
      }

      if (this.#journal.stage === 'restoring') {
        throw new Error(this.#journal.failure ?? 'The update was cut short');
      }

      if (isResumed && this.#journal.stage === 'replacing') {
        throw new Error('The machine or Docker restarted while the update was being made');
      }

      if (this.#journal.stage === 'replacing') {
        await this.#replace(old, oldImage);
      }

      await this.#confirm(old);
    } catch (error: unknown) {
      return this.#restore(old, errorMessage(error));
    }

    return this.#finish(old);
  }

  /**
   * The platform's container's own name, whether or not it is set aside now.
   *
   * @param old - The container.
   * @returns The name.
   */
  #nameOf(old: InspectedContainer): string {
    const name = containerNameOf([old.Name]);

    return nameBeforeAside(name) ?? name;
  }

  /**
   * Stops the old version, copies its volumes aside and makes the new container; not started.
   *
   * @param old - The old container.
   * @param oldImage - Its image.
   * @throws {Error} When any of it fails, or the new image is of another version.
   */
  async #replace(old: InspectedContainer, oldImage: InspectedImage | undefined): Promise<void> {
    const { engine, image, fromVersion, toVersion } = this.#options;
    const reference = old.Config.Image;
    const name = this.#nameOf(old);

    await engine.tagImage(image, reference);
    this.#step(`Tagged ${image} as ${reference}`);
    await engine.control(old.Id, 'stop', PLATFORM_STOP_GRACE_SECONDS);
    this.#step(`Stopped ${fromVersion}`);

    for (const { folder, suffix } of SNAPSHOT_FOLDERS) {
      const mount = old.Mounts.find((each) => each.Destination === folder);
      const source = mount === undefined ? undefined : sourceOf(mount);

      if (source !== undefined) {
        // eslint-disable-next-line no-await-in-loop -- one volume after another: one disk
        await this.#copyAside(source, folder, suffix);
      }
    }

    const plan = planRecreate(old, oldImage, reference);
    const env = Array.isArray(plan.body['Env']) ? (plan.body['Env'] as string[]) : [];

    // Images before 2026.10.0-alpha.16 set the version as a variable, which the services read:
    // one carried over named the old version.
    plan.body['Env'] = env.filter((entry) => !entry.startsWith(`${VERSION_ENV}=`));

    await engine.renameContainer(old.Id, asideNameOf(name));

    const id = await engine.createContainer(name, plan.body);
    const madeFrom = (await engine.inspectContainer(id)).Image;
    const madeVersion = (await engine.inspectImage(madeFrom))?.Config?.Labels[VERSION_LABEL];

    if (madeVersion !== toVersion) {
      throw new Error(`The new container is ${madeVersion ?? 'of no version'}, not ${toVersion}`);
    }

    await Promise.all(
      plan.networks.map(async (network) =>
        engine.connectNetwork(network.name, id, network.aliases),
      ),
    );
    this.#step(`Made the container of ${toVersion}`);
    // Written before the start: one that fails half-way may still have run the migrations.
    await this.#enter({ stage: 'confirming', hasNewVersionRun: true });
  }

  /**
   * Copies one volume aside.
   *
   * @param source - The volume, or the host's folder.
   * @param folder - Where the platform mounts it.
   * @param suffix - What ends the copy's name.
   */
  async #copyAside(source: string, folder: string, suffix: string): Promise<void> {
    const { engine, fromVersion } = this.#options;
    // Copies kept by an update whose rollback failed are never emptied by the next one.
    const stamp = this.#journal.startedAt.getTime().toString(36);
    const copy = `nebulahome-pre-${fromVersion}-${stamp}-${suffix}`.replaceAll(/[^\w.-]/g, '-');

    // Listed before it is made: one that fails half-way is removed with the others.
    await this.#enter({ snapshots: [...this.#journal.snapshots, { source, copy, folder }] });
    await engine.createVolume(copy, { [PLATFORM_LABEL]: 'true' });
    await this.#copy(source, copy, folder);
    this.#step(`Copied ${folder} aside to ${copy}`);
  }

  /**
   * Copies one folder's content into another in a throwaway container of the new image.
   *
   * @param from - What is copied.
   * @param to - Where; what it held goes.
   * @param folder - The folder it is, for what is left alone.
   */
  async #copy(from: string, to: string, folder: string): Promise<void> {
    const { engine, logger, image } = this.#options;
    const excludes = SNAPSHOT_FOLDERS.find((each) => each.folder === folder)?.excludes ?? [];

    await withHelper(
      { engine, logger },
      {
        image,
        owner: 'updater',
        script: copyScript(excludes),
        hostConfig: { Binds: [`${from}:/from:ro`, `${to}:/to`] },
      },
      async (id) => runHelper({ engine }, id, `Copying ${from} to ${to}`),
    );
  }

  /**
   * Starts the new version, and waits for it to be healthy.
   *
   * @param old - The old container, whose name the new one has.
   * @throws {Error} When it stops, restarts, turns unhealthy or takes too long.
   */
  async #confirm(old: InspectedContainer): Promise<void> {
    const { engine, toVersion } = this.#options;
    const name = this.#nameOf(old);
    const healthTimeoutMs = this.#options.healthTimeoutMs ?? HEALTH_TIMEOUT_MS;

    // Already running when the updater was started again, which Docker takes as done.
    await engine.control(name, 'start');
    this.#step(`Started ${toVersion}; waiting for it to turn healthy`);

    const failure = await waitUntilUp(engine, name, {
      settleMs: healthTimeoutMs,
      healthTimeoutMs,
      ...(this.#options.pollMs === undefined ? {} : { pollMs: this.#options.pollMs }),
    });

    if (failure !== null) {
      throw new Error(`The new version did not start: ${failure}`);
    }

    this.#step(`${toVersion} is healthy`);
  }

  /**
   * Takes away what the update no longer needs: the old container, its image, the copies.
   *
   * @param old - The old container; null when it is gone already.
   * @returns The outcome.
   */
  async #finish(old: InspectedContainer | null): Promise<PlatformUpdateOutcome> {
    const { engine, logger } = this.#options;

    await this.#enterIfPossible({ stage: 'finishing' });

    if (old !== null) {
      await engine.removeContainer(old.Id).catch((error: unknown) => {
        logger.warn({ err: error }, 'Could not remove the old container');
      });
      // Only here: putting the old version back starts its image again.
      await removeUnusedImage(engine, old.Image, logger);
    }

    await this.#dropSnapshots();

    return this.#end('success', null);
  }

  /**
   * Puts the old version back, trying again when it cannot: until it runs the house has none.
   *
   * @param old - The old container.
   * @param failure - Why the new version is not kept.
   * @returns The outcome.
   */
  async #restore(old: InspectedContainer, failure: string): Promise<PlatformUpdateOutcome> {
    const { logger, fromVersion } = this.#options;
    const startedAt = Date.now();

    logger.error({ failure }, 'The update failed; putting the old version back');
    this.#journal.log.push(`${this.#now().toISOString()} ${failure}`);
    await this.#enterIfPossible({ stage: 'restoring', failure });

    const restoreFailure = await this.#putBackInAttempts(old);

    if (restoreFailure === null) {
      this.#restoredInMs = Date.now() - startedAt;
      this.#step(`Put ${fromVersion} back`);
      await this.#dropSnapshots();

      return this.#end('rolled_back', failure);
    }

    const { hasNewVersionRun, snapshots } = this.#journal;

    if (hasNewVersionRun) {
      // The owner's way back.
      await this.#enterIfPossible({ areSnapshotsKept: true });
    } else {
      await this.#dropSnapshots();
    }

    return this.#end(
      'failed',
      `${failure}; putting the old version back failed too: ${restoreFailure}. ${
        hasNewVersionRun
          ? `The copies are kept: ${snapshots.map((each) => each.copy).join(', ')}`
          : 'Its volumes were not changed'
      }`,
    );
  }

  /**
   * Puts the old version back, a few times if it must.
   *
   * @param old - The old container.
   * @returns Why the last attempt failed; null once one did not.
   */
  async #putBackInAttempts(old: InspectedContainer): Promise<string | null> {
    let failure = '';

    for (let attempt = 1; attempt <= RESTORE_ATTEMPTS; attempt += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop -- one attempt after another
        await this.#putBack(old);

        return null;
      } catch (error: unknown) {
        failure = errorMessage(error);
        this.#options.logger.error({ err: error, attempt }, 'Could not put the old version back');
      }

      if (attempt < RESTORE_ATTEMPTS) {
        // eslint-disable-next-line no-await-in-loop -- the wait between two attempts
        await delay(this.#options.restoreRetryMs ?? RESTORE_RETRY_MS);
      }
    }

    return failure;
  }

  /**
   * Removes the new container, copies the volumes back and starts the old one. Every step finds
   * what an attempt before it did, so it can be done again from the top.
   *
   * @param old - The old container.
   * @throws {Error} When a step fails.
   */
  async #putBack(old: InspectedContainer): Promise<void> {
    const { engine } = this.#options;
    const name = this.#nameOf(old);
    const holder = await this.#find(name);

    if (holder !== null && holder.Id !== old.Id) {
      this.#journal.log.push(...(await this.#lastLinesOf(holder.Id)));
      await engine.removeContainer(holder.Id, true);
    }

    for (const snapshot of this.#journal.hasNewVersionRun ? this.#journal.snapshots : []) {
      // eslint-disable-next-line no-await-in-loop -- one volume after another: one disk
      await this.#copy(snapshot.copy, snapshot.source, snapshot.folder);
    }

    await engine.tagImage(old.Image, old.Config.Image);

    if (holder?.Id !== old.Id) {
      await engine.renameContainer(old.Id, name);
    }

    await engine.control(old.Id, 'start');
  }

  /**
   * A container by name.
   *
   * @param name - The name.
   * @returns It, or null when none has it.
   */
  async #find(name: string): Promise<InspectedContainer | null> {
    try {
      return await this.#options.engine.inspectContainer(name);
    } catch (error: unknown) {
      if (error instanceof NotFoundError) {
        return null;
      }

      throw error;
    }
  }

  /** Removes the copies; one that will not go is left for the supervisor (`leftovers.ts`). */
  async #dropSnapshots(): Promise<void> {
    const { engine, logger } = this.#options;

    await Promise.all(
      this.#journal.snapshots.map(async ({ copy }) =>
        engine.removeVolume(copy).catch((error: unknown) => {
          logger.warn({ err: error, volume: copy }, 'Could not remove a copy of the update');
        }),
      ),
    );
  }

  /**
   * A container's last lines, for the outcome.
   *
   * @param id - The container.
   * @returns The lines, each `› text`; none when they cannot be read.
   */
  async #lastLinesOf(id: string): Promise<string[]> {
    try {
      return parseLogs(await this.#options.engine.logs(id, FAILED_LOG_LINES), false).map(
        (line) => `› ${line.text}`,
      );
    } catch {
      return [];
    }
  }

  /**
   * The time now.
   *
   * @returns It, from the clock given.
   */
  #now(): Date {
    return this.#options.now?.() ?? new Date();
  }

  /**
   * Notes one step for the outcome, and logs it.
   *
   * @param line - What was done, in English.
   */
  #step(line: string): void {
    this.#journal.log.push(`${this.#now().toISOString()} ${line}`);
    this.#options.logger.info(line);
  }

  /**
   * Writes down where the update stands, before going on.
   *
   * @param fields - What changed.
   */
  async #enter(fields: Partial<UpdateJournal>): Promise<void> {
    this.#journal = { ...this.#journal, ...fields };
    await writeUpdateJournal(this.#options.dataDir, this.#journal);
  }

  /**
   * Writes down where the update stands, going on although it cannot be written: what is left to do
   * is worth more than being able to carry it on after a power cut.
   *
   * @param fields - What changed.
   */
  async #enterIfPossible(fields: Partial<UpdateJournal>): Promise<void> {
    await this.#enter(fields).catch((error: unknown) => {
      this.#options.logger.error({ err: error }, 'Could not write how far the update has got');
    });
  }

  /**
   * Writes the outcome where the page reads it, and takes the marker away.
   *
   * @param status - How the update ended.
   * @param error - Why, when it failed.
   * @returns The outcome.
   */
  async #end(
    status: PlatformUpdateOutcome['status'],
    error: string | null,
  ): Promise<PlatformUpdateOutcome> {
    const { dataDir, fromVersion, toVersion, logger } = this.#options;
    const outcome: PlatformUpdateOutcome = {
      fromVersion,
      toVersion,
      status,
      finishedAt: this.#now(),
      error,
      log: this.#journal.log,
      restoredInMs: this.#restoredInMs,
    };

    await writeUpdateOutcome(dataDir, outcome).catch((writeError: unknown) => {
      logger.error({ err: writeError }, 'Could not write how the update ended');
    });
    // Even on a full disk: a marker left behind would say the update is still being checked.
    await removeUpdateMarker(dataDir).catch((markerError: unknown) => {
      logger.error({ err: markerError }, 'Could not take the marker of the update away');
    });
    await this.#enterIfPossible({ stage: 'done' });

    return outcome;
  }
}

/**
 * Replaces the platform's container with one on the new image, or puts the old one back; carries on
 * an update this same updater was cut short in.
 *
 * @param options - The engine, the container, the image and the versions.
 * @returns How it ended, also written to `updates/last.json`; null when it had ended already, and
 *   the updater was only started again before it was taken away.
 */
export async function updatePlatform(
  options: PlatformUpdateOptions,
): Promise<PlatformUpdateOutcome | null> {
  const left = await readUpdateJournal(options.dataDir);

  if (left?.updater !== options.updaterId) {
    return new PlatformUpdate(options, {
      updater: options.updaterId,
      image: options.image,
      startedAt: options.now?.() ?? new Date(),
      stage: 'replacing',
      hasNewVersionRun: false,
      snapshots: [],
      failure: null,
      log: [],
      areSnapshotsKept: false,
    }).run(false);
  }

  return left.stage === 'done' ? null : new PlatformUpdate(options, left).run(true);
}
