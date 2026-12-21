/**
 * Nebula Home's own update against a Docker the test holds: kept once healthy, undone when not, and
 * carried on by an updater started again after a power cut, at whatever stage it was cut.
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { describe, expect, it, vi } from 'vitest';

import { NotFoundError } from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import { copyScript, updatePlatform, type PlatformUpdateOptions } from './platform-updater.js';
import { readUpdateJournal } from './update-records.js';

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  fatal: vi.fn(),
} as unknown as PlatformLogger;

const NAME = 'nebulahome-nebulahome-1';

/** The clock of every run, and the copies' names it gives. */
const NOW = new Date('2026-11-14T03:00:00Z');
const PRE = `nebulahome-pre-2026.10.1-${NOW.getTime().toString(36)}`;

/** One container of the fake. */
type FakeContainer = { id: string; name: string; image: string; status: string; health?: string };

/** What a fake Docker is told to do. */
type FakeOptions = {
  /** The new container's health. */
  readonly health?: 'healthy' | 'unhealthy' | 'starting' | undefined;

  /** The version the new container's image says it is. */
  readonly says?: string | undefined;

  /** The call that never answers: the power goes there. */
  readonly cutAt?: string | undefined;
};

/**
 * A Docker that keeps its containers and records what it is asked.
 *
 * @param options - How it behaves.
 * @returns The engine, the calls, and its containers, to change between two updaters.
 */
function fakeDocker(options: FakeOptions = {}) {
  const calls: string[] = [];
  const behaviour: FakeOptions = { health: 'healthy', says: '2026.11.0', ...options };
  const containers = new Map<string, FakeContainer>([
    ['old-id', { id: 'old-id', name: NAME, image: 'sha256:old', status: 'running' }],
  ]);
  let made = 0;

  /**
   * Records a call, and never answers the one the power goes at.
   *
   * @param call - The call.
   */
  const record = async (call: string): Promise<void> => {
    calls.push(call);

    if (call === behaviour.cutAt) {
      await new Promise(() => undefined);
    }
  };
  const find = (idOrName: string): FakeContainer => {
    const found =
      containers.get(idOrName) ?? [...containers.values()].find((each) => each.name === idOrName);

    if (found === undefined) {
      throw new NotFoundError(`No such container: ${idOrName}`);
    }

    return found;
  };
  const engine = {
    inspectContainer: vi.fn(async (id: string) => {
      const { health, ...container } = await Promise.resolve(find(id));

      return {
        Id: container.id,
        Name: `/${container.name}`,
        Created: '2026-10-01T00:00:00Z',
        Image: container.image,
        State: {
          Status: container.status,
          ...(health === undefined ? {} : { Health: { Status: health } }),
        },
        Config: {
          Image: 'nebulahome/platform:latest',
          Env: [],
          Labels: {},
          Cmd: [],
          Entrypoint: [],
        },
        HostConfig: {},
        Mounts: [
          { Type: 'volume', Name: 'data', Destination: '/data' },
          { Type: 'volume', Name: 'postgres', Destination: '/var/lib/postgresql/data' },
          { Type: 'bind', Source: '/var/run/docker.sock', Destination: '/var/run/docker.sock' },
        ],
        NetworkSettings: { Networks: {}, Ports: {} },
      };
    }),
    inspectImage: vi.fn(async (reference: string) =>
      Promise.resolve({
        Id: reference,
        RepoTags: reference === 'sha256:old' ? ['nebulahome/platform:2026.10.1'] : [],
        Config: {
          Env: [],
          Labels:
            reference === 'sha256:new'
              ? { 'org.opencontainers.image.version': behaviour.says }
              : {},
          Cmd: [],
          Entrypoint: [],
        },
      }),
    ),
    tagImage: vi.fn(async (source: string) => record(`tag ${source}`)),
    control: vi.fn(async (id: string, action: string) => {
      const container = find(id);

      await record(`${action} ${container.id.replace(/^helper-.*/u, 'helper')}`);
      container.status = action === 'start' ? 'running' : 'exited';

      if (container.id === 'new-id' && action === 'start') {
        container.health = behaviour.health ?? 'healthy';
      }
    }),
    createVolume: vi.fn(async (name: string) => record(`volume ${name}`)),
    removeVolume: vi.fn(async (name: string) => record(`drop ${name}`)),
    createContainer: vi.fn(async (name: string, body: { HostConfig?: { Binds?: string[] } }) => {
      const isHelper = name.startsWith('nebulahome-helper-');

      made += 1;

      const id = isHelper ? `helper-${String(made)}` : 'new-id';

      await record(
        isHelper ? `copy ${(body.HostConfig?.Binds ?? []).join(' > ')}` : `create ${name}`,
      );
      containers.set(id, { id, name, image: 'sha256:new', status: 'created' });

      return id;
    }),
    connectNetwork: vi.fn(async () => Promise.resolve()),
    renameContainer: vi.fn(async (id: string, name: string) => {
      await record(`rename ${id} ${name.replace(/-nebula-old-\w+$/, '-nebula-old')}`);
      find(id).name = name;
    }),
    removeContainer: vi.fn(async (id: string, removeVolumes = false) => {
      const container = find(id);

      if (container.id.startsWith('helper')) {
        // The image declares three volumes: a helper left with them would leave them for good.
        expect(removeVolumes).toBe(true);
      } else {
        await record(`remove ${container.id}`);
      }

      containers.delete(container.id);
    }),
    wait: vi.fn(async () => Promise.resolve(0)),
    listContainers: vi.fn(async () =>
      Promise.resolve(
        [...containers.values()].map((each) => ({ Id: each.id, ImageID: each.image })),
      ),
    ),
    removeImage: vi.fn(async (reference: string) => record(`remove image ${reference}`)),
    // One stdout frame, as Docker multiplexes it: stream, three zeros, the length, the text.
    logs: vi.fn(async () =>
      Promise.resolve(Buffer.from([1, 0, 0, 0, 0, 0, 0, 17, ...Buffer.from('migration failed\n')])),
    ),
  };

  return {
    engine: engine as unknown as PlatformUpdateOptions['engine'],
    calls,
    containers,
    behaviour,
  };
}

/**
 * What an updater is given.
 *
 * @param engine - The Docker.
 * @param dataDir - The data folder.
 * @returns The options.
 */
function optionsOver(
  engine: PlatformUpdateOptions['engine'],
  dataDir: string,
): PlatformUpdateOptions {
  return {
    engine,
    logger,
    updaterId: 'updater-1',
    targetId: 'old-id',
    image: 'nebulahome/platform:2026.11.0',
    fromVersion: '2026.10.1',
    toVersion: '2026.11.0',
    dataDir,
    pollMs: 1,
    restoreRetryMs: 1,
    now: () => NOW,
  };
}

/**
 * Makes a data folder.
 *
 * @returns Its path.
 */
async function newDataDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'nebula-update-'));
}

/**
 * Runs an update to its end.
 *
 * @param options - How Docker behaves.
 * @returns How it ended, what Docker was asked, and what was written.
 */
async function run(options: FakeOptions = {}) {
  const dataDir = await newDataDir();
  const docker = fakeDocker(options);
  const outcome = await updatePlatform(optionsOver(docker.engine, dataDir));

  return { ...docker, outcome, files: await readdir(path.join(dataDir, 'updates')), dataDir };
}

/**
 * Cuts the power at a call, and starts the same updater again on what was left.
 *
 * @param cutAt - The call that never answers.
 * @param change - What is different once the power is back.
 * @returns What the second updater asked Docker, how it ended, and the containers left.
 */
async function runAcrossPowerCut(cutAt: string, change: FakeOptions = {}) {
  const dataDir = await newDataDir();
  const docker = fakeDocker({ cutAt });

  void updatePlatform(optionsOver(docker.engine, dataDir));
  await vi.waitFor(() => {
    expect(docker.calls).toContain(cutAt);
  });

  const before = docker.calls.length;

  Object.assign(docker.behaviour, { cutAt: undefined }, change);

  const outcome = await updatePlatform(optionsOver(docker.engine, dataDir));

  return { ...docker, outcome, resumed: docker.calls.slice(before), dataDir };
}

describe('updatePlatform', () => {
  it('copies the volumes aside, makes the new container and cleans up once it is healthy', async () => {
    const { outcome, calls, files } = await run();

    // The marker went; the journal stays for the supervisor.
    expect(files.sort()).toEqual(['journal.json', 'last.json']);
    expect(outcome).toMatchObject({ status: 'success', error: null, restoredInMs: null });
    expect(outcome?.log.at(-1)).toMatch(/2026\.11\.0 is healthy$/u);
    expect(calls).toEqual([
      'tag nebulahome/platform:2026.11.0',
      'stop old-id',
      `volume ${PRE}-data`,
      `copy data:/from:ro > ${PRE}-data:/to`,
      'start helper',
      `volume ${PRE}-postgres`,
      `copy postgres:/from:ro > ${PRE}-postgres:/to`,
      'start helper',
      `rename old-id ${NAME}-nebula-old`,
      `create ${NAME}`,
      'start new-id',
      'remove old-id',
      'remove image nebulahome/platform:2026.10.1',
      `drop ${PRE}-data`,
      `drop ${PRE}-postgres`,
    ]);
  });

  it('puts the old version and its volumes back when the new one is unhealthy', async () => {
    const { outcome, calls } = await run({ health: 'unhealthy' });

    expect(outcome?.status).toBe('rolled_back');
    expect(outcome?.restoredInMs).toBeGreaterThanOrEqual(0);
    expect(outcome?.log).toContain('› migration failed');
    expect(calls.slice(calls.indexOf('start new-id') + 1)).toEqual([
      'remove new-id',
      `copy ${PRE}-data:/from:ro > data:/to`,
      'start helper',
      `copy ${PRE}-postgres:/from:ro > postgres:/to`,
      'start helper',
      'tag sha256:old',
      `rename old-id ${NAME}`,
      'start old-id',
      `drop ${PRE}-data`,
      `drop ${PRE}-postgres`,
    ]);
  });

  it('gives up at once on a new version Docker keeps starting again', async () => {
    const dataDir = await newDataDir();
    const { engine } = fakeDocker({ health: 'starting' });
    const inspect = vi.mocked(engine.inspectContainer).getMockImplementation();

    vi.mocked(engine.inspectContainer).mockImplementation(async (id) => {
      const container = await (inspect?.(id) ?? Promise.reject(new Error('no fake')));

      return { ...container, RestartCount: container.Id === 'new-id' ? 1 : 0 };
    });

    const outcome = await updatePlatform(optionsOver(engine, dataDir));

    expect(outcome?.status).toBe('rolled_back');
    expect(outcome?.error).toMatch(/did not stay running \(running, restarted 1 times\)/u);
  });

  it('never starts a new container that is still the old version', async () => {
    const { outcome, calls } = await run({ says: '2026.10.1' });

    expect(outcome).toMatchObject({
      status: 'rolled_back',
      error: 'The new container is 2026.10.1, not 2026.11.0',
    });
    expect(calls).not.toContain('start new-id');
    expect(calls).toContain('start old-id');
    // Nothing ran on the volumes: they are not copied back, and the copies go.
    expect(calls.filter((call) => call.startsWith(`copy ${PRE}`))).toEqual([]);
    expect(calls.slice(-2)).toEqual([`drop ${PRE}-data`, `drop ${PRE}-postgres`]);
  });

  it('removes a copy that failed half-way, and copies nothing back', async () => {
    const { engine, calls } = fakeDocker();

    // The data copies; the database's copy runs out of disk.
    vi.mocked(engine.wait).mockResolvedValueOnce(0).mockResolvedValueOnce(1);

    const outcome = await updatePlatform(optionsOver(engine, await newDataDir()));

    expect(outcome?.status).toBe('rolled_back');
    // What the copy said comes with the code.
    expect(outcome?.error).toMatch(/exited with 1: migration failed$/u);
    expect(calls.slice(-4)).toEqual([
      'tag sha256:old',
      'start old-id',
      `drop ${PRE}-data`,
      `drop ${PRE}-postgres`,
    ]);
  });

  it('tries again to put the old version back, rather than leave the house without one', async () => {
    const { engine, calls, containers } = fakeDocker({ health: 'unhealthy' });

    // Docker is slow to remove the new container, once.
    vi.mocked(engine.removeContainer).mockImplementationOnce(async () => Promise.resolve());
    vi.mocked(engine.removeContainer).mockImplementationOnce(async () => Promise.resolve());
    vi.mocked(engine.removeContainer).mockRejectedValueOnce(new Error('timed out'));

    const outcome = await updatePlatform(optionsOver(engine, await newDataDir()));

    expect(outcome?.status).toBe('rolled_back');
    expect(calls).toContain('start old-id');
    expect(containers.get('old-id')).toMatchObject({ name: NAME, status: 'running' });
  });

  it('keeps the copies, and says where, when neither version can be started', async () => {
    const { engine, calls } = fakeDocker({ health: 'unhealthy' });

    vi.mocked(engine.tagImage)
      .mockResolvedValueOnce()
      .mockRejectedValue(new Error('no such image'));

    const dataDir = await newDataDir();
    const outcome = await updatePlatform(optionsOver(engine, dataDir));

    expect(outcome?.status).toBe('failed');
    expect(outcome?.error).toContain(`The copies are kept: ${PRE}-data, ${PRE}-postgres`);
    expect(calls.filter((call) => call.startsWith('drop'))).toEqual([]);
    await expect(readUpdateJournal(dataDir)).resolves.toMatchObject({
      stage: 'done',
      areSnapshotsKept: true,
    });
  });

  it('takes the marker away although the outcome cannot be written', async () => {
    const dataDir = await newDataDir();
    const { engine } = fakeDocker();

    // A folder where the outcome goes: writing it fails, as on a full disk.
    await mkdir(path.join(dataDir, 'updates', 'last.json'), { recursive: true });

    const outcome = await updatePlatform(optionsOver(engine, dataDir));

    expect(outcome?.status).toBe('success');
    await expect(readFile(path.join(dataDir, 'updates', 'current.json'))).rejects.toThrow();
  });

  it('changes nothing and says so when the platform cannot be read', async () => {
    const dataDir = await newDataDir();
    const { engine, calls } = fakeDocker();

    vi.mocked(engine.inspectContainer).mockRejectedValueOnce(new Error('socket hung up'));

    const outcome = await updatePlatform(optionsOver(engine, dataDir));

    expect(outcome).toMatchObject({ status: 'failed', toVersion: '2026.11.0' });
    expect(outcome?.error).toMatch(/^Nothing was changed: .*socket hung up/u);
    expect(calls).toEqual([]);
  });
});

describe('an updater started again after a power cut', () => {
  it.each([`start helper`, `rename old-id ${NAME}-nebula-old`, `create ${NAME}`])(
    'puts the old version back when it was cut at "%s", copying nothing back',
    async (cutAt) => {
      const { outcome, resumed, containers } = await runAcrossPowerCut(cutAt);

      expect(outcome?.status).toBe('rolled_back');
      expect(outcome?.error).toMatch(/restarted while the update was being made/u);
      expect(containers.get('old-id')).toMatchObject({ name: NAME, status: 'running' });
      expect(resumed.filter((call) => call.startsWith('copy'))).toEqual([]);
      expect(resumed).toContain(`drop ${PRE}-data`);
    },
  );

  it('goes on watching a new version that had been started, and keeps it when healthy', async () => {
    const { outcome, resumed, containers } = await runAcrossPowerCut('start new-id');

    expect(outcome?.status).toBe('success');
    expect(resumed).toEqual([
      'start new-id',
      'remove old-id',
      'remove image nebulahome/platform:2026.10.1',
      `drop ${PRE}-data`,
      `drop ${PRE}-postgres`,
    ]);
    expect([...containers.values()]).toMatchObject([{ id: 'new-id', name: NAME }]);
  });

  it('copies the volumes back when the new version may have written to them', async () => {
    const { outcome, resumed, containers } = await runAcrossPowerCut('start new-id', {
      health: 'unhealthy',
    });

    expect(outcome?.status).toBe('rolled_back');
    expect(resumed).toContain(`copy ${PRE}-postgres:/from:ro > postgres:/to`);
    expect(containers.get('old-id')).toMatchObject({ name: NAME, status: 'running' });
  });

  it('only clears up when the old container was already gone', async () => {
    const { outcome, resumed } = await runAcrossPowerCut(
      'remove image nebulahome/platform:2026.10.1',
    );

    expect(outcome?.status).toBe('success');
    expect(resumed).toEqual([`drop ${PRE}-data`, `drop ${PRE}-postgres`]);
  });

  it('does nothing when the update had ended, and leaves how it ended as it was', async () => {
    const { engine, calls, dataDir } = await run();
    const before = calls.length;

    await expect(updatePlatform(optionsOver(engine, dataDir))).resolves.toBeNull();
    expect(calls).toHaveLength(before);
  });

  it('is not mistaken for another updater, which begins an update of its own', async () => {
    const { dataDir } = await run({ health: 'unhealthy' });
    const { engine, calls } = fakeDocker();
    const outcome = await updatePlatform({
      ...optionsOver(engine, dataDir),
      updaterId: 'updater-2',
    });

    expect(outcome?.status).toBe('success');
    expect(calls).toContain('stop old-id');
  });
});

describe('the script that copies a folder', () => {
  // The same shell language as the image's: skipped where the machine has no `sh`.
  const hasShell = process.platform !== 'win32';

  it.skipIf(!hasShell)(
    'replaces everything but the folders left alone, dot files too',
    async () => {
      const root = await newDataDir();
      const files = {
        'from/kept': 'new',
        'from/.hidden': 'new',
        'from/with space': 'new',
        'from/backups/archive': 'from',
        'to/stale': 'old',
        'to/.stale': 'old',
        'to/backups/archive': 'to',
      };

      for (const [file, text] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await writeFile(path.join(root, file), text);
      }

      const script = copyScript(['backups', 'cache'])
        .replaceAll('/to', `${root}/to`)
        .replaceAll('/from', `${root}/from`);

      await promisify(execFile)('sh', ['-c', script]);

      expect((await readdir(path.join(root, 'to'))).sort()).toEqual([
        '.hidden',
        'backups',
        'kept',
        'with space',
      ]);
      await expect(readFile(path.join(root, 'to/backups/archive'), 'utf8')).resolves.toBe('to');
    },
  );
});
