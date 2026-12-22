/**
 * A package's context on a bus in memory: what it serves, what it asks of `core`, what it
 * publishes - each under the package's own id.
 */
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { BusClient } from '@nebulahome/bus';
import { FakeTransport } from '@nebulahome/bus/testing';
import {
  adapterAckSchema,
  busSubjects,
  CORE_HISTORY_STATES_METHOD,
  capabilityCommandRequestSchema,
  CORE_HISTORY_TELEMETRY_METHOD,
  CORE_HOUSE_METHOD,
  CORE_SERVICE,
  CORE_SYNC_PACKAGE_METHOD,
  historyStatesRequestSchema,
  historyTelemetryRequestSchema,
  managedRequestSchema,
  PACKAGE_RPC_METHOD,
  PACKAGE_SETTINGS_METHOD,
  packageLiveMessageSchema,
  packagePresenceSyncSchema,
  packageRpcReplySchema,
  parseEntityId,
  stateReportSchema,
  SUPERVISOR_METHODS,
  SUPERVISOR_SERVICE,
  syncPackageRequestSchema,
  type SyncPackageRequest,
} from '@nebulahome/contracts';
import { createLogger } from '@nebulahome/logging';
import { defineEntityType, field } from '@nebulahome/package-sdk';
import type { CapabilityEntityInput } from '@nebulahome/package-sdk/server';

import { createPackageContext, type PackageContextHandle } from './context.js';

const logger = createLogger({ service: 'package-host', version: '0.0.0', level: 'fatal' });

let handle: PackageContextHandle | undefined;

afterEach(() => {
  handle?.close();
  handle = undefined;
});

/**
 * A context for the package `nvr`, and a client of the platform's on the same bus.
 *
 * @returns Both, and the transport.
 */
function setUp(): { handle: PackageContextHandle; platform: BusClient; transport: FakeTransport } {
  const transport = new FakeTransport();
  const made = createPackageContext({
    client: new BusClient({ transport, source: 'nvr', logger, requestTimeoutMs: 500 }),
    id: 'nvr',
    version: '1.4.0',
    platformVersion: '1.2.0',
    settings: { retentionDays: 7 },
    dataDir: '/data/packages/nvr/data',
    cacheDir: '/data/cache/packages/nvr',
    logger,
    signal: new AbortController().signal,
  });

  handle = made;

  return {
    handle: made,
    platform: new BusClient({ transport, source: 'api', logger, requestTimeoutMs: 500 }),
    transport,
  };
}

describe("a package's context", () => {
  it('answers its pages’ calls with the methods it registered, their input checked', async () => {
    const { handle: made, platform } = setUp();

    made.context.rpc.method(
      'clips',
      { access: 'read', input: z.object({ camera: z.string() }) },
      ({ camera }) => [`${camera}-1.mp4`],
    );

    const subject = busSubjects.service('nvr', PACKAGE_RPC_METHOD);

    await expect(
      platform.request(
        subject,
        { method: 'clips', input: { camera: 'door' } },
        packageRpcReplySchema,
      ),
    ).resolves.toEqual({ output: ['door-1.mp4'] });
    await expect(
      platform.request(subject, { method: 'clips', input: { camera: 3 } }, packageRpcReplySchema),
    ).rejects.toThrow(/does not take that input/u);
    await expect(
      platform.request(subject, { method: 'erase' }, packageRpcReplySchema),
    ).rejects.toThrow(/has no method erase/u);
    expect(made.rpcMethods()).toEqual([{ name: 'clips', access: 'read' }]);
  });

  it('publishes live messages under its id, and hears its interfaces through the topic schema', async () => {
    const { handle: made, platform } = setUp();
    const published: unknown[] = [];
    const heard: string[] = [];
    const caller = { userId: 'u-1', username: 'ada', role: 'owner' };

    platform.subscribe(busSubjects.packageLive('nvr'), packageLiveMessageSchema, (message) => {
      published.push(message);
    });
    made.context.live.onMessage(
      'clip.watch',
      { input: z.object({ camera: z.string() }) },
      ({ camera }, call) => {
        heard.push(`${call.caller.username}:${camera}`);
      },
    );

    made.context.live.publish('clips', ['door-1.mp4'], { isRetained: true });
    made.context.live.publish('Not a topic', 1);
    platform.publish(busSubjects.packageLiveInbox('nvr'), {
      topic: 'clip.watch',
      data: { camera: 3 },
      caller,
    });
    platform.publish(busSubjects.packageLiveInbox('nvr'), {
      topic: 'clip.watch',
      data: { camera: 'door' },
      caller,
    });

    await vi.waitFor(() => {
      expect(heard).toEqual(['ada:door']);
      expect(published).toEqual([{ topic: 'clips', data: ['door-1.mp4'], isRetained: true }]);
    });
    expect(() => made.context.live.onMessage('clip.watch', () => undefined)).toThrow(
      /heard already/u,
    );
  });

  it('asks for its open pages as it starts, keeps them, and tells a later listener at once', async () => {
    const transport = new FakeTransport();
    const platform = new BusClient({ transport, source: 'api', logger });
    const caller = { userId: 'u-1', username: 'ada', role: 'owner' };
    let asked = 0;

    platform.subscribe(busSubjects.packagePresenceSync('nvr'), packagePresenceSyncSchema, () => {
      asked += 1;
    });

    const made = createPackageContext({
      client: new BusClient({ transport, source: 'nvr', logger }),
      id: 'nvr',
      version: '1.4.0',
      platformVersion: '1.2.0',
      settings: {},
      dataDir: '/data/packages/nvr/data',
      cacheDir: '/data/cache/packages/nvr',
      logger,
      signal: new AbortController().signal,
    });
    const early: string[] = [];
    const late: string[] = [];
    const heard: (string | undefined)[] = [];
    const onPresence = made.context.live.onPresence;

    handle = made;

    if (onPresence === undefined) {
      throw new Error('The platform hears presence');
    }

    onPresence(({ pageId, state }) => {
      early.push(`${pageId} ${state}`);
    });
    made.context.live.onMessage('clip.watch', (data, call) => {
      heard.push(call.pageId);
    });

    for (const [pageId, state] of [
      ['p1', 'open'],
      ['p1', 'open'],
      ['p2', 'open'],
      ['p2', 'closed'],
      ['p3', 'closed'],
    ] as const) {
      platform.publish(busSubjects.packagePresence('nvr'), { pageId, state, caller });
    }

    platform.publish(busSubjects.packageLiveInbox('nvr'), {
      topic: 'clip.watch',
      data: null,
      caller,
      pageId: 'p1',
    });

    await vi.waitFor(() => {
      expect(early).toEqual(['p1 open', 'p2 open', 'p2 closed']);
      expect(heard).toEqual(['p1']);
    });

    onPresence(({ pageId, state, caller: who }) => {
      late.push(`${pageId} ${state} ${who.username}`);
    });

    await vi.waitFor(() => {
      expect(late).toEqual(['p1 open ada']);
    });
    expect(asked).toBe(1);
  });

  it('hands core the devices with their entities named after the package', async () => {
    const { handle: made, platform } = setUp();
    const received: SyncPackageRequest[] = [];

    platform.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_PACKAGE_METHOD),
      syncPackageRequestSchema,
      (request) => {
        received.push(request);

        return { devices: [], refused: [], kept: [] };
      },
    );

    await made.context.devices.sync([
      {
        externalId: 'door',
        name: 'Door camera',
        entities: [
          {
            domain: 'binary_sensor',
            objectId: 'door_person',
            name: 'Person',
            capabilities: { sensor_binary: {} },
          },
        ],
      },
    ]);

    expect(received[0]?.packageId).toBe('nvr');
    expect(received[0]?.devices[0]?.entities[0]?.entityId).toBe('binary_sensor.nvr_door_person');
  });

  it('registers a sensor in its class’s unit, and converts the numbers it reports', async () => {
    const { handle: made, platform, transport } = setUp();
    const received: SyncPackageRequest[] = [];

    platform.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_PACKAGE_METHOD),
      syncPackageRequestSchema,
      (request) => {
        received.push(request);

        return { devices: [], refused: [], kept: [] };
      },
    );

    /**
     * A numeric sensor.
     *
     * @param objectId - Its object id.
     * @param fields - Its class and unit.
     * @param fields.deviceClass - Its class.
     * @param fields.unitOfMeasurement - The unit its device speaks.
     * @param fields.display - How it is shown.
     * @returns The entity.
     */
    const sensor = (
      objectId: string,
      fields: {
        readonly deviceClass?: string;
        readonly unitOfMeasurement?: string;
        readonly display?: NonNullable<CapabilityEntityInput['display']>;
      },
    ) => ({
      domain: 'sensor' as const,
      objectId,
      name: objectId,
      capabilities: { sensor_numeric: {} },
      ...fields,
    });

    await made.context.devices.sync([
      {
        externalId: 'meter',
        name: 'Meter',
        entities: [
          sensor('power', {
            deviceClass: 'power',
            unitOfMeasurement: 'kW',
            display: { unit: 'kW', decimals: 2 },
          }),
          sensor('outside', { deviceClass: 'temperature', unitOfMeasurement: '°F' }),
          sensor('noise', {
            deviceClass: 'power',
            unitOfMeasurement: 'furlongs',
            display: { unit: 'kW' },
          }),
          sensor('missing', { deviceClass: 'energy' }),
          sensor('plain', { unitOfMeasurement: 'pulses' }),
        ],
      },
    ]);

    const registered = Object.fromEntries(
      (received[0]?.devices[0]?.entities ?? []).map((entity) => [entity.entityId, entity]),
    );

    expect(registered['sensor.nvr_power']).toMatchObject({
      deviceClass: 'power',
      unitOfMeasurement: 'W',
      stateClass: 'measurement',
      display: { unit: 'kW', decimals: 2 },
    });
    expect(registered['sensor.nvr_outside']).toMatchObject({
      deviceClass: 'temperature',
      unitOfMeasurement: '°C',
    });
    expect(registered['sensor.nvr_noise']).toMatchObject({ unitOfMeasurement: 'furlongs' });
    expect(registered['sensor.nvr_noise']).not.toHaveProperty('deviceClass');
    expect(registered['sensor.nvr_noise']).not.toHaveProperty('display');
    expect(registered['sensor.nvr_missing']).toMatchObject({
      deviceClass: 'energy',
      unitOfMeasurement: 'Wh',
    });
    expect(registered['sensor.nvr_plain']).toMatchObject({ unitOfMeasurement: 'pulses' });

    /**
     * What was published for an entity, last.
     *
     * @param entityId - The entity.
     * @returns Its state.
     */
    const lastState = (entityId: string): unknown => {
      const published = transport.published.findLast(
        (each) => each.subject === busSubjects.stateReport(parseEntityId(entityId)),
      );
      const envelope = JSON.parse(new TextDecoder().decode(published?.data)) as {
        payload: unknown;
      };

      return stateReportSchema.parse(envelope.payload).state;
    };

    made.context.devices.report('sensor.nvr_power', { sensor_numeric: { value: 1.5 } });
    made.context.devices.report('sensor.nvr_outside', { sensor_numeric: { value: 212 } });
    made.context.devices.report('sensor.nvr_plain', { sensor_numeric: { value: 7 } });

    expect(lastState('sensor.nvr_power')).toEqual({ sensor_numeric: { value: 1500 } });
    expect(lastState('sensor.nvr_outside')).toEqual({ sensor_numeric: { value: 100 } });
    expect(lastState('sensor.nvr_plain')).toEqual({ sensor_numeric: { value: 7 } });
  });

  it('hands the commands core routes to its handler, and reports as the package', async () => {
    const { handle: made, platform, transport } = setUp();
    const commands: unknown[] = [];
    const entityId = parseEntityId('switch.nvr_recording');

    made.context.devices.onCommand((command) => {
      commands.push(command);
    });

    await platform.request(
      busSubjects.service('nvr', 'command'),
      { entityId, capability: 'on_off', command: { command: 'turn_on' } },
      adapterAckSchema,
    );
    made.context.devices.report(entityId, { on_off: { isOn: true } });

    expect(commands).toEqual([{ entityId, capability: 'on_off', command: { command: 'turn_on' } }]);

    const published = transport.published.find(
      (each) => each.subject === busSubjects.stateReport(entityId),
    );
    const envelope = JSON.parse(new TextDecoder().decode(published?.data)) as {
      source: string;
      payload: unknown;
    };

    expect(envelope.source).toBe('nvr');
    expect(stateReportSchema.parse(envelope.payload).state).toEqual({ on_off: { isOn: true } });
  });

  it('refuses a service that would take one of its own subjects', () => {
    const { handle: made } = setUp();

    expect(() => {
      made.context.services.provide('rpc', () => null);
    }).toThrow(/keeps for itself/u);
    expect(() => {
      made.context.services.provide('_hidden', () => null);
    }).toThrow(/keeps for itself/u);
    expect(made.context.entityId('custom', 'last')).toBe('custom.nvr_last');
    expect(made.context.objectIdOf('custom.nvr_last')).toBe('last');
    expect(made.context.objectIdOf('custom.other_last')).toBeUndefined();
    expect(made.context.platform.version).toBe('1.2.0');
  });

  it('tells a method and a service who called, and checks a service’s input', async () => {
    const { handle: made, platform } = setUp();
    const callers: string[] = [];

    made.context.rpc.method('whoami', { access: 'read' }, (input, { caller }) =>
      input === null ? caller.username : null,
    );
    made.context.services.provide(
      'count',
      { input: z.object({ camera: z.string() }) },
      ({ camera }, { caller }) => {
        callers.push(caller);

        return camera.length;
      },
    );

    await expect(
      platform.request(
        busSubjects.service('nvr', PACKAGE_RPC_METHOD),
        { method: 'whoami', caller: { userId: 'u-1', username: 'ada', role: 'owner' } },
        packageRpcReplySchema,
      ),
    ).resolves.toEqual({ output: 'ada' });
    await expect(
      platform.request(busSubjects.service('nvr', 'count'), { camera: 'door' }, z.number()),
    ).resolves.toBe(4);
    await expect(
      platform.request(busSubjects.service('nvr', 'count'), { camera: 1 }, z.number()),
    ).rejects.toThrow(/does not take that input/u);
    expect(callers).toEqual(['api']);
    expect(() => {
      made.context.services.provide('count', () => 0);
    }).toThrow(/provided already/u);
  });

  it('routes a custom command to its type’s handler, and refuses a second handler', async () => {
    const { handle: made, platform } = setUp();
    const recording = defineEntityType({
      id: 'recording',
      name: 'Recording',
      icon: 'video',
      state: { note: field.text({ label: 'Note' }) },
      commands: { rename: { name: 'Rename', fields: { note: field.text({ label: 'Note' }) } } },
    });
    const renamed: string[] = [];

    platform.serve(
      busSubjects.service(CORE_SERVICE, CORE_SYNC_PACKAGE_METHOD),
      syncPackageRequestSchema,
      () => ({ devices: [], refused: [], kept: [] }),
    );
    await made.context.devices.sync([
      {
        externalId: 'clips',
        name: 'Clips',
        entities: [{ objectId: 'last', name: 'Last', type: recording }],
      },
    ]);
    made.context.custom(recording).onCommand('rename', ({ args }) => {
      renamed.push(args.note);
    });
    await platform.request(
      busSubjects.service('nvr', 'command'),
      {
        entityId: parseEntityId('custom.nvr_last'),
        capability: 'custom',
        command: { command: 'rename', args: { note: 'Garden' } },
      },
      adapterAckSchema,
    );

    expect(renamed).toEqual(['Garden']);
    made.context.devices.onCommand(() => undefined);
    expect(() => {
      made.context.devices.onCommand(() => undefined);
    }).toThrow(/has a handler already/u);
  });

  it('hears a live change of its settings', async () => {
    const { handle: made, platform } = setUp();
    const heard: unknown[] = [];

    made.context.onSettingsChange((change) => {
      heard.push(change.changed);
    });
    await platform.request(
      busSubjects.service('nvr', PACKAGE_SETTINGS_METHOD),
      { values: { retentionDays: 30 }, changed: ['retentionDays'] },
      z.unknown(),
    );

    expect(heard).toEqual([['retentionDays']]);
    expect(made.context.settings).toEqual({ retentionDays: 30 });
  });

  it('reads the house and follows its changes', async () => {
    const { handle: made, platform } = setUp();
    const kitchen = parseEntityId('sensor.kitchen_temperature');
    const state = {
      entityId: kitchen,
      state: { sensor_numeric: { value: 21 } },
      attributes: {},
      isAvailable: true,
      lastChanged: '2026-10-02T08:00:00.000Z',
      lastUpdated: '2026-10-02T08:00:00.000Z',
      source: 'pkg-weather',
    };
    const changes: string[] = [];

    platform.serve(busSubjects.stateGet(kitchen), z.unknown(), () => state);
    platform.serve(busSubjects.stateSnapshot(), z.unknown(), () => ({
      entities: [state],
      takenAt: '2026-10-02T08:00:00.000Z',
    }));
    made.context.entities.subscribe({ domain: 'sensor' }, (change) => {
      changes.push(change.entityId);
    });

    expect(await made.context.entities.get(kitchen)).toEqual({
      entityId: kitchen,
      state: { sensor_numeric: { value: 21 } },
      attributes: {},
      isAvailable: true,
      lastChanged: '2026-10-02T08:00:00.000Z',
      lastUpdated: '2026-10-02T08:00:00.000Z',
    });
    expect(await made.context.entities.list({ domain: 'light' })).toEqual([]);

    platform.publish(busSubjects.stateChanged(kitchen), { entityId: kitchen, current: state });
    await vi.waitFor(() => {
      expect(changes).toEqual([kitchen]);
    });
  });

  it('reads the past through core, and refuses a read core would refuse', async () => {
    const { handle: made, platform } = setUp();
    const door = parseEntityId('binary_sensor.front_door');
    const heard: unknown[] = [];

    platform.serve(
      busSubjects.service(CORE_SERVICE, CORE_HISTORY_STATES_METHOD),
      historyStatesRequestSchema,
      (request) => {
        heard.push(request);

        return {
          series: {
            [door]: [
              {
                time: new Date('2026-10-02T07:00:00Z'),
                entityId: door,
                state: { sensor_binary: { isOn: true } },
                previousState: null,
                attributes: {},
                isAvailable: true,
                source: 'shelly',
                context: { type: 'device' },
              },
            ],
          },
          truncated: [],
        };
      },
    );
    platform.serve(
      busSubjects.service(CORE_SERVICE, CORE_HISTORY_TELEMETRY_METHOD),
      historyTelemetryRequestSchema,
      (request) => ({
        series: {
          'sensor.hall_temperature': [{ time: request.from, value: 21, min: 20, max: 22 }],
        },
        truncated: [],
        resolution: request.resolution,
      }),
    );

    const states = await made.context.history.states({
      entityIds: [door],
      from: new Date('2026-10-02T00:00:00Z'),
      to: '2026-10-03T00:00:00Z',
    });
    const readings = await made.context.history.telemetry({
      entityIds: ['sensor.hall_temperature'],
      from: '2026-10-02T00:00:00Z',
      to: '2026-10-03T00:00:00Z',
    });

    expect(heard).toEqual([
      {
        entityIds: [door],
        from: new Date('2026-10-02T00:00:00Z'),
        to: new Date('2026-10-03T00:00:00Z'),
        limit: 10_000,
      },
    ]);
    expect(states.series[door]).toEqual([
      {
        time: '2026-10-02T07:00:00.000Z',
        state: { sensor_binary: { isOn: true } },
        previousState: null,
        attributes: {},
        isAvailable: true,
        source: 'shelly',
        cause: { type: 'device' },
      },
    ]);
    expect(readings.resolution).toBe('1m');
    expect(readings.series['sensor.hall_temperature']).toEqual([
      { time: '2026-10-02T00:00:00.000Z', value: 21, min: 20, max: 22 },
    ]);
    await expect(
      made.context.history.states({
        entityIds: [door],
        from: '2026-10-03T00:00:00Z',
        to: '2026-10-02T00:00:00Z',
      }),
    ).rejects.toThrow('A read of the past is refused: The window starts at or after it ends');
  });

  it('commands another entity on the command subject, and reads the house through core', async () => {
    const { handle: made, platform } = setUp();
    const lamp = parseEntityId('light.kitchen_ceiling');
    const asked: unknown[] = [];
    const house = {
      areas: [],
      devices: [],
      entities: [
        {
          entityId: lamp,
          name: 'Ceiling',
          icon: null,
          shownDomain: null,
          deviceId: null,
          areaId: null,
          deviceClass: null,
          unitOfMeasurement: null,
          isHidden: false,
          owner: 'shelly',
          capabilities: { on_off: {}, level: {} },
        },
      ],
    };

    platform.serve(
      busSubjects.command(lamp, 'level'),
      capabilityCommandRequestSchema,
      (request) => {
        asked.push(request);

        return { entityId: lamp, capability: 'level', acceptedAt: '2026-10-02T08:00:00.000Z' };
      },
    );
    platform.serve(busSubjects.service(CORE_SERVICE, CORE_HOUSE_METHOD), z.unknown(), () => house);

    await made.context.entities.command(lamp, 'level', { command: 'set_level', level: 40 });

    expect(asked).toEqual([{ command: { command: 'set_level', level: 40 } }]);
    expect(await made.context.house.read()).toEqual(house);
  });

  it('asks the supervisor about its own containers alone, by their declared ids', async () => {
    const { handle: made, platform } = setUp();
    const asked: unknown[] = [];
    const subject = busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.managed);

    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const unanswered = expect(made.context.containers.status()).rejects.toThrow(
      `No reply on ${subject} within 5000ms`,
    );

    await vi.advanceTimersByTimeAsync(5000);
    await unanswered;
    vi.useRealTimers();

    platform.serve(subject, managedRequestSchema, (request) => {
      asked.push(request);

      return {
        containers: [
          {
            ownerKind: 'package',
            vendorId: 'nvr',
            dependencyId: 'db',
            containerName: 'nebula-pkg-nvr-db',
            state: 'running',
            version: '16.4',
            error: null,
          },
          {
            ownerKind: 'package',
            vendorId: 'nvr',
            dependencyId: 'frigate',
            containerName: null,
            state: 'missing',
            version: null,
            error: 'The image could not be downloaded',
          },
        ],
      };
    });

    expect(await made.context.containers.status()).toEqual([
      { id: 'db', state: 'running', version: '16.4', error: null },
      {
        id: 'frigate',
        state: 'missing',
        version: null,
        error: 'The image could not be downloaded',
      },
    ]);
    expect(asked).toEqual([{ vendorId: 'nvr', ownerKind: 'package' }]);
  });
});
