/**
 * What a supervisor or an updater that died half-way left on the machine, taken away or put right
 * when the supervisor next starts.
 *
 * Only what is certain: a helper container of this installation, an updater that ended, the copies
 * of an update that is over, the image of a version that was not kept, and a container set aside
 * for its replacement - which gets its name back when the replacement was never started. Whatever
 * may be the owner's only way back - the copies of an update that could be neither finished nor
 * undone - is left and named in the log.
 *
 * Nothing is touched while an updater is at work, this installation's or another's on the same
 * Docker: what looks left behind is what it is working with.
 */
import { PLATFORM_LABEL } from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { ListedContainer } from '../docker/engine-schemas.js';
import type { DockerEngine } from '../docker/engine.js';
import { containerNameOf, nameBeforeAside } from '../domain/container-name.js';
import { isAnotherInstallations } from '../domain/managed.js';
import { HELPER_LABEL, isUpdaterAtWork, UPDATER_LABEL } from '../domain/system.js';

import { removeUnusedImage } from './remove-unused-image.js';
import { readUpdateJournal } from './update-records.js';

/** What the sweep needs. */
export type SweepOptions = {
  readonly engine: Pick<
    DockerEngine,
    | 'control'
    | 'inspectContainer'
    | 'inspectImage'
    | 'listContainers'
    | 'removeContainer'
    | 'removeImage'
    | 'removeVolume'
    | 'renameContainer'
  >;
  readonly logger: PlatformLogger;
  readonly installationId: string;

  /** The platform's own container, or null outside one. */
  readonly selfId: string | null;

  /** The data directory, where the updater keeps its journal. */
  readonly dataRoot: string;
};

/**
 * Takes away what was left behind. A thing that cannot be taken away is logged: it is clutter.
 *
 * @param options - The engine, the logger, and which installation this is.
 * @returns Once done.
 */
export async function sweepLeftovers(options: SweepOptions): Promise<void> {
  const { engine, logger, installationId } = options;
  const containers = await engine.listContainers();

  if (containers.some((each) => isUpdaterAtWork(each.Labels, each.State))) {
    return;
  }

  for (const container of containers) {
    const { Id: id, Labels: labels } = container;
    // The updater's helpers name no installation; no updater is at work, so nobody uses them.
    const isHelper = [installationId, 'updater'].includes(labels[HELPER_LABEL] ?? '');

    try {
      if (isHelper || labels[UPDATER_LABEL] === 'true') {
        // eslint-disable-next-line no-await-in-loop -- one at a time, not a burst at the daemon
        await engine.removeContainer(id, true);
        logger.info(
          { container: containerNameOf(container.Names) },
          'Removed a container left behind',
        );
      } else {
        // eslint-disable-next-line no-await-in-loop -- as above
        await settleAside(options, container, containers);
      }
    } catch (error: unknown) {
      logger.warn(
        { err: error, container: containerNameOf(container.Names) },
        'Could not clear a leftover',
      );
    }
  }

  await sweepLastUpdate(options);
}

/**
 * Settles a container set aside for its replacement: removed when the replacement runs, given its
 * name back when there is none or it was never started.
 *
 * @param options - The engine and the logger.
 * @param container - The container, whether or not it was set aside.
 * @param containers - Every container.
 */
async function settleAside(
  options: SweepOptions,
  container: ListedContainer,
  containers: readonly ListedContainer[],
): Promise<void> {
  const { engine, logger, installationId, selfId } = options;
  const name = nameBeforeAside(containerNameOf(container.Names));

  if (name === null || isAnotherInstallations(container.Labels, installationId)) {
    return;
  }

  const holder = containers.find((each) => containerNameOf(each.Names) === name);
  const isOwnPlatform = selfId !== null && [container.Id, holder?.Id].includes(selfId);

  // Another platform on this Docker sees to its own container.
  if (container.Labels[PLATFORM_LABEL] === 'true' && !isOwnPlatform) {
    return;
  }

  const isRunning = container.State === 'running';

  if (holder?.State === 'running') {
    if (!isRunning) {
      await engine.removeContainer(container.Id);
      await removeUnusedImage(engine, container.ImageID, logger);
      logger.info({ container: name }, 'Removed the container an update had replaced');
    }

    return;
  }

  if (holder !== undefined && holder.State !== 'created') {
    // It ran once: stopped since by the owner, or failing. Which of the two is theirs to say.
    logger.warn(
      { container: name, aside: containerNameOf(container.Names) },
      'A container and the one it replaced are both here; neither is touched',
    );

    return;
  }

  if (holder !== undefined) {
    await engine.removeContainer(holder.Id, true);
  }

  await engine.renameContainer(container.Id, name);

  const { HostConfig: host } = await engine.inspectContainer(container.Id);

  // Set aside means stopped by the replacement; one that never starts by itself is left stopped.
  if (!isRunning && !['', 'no', undefined].includes(host.RestartPolicy?.Name)) {
    await engine.control(container.Id, 'start');
  }

  logger.info({ container: name }, 'Put back a container whose replacement was cut short');
}

/**
 * Takes away the copies of the last update's volumes, and the image of a version not kept.
 *
 * @param options - The engine, the logger and the data directory.
 */
async function sweepLastUpdate(options: SweepOptions): Promise<void> {
  const { engine, logger, dataRoot } = options;
  const journal = await readUpdateJournal(dataRoot);

  if (journal === null) {
    return;
  }

  const isOver = journal.stage === 'done' && !journal.areSnapshotsKept;

  if (!isOver && journal.hasNewVersionRun) {
    logger.warn(
      { volumes: journal.snapshots.map((each) => each.copy) },
      'The last update was neither finished nor undone; the copies of its volumes are kept',
    );

    return;
  }

  for (const { copy } of journal.snapshots) {
    // eslint-disable-next-line no-await-in-loop -- one at a time, not a burst at the daemon
    await engine.removeVolume(copy).catch((error: unknown) => {
      logger.warn({ err: error, volume: copy }, 'Could not remove a copy of the last update');
    });
  }

  // In use when the version was kept; left on the disk, gigabytes of it, when it was undone.
  await removeUnusedImage(engine, (await engine.inspectImage(journal.image))?.Id, logger);
}
