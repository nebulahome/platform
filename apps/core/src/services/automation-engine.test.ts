import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BusClient } from '@nebulahome/bus';
import {
  parseEntityId,
  targetHouseOf,
  type CapabilityName,
  type JsonObject,
  type TargetHouse,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import { EntityDirectory } from '../domain/entity-directory.js';
import { EntityRegistry } from '../domain/entity-registry.js';
import { HouseIndex } from '../domain/house-index.js';
import type { AutomationRecord } from '../persistence/automation-store.js';

import { AutomationEngine } from './automation-engine.js';
import type { CommandDispatcher } from './command-dispatch.js';
import type { SceneEngine } from './scene-engine.js';

const mockLoadAutomations = vi.fn<() => Promise<AutomationRecord[]>>();
const mockLoadHouse = vi.fn(() => Promise.resolve({ timeZone: 'UTC', position: null }));
const mockInsertRun = vi.fn(() => Promise.resolve());
const mockMarkTriggered = vi.fn(() => Promise.resolve());

vi.mock('../persistence/automation-store.js', () => ({
  loadAutomations: () => mockLoadAutomations(),
  loadHouse: () => mockLoadHouse(),
  insertRun: () => mockInsertRun(),
  markTriggered: () => mockMarkTriggered(),
  loadAutomation: vi.fn(),
  loadWebhookSettings: vi.fn(),
  automationIdByKey: vi.fn(),
  insertWebhookCall: vi.fn(() => Promise.resolve()),
}));

const motionA = parseEntityId('binary_sensor.motion_a');
const motionB = parseEntityId('binary_sensor.motion_b');
const lamp = parseEntityId('light.lamp');
const btnA = parseEntityId('event.btn_a');
const btnB = parseEntityId('event.btn_b');

function logger(): PlatformLogger {
  const self = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    trace: vi.fn(),
    child: () => self,
  };

  return self as unknown as PlatformLogger;
}

function makeHouse(
  entities: readonly { entityId: string; areaKey: string | null; tagKeys?: readonly string[] }[],
  areas: readonly string[] = ['living', 'empty'],
  tags: readonly string[] = ['night'],
): TargetHouse {
  return targetHouseOf(
    entities.map((entity) => ({
      entityId: entity.entityId,
      domain: entity.entityId.slice(0, entity.entityId.indexOf('.')),
      areaKey: entity.areaKey,
      tagKeys: entity.tagKeys ?? [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    })),
    areas.map((key) => ({ key, parentKey: null })),
    tags,
  );
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('AutomationEngine targets', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockLoadAutomations.mockReset();
    mockLoadHouse.mockClear();
    mockInsertRun.mockClear();
    mockMarkTriggered.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function build(
    records: AutomationRecord[],
    initialHouse: TargetHouse,
  ): Promise<{
    engine: AutomationEngine;
    registry: EntityRegistry;
    setHouse: (next: TargetHouse) => Promise<void>;
    dispatched: { entityId: string; command: JsonObject }[];
  }> {
    let currentHouse = initialHouse;
    const houseIndex = new HouseIndex(() => Promise.resolve(currentHouse));

    await houseIndex.reload();

    const directory = new EntityDirectory();

    for (const [index, entityId] of [motionA, motionB, lamp, btnA, btnB].entries()) {
      directory.set({
        entityId,
        rowId: `row-${String(index)}`,
        source: 'pkg-test',
        isEnabled: true,
        capabilities: new Map<CapabilityName, JsonObject>([
          [
            entityId.startsWith('light.')
              ? 'on_off'
              : entityId.startsWith('event.')
                ? 'event'
                : 'sensor_binary',
            {},
          ],
        ]),
      });
    }

    const registry = new EntityRegistry();
    const dispatched: { entityId: string; command: JsonObject }[] = [];
    const dispatcher = {
      dispatch: vi.fn((request: { entityId: string; command: JsonObject }) => {
        dispatched.push({ entityId: request.entityId, command: request.command });

        return Promise.resolve();
      }),
    } as unknown as CommandDispatcher;
    const client = { publish: vi.fn() } as unknown as BusClient;
    const db: Database = {} as unknown as Database;
    const scenes: SceneEngine = {} as unknown as SceneEngine;
    const engine = new AutomationEngine({
      db,
      client,
      registry,
      directory,
      house: houseIndex,
      dispatcher,
      scenes,
      logger: logger(),
      newTraceId: () => 'trace-1',
      secretsKey: Buffer.alloc(32),
    });

    mockLoadAutomations.mockResolvedValue(records);
    await engine.load();
    engine.goLive();

    return {
      engine,
      registry,
      dispatched,
      setHouse: async (next: TargetHouse) => {
        currentHouse = next;
        await houseIndex.reload();
      },
    };
  }

  it('reindexes on house change and clears holds for entities leaving a group', async () => {
    const auto: AutomationRecord = {
      id: 'auto-1',
      key: 'hall_hold',
      name: 'Hall hold',
      mode: 'parallel',
      maxRuntimeMs: 60_000,
      isEnabled: true,
      definition: {
        triggers: [
          {
            type: 'entity',
            target: { kind: 'area', areaKey: 'living', domain: 'binary_sensor', exclude: [] },
            change: { kind: 'state', to: 'on' },
            forMs: 1_000,
          },
        ],
        then: [
          {
            type: 'command',
            target: { kind: 'entity', entityId: lamp },
            onFailure: 'partial',
            commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
          },
        ],
      },
    };

    const { engine, registry, setHouse, dispatched } = await build(
      [auto],
      makeHouse([
        { entityId: motionA, areaKey: 'living' },
        { entityId: lamp, areaKey: 'living' },
      ]),
    );

    const prevA = registry.apply(
      {
        entityId: motionA,
        state: { sensor_binary: { isOn: false } },
        isAvailable: true,
      },
      { source: 'pkg-test' },
    );
    const nextA = registry.apply(
      {
        entityId: motionA,
        state: { sensor_binary: { isOn: true } },
        isAvailable: true,
      },
      { source: 'pkg-test' },
    );

    expect(prevA).toBeDefined();
    engine.onStateChanged(nextA);
    await flushMicrotasks();

    // Move motionA out of living and add motionB into living before the hold completes.
    await setHouse(
      makeHouse([
        { entityId: motionB, areaKey: 'living' },
        { entityId: lamp, areaKey: 'living' },
      ]),
    );
    await vi.advanceTimersByTimeAsync(1_500);
    await flushMicrotasks();

    // motionA's hold was cleared when it left the group.
    expect(dispatched).toEqual([]);

    // motionB is now indexed and triggers the automation after its hold.
    registry.apply(
      {
        entityId: motionB,
        state: { sensor_binary: { isOn: false } },
        isAvailable: true,
      },
      { source: 'pkg-test' },
    );
    const nextB = registry.apply(
      {
        entityId: motionB,
        state: { sensor_binary: { isOn: true } },
        isAvailable: true,
      },
      { source: 'pkg-test' },
    );

    engine.onStateChanged(nextB);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(1_000);
    await flushMicrotasks();

    expect(dispatched).toEqual([{ entityId: lamp, command: { command: 'turn_on' } }]);

    await engine.stop();
  });

  it('refuses a wake when an area or tag was deleted, but allows an empty existing area', async () => {
    const deletedArea: AutomationRecord = {
      id: 'auto-area',
      key: 'area_gone',
      name: 'Area gone',
      mode: 'single',
      maxRuntimeMs: 60_000,
      isEnabled: true,
      definition: {
        triggers: [{ type: 'manual' }],
        then: [
          {
            type: 'command',
            target: { kind: 'area', areaKey: 'deleted_room', domain: 'light', exclude: [] },
            onFailure: 'partial',
            commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
          },
        ],
      },
    };
    const deletedTag: AutomationRecord = {
      id: 'auto-tag',
      key: 'tag_gone',
      name: 'Tag gone',
      mode: 'single',
      maxRuntimeMs: 60_000,
      isEnabled: true,
      definition: {
        triggers: [{ type: 'manual' }],
        then: [
          {
            type: 'command',
            target: { kind: 'tag', tagKey: 'deleted_tag', domain: 'light', exclude: [] },
            onFailure: 'partial',
            commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
          },
        ],
      },
    };
    const emptyArea: AutomationRecord = {
      id: 'auto-empty',
      key: 'empty_room',
      name: 'Empty room',
      mode: 'single',
      maxRuntimeMs: 60_000,
      isEnabled: true,
      definition: {
        triggers: [{ type: 'manual' }],
        then: [
          {
            type: 'command',
            target: { kind: 'area', areaKey: 'empty', domain: 'light', exclude: [] },
            onFailure: 'partial',
            commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
          },
        ],
      },
    };

    const { engine } = await build([deletedArea, deletedTag, emptyArea], makeHouse([]));

    expect(engine.trigger('auto-area')).toEqual({
      runId: null,
      outcome: 'ignored',
      reason: 'It names things that do not exist: area deleted_room',
    });
    expect(engine.trigger('auto-tag')).toEqual({
      runId: null,
      outcome: 'ignored',
      reason: 'It names things that do not exist: tag deleted_tag',
    });
    expect(engine.trigger('auto-empty').outcome).toBe('started');

    await engine.stop();
  });

  it('tests group entity and group event triggers against current members', async () => {
    const { engine, registry } = await build(
      [],
      makeHouse([
        { entityId: motionA, areaKey: 'living' },
        { entityId: motionB, areaKey: 'living' },
        { entityId: btnA, areaKey: 'living' },
        { entityId: btnB, areaKey: 'living' },
      ]),
    );

    registry.apply(
      {
        entityId: motionA,
        state: { sensor_binary: { isOn: false } },
        isAvailable: true,
      },
      { source: 'pkg-test' },
    );
    registry.apply(
      {
        entityId: motionB,
        state: { sensor_binary: { isOn: true } },
        isAvailable: true,
      },
      { source: 'pkg-test' },
    );
    registry.apply(
      {
        entityId: btnA,
        state: { event: { eventType: 'single_press', at: '2026-10-09T11:58:00.000Z' } },
        isAvailable: true,
      },
      { source: 'pkg-test' },
    );
    registry.apply(
      {
        entityId: btnB,
        state: { event: { eventType: 'double_press', at: '2026-10-09T11:59:00.000Z' } },
        isAvailable: true,
      },
      { source: 'pkg-test' },
    );

    const entityReply = await engine.test({
      testId: 't1',
      userId: '00000000-0000-4000-8000-000000000001',
      target: {
        kind: 'trigger',
        trigger: {
          type: 'entity',
          target: { kind: 'area', areaKey: 'living', domain: 'binary_sensor', exclude: [] },
          change: { kind: 'state', to: 'on' },
        },
      },
    });
    const eventReply = await engine.test({
      testId: 't2',
      userId: '00000000-0000-4000-8000-000000000001',
      target: {
        kind: 'trigger',
        trigger: {
          type: 'event',
          event: 'double_press',
          target: { kind: 'area', areaKey: 'living', domain: 'event', exclude: [] },
        },
      },
    });

    expect(entityReply).toEqual({
      kind: 'trigger',
      matches: true,
      nextAt: null,
      detail: `Holding: ${motionB}`,
    });
    expect(eventReply).toEqual({
      kind: 'trigger',
      matches: null,
      nextAt: null,
      detail: `${btnB}: Its last event: double_press at 2026-10-09T11:59:00.000Z`,
    });

    await engine.stop();
  });
});
