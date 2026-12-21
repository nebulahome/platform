/**
 * What a supervisor clears when it starts, against a Docker the test holds: only what is certain to
 * be left behind, and nothing while an updater is at work.
 */
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { PLATFORM_LABEL } from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';

import { MANAGED_LABELS } from '../domain/managed.js';
import { HELPER_LABEL, UPDATER_LABEL } from '../domain/system.js';

import { sweepLeftovers, type SweepOptions } from './leftovers.js';
import { writeUpdateJournal, type UpdateJournal } from './update-records.js';

/** One container of the fake: its name, its state and its labels. */
type Listed = readonly [name: string, state: string, labels?: Record<string, string>];

/** An update that ended, with a copy that would not go. */
const JOURNAL: UpdateJournal = {
  updater: 'updater-1',
  image: 'nebulahome/platform:2026.11.0',
  startedAt: new Date('2026-11-14T03:00:00Z'),
  stage: 'done',
  hasNewVersionRun: true,
  snapshots: [{ source: 'data', copy: 'nebulahome-pre-data', folder: '/data' }],
  failure: null,
  log: [],
  areSnapshotsKept: false,
};

/**
 * Sweeps a Docker holding some containers.
 *
 * @param containers - Them; each one's id is its name.
 * @param journal - The last update's journal, if there was one.
 * @returns What Docker was asked to do.
 */
async function sweep(
  containers: readonly Listed[],
  journal?: Partial<UpdateJournal>,
): Promise<string[]> {
  const calls: string[] = [];
  const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'nebula-sweep-'));

  if (journal !== undefined) {
    await writeUpdateJournal(dataRoot, { ...JOURNAL, ...journal });
  }

  const note =
    (what: string) =>
    async (...args: unknown[]): Promise<void> => {
      calls.push([what, ...args].join(' '));

      return Promise.resolve();
    };
  const listed = containers.map(([name, state, labels = {}]) => ({
    Id: name,
    Names: [`/${name}`],
    Image: 'image',
    ImageID: `sha256:${name}`,
    State: state,
    Labels: labels,
  }));

  await sweepLeftovers({
    engine: {
      listContainers: vi.fn(async () => Promise.resolve(listed)),
      inspectContainer: vi.fn(async () =>
        Promise.resolve({ HostConfig: { RestartPolicy: { Name: 'unless-stopped' } } }),
      ),
      inspectImage: vi.fn(async () => Promise.resolve({ Id: 'sha256:new', RepoTags: ['new'] })),
      control: note('control'),
      removeContainer: note('remove'),
      removeImage: note('remove image'),
      removeVolume: note('drop'),
      renameContainer: note('rename'),
    } as unknown as SweepOptions['engine'],
    logger: createLogger({ service: 'supervisor', version: '0.0.0', level: 'fatal' }),
    installationId: 'mine',
    selfId: 'platform',
    dataRoot,
  });

  return calls;
}

describe('sweepLeftovers', () => {
  it('removes its own helpers and an updater that ended, with their volumes', async () => {
    await expect(
      sweep([
        ['platform', 'running', { [PLATFORM_LABEL]: 'true' }],
        ['helper', 'exited', { [HELPER_LABEL]: 'mine' }],
        ['copying', 'created', { [HELPER_LABEL]: 'updater' }],
        ['theirs', 'created', { [HELPER_LABEL]: 'another-installation' }],
        ['updater', 'exited', { [UPDATER_LABEL]: 'true' }],
        ['influx', 'exited'],
      ]),
    ).resolves.toEqual(['remove helper true', 'remove copying true', 'remove updater true']);
  });

  it('touches nothing while an updater is at work', async () => {
    await expect(
      sweep(
        [
          ['platform', 'running'],
          ['platform-nebula-old-abc', 'exited', { [PLATFORM_LABEL]: 'true' }],
          ['helper', 'running', { [HELPER_LABEL]: 'updater' }],
          ['updater', 'restarting', { [UPDATER_LABEL]: 'true' }],
        ],
        { stage: 'confirming' },
      ),
    ).resolves.toEqual([]);
  });

  it('gives a container its name back when its replacement was never made, or never started', async () => {
    await expect(
      sweep([
        ['influx-nebula-old-abc', 'exited'],
        ['mqtt', 'created'],
        ['mqtt-nebula-old-abc', 'exited'],
      ]),
    ).resolves.toEqual([
      'rename influx-nebula-old-abc influx',
      'control influx-nebula-old-abc start',
      'remove mqtt true',
      'rename mqtt-nebula-old-abc mqtt',
      'control mqtt-nebula-old-abc start',
    ]);
  });

  it('removes the container a running one replaced, and its image', async () => {
    const calls = await sweep([
      ['influx', 'running'],
      ['influx-nebula-old-abc', 'exited'],
    ]);

    expect(calls[0]).toBe('remove influx-nebula-old-abc');
  });

  it('leaves alone what may be the owner’s choice, or another installation’s', async () => {
    await expect(
      sweep([
        // The replacement ran, and was stopped since.
        ['influx', 'exited'],
        ['influx-nebula-old-abc', 'exited'],
        ['z2m-nebula-old-abc', 'exited', { [MANAGED_LABELS.installation]: 'theirs' }],
        ['other-platform-nebula-old-abc', 'exited', { [PLATFORM_LABEL]: 'true' }],
      ]),
    ).resolves.toEqual([]);
  });

  it('removes the copies of an update that is over, and the image of a version not kept', async () => {
    await expect(sweep([['platform', 'running']], {})).resolves.toEqual([
      'drop nebulahome-pre-data',
      'remove image new',
    ]);
  });

  it('keeps the copies of an update that was neither finished nor undone', async () => {
    await expect(sweep([['platform', 'running']], { areSnapshotsKept: true })).resolves.toEqual([]);
    await expect(sweep([['platform', 'running']], { stage: 'confirming' })).resolves.toEqual([]);
    // Nothing had run on the volumes: the copies are no way back to anything.
    await expect(
      sweep([['platform', 'running']], { stage: 'replacing', hasNewVersionRun: false }),
    ).resolves.toContain('drop nebulahome-pre-data');
  });
});
