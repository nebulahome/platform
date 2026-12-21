/**
 * Which named volumes a backup copies: a plain local one, and not one only a container's id
 * names, nor one its driver keeps on another machine. And that neither copy is begun when it cannot
 * be finished: no room for the tars, or a tar missing for a volume about to be emptied.
 */
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { createLogger } from '@nebulahome/logging';

import type { InspectedVolume } from '../docker/engine-schemas.js';

import {
  exportVolumes,
  importVolumes,
  skipReason,
  type VolumeCopyOptions,
} from './volume-archive.js';

/**
 * A volume, inspected.
 *
 * @param fields - What differs from a plain local volume.
 * @returns It.
 */
function volume(fields: Partial<InspectedVolume>): InspectedVolume {
  return { Name: 'web_data', Driver: 'local', Labels: {}, Options: {}, ...fields };
}

describe('skipReason', () => {
  it('copies a plain local volume', () => {
    expect(skipReason(volume({}))).toBe(null);
  });

  it('leaves out an anonymous one', () => {
    expect(skipReason(volume({ Labels: { 'com.docker.volume.anonymous': '' } }))).not.toBe(null);
    expect(skipReason(volume({ Name: 'a'.repeat(64) }))).not.toBe(null);
  });

  it('leaves out one its driver keeps elsewhere', () => {
    expect(skipReason(volume({ Options: { type: 'nfs', device: ':/export' } }))).not.toBe(null);
    expect(skipReason(volume({ Driver: 'rclone' }))).not.toBe(null);
  });
});

/**
 * A folder of tars, and a Docker whose volumes are written to it.
 *
 * @param names - The volumes recorded.
 * @param missing - The one whose tar is not there.
 * @returns The options, and what Docker was asked.
 */
async function archiveOf(names: readonly string[], missing?: string) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'nebula-volumes-'));
  const calls: string[] = [];

  await writeFile(
    path.join(directory, 'volumes.json'),
    JSON.stringify(names.map((name) => ({ name, labels: {} }))),
  );
  await Promise.all(
    names
      .filter((name) => name !== missing)
      .map(async (name) => writeFile(path.join(directory, `${name}.tar`), 'tar')),
  );

  const engine = {
    inspectVolume: vi.fn(async (name: string) => Promise.resolve(volume({ Name: name }))),
    createContainer: vi.fn(async (name: string, body: { HostConfig: { Mounts: unknown } }) => {
      const [mount] = body.HostConfig.Mounts as { Source: string }[];

      return Promise.resolve(mount?.Source ?? '');
    }),
    control: vi.fn(async (id: string) => {
      calls.push(`empty ${id}`);

      return Promise.resolve();
    }),
    wait: vi.fn(async (id: string) => Promise.resolve(id === 'broken' ? 1 : 0)),
    logs: vi.fn(async () => Promise.resolve(Buffer.alloc(0))),
    archiveIn: vi.fn(async (id: string) => {
      calls.push(`fill ${id}`);

      return Promise.resolve();
    }),
    removeContainer: vi.fn(async () => Promise.resolve()),
    volumeSizes: vi.fn(async () => Promise.resolve(new Map([['huge', 2 ** 60]]))),
  };
  const options = {
    engine,
    logger: createLogger({ service: 'supervisor', version: '0.0.0', level: 'fatal' }),
    image: 'platform',
    installationId: 'mine',
    directory,
  } as unknown as VolumeCopyOptions;

  return { options, engine, calls };
}

describe('writing the volumes back', () => {
  it('empties none when the archive lacks one of them', async () => {
    const { options, calls } = await archiveOf(['influx', 'grafana'], 'grafana');

    await expect(importVolumes(options)).rejects.toThrow(/lacks the volume grafana; none was/u);
    expect(calls).toEqual([]);
  });

  it('writes every other back when one fails, and names it', async () => {
    const { options, calls } = await archiveOf(['broken', 'grafana']);

    await expect(importVolumes(options)).rejects.toThrow(/^Could not write back broken \(/u);
    expect(calls).toEqual(['empty broken', 'empty grafana', 'fill grafana']);
  });
});

describe('copying the volumes out', () => {
  it('copies none when the disk has no room for them, and leaves no volume of its own', async () => {
    const { options, engine } = await archiveOf([]);

    await expect(exportVolumes(options, ['huge'])).rejects.toThrow(/Not enough room/u);
    expect(engine.createContainer).not.toHaveBeenCalled();
  });
});
