import { describe, expect, it } from 'vitest';

import {
  MAX_TARGET_MEMBERS,
  membersOf,
  parseEntityId,
  targetHouseOf,
  type AutomationAction,
  type CapabilityState,
  type ConditionNode,
  type JsonObject,
  type Target,
} from '@nebulahome/contracts';

import { entityState, statesOf } from '@/testing/entity-states.js';

import { evaluateConditions } from './conditions.js';
import {
  ActionFailed,
  durationWords,
  Executor,
  RunAborted,
  StopRun,
  type ExecutorOptions,
  type ExecutorPorts,
  type SceneOutcome,
  type StartOutcome,
} from './executor.js';
import { TraceRecorder } from './trace.js';

const ceiling = parseEntityId('light.living_room');
const lamp = parseEntityId('light.reading_lamp');
const plug = parseEntityId('light.simple_plug');
const lux = parseEntityId('sensor.living_room_lux');
const washer = parseEntityId('select.washer_state');

const house = targetHouseOf(
  [
    {
      entityId: ceiling,
      domain: 'light',
      areaKey: 'living',
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: lamp,
      domain: 'light',
      areaKey: 'living',
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: plug,
      domain: 'light',
      areaKey: 'living',
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: lux,
      domain: 'sensor',
      areaKey: 'living',
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: washer,
      domain: 'select',
      areaKey: 'utility',
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
  ],
  [
    { key: 'living', parentKey: null },
    { key: 'utility', parentKey: null },
    { key: 'empty', parentKey: null },
  ],
  [],
);

const resolveMembers = (target: Target): readonly string[] => membersOf(target, house);

const defaultCaps: Readonly<Record<string, ReadonlySet<string>>> = {
  [ceiling]: new Set(['on_off', 'level', 'color_temp']),
  [lamp]: new Set(['on_off', 'level']),
  [plug]: new Set(['color_temp']),
  [lux]: new Set(['sensor_numeric']),
  [washer]: new Set(['select']),
};

const defaultSnapshots: Readonly<Record<string, CapabilityState>> = {
  [ceiling]: { on_off: { isOn: false }, level: { level: 100 } },
  [lamp]: { on_off: { isOn: false }, level: { level: 80 } },
  [plug]: { color_temp: { mireds: 300 } },
};

/** What the fake world saw. */
type World = {
  readonly commands: { entityId: string; params: JsonObject }[];
  readonly slept: number[];
  readonly calls: string[];
};

/**
 * Ports over a small fake house.
 *
 * @param overrides - Ports to replace.
 * @returns The ports and what they saw.
 */
function fakePorts(overrides: Partial<ExecutorPorts> = {}): { ports: ExecutorPorts; world: World } {
  const world: World = { commands: [], slept: [], calls: [] };
  const stateOf = statesOf(
    entityState(lux, { sensor_numeric: { value: 30 } }),
    entityState(washer, { select: { option: 'done' } }),
  );
  let clock = new Date('2026-10-09T18:00:00Z').getTime();

  const ports: ExecutorPorts = {
    now: () => new Date(clock),
    sleep: async (ms, signal) => {
      world.slept.push(ms);
      clock += ms;
      await Promise.resolve();

      if (signal.aborted) {
        throw new Error('aborted');
      }
    },
    yieldTurn: () => Promise.resolve(),
    evaluate: (tree, path) =>
      evaluateConditions(tree, path, {
        stateOf,
        membersOf: resolveMembers,
        now: new Date(clock),
        timeZone: 'Europe/Rome',
        position: null,
      }),
    waitForCondition: () => Promise.resolve(true),
    waitForTrigger: () => Promise.resolve(false),
    membersOf: resolveMembers,
    capabilitiesOf: (entityId) => defaultCaps[entityId],
    paramsOf: () => undefined,
    snapshot: (entityId) => defaultSnapshots[entityId],
    command: (entityId, capability, params) => {
      world.commands.push({ entityId, params: { ...params, capability } });

      return Promise.resolve();
    },
    applyScene: (): Promise<SceneOutcome> =>
      Promise.resolve({ found: true, applied: 3, failed: 0, firstError: null }),
    startAutomation: (): Promise<StartOutcome> =>
      Promise.resolve({ found: true, outcome: 'started' }),
    callPackageService: (packageId, service) => {
      world.calls.push(`${packageId}.${service}`);

      return Promise.resolve();
    },
    stateTokenOf: (entityId) => (entityId === washer ? 'done' : undefined),
    httpRequest: (action) => {
      world.calls.push(`${action.method} ${action.url}`);

      return Promise.resolve({ status: 204, target: 'hooks.example.com/house' });
    },
    ...overrides,
  };

  return { ports, world };
}

/**
 * Runs some blocks.
 *
 * @param actions - The blocks.
 * @param overrides - Ports to replace.
 * @param signal - The run's signal.
 * @param options - How the run differs from an automation's: a test skips its waits.
 * @returns What happened: the error if any, the trace and the world.
 */
async function run(
  actions: AutomationAction[],
  overrides: Partial<ExecutorPorts> = {},
  signal: AbortSignal = new AbortController().signal,
  options: ExecutorOptions = {},
): Promise<{ error: unknown; trace: TraceRecorder; world: World }> {
  const { ports, world } = fakePorts(overrides);
  const trace = new TraceRecorder();
  let error: unknown;

  try {
    await new Executor(ports, trace, { maxIterations: 5, maxActions: 40 }, options).run(
      actions,
      'then',
      signal,
    );
  } catch (caught: unknown) {
    error = caught;
  }

  return { error, trace, world };
}

const turnOn: AutomationAction = {
  type: 'command',
  target: { kind: 'entity', entityId: ceiling },
  onFailure: 'partial',
  commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
};
const isDark: ConditionNode[] = [
  {
    type: 'entity',
    target: { kind: 'entity', entityId: lux },
    members: 'all',
    match: { kind: 'numeric', operator: 'lt', value: 50 },
  },
];
const isBright: ConditionNode[] = [
  {
    type: 'entity',
    target: { kind: 'entity', entityId: lux },
    members: 'all',
    match: { kind: 'numeric', operator: 'gt', value: 50 },
  },
];

describe('Executor', () => {
  it('runs blocks in order and records each', async () => {
    const { error, trace, world } = await run([
      turnOn,
      { type: 'wait_duration', durationMs: 600_000 },
      { type: 'scene', sceneKey: 'evening' },
    ]);
    const steps = trace.steps(new Date());

    expect(error).toBeUndefined();
    expect(world.commands).toEqual([
      { entityId: ceiling, params: { command: 'turn_on', capability: 'on_off' } },
    ]);
    expect(world.slept).toEqual([600_000]);
    expect(steps.map((step) => [step.path, step.result, step.detail])).toEqual([
      ['then.0', 'ok', 'sent turn_on'],
      ['then.1', 'ok', 'waited 10 min'],
      ['then.2', 'ok', 'evening: 3 set'],
    ]);
    expect(steps[0]?.entities).toEqual([
      { entityId: ceiling, result: 'ok', detail: 'sent turn_on' },
    ]);
    expect(steps[1]?.durationMs).toBe(600_000);
  });

  it('fails the run with a refused command, and stops there', async () => {
    const { error, trace, world } = await run([turnOn, { type: 'scene', sceneKey: 'evening' }], {
      command: () => Promise.reject(new Error('light.living_room did not answer')),
    });

    expect(error).toBeInstanceOf(ActionFailed);
    expect(trace.steps(new Date())).toEqual([
      expect.objectContaining({
        path: 'then.0',
        result: 'failed',
        entities: [
          {
            entityId: ceiling,
            result: 'failed',
            error: 'turn_on: light.living_room did not answer',
          },
        ],
        error: 'turn_on: light.living_room did not answer',
      }),
    ]);
    expect(world.commands).toEqual([]);
  });

  it('sends the commands of one block in order, and stops at the first refused', async () => {
    const block: AutomationAction = {
      type: 'command',
      target: { kind: 'entity', entityId: ceiling },
      onFailure: 'partial',
      commands: [
        { capability: 'on_off', params: { command: 'turn_on' } },
        { capability: 'level', params: { command: 'set_level', level: 70 } },
        { capability: 'color_temp', params: { command: 'set_color_temp', mireds: 370 } },
      ],
    };
    const done = await run([block]);

    expect(done.world.commands.map((sent) => sent.params['command'])).toEqual([
      'turn_on',
      'set_level',
      'set_color_temp',
    ]);
    expect(done.trace.steps(new Date())).toEqual([
      expect.objectContaining({
        path: 'then.0',
        result: 'ok',
        detail: 'sent turn_on, set_level, set_color_temp',
      }),
    ]);

    let calls = 0;
    const refused = await run([block], {
      command: () => {
        calls += 1;

        return calls === 2 ? Promise.reject(new Error('Out of range')) : Promise.resolve();
      },
    });

    expect(refused.error).toBeInstanceOf(ActionFailed);
    expect(calls).toBe(2);
    expect(refused.trace.steps(new Date())).toEqual([
      expect.objectContaining({
        path: 'then.0',
        result: 'failed',
        error: 'set_level: Out of range',
        detail: 'sent turn_on',
      }),
    ]);
  });

  it('fans out across group members and skips capabilities a member lacks', async () => {
    const block: AutomationAction = {
      type: 'command',
      target: { kind: 'area', areaKey: 'living', domain: 'light', exclude: [] },
      onFailure: 'partial',
      commands: [
        { capability: 'on_off', params: { command: 'turn_on' } },
        { capability: 'level', params: { command: 'set_level', level: 40 } },
      ],
    };
    const { error, trace } = await run([block]);

    expect(error).toBeUndefined();
    expect(trace.steps(new Date())[0]).toMatchObject({
      result: 'ok',
      detail: 'sent to 2 of 3',
      entities: [
        { entityId: ceiling, result: 'ok', detail: 'sent turn_on, set_level' },
        { entityId: lamp, result: 'ok', detail: 'sent turn_on, set_level' },
        { entityId: plug, result: 'skipped', detail: 'lacks on_off, level' },
      ],
    });
  });

  it('succeeds on an empty area or tag target without sending commands', async () => {
    const block: AutomationAction = {
      type: 'command',
      target: { kind: 'area', areaKey: 'empty', domain: 'light', exclude: [] },
      onFailure: 'partial',
      commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
    };
    const { error, trace, world } = await run([block]);

    expect(error).toBeUndefined();
    expect(world.commands).toEqual([]);
    expect(trace.steps(new Date())[0]).toMatchObject({
      result: 'ok',
      detail: 'no entity to act on',
    });
  });

  it('fails when an explicit target entity is missing or unregistered', async () => {
    const missingId = parseEntityId('light.gone');
    const missing = await run([
      {
        type: 'command',
        target: { kind: 'entity', entityId: missingId },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
      },
    ]);

    expect(missing.error).toBeInstanceOf(ActionFailed);
    expect(missing.trace.steps(new Date())[0]).toMatchObject({
      result: 'failed',
      entities: [{ entityId: missingId, result: 'failed', error: 'Entity does not exist' }],
    });

    const unregistered = await run(
      [
        {
          type: 'command',
          target: { kind: 'entities', entityIds: [ceiling, lamp], domain: 'light' },
          onFailure: 'partial',
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
      ],
      {
        capabilitiesOf: (entityId) => (entityId === lamp ? undefined : defaultCaps[entityId]),
      },
    );

    expect(unregistered.error).toBeInstanceOf(ActionFailed);
    expect(unregistered.trace.steps(new Date())[0]).toMatchObject({
      result: 'failed',
      error: '1 of 2 failed',
      entities: [
        { entityId: ceiling, result: 'ok', detail: 'sent turn_on' },
        { entityId: lamp, result: 'failed', error: 'Entity is not registered' },
      ],
    });
  });

  it('fails the block on partial failure and keeps successful members when onFailure is partial', async () => {
    const block: AutomationAction = {
      type: 'command',
      target: { kind: 'entities', entityIds: [ceiling, lamp], domain: 'light' },
      onFailure: 'partial',
      commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
    };
    const { error, trace } = await run([block], {
      command: (entityId) =>
        entityId === lamp ? Promise.reject(new Error('No answer')) : Promise.resolve(),
    });

    expect(error).toBeInstanceOf(ActionFailed);
    expect(trace.steps(new Date())[0]).toMatchObject({
      result: 'failed',
      error: '1 of 2 failed',
      entities: [
        { entityId: ceiling, result: 'ok', detail: 'sent turn_on' },
        { entityId: lamp, result: 'failed', error: 'turn_on: No answer' },
      ],
    });
  });

  it('rolls back touched members including one that failed on its second command', async () => {
    const block: AutomationAction = {
      type: 'command',
      target: { kind: 'entities', entityIds: [ceiling, lamp], domain: 'light' },
      onFailure: 'rollback',
      commands: [
        { capability: 'on_off', params: { command: 'turn_on' } },
        { capability: 'level', params: { command: 'set_level', level: 40 } },
      ],
    };
    const sent: { entityId: string; capability: string; command: JsonObject }[] = [];
    const { error, trace } = await run([block], {
      command: (entityId, capability, params) => {
        if (entityId === lamp && capability === 'level') {
          return Promise.reject(new Error('Out of range'));
        }

        sent.push({ entityId, capability, command: params });

        return Promise.resolve();
      },
    });

    expect(error).toBeInstanceOf(ActionFailed);
    expect(trace.steps(new Date())[0]).toMatchObject({
      result: 'failed',
      error: '1 of 2 failed',
      entities: [
        {
          entityId: ceiling,
          result: 'rolled_back',
          detail: 'Rolled back after partial failure',
        },
        {
          entityId: lamp,
          result: 'failed',
          error: 'set_level: Out of range',
          detail: 'sent turn_on; Rolled back after partial failure',
        },
      ],
    });
    expect(sent).toContainEqual({
      entityId: ceiling,
      capability: 'on_off',
      command: { command: 'turn_off' },
    });
    expect(sent).toContainEqual({
      entityId: lamp,
      capability: 'on_off',
      command: { command: 'turn_off' },
    });
  });

  it('fails a dynamic target that resolves above MAX_TARGET_MEMBERS', async () => {
    const tooMany = Array.from(
      { length: MAX_TARGET_MEMBERS + 1 },
      (unused, index) => `light.l_${String(index)}`,
    );
    const { error, trace, world } = await run(
      [
        {
          type: 'command',
          target: { kind: 'area', areaKey: 'living', domain: 'light', exclude: [] },
          onFailure: 'partial',
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
      ],
      { membersOf: () => tooMany },
    );

    expect(error).toBeInstanceOf(ActionFailed);
    expect(world.commands).toEqual([]);
    expect(trace.steps(new Date())[0]).toMatchObject({
      result: 'failed',
      error: `The target holds ${String(MAX_TARGET_MEMBERS + 1)} entities; a block acts on at most ${String(MAX_TARGET_MEMBERS)}.`,
    });
  });

  it('skips every wait in a block test and runs what follows at once', async () => {
    const { error, trace, world } = await run(
      [
        { type: 'wait_duration', durationMs: 600_000 },
        {
          type: 'if',
          conditions: [],
          then: [
            { type: 'wait_for', conditions: isDark, timeoutMs: 60_000 },
            {
              type: 'wait_for_trigger',
              trigger: { type: 'manual' },
              timeoutMs: 60_000,
            },
            turnOn,
          ],
        },
      ],
      {
        waitForCondition: () => Promise.reject(new Error('a test must not wait')),
        waitForTrigger: () => Promise.reject(new Error('a test must not wait')),
      },
      new AbortController().signal,
      { skipWaits: true },
    );
    const steps = trace.steps(new Date());

    expect(error).toBeUndefined();
    expect(world.slept).toEqual([]);
    expect(world.commands).toHaveLength(1);
    expect(
      steps
        .filter((step) => step.kind === 'action')
        .map((step) => [step.path, step.result, step.detail]),
    ).toEqual([
      ['then.0', 'skipped', 'A test does not wait'],
      ['then.1', 'true', 'then'],
      ['then.1.then.0', 'skipped', 'A test does not wait'],
      ['then.1.then.1', 'skipped', 'A test does not wait'],
      ['then.1.then.2', 'ok', 'sent turn_on'],
    ]);
  });

  it('carries on past a scene that reached only some of its members', async () => {
    const { error, trace } = await run([{ type: 'scene', sceneKey: 'good_night' }, turnOn], {
      applyScene: () =>
        Promise.resolve({ found: true, applied: 4, failed: 1, firstError: 'Lamp did not answer' }),
    });

    expect(error).toBeUndefined();
    expect(trace.steps(new Date())[0]).toMatchObject({
      result: 'partial',
      detail: 'good_night: 4 set, 1 did not',
      error: 'Lamp did not answer',
    });
  });

  it('fails on a scene or an automation that does not exist', async () => {
    const scene = await run([{ type: 'scene', sceneKey: 'gone' }], {
      applyScene: () => Promise.resolve({ found: false }),
    });
    const automation = await run([{ type: 'automation', automationKey: 'gone' }], {
      startAutomation: () => Promise.resolve({ found: false }),
    });

    expect(scene.error).toBeInstanceOf(ActionFailed);
    expect(automation.error).toBeInstanceOf(ActionFailed);
  });

  it('records another automation that would not start as skipped', async () => {
    const { error, trace } = await run([{ type: 'automation', automationKey: 'porch' }], {
      startAutomation: () =>
        Promise.resolve({ found: true, outcome: 'ignored', reason: 'it is already running' }),
    });

    expect(error).toBeUndefined();
    expect(trace.steps(new Date())[0]).toMatchObject({
      result: 'skipped',
      detail: 'porch did not start: it is already running',
    });
  });

  it('ends the run as a success on End this run, running nothing after it', async () => {
    const { error, world } = await run([{ type: 'stop' }, turnOn]);

    expect(error).toBeInstanceOf(StopRun);
    expect(world.commands).toEqual([]);
  });

  it('takes the branch the condition says, and records why', async () => {
    const { trace, world } = await run([
      {
        type: 'if',
        conditions: isDark,
        then: [turnOn],
        else: [{ type: 'wait_duration', durationMs: 1 }],
      },
    ]);
    const steps = trace.steps(new Date());

    expect(world.commands).toHaveLength(1);
    expect(steps.map((step) => [step.path, step.kind, step.result])).toEqual([
      ['then.0.conditions.0', 'condition', 'true'],
      ['then.0', 'action', 'true'],
      ['then.0.then.0', 'action', 'ok'],
    ]);
  });

  it('runs else, or nothing when there is none', async () => {
    const withElse = await run([{ type: 'if', conditions: isBright, then: [], else: [turnOn] }]);
    const without = await run([{ type: 'if', conditions: isBright, then: [turnOn] }]);

    expect(withElse.world.commands).toHaveLength(1);
    expect(withElse.trace.steps(new Date())[1]).toMatchObject({ result: 'false', detail: 'else' });
    expect(without.world.commands).toHaveLength(0);
    expect(without.trace.steps(new Date())[1]).toMatchObject({ detail: 'no else' });
  });

  it('picks the switch case the entity is in, or otherwise', async () => {
    const { trace, world } = await run([
      {
        type: 'switch',
        entityId: washer,
        cases: [
          { value: 'error', actions: [] },
          { value: 'done', actions: [turnOn] },
        ],
      },
      {
        type: 'switch',
        entityId: ceiling,
        cases: [{ value: 'on', actions: [] }],
        default: [{ type: 'wait_duration', durationMs: 5 }],
      },
    ]);
    const steps = trace.steps(new Date());

    expect(world.commands).toHaveLength(1);
    expect(steps[0]?.detail).toBe('is done: when "done"');
    expect(steps[0]?.entities).toEqual([{ entityId: washer }]);
    expect(steps.at(-2)?.detail).toBe('is unknown: otherwise');
    expect(steps.at(-1)?.path).toBe('then.1.default.0');
  });

  it('loops while the condition holds, and stops a loop that never ends', async () => {
    let rounds = 0;
    const counting = await run([{ type: 'while', conditions: isDark, actions: [turnOn] }], {
      command: () => {
        rounds += 1;

        return Promise.resolve();
      },
      evaluate: (tree, path) => ({
        value: rounds < 3,
        steps: [{ path, type: 'entity', result: rounds < 3 ? 'true' : 'false' }],
      }),
    });

    expect(counting.error).toBeUndefined();
    expect(rounds).toBe(3);

    const forever = await run([{ type: 'while', conditions: isDark, actions: [turnOn] }]);

    expect(forever.error).toBeInstanceOf(ActionFailed);
    expect((forever.error as Error).message).toBe('Stopped after 5 times round');
  });

  it('runs a do-while once before it checks', async () => {
    const { world } = await run([{ type: 'do_while', conditions: isBright, actions: [turnOn] }]);

    expect(world.commands).toHaveLength(1);
  });

  it('repeats a count, and refuses one past the cap or for each', async () => {
    const thrice = await run([
      { type: 'for', over: { kind: 'count', count: 3 }, actions: [turnOn] },
    ]);
    const tooMany = await run([
      { type: 'for', over: { kind: 'count', count: 6 }, actions: [turnOn] },
    ]);
    const each = await run([
      { type: 'for', over: { kind: 'each', items: 'light.a, light.b' }, actions: [turnOn] },
    ]);

    expect(thrice.world.commands).toHaveLength(3);
    expect(tooMany.error).toBeInstanceOf(ActionFailed);
    expect((each.error as Error).message).toBe('For each is not available yet');
  });

  it('stops a run that executes too many blocks', async () => {
    const { error } = await run([
      {
        type: 'for',
        over: { kind: 'count', count: 5 },
        actions: Array.from({ length: 10 }, () => turnOn),
      },
    ]);

    expect((error as Error).message).toBe('Stopped after 40 blocks in one run');
  });

  it('fails a notification and a wait for a device event, which are not built yet', async () => {
    const notify = await run([{ type: 'notify', channel: 'telegram', message: 'Hi' }]);
    const event = await run([
      {
        type: 'wait_for_trigger',
        trigger: { type: 'event', event: 'button.pressed' },
        timeoutMs: 1_000,
      },
    ]);

    expect((notify.error as Error).message).toBe('Notifications are not available yet');
    expect((event.error as Error).message).toBe('Waiting for a device event is not available yet');
  });

  it('records a wait that gave up, and carries on', async () => {
    const { error, trace, world } = await run(
      [
        { type: 'wait_for', conditions: isDark, timeoutMs: 60_000 },
        {
          type: 'wait_for_trigger',
          trigger: {
            type: 'entity',
            target: { kind: 'entity', entityId: ceiling },
            change: { kind: 'state', to: 'off' },
          },
          timeoutMs: 120_000,
        },
        turnOn,
      ],
      { waitForCondition: () => Promise.resolve(false) },
    );

    expect(error).toBeUndefined();
    expect(trace.steps(new Date()).map((step) => [step.result, step.detail])).toEqual([
      ['timeout', 'gave up after 1 min'],
      ['timeout', 'gave up after 2 min'],
      ['ok', 'sent turn_on'],
    ]);
    expect(world.commands).toHaveLength(1);
  });

  it('calls a package service, and fails when it refuses', async () => {
    const call: AutomationAction = {
      type: 'package_service',
      packageId: 'nvr',
      service: 'record',
      params: {},
    };
    const ok = await run([call]);
    const refused = await run([call], {
      callPackageService: () => Promise.reject(new Error('No such service')),
    });

    expect(ok.world.calls).toEqual(['nvr.record']);
    expect((refused.error as Error).message).toBe('No such service');
  });

  it('sends an HTTP request, and fails on an answer that is not 2xx or none at all', async () => {
    const post: AutomationAction = {
      type: 'http_request',
      method: 'POST',
      url: 'https://hooks.example.com/house',
      timeoutMs: 10_000,
    };
    const ok = await run([post, turnOn]);
    const refused = await run([post, turnOn], {
      httpRequest: () => Promise.resolve({ status: 404, target: 'hooks.example.com/house' }),
    });
    const silent = await run([post], {
      httpRequest: () => Promise.reject(new Error('POST hooks.example.com/house: no answer')),
    });

    expect(ok.error).toBeUndefined();
    expect(ok.world.calls).toEqual(['POST https://hooks.example.com/house']);
    expect(ok.trace.steps(new Date())[0]?.detail).toBe('POST hooks.example.com/house answered 204');
    expect(refused.error).toBeInstanceOf(ActionFailed);
    expect((refused.error as Error).message).toBe('POST hooks.example.com/house answered 404');
    expect(refused.world.commands).toEqual([]);
    expect((silent.error as Error).message).toBe('POST hooks.example.com/house: no answer');
  });

  it('runs a sequence and parallel branches', async () => {
    const { error, world } = await run([
      { type: 'sequence', actions: [turnOn, turnOn] },
      { type: 'parallel', branches: [[turnOn], [{ type: 'wait_duration', durationMs: 1 }]] },
    ]);

    expect(error).toBeUndefined();
    expect(world.commands).toHaveLength(3);
  });

  it('stops the other branches when one fails', async () => {
    const { error, world } = await run([
      {
        type: 'parallel',
        branches: [
          [{ type: 'notify', channel: 'push', message: 'x' }],
          [{ type: 'wait_duration', durationMs: 10 }, turnOn],
        ],
      },
    ]);

    expect(error).toBeInstanceOf(ActionFailed);
    expect(world.commands).toEqual([]);
  });

  it('checks nothing in an If with no conditions, and takes its then', async () => {
    const { world, trace } = await run([{ type: 'if', conditions: [], then: [turnOn] }]);

    expect(world.commands).toHaveLength(1);
    expect(trace.steps(new Date())[0]).toMatchObject({ path: 'then.0', result: 'true' });
  });

  it('skips a block turned off, and everything it holds', async () => {
    const { error, trace, world } = await run([
      { ...turnOn, isEnabled: false },
      { type: 'sequence', isEnabled: false, actions: [turnOn, turnOn] },
      { type: 'wait_duration', durationMs: 5 },
    ]);

    expect(error).toBeUndefined();
    expect(world.commands).toEqual([]);
    expect(trace.steps(new Date()).map((step) => [step.path, step.result, step.detail])).toEqual([
      ['then.0', 'skipped', 'Turned off'],
      ['then.1', 'skipped', 'Turned off'],
      ['then.2', 'ok', 'waited 5 ms'],
    ]);
  });

  it('runs each parallel branch in order within itself', async () => {
    const { trace } = await run([
      { type: 'parallel', branches: [[turnOn, { type: 'wait_duration', durationMs: 2 }]] },
    ]);

    expect(trace.steps(new Date()).map((step) => step.path)).toEqual([
      'then.0',
      'then.0.branches.0.0',
      'then.0.branches.0.1',
    ]);
  });

  it('ends with the reason the signal gives, mid-wait', async () => {
    const controller = new AbortController();
    const { error, world } = await run(
      [{ type: 'wait_duration', durationMs: 1_000 }, turnOn],
      {
        sleep: () => {
          controller.abort('timeout');

          return Promise.reject(new Error('aborted'));
        },
      },
      controller.signal,
    );

    expect(error).toBeInstanceOf(RunAborted);
    expect((error as RunAborted).reason).toBe('timeout');
    expect(world.commands).toEqual([]);
  });

  it('reads a cancellation as cancelled', async () => {
    const controller = new AbortController();

    controller.abort('cancelled');

    const { error } = await run([turnOn], {}, controller.signal);

    expect((error as RunAborted).reason).toBe('cancelled');
  });
});

describe('durationWords', () => {
  it('writes a duration the way a person reads it', () => {
    expect(durationWords(500)).toBe('500 ms');
    expect(durationWords(12_000)).toBe('12 s');
    expect(durationWords(600_000)).toBe('10 min');
    expect(durationWords(5_400_000)).toBe('1.5 h');
  });
});
