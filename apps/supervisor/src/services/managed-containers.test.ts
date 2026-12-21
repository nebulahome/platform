/**
 * The managed containers' bookkeeping: which owner declares what, and which kind's reconciling
 * releases which containers; and, against an engine the test holds, a container that speaks MQTT
 * waiting for the broker, one made again without the internet, and those of something uninstalled.
 */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { NotFoundError, type ManagedContainerSpec } from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';

import type { DockerEngine } from '../docker/engine.js';
import { MANAGED_LABELS, type PlatformContext } from '../domain/managed.js';

import {
  ManagedContainers,
  WAITING_FOR_BROKER,
  type ManagedContainersOptions,
} from './managed-containers.js';

/**
 * One declared container.
 *
 * @param vendorId - Its vendor, or package.
 * @param dependencyId - Its id.
 * @returns The declaration.
 */
function spec(vendorId: string, dependencyId: string): ManagedContainerSpec {
  return {
    ownerKind: 'vendor',
    vendorId,
    dependencyId,
    name: dependencyId,
    image: `example/${dependencyId}`,
    minVersion: '1.0.0',
    env: [],
    volumes: [],
    devices: [],
    ports: [],
    seed: [],
    webPort: null,
  };
}

/**
 * The set, with Docker out of reach.
 *
 * @returns It.
 */
function managed(): ManagedContainers {
  return new ManagedContainers({
    logger: createLogger({ service: 'supervisor', version: '0.0.0', level: 'fatal' }),
    context: () => null,
    installationId: 'test',
    selfId: () => null,
    onChange: () => undefined,
  } as unknown as ManagedContainersOptions);
}

/**
 * The labels a managed container carries.
 *
 * @param ownerKind - Who declares it.
 * @param vendorId - The vendor or the package.
 * @param dependencyId - Its id.
 * @returns The labels.
 */
function labels(ownerKind: string, vendorId: string, dependencyId: string): Record<string, string> {
  return {
    [MANAGED_LABELS.managed]: 'true',
    [MANAGED_LABELS.ownerKind]: ownerKind,
    [MANAGED_LABELS.vendor]: vendorId,
    [MANAGED_LABELS.dependency]: dependencyId,
  };
}

describe('the managed containers of two kinds of owner', () => {
  it("leaves the packages' containers declared when the vendors are reconciled", () => {
    const set = managed();

    set.reconcile({
      ownerKind: 'package',
      vendors: [{ vendorId: 'nvr', containers: [spec('nvr', 'frigate')] }],
    });
    set.reconcile({
      ownerKind: 'vendor',
      vendors: [{ vendorId: 'zigbee2mqtt', containers: [spec('zigbee2mqtt', 'zigbee2mqtt')] }],
    });

    expect(set.managerOf(labels('package', 'nvr', 'frigate'))).toEqual({
      ownerKind: 'package',
      vendorId: 'nvr',
      dependencyId: 'frigate',
      isReleased: false,
    });
    expect(set.statusesOf('nvr', 'package')).toEqual([
      expect.objectContaining({ ownerKind: 'package', dependencyId: 'frigate' }),
    ]);
    expect(set.statusesOf('nvr')).toEqual([]);
  });

  it('releases a container its kind no longer declares, and reads an unlabelled one as a vendor’s', () => {
    const set = managed();

    set.reconcile({ ownerKind: 'vendor', vendors: [] });

    expect(
      set.managerOf({
        [MANAGED_LABELS.managed]: 'true',
        [MANAGED_LABELS.vendor]: 'zigbee2mqtt',
        [MANAGED_LABELS.dependency]: 'zigbee2mqtt',
      }),
    ).toMatchObject({ ownerKind: 'vendor', isReleased: true });
    // The packages were never reconciled: nothing of theirs is released yet.
    expect(set.managerOf(labels('package', 'nvr', 'frigate'))?.isReleased).toBe(false);
  });
});

/** The platform on the host network: no shared network to make, so the engine is asked less. */
const HOST: PlatformContext = {
  network: 'host',
  installationId: 'test',
  networkName: 'nebulahome',
  platformAlias: 'nebulahome',
  mqtt: null,
  timezone: 'Europe/Rome',
  dataMount: { kind: 'separate' },
};

/**
 * zigbee2mqtt as its bundle declares it, as far as the broker goes.
 *
 * @returns The declaration.
 */
function speaking(): ManagedContainerSpec {
  return {
    ...spec('zigbee2mqtt', 'bridge'),
    env: [{ name: 'ZIGBEE2MQTT_CONFIG_MQTT_SERVER', value: '{platform.mqtt.url}' }],
  };
}

/**
 * The set over an engine the test holds, with a broker that answers what the test says.
 *
 * @param existing - The container already there, if one is.
 * @param dataRoot - The data directory.
 * @returns The set, the engine, and the broker to set.
 */
function withEngine(existing?: unknown, dataRoot = '/nowhere') {
  const engine = {
    inspectContainer: vi.fn(() =>
      existing === undefined
        ? Promise.reject(new NotFoundError('No such container'))
        : Promise.resolve(existing),
    ),
    inspectImage: vi.fn<() => Promise<unknown>>(() => Promise.resolve(undefined)),
    pull: vi.fn<DockerEngine['pull']>(() => Promise.resolve()),
    listContainers: vi.fn<() => Promise<unknown[]>>(() => Promise.resolve([])),
    renameContainer: vi.fn(() => Promise.resolve()),
    removeContainer: vi.fn(() => Promise.resolve()),
    removeVolume: vi.fn(() => Promise.resolve()),
    removeImage: vi.fn(() => Promise.resolve()),
    createContainer: vi.fn<(name: string, body: unknown) => Promise<string>>(() =>
      Promise.resolve('made'),
    ),
    control: vi.fn<DockerEngine['control']>(() => Promise.resolve()),
    inspectNetwork: vi.fn(() => Promise.resolve(undefined)),
    createNetwork: vi.fn(() => Promise.resolve()),
  };
  const broker: { current: PlatformContext['mqtt'] | undefined } = { current: undefined };
  const set = new ManagedContainers({
    engine,
    registry: { tags: () => Promise.resolve(['2.1.0']) },
    logger: createLogger({ service: 'supervisor', version: '0.0.0', level: 'fatal' }),
    dataRoot,
    context: () => HOST,
    installationId: 'test',
    selfId: () => null,
    onChange: () => undefined,
    brokerFor: () => Promise.resolve(broker.current),
    brokerRetryMs: 60_000,
  } as unknown as ManagedContainersOptions);

  return { set, engine, broker };
}

describe('a container that speaks MQTT', () => {
  it('waits for the broker instead of being made with an empty address, then is made', async () => {
    const { set, engine, broker } = withEngine();

    set.ensure({ vendorId: 'zigbee2mqtt', containers: [speaking()] });

    await vi.waitFor(() => {
      expect(set.statusesOf('zigbee2mqtt')[0]).toMatchObject({
        state: 'missing',
        error: WAITING_FOR_BROKER,
      });
    });
    expect(engine.pull).not.toHaveBeenCalled();
    expect(engine.createContainer).not.toHaveBeenCalled();

    // The MQTT package came up: a package event asks again.
    broker.current = { url: 'mqtt://127.0.0.1:1883', username: 'z2m', password: 'secret' };
    set.retryAwaitingBroker();

    await vi.waitFor(() => {
      expect(engine.createContainer).toHaveBeenCalledTimes(1);
    });
    expect(JSON.stringify(engine.createContainer.mock.calls[0]?.[1])).toContain(
      'ZIGBEE2MQTT_CONFIG_MQTT_SERVER=mqtt://127.0.0.1:1883',
    );
    expect(set.statusesOf('zigbee2mqtt')[0]).toMatchObject({ state: 'running', error: null });
    set.stop();
  });

  it('leaves a container already made exactly as it is while the broker does not answer', async () => {
    const { set, engine } = withEngine({
      Id: 'old',
      Image: 'sha256:old',
      Config: { Image: 'example/bridge:2.1.0', Labels: {} },
      State: { Running: true },
    });

    set.ensure({ vendorId: 'zigbee2mqtt', containers: [speaking()] });

    await vi.waitFor(() => {
      expect(set.statusesOf('zigbee2mqtt')[0]).toMatchObject({
        state: 'running',
        error: WAITING_FOR_BROKER,
      });
    });
    expect(engine.createContainer).not.toHaveBeenCalled();
    expect(engine.control).not.toHaveBeenCalled();
    set.stop();
  });

  it('is made at once when it does not speak MQTT, broker or not', async () => {
    const { set, engine } = withEngine();

    set.ensure({ vendorId: 'tasmota', containers: [spec('tasmota', 'bridge')] });

    await vi.waitFor(() => {
      expect(engine.createContainer).toHaveBeenCalledTimes(1);
    });
    set.stop();
  });
});

describe('a container whose page the platform serves', () => {
  it('is made on the containers’ network on a host platform, and says where its page is', async () => {
    const { set, engine } = withEngine();
    const page = { ...spec('zigbee2mqtt', 'zigbee2mqtt'), ingress: { port: 8080 } };

    set.ensure({ vendorId: 'zigbee2mqtt', containers: [page] });

    await vi.waitFor(() => {
      expect(engine.createContainer).toHaveBeenCalledTimes(1);
    });
    expect(engine.createNetwork).toHaveBeenCalledTimes(1);
    expect(engine.createContainer.mock.calls[0]?.[1]).toMatchObject({
      HostConfig: { NetworkMode: 'nebulahome' },
    });

    engine.inspectContainer.mockResolvedValue({
      Config: { Labels: {} },
      HostConfig: { NetworkMode: 'nebulahome' },
      NetworkSettings: { Networks: { nebulahome: { IPAddress: '172.20.0.5' } }, Ports: {} },
    });

    await expect(set.ingressOf('nebulahome-zigbee2mqtt')).resolves.toEqual({
      url: 'http://172.20.0.5:8080',
      ownerKind: 'vendor',
    });
    await expect(set.ingressOf('nebulahome-tasmota')).resolves.toBeNull();
    set.stop();
  });
});

describe('a container whose settings changed', () => {
  const ANONYMOUS = 'a'.repeat(64);
  const IMAGE = { Id: 'sha256:old', RepoTags: [] };
  const existing = {
    Id: 'old',
    Image: 'sha256:old',
    Config: { Image: 'example/bridge:2.1.0', Labels: { [MANAGED_LABELS.spec]: 'before' } },
    HostConfig: {},
    State: { Running: true, Status: 'running', Health: { Status: 'healthy' } },
    Mounts: [
      { Type: 'volume', Name: ANONYMOUS, Destination: '/var/lib/bridge', RW: true },
      // A folder of the data directory's own volume, which the declaration no longer names.
      { Type: 'volume', Name: 'nebula-data', Destination: '/old', RW: true },
    ],
  };

  it('is made again without the internet when its image is on the machine', async () => {
    const { set, engine } = withEngine(existing);

    engine.inspectImage.mockResolvedValue(IMAGE);
    engine.pull.mockRejectedValue(new Error('no such host'));
    set.ensure({ vendorId: 'tasmota', containers: [spec('tasmota', 'bridge')] });

    await vi.waitFor(() => {
      expect(set.statusesOf('tasmota')[0]).toMatchObject({ state: 'running', error: null });
    });
    expect(engine.pull).not.toHaveBeenCalled();
    set.stop();
  });

  it('keeps the volume nobody named, and never mounts the data directory whole', async () => {
    const { set, engine } = withEngine(existing);

    engine.inspectImage.mockResolvedValue(IMAGE);
    set.ensure({ vendorId: 'tasmota', containers: [spec('tasmota', 'bridge')] });

    await vi.waitFor(() => {
      expect(engine.createContainer).toHaveBeenCalledTimes(1);
    });
    expect(engine.createContainer.mock.calls[0]?.[1]).toMatchObject({
      HostConfig: {
        Mounts: [{ Type: 'volume', Source: ANONYMOUS, Target: '/var/lib/bridge' }],
      },
    });
    set.stop();
  });
});

describe('the containers of several owners', () => {
  it('are not held up by one another’s pulls', async () => {
    const { set, engine } = withEngine();

    // The first owner's image never arrives.
    engine.pull.mockImplementation((image) =>
      image === 'example/slow' ? new Promise(() => undefined) : Promise.resolve(),
    );
    set.reconcile({
      ownerKind: 'vendor',
      vendors: [
        { vendorId: 'first', containers: [spec('first', 'slow')] },
        { vendorId: 'second', containers: [spec('second', 'quick')] },
      ],
    });

    await vi.waitFor(() => {
      expect(set.statusesOf('second')[0]).toMatchObject({ state: 'running' });
    });
    expect(set.statusesOf('first')[0]).toMatchObject({ state: 'pulling' });
    set.stop();
  });
});

describe('the containers of something uninstalled', () => {
  /** zigbee2mqtt's container as Docker lists it. */
  const listed = {
    Id: 'z2m-id',
    Names: ['/nebulahome-zigbee2mqtt'],
    ImageID: 'sha256:z2m',
    Labels: {
      ...labels('vendor', 'zigbee2mqtt', 'zigbee2mqtt'),
      [MANAGED_LABELS.installation]: 'test',
    },
    State: 'running',
  };

  it('are stopped and removed, and what they kept is kept', async () => {
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'nebula-managed-'));
    const folder = path.join(dataRoot, 'containers', 'zigbee2mqtt', 'data');
    const { set, engine } = withEngine({ Mounts: [] }, dataRoot);

    await mkdir(folder, { recursive: true });
    engine.listContainers.mockResolvedValue([
      listed,
      // Another installation's, and another owner's.
      { ...listed, Id: 'other', Labels: { ...listed.Labels, [MANAGED_LABELS.installation]: 'x' } },
      { ...listed, Id: 'nvr', Labels: labels('package', 'zigbee2mqtt', 'zigbee2mqtt') },
    ]);

    await set.remove({
      ownerKind: 'vendor',
      vendorId: 'zigbee2mqtt',
      dependencyIds: ['zigbee2mqtt'],
      isDataRemoved: false,
    });

    expect(engine.control.mock.calls).toEqual([['z2m-id', 'stop']]);
    expect(engine.removeContainer.mock.calls).toEqual([['z2m-id', true]]);
    expect(existsSync(folder)).toBe(true);
  });

  it('take what they kept with them when asked, the cache and volumes nobody else has', async () => {
    const dataRoot = await mkdtemp(path.join(os.tmpdir(), 'nebula-managed-'));
    const kept = path.join(dataRoot, 'containers', 'zigbee2mqtt');
    const cached = path.join(dataRoot, 'cache', 'containers', 'zigbee2mqtt');
    const beside = path.join(dataRoot, 'containers', 'installed', 'influx');
    const { set, engine } = withEngine(
      { Mounts: [{ Type: 'volume', Name: 'nebulahome-zigbee2mqtt-data', Destination: '/data' }] },
      dataRoot,
    );

    await Promise.all([kept, cached, beside].map(async (each) => mkdir(each, { recursive: true })));
    engine.listContainers.mockResolvedValueOnce([listed]);

    await set.remove({
      ownerKind: 'vendor',
      vendorId: 'zigbee2mqtt',
      dependencyIds: ['zigbee2mqtt'],
      isDataRemoved: true,
    });

    expect(engine.removeVolume).toHaveBeenCalledWith('nebulahome-zigbee2mqtt-data');
    expect([kept, cached, beside].map((each) => existsSync(each))).toEqual([false, false, true]);
  });

  it('are not made after all when their image was still being pulled', async () => {
    const { set, engine } = withEngine();

    engine.pull.mockImplementation(
      (image, tag, onProgress, signal) =>
        new Promise((resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(signal.reason as Error);
          });
        }),
    );
    set.ensure({ vendorId: 'tasmota', containers: [spec('tasmota', 'bridge')] });
    await vi.waitFor(() => {
      expect(engine.pull).toHaveBeenCalledTimes(1);
    });

    await set.remove({
      ownerKind: 'vendor',
      vendorId: 'tasmota',
      dependencyIds: ['bridge'],
      isDataRemoved: false,
    });

    expect(engine.createContainer).not.toHaveBeenCalled();
    expect(set.statusesOf('tasmota')).toEqual([]);
  });
});

describe('stopping the managed containers for a restore', () => {
  it('says which one did not stop, having asked every other', async () => {
    const { set, engine } = withEngine();
    const running = ['one', 'two'].map((name) => ({
      name,
      labels: labels('vendor', name, name),
      isRunning: true,
    }));

    engine.control.mockRejectedValueOnce(new Error('timed out'));

    await expect(set.suspend(running)).rejects.toThrow('Could not stop one');
    expect(engine.control).toHaveBeenCalledWith('two', 'stop');
  });
});
