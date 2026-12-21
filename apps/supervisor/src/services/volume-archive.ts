/**
 * The named volumes of the containers the platform makes, copied out for a backup and written
 * back by a restore.
 *
 * Docker keeps a volume where only it reaches, so each is read and written through a container
 * that mounts it - one made of the platform's own image for the copy, removed after it. Docker's
 * archive API reads a container's folders as a tar, a volume it mounts among them, and writes a
 * tar into them, while the container is stopped: so it is never started to read. Before a volume
 * is written back it is emptied, by that container run once, so what was made since the archive
 * does not stay mixed with what the archive holds - a database's files from two moments are no
 * database.
 *
 * Beside the tars, `volumes.json` keeps each volume's labels: a restore makes a missing one with
 * them, so a compose project takes it as its own again.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { z } from 'zod';

import { roomIn } from '@nebulahome/config';
import {
  ConflictError,
  errorMessage,
  UpstreamError,
  volumeNameSchema,
  type VolumesExportReply,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { InspectedVolume } from '../docker/engine-schemas.js';
import type { DockerEngine } from '../docker/engine.js';
import { isAnonymousVolume } from '../domain/volumes.js';

import { runHelper, withHelper } from './helper-container.js';

/** Where the copying container mounts the volume. */
const MOUNT = '/volume';

/** The record of the volumes copied, beside their tars. */
const RECORD_FILE = 'volumes.json';

/** The label Docker gives a volume it made for a container without a name anyone chose. */
const ANONYMOUS_LABEL = 'com.docker.volume.anonymous';

/** What `volumes.json` holds. */
const recordSchema = z.array(
  z.object({ name: volumeNameSchema, labels: z.record(z.string(), z.string()) }),
);

/** What copying the volumes needs. */
export type VolumeCopyOptions = {
  readonly engine: Pick<
    DockerEngine,
    | 'archiveIn'
    | 'archiveOut'
    | 'control'
    | 'createContainer'
    | 'createVolume'
    | 'inspectVolume'
    | 'logs'
    | 'removeContainer'
    | 'volumeSizes'
    | 'wait'
  >;
  readonly logger: PlatformLogger;

  /** The image the copying container is made of: the platform's own, which has a shell. */
  readonly image: string;

  /** Which installation copies, for its helpers' label. */
  readonly installationId: string;

  /** The folder the tars are written to, or read from. */
  readonly directory: string;
};

/**
 * Why a volume is not copied, if it is not.
 *
 * @param volume - The volume, inspected.
 * @returns The reason, or null for one that is copied.
 */
export function skipReason(volume: InspectedVolume): string | null {
  if (volume.Labels[ANONYMOUS_LABEL] !== undefined || isAnonymousVolume(volume.Name)) {
    return 'An anonymous volume: no container names it, so none would find it again';
  }

  if (volume.Driver !== 'local' || Object.keys(volume.Options).length > 0) {
    return 'Its driver keeps it outside this machine';
  }

  return null;
}

/**
 * Uses a container that mounts a volume. The archive API reads and writes it stopped; started, it
 * empties the volume.
 *
 * @param options - The engine, the logger and the image.
 * @param volume - The volume.
 * @param isReadOnly - Whether the volume is mounted read-only: for a copy out.
 * @param use - What to do with the container's id.
 * @returns What `use` gave.
 */
async function withCopier<TResult>(
  options: VolumeCopyOptions,
  volume: string,
  isReadOnly: boolean,
  use: (id: string) => Promise<TResult>,
): Promise<TResult> {
  return withHelper(
    options,
    {
      image: options.image,
      owner: options.installationId,
      script: `find ${MOUNT} -mindepth 1 -delete`,
      hostConfig: {
        Mounts: [{ Type: 'volume', Source: volume, Target: MOUNT, ReadOnly: isReadOnly }],
      },
    },
    use,
  );
}

/**
 * Refuses a copy the disk has no room for, before it begins: the folder is on the disk the
 * database writes to, and filling it would stop the house.
 *
 * @param options - The engine and the folder.
 * @param names - The volumes to copy.
 * @throws {ConflictError} When there is not twice their size: the tars, then the archive of them.
 */
async function assertRoomFor(options: VolumeCopyOptions, names: readonly string[]): Promise<void> {
  let sizes: ReadonlyMap<string, number>;

  try {
    sizes = await options.engine.volumeSizes();
  } catch (error: unknown) {
    // The check is a guard: a Docker that cannot measure is no reason to go without a backup.
    options.logger.warn({ err: error }, 'Could not measure the volumes before copying them');

    return;
  }

  const neededBytes = 2 * names.reduce((sum, name) => sum + (sizes.get(name) ?? 0), 0);
  const freeBytes = await roomIn(options.directory);

  if (freeBytes !== null && neededBytes > freeBytes) {
    throw new ConflictError(
      `Not enough room to copy the containers' volumes: ${String(Math.ceil(neededBytes / 1024 ** 2))} MB are needed, ${String(Math.floor(freeBytes / 1024 ** 2))} MB are free`,
      { details: { reason: 'no-room', neededBytes, freeBytes } },
    );
  }
}

/**
 * Copies volumes into the folder, one tar each, and records their labels beside them.
 *
 * @param options - The engine, the logger, the image and the folder.
 * @param names - The volumes the platform's containers mount.
 * @returns What was copied, and what was left out and why.
 * @throws {ConflictError} When the disk has no room for them.
 */
export async function exportVolumes(
  options: VolumeCopyOptions,
  names: readonly string[],
): Promise<VolumesExportReply> {
  const volumes: VolumesExportReply['volumes'] = [];
  const skipped: VolumesExportReply['skipped'] = [];
  const records: z.output<typeof recordSchema> = [];

  for (const name of names) {
    // eslint-disable-next-line no-await-in-loop -- one at a time, not a burst at the daemon
    const volume = await options.engine.inspectVolume(name);
    // Undefined: removed since its container was listed.
    const reason = volume === undefined ? null : skipReason(volume);

    if (reason !== null) {
      skipped.push({ name, reason });
    } else if (volume !== undefined) {
      records.push({ name, labels: volume.Labels });
    }
  }

  await assertRoomFor(
    options,
    records.map((record) => record.name),
  );

  for (const { name } of records) {
    const file = tarOf(options, name);

    // eslint-disable-next-line no-await-in-loop -- one volume at a time: one copy's disk and I/O
    await withCopier(options, name, true, async (id) =>
      pipeline(
        await options.engine.archiveOut(id, MOUNT),
        createWriteStream(file, { mode: 0o600 }),
      ),
    );
    // eslint-disable-next-line no-await-in-loop -- as above
    volumes.push({ name, bytes: (await stat(file)).size });
  }

  await writeFile(path.join(options.directory, RECORD_FILE), JSON.stringify(records, null, 2), {
    mode: 0o600,
  });

  return { volumes, skipped };
}

/**
 * Where a volume's tar is.
 *
 * @param options - The folder.
 * @param name - The volume.
 * @returns The path.
 */
function tarOf(options: VolumeCopyOptions, name: string): string {
  return path.join(options.directory, `${name}.tar`);
}

/**
 * Writes back every volume the folder holds: made when missing, emptied, then filled from its
 * tar with the owners the tar has.
 *
 * Every tar is looked for before any volume is emptied, and one volume that fails leaves the
 * others written: each is a container's data of its own.
 *
 * @param options - The engine, the logger, the image and the folder.
 * @returns The volumes written back; none for a folder without a record.
 * @throws {UpstreamError} When a tar is missing, before anything is changed; or, once every other
 *   volume is written back, naming those that could not be.
 */
export async function importVolumes(options: VolumeCopyOptions): Promise<string[]> {
  let text: string;

  try {
    text = await readFile(path.join(options.directory, RECORD_FILE), 'utf8');
  } catch {
    // An archive made before volumes were taken, or with none.
    return [];
  }

  const records = recordSchema.parse(JSON.parse(text));

  await Promise.all(
    records.map(async ({ name }) =>
      stat(tarOf(options, name)).catch((error: unknown) => {
        throw new UpstreamError(`The archive lacks the volume ${name}; none was changed`, {
          details: { volume: name },
          cause: error,
        });
      }),
    ),
  );

  const failures: string[] = [];

  for (const record of records) {
    try {
      // eslint-disable-next-line no-await-in-loop -- one volume at a time, as they were copied
      await importVolume(options, record);
      options.logger.info({ volume: record.name }, 'Wrote a volume back from the archive');
    } catch (error: unknown) {
      options.logger.error({ err: error, volume: record.name }, 'Could not write a volume back');
      failures.push(`${record.name} (${errorMessage(error)})`.slice(0, 500));
    }
  }

  if (failures.length > 0) {
    throw new UpstreamError(`Could not write back ${failures.join(', ')}`, {
      details: { failed: failures.length, of: records.length },
    });
  }

  return records.map((record) => record.name);
}

/**
 * Writes one volume back.
 *
 * @param options - The engine, the logger, the image and the folder.
 * @param record - The volume and its labels.
 */
async function importVolume(
  options: VolumeCopyOptions,
  record: z.output<typeof recordSchema>[number],
): Promise<void> {
  if ((await options.engine.inspectVolume(record.name)) === undefined) {
    await options.engine.createVolume(record.name, record.labels);
  }

  await withCopier(options, record.name, false, async (id) => {
    await runHelper(options, id, `Emptying the volume ${record.name}`);
    // The tar's top entry is the mount's own name: unpacked at the root, it fills the volume.
    await options.engine.archiveIn(id, '/', createReadStream(tarOf(options, record.name)));
  });
}
