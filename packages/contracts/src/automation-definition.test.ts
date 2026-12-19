/**
 * What an automation is allowed to say.
 *
 * This schema is the only thing standing between the `definition` column and whatever a client
 * sends, and until it existed there was nothing there at all. The cases below are the ones where
 * being wrong is expensive rather than merely wrong: a document that saves and then cannot be
 * executed, a recursion that never bottoms out, and a wait with no end - which is a run that
 * holds its slot forever under `single` mode and stops the automation working again.
 */
import { describe, expect, it } from 'vitest';

import {
  automationDefinitionSchema,
  automationTriggerSchema,
  clockAtToCron,
  conditionNodeSchema,
  forEachBlock,
  isBlockEnabled,
  missingOf,
  referencesOfBlock,
  referencesOfDefinition,
  referencesOfTarget,
  renameReferences,
} from './automation-definition.js';
import { parseEntityId } from './entity-id.js';

/**
 * Builds a single-entity target shorthand for fixtures.
 *
 * @param entityId - The entity address.
 * @returns A single-entity target object.
 */
const entityTarget = (entityId: string) => ({ kind: 'entity' as const, entityId });

/** The smallest document that means anything: one trigger, one action. */
const MINIMAL = {
  triggers: [
    {
      type: 'entity',
      target: entityTarget('binary_sensor.hallway_motion'),
      change: { kind: 'state', to: 'on' },
    },
  ],
  then: [
    {
      type: 'command',
      target: entityTarget('light.hallway_ceiling'),
      onFailure: 'partial',
      commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
    },
  ],
};

describe('automationDefinitionSchema', () => {
  it('accepts a trigger and an action, with no if', () => {
    const parsed = automationDefinitionSchema.parse(MINIMAL);

    // `if` is omitted rather than required: "when this happens, do that" is a complete thought.
    expect(parsed.if).toBeUndefined();
    expect(parsed.then).toHaveLength(1);
  });

  it('gives a current document back unchanged', () => {
    const document = {
      ...MINIMAL,
      if: [
        { type: 'time', from: '22:00', to: '06:30', days: ['friday', 'saturday'] },
        {
          type: 'or',
          isNot: true,
          conditions: [
            {
              type: 'entity',
              target: entityTarget('person.mattia'),
              members: 'all',
              match: { kind: 'state', states: ['home'] },
            },
            { type: 'sun', phase: 'below', elevation: 5, name: 'Dark enough' },
          ],
        },
      ],
    };

    expect(automationDefinitionSchema.parse(document)).toEqual(document);
  });

  it('refuses a document that can never fire', () => {
    expect(() => automationDefinitionSchema.parse({ ...MINIMAL, triggers: [] })).toThrow();
  });

  it('refuses a document that would do nothing', () => {
    expect(() => automationDefinitionSchema.parse({ ...MINIMAL, then: [] })).toThrow();
  });

  it('carries then actions that nest, including every control block', () => {
    const parsed = automationDefinitionSchema.parse({
      ...MINIMAL,
      then: [
        {
          type: 'sequence',
          actions: [
            { type: 'scene', sceneKey: 'good_night' },
            {
              type: 'if',
              conditions: [],
              then: [{ type: 'notify', channel: 'push', message: 'home' }],
              else: [{ type: 'stop' }],
            },
            {
              type: 'for',
              over: { kind: 'count', count: 3 },
              actions: [{ type: 'wait_duration', durationMs: 1_000 }],
            },
            {
              type: 'switch',
              entityId: 'sensor.mode',
              cases: [{ value: 'away', actions: [{ type: 'scene', sceneKey: 'away' }] }],
              default: [{ type: 'stop' }],
            },
            {
              type: 'while',
              conditions: [
                {
                  type: 'entity',
                  target: entityTarget('binary_sensor.busy'),
                  match: { kind: 'state', states: ['on'] },
                },
              ],
              actions: [{ type: 'wait_duration', durationMs: 500 }],
            },
            {
              type: 'wait_for_trigger',
              trigger: { type: 'manual' },
              timeoutMs: 60_000,
            },
            {
              type: 'parallel',
              branches: [
                [{ type: 'scene', sceneKey: 'good_night' }],
                [{ type: 'wait_duration', durationMs: 5_000 }, { type: 'stop' }],
              ],
            },
          ],
        },
      ],
    });

    expect(parsed.then[0]?.type).toBe('sequence');
  });

  it('lets an If check nothing, and a loop not', () => {
    const body = [{ type: 'wait_duration', durationMs: 500 }];

    expect(
      automationDefinitionSchema.safeParse({
        ...MINIMAL,
        then: [{ type: 'if', conditions: [], then: body }],
      }).success,
    ).toBe(true);

    // A loop with nothing to check would never end.
    expect(
      automationDefinitionSchema.safeParse({
        ...MINIMAL,
        then: [{ type: 'while', conditions: [], actions: body }],
      }).success,
    ).toBe(false);
  });

  it('keeps the name and the off switch of any block', () => {
    const parsed = automationDefinitionSchema.parse({
      triggers: [{ type: 'manual', name: 'By hand', isEnabled: false }],
      then: [{ type: 'stop', name: 'Done' }],
    });

    expect(parsed.triggers[0]).toEqual({ type: 'manual', name: 'By hand', isEnabled: false });
    expect(parsed.then[0]).toEqual({ type: 'stop', name: 'Done' });
    expect(parsed.triggers[0] === undefined ? true : isBlockEnabled(parsed.triggers[0])).toBe(
      false,
    );
  });

  it('refuses area occupancy, which was removed', () => {
    expect(
      automationDefinitionSchema.safeParse({
        ...MINIMAL,
        if: [{ type: 'area_occupancy', areaKey: 'kitchen', isOccupied: true }],
      }).success,
    ).toBe(false);
  });
});

describe('automationTriggerSchema', () => {
  it('takes a time of day with its days and months, or a cron expression', () => {
    expect(() =>
      automationTriggerSchema.parse({
        type: 'time',
        at: { kind: 'clock', time: '07:15:30', weekdays: ['monday'], months: ['june'] },
      }),
    ).not.toThrow();

    expect(() =>
      automationTriggerSchema.parse({
        type: 'time',
        at: { kind: 'cron', expression: '0 7 * * 1-5' },
      }),
    ).not.toThrow();
  });

  it('takes a moment of the sun, and an elevation only with its number', () => {
    expect(() =>
      automationTriggerSchema.parse({ type: 'sun', event: 'sunset', offsetMinutes: -15 }),
    ).not.toThrow();
    expect(
      automationTriggerSchema.safeParse({ type: 'sun', event: 'elevation_crossed' }).success,
    ).toBe(false);
    expect(
      automationTriggerSchema.safeParse({
        type: 'sun',
        event: 'elevation_crossed',
        elevation: 10,
        direction: 'setting',
      }).success,
    ).toBe(true);
  });

  it('takes an entity changing state or crossing a number', () => {
    expect(() =>
      automationTriggerSchema.parse({
        type: 'entity',
        target: entityTarget('sensor.lux'),
        change: { kind: 'numeric', operator: 'lt', value: 50 },
        forMs: 60_000,
      }),
    ).not.toThrow();
  });

  it('refuses a group trigger target without a domain', () => {
    const parsed = automationTriggerSchema.safeParse({
      type: 'entity',
      target: { kind: 'area', areaKey: 'kitchen', exclude: [] },
      change: { kind: 'state', to: 'on' },
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBe('A group needs a domain');
  });

  it('allows event triggers with no target, an entity, or an event group only', () => {
    expect(automationTriggerSchema.safeParse({ type: 'event', event: 'press' }).success).toBe(true);
    expect(
      automationTriggerSchema.safeParse({
        type: 'event',
        event: 'press',
        target: entityTarget('event.doorbell'),
      }).success,
    ).toBe(true);
    expect(
      automationTriggerSchema.safeParse({
        type: 'event',
        event: 'press',
        target: { kind: 'area', areaKey: 'hall', domain: 'event', exclude: [] },
      }).success,
    ).toBe(true);

    const wrongDomain = automationTriggerSchema.safeParse({
      type: 'event',
      event: 'press',
      target: { kind: 'area', areaKey: 'hall', domain: 'light', exclude: [] },
    });

    expect(wrongDomain.success).toBe(false);
    expect(wrongDomain.error?.issues[0]?.message).toBe(
      'An event trigger listens to event entities',
    );
  });

  it('refuses a time that is not one', () => {
    expect(() =>
      automationTriggerSchema.parse({ type: 'time', at: { kind: 'clock', time: '25:00' } }),
    ).toThrow();
  });

  it('refuses an entity address that is not one', () => {
    expect(() =>
      automationTriggerSchema.parse({
        type: 'entity',
        target: entityTarget('hallway'),
        change: { kind: 'state' },
      }),
    ).toThrow();
  });

  it('accepts a manual trigger, which is how the UI runs one by hand', () => {
    expect(() => automationTriggerSchema.parse({ type: 'manual' })).not.toThrow();
  });

  it('takes a webhook with an id as long as a password, and nothing guessable', () => {
    const webhook = {
      type: 'webhook',
      hookId: '7f3a9c2e5b1d4e88a0b1c2d3e4f50617',
      method: 'POST',
      reach: 'local',
    };

    expect(automationTriggerSchema.parse(webhook)).toEqual(webhook);
    expect(() => automationTriggerSchema.parse({ ...webhook, hookId: '7f3a9c2e' })).toThrow();
    expect(() => automationTriggerSchema.parse({ ...webhook, method: 'TRACE' })).toThrow();
  });
});

describe('the HTTP request action', () => {
  const request = {
    type: 'http_request',
    method: 'POST',
    url: 'https://hooks.example.com/house/{{ door }}/state',
    variables: { door: 'binary_sensor.front_door' },
    headers: [
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Authorization', value: { $sealed: true, ref: 'a1b2c3d4e5f60718' } },
    ],
    body: { kind: 'json', text: '{ "door": {{ door }} }' },
    timeoutMs: 10_000,
  };
  const document = { triggers: [{ type: 'manual' }], then: [request] };

  it('round-trips, and its parameters are entities the automation names', () => {
    const parsed = automationDefinitionSchema.parse(document);

    expect(parsed).toEqual(document);
    expect([...referencesOfDefinition(parsed).entityIds]).toEqual(['binary_sensor.front_door']);
  });

  it('refuses an address that is not http, and a header that would split the request', () => {
    for (const action of [
      { ...request, url: 'file:///etc/passwd' },
      { ...request, headers: [{ name: 'X-Evil', value: 'a\r\nHost: elsewhere' }] },
      { ...request, timeoutMs: 120_000 },
    ]) {
      expect(() => automationDefinitionSchema.parse({ ...document, then: [action] })).toThrow();
    }
  });
});

describe('clockAtToCron', () => {
  it('fires every day when no day or month is chosen', () => {
    expect(clockAtToCron({ kind: 'clock', time: '07:00' })).toBe('0 0 7 * * *');
  });

  it('numbers weekdays as cron does, Sunday first, and months from one', () => {
    expect(
      clockAtToCron({
        kind: 'clock',
        time: '22:15:30',
        weekdays: ['sunday', 'monday', 'friday'],
        months: ['december', 'june'],
      }),
    ).toBe('30 15 22 * 6,12 0,1,5');
  });
});

describe('conditionNodeSchema', () => {
  it('needs a time, a day, or both, in a time condition', () => {
    expect(conditionNodeSchema.safeParse({ type: 'time' }).success).toBe(false);
    expect(conditionNodeSchema.safeParse({ type: 'time', from: '22:00' }).success).toBe(true);
    expect(conditionNodeSchema.safeParse({ type: 'time', days: ['monday'] }).success).toBe(true);
  });

  it('needs at least one condition in a group', () => {
    expect(() => conditionNodeSchema.parse({ type: 'or', conditions: [] })).toThrow();
  });

  it('needs the elevation to compare the sun with', () => {
    expect(conditionNodeSchema.safeParse({ type: 'sun', phase: 'above' }).success).toBe(false);
    expect(conditionNodeSchema.safeParse({ type: 'sun', phase: 'golden_hour' }).success).toBe(true);
  });

  it('defaults members to all on an entity condition', () => {
    const parsed = conditionNodeSchema.parse({
      type: 'entity',
      target: entityTarget('person.mattia'),
      match: { kind: 'state', states: ['home'] },
    });

    expect(parsed).toMatchObject({ members: 'all' });
  });

  it('bounds a sandboxed expression', () => {
    expect(() =>
      conditionNodeSchema.parse({ type: 'expression', expression: 'x'.repeat(2_001) }),
    ).toThrow();
  });
});

describe('waiting', () => {
  it('requires a timeout, so a run cannot wait forever', () => {
    expect(() =>
      automationDefinitionSchema.parse({
        ...MINIMAL,
        then: [
          {
            type: 'wait_for',
            conditions: [
              {
                type: 'entity',
                target: entityTarget('person.mattia'),
                match: { kind: 'state', states: ['home'] },
              },
            ],
          },
        ],
      }),
    ).toThrow();
  });

  it('caps a wait at a week', () => {
    expect(() =>
      automationDefinitionSchema.parse({
        ...MINIMAL,
        then: [{ type: 'wait_duration', durationMs: 604_800_001 }],
      }),
    ).toThrow();
  });
});

/** A document with something in every place a block can be. */
const EVERYWHERE = {
  triggers: [
    {
      type: 'entity',
      target: entityTarget('binary_sensor.door'),
      change: { kind: 'state', to: 'on' },
    },
    {
      type: 'entity',
      target: entityTarget('sensor.lux'),
      change: { kind: 'numeric', operator: 'lt', value: 10 },
    },
    {
      type: 'time',
      at: { kind: 'entity', entityId: 'sensor.quiet_time' },
    },
    {
      type: 'event',
      event: 'press',
      target: { kind: 'tag', tagKey: 'doorbells', domain: 'event', exclude: ['event.excluded'] },
    },
  ],
  if: [
    {
      type: 'entity',
      target: entityTarget('switch.away'),
      match: { kind: 'state', states: ['off'] },
    },
    {
      type: 'and',
      isNot: true,
      conditions: [
        {
          type: 'entity',
          target: {
            kind: 'area',
            areaKey: 'kitchen',
            domain: 'sensor',
            exclude: ['sensor.ignored'],
          },
          match: { kind: 'numeric', operator: 'gt', value: 50 },
        },
        {
          type: 'expression',
          expression: 'temp > 20',
          variables: { temp: 'sensor.kitchen_temp' },
        },
      ],
    },
  ],
  then: [
    {
      type: 'if',
      conditions: [
        {
          type: 'entity',
          target: {
            kind: 'entities',
            entityIds: ['binary_sensor.window', 'binary_sensor.skylight'],
            domain: 'binary_sensor',
          },
          match: { kind: 'state', states: ['on'] },
        },
      ],
      then: [
        {
          type: 'command',
          target: entityTarget('light.hall'),
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
      ],
      else: [
        {
          type: 'switch',
          entityId: 'sensor.mode',
          cases: [
            {
              value: 'eco',
              actions: [
                {
                  type: 'parallel',
                  branches: [
                    [
                      {
                        type: 'command',
                        target: entityTarget('light.porch'),
                        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
                      },
                    ],
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: 'wait_for_trigger',
      trigger: {
        type: 'entity',
        target: entityTarget('binary_sensor.door'),
        change: { kind: 'state', to: 'off' },
      },
      timeoutMs: 1000,
    },
  ],
};

describe('referencesOfTarget, referencesOfBlock, referencesOfDefinition, and missingOf', () => {
  it('excludes excluded entity ids from target references', () => {
    const refs = referencesOfTarget({
      kind: 'area',
      areaKey: 'kitchen',
      domain: 'light',
      exclude: [parseEntityId('light.excluded')],
    });

    expect([...refs.entityIds]).toEqual([]);
    expect([...refs.areaKeys]).toEqual(['kitchen']);
    expect([...refs.tagKeys]).toEqual([]);
  });

  it('finds entities, areas, and tags from every source in the document, ignoring excludes', () => {
    const definition = automationDefinitionSchema.parse(EVERYWHERE);
    const refs = referencesOfDefinition(definition);

    expect([...refs.entityIds]).toEqual([
      'binary_sensor.door',
      'sensor.lux',
      'sensor.quiet_time',
      'switch.away',
      'sensor.kitchen_temp',
      'binary_sensor.window',
      'binary_sensor.skylight',
      'light.hall',
      'sensor.mode',
      'light.porch',
    ]);
    expect([...refs.areaKeys]).toEqual(['kitchen']);
    expect([...refs.tagKeys]).toEqual(['doorbells']);
    expect(refs.entityIds.has('event.excluded')).toBe(false);
    expect(refs.entityIds.has('sensor.ignored')).toBe(false);
  });

  it('collects references from a single block including nested wait_for_trigger', () => {
    const definition = automationDefinitionSchema.parse(EVERYWHERE);
    const waitBlock = definition.then[1];
    const refs = waitBlock === undefined ? undefined : referencesOfBlock(waitBlock);

    expect(refs === undefined ? [] : [...refs.entityIds]).toEqual(['binary_sensor.door']);
  });

  it('does not follow a scene or another automation called by key', () => {
    const definition = automationDefinitionSchema.parse({
      triggers: [{ type: 'manual' }],
      then: [
        { type: 'scene', sceneKey: 'evening' },
        { type: 'automation', automationKey: 'porch' },
      ],
    });
    const refs = referencesOfDefinition(definition);

    expect([...refs.entityIds]).toEqual([]);
    expect([...refs.areaKeys]).toEqual([]);
    expect([...refs.tagKeys]).toEqual([]);
  });

  it('sorts missing entity ids, area keys, and tag keys', () => {
    const missing = missingOf(
      {
        entityIds: new Set(['light.z', 'light.a', 'light.present']),
        areaKeys: new Set(['loft', 'attic', 'kitchen']),
        tagKeys: new Set(['winter', 'autumn', 'home']),
      },
      {
        entity: (id) => id === 'light.present',
        area: (key) => key === 'kitchen',
        tag: (key) => key === 'home',
      },
    );

    expect(missing).toEqual({
      entities: ['light.a', 'light.z'],
      areas: ['attic', 'loft'],
      tags: ['autumn', 'winter'],
    });
  });
});

describe('renameReferences', () => {
  it('swaps entities, excludes, areas, tags, time at, switch, and variables without mutating the source', () => {
    const definition = automationDefinitionSchema.parse({
      triggers: [
        {
          type: 'entity',
          target: {
            kind: 'area',
            areaKey: 'kitchen',
            domain: 'binary_sensor',
            exclude: ['binary_sensor.old_skip'],
          },
          change: { kind: 'state' },
        },
        {
          type: 'time',
          at: { kind: 'entity', entityId: 'sensor.old_time' },
        },
        {
          type: 'event',
          event: 'press',
          target: { kind: 'tag', tagKey: 'old_tag', domain: 'event', exclude: [] },
        },
      ],
      if: [
        {
          type: 'or',
          conditions: [
            { type: 'expression', expression: 'a > 1', variables: { a: 'sensor.lux' } },
            {
              type: 'entity',
              target: {
                kind: 'entities',
                entityIds: ['switch.away', 'switch.vacation'],
                domain: 'switch',
              },
              match: { kind: 'state', states: ['on'] },
            },
          ],
        },
      ],
      then: [
        {
          type: 'command',
          target: entityTarget('light.hall'),
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
        {
          type: 'switch',
          entityId: 'sensor.old_mode',
          cases: [
            {
              value: 'a',
              actions: [
                {
                  type: 'http_request',
                  method: 'POST',
                  url: 'https://example.com/{{ x }}',
                  variables: { x: 'sensor.old_var' },
                  timeoutMs: 5_000,
                },
              ],
            },
          ],
        },
      ],
    });
    const renamed = renameReferences(definition, {
      entities: new Map([
        ['binary_sensor.old_skip', 'binary_sensor.new_skip'],
        ['sensor.old_time', 'sensor.new_time'],
        ['sensor.lux', 'sensor.hall_lux'],
        ['switch.away', 'switch.home_mode'],
        ['light.hall', 'light.hallway'],
        ['sensor.old_mode', 'sensor.new_mode'],
        ['sensor.old_var', 'sensor.new_var'],
      ]),
      areas: new Map([['kitchen', 'cooking']]),
      tags: new Map([['old_tag', 'new_tag']]),
    });

    expect(renamed.triggers[0]).toMatchObject({
      target: {
        kind: 'area',
        areaKey: 'cooking',
        exclude: ['binary_sensor.new_skip'],
      },
    });
    expect(renamed.triggers[1]).toMatchObject({ at: { entityId: 'sensor.new_time' } });
    expect(renamed.triggers[2]).toMatchObject({ target: { tagKey: 'new_tag' } });

    const refs = referencesOfDefinition(renamed);
    expect([...refs.entityIds]).toEqual([
      'sensor.new_time',
      'sensor.hall_lux',
      'switch.home_mode',
      'switch.vacation',
      'light.hallway',
      'sensor.new_mode',
      'sensor.new_var',
    ]);
    expect([...refs.areaKeys]).toEqual(['cooking']);
    expect([...refs.tagKeys]).toEqual(['new_tag']);
    expect([...referencesOfDefinition(definition).entityIds]).toContain('light.hall');
    expect([...referencesOfDefinition(definition).areaKeys]).toContain('kitchen');
  });
});

describe('forEachBlock', () => {
  it('addresses every block the way the editor and the trace do', () => {
    const paths: string[] = [];

    forEachBlock(automationDefinitionSchema.parse(EVERYWHERE), (visited) => {
      paths.push(`${visited.family}:${visited.path}`);
    });

    expect(paths).toEqual([
      'trigger:triggers.0',
      'trigger:triggers.1',
      'trigger:triggers.2',
      'trigger:triggers.3',
      'condition:if.0',
      'condition:if.1',
      'condition:if.1.conditions.0',
      'condition:if.1.conditions.1',
      'action:then.0',
      'condition:then.0.conditions.0',
      'action:then.0.then.0',
      'action:then.0.else.0',
      'action:then.0.else.0.cases.0.0',
      'action:then.0.else.0.cases.0.0.branches.0.0',
      'action:then.1',
      'trigger:then.1.trigger',
    ]);
  });
});

describe('what a block may ask for', () => {
  /**
   * A one-action document around an action.
   *
   * @param action - The action.
   * @returns Whether it parses.
   */
  const accepts = (action: unknown): boolean =>
    automationDefinitionSchema.safeParse({ triggers: [{ type: 'manual' }], then: [action] })
      .success;

  it('takes a command its capability takes, and refuses one it does not', () => {
    const command = (params: Record<string, unknown>) => ({
      type: 'command',
      target: entityTarget('light.hall'),
      commands: [{ capability: 'level', params }],
    });

    expect(accepts(command({ command: 'set_level', level: 60 }))).toBe(true);
    // An empty body is a run that fails every time it reaches the block.
    expect(accepts(command({}))).toBe(false);
    expect(accepts(command({ command: 'set_level', level: 160 }))).toBe(false);
  });

  it('defaults onFailure to partial on a command block', () => {
    const parsed = automationDefinitionSchema.parse({
      triggers: [{ type: 'manual' }],
      then: [
        {
          type: 'command',
          target: entityTarget('light.hall'),
          commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
        },
      ],
    });

    expect(parsed.then[0]).toMatchObject({ onFailure: 'partial' });
  });

  it('sends several commands to one entity, each once, sixteen at most', () => {
    const step = (command: string, extra: object = {}) => ({
      capability: 'media_player',
      params: { command, ...extra },
    });
    const block = (commands: unknown[]) => ({
      type: 'command',
      target: entityTarget('media_player.kitchen'),
      commands,
    });

    expect(accepts(block([step('play'), step('set_volume', { volume: 30 })]))).toBe(true);
    expect(accepts(block([]))).toBe(false);

    const twice = automationDefinitionSchema.safeParse({
      triggers: [{ type: 'manual' }],
      then: [block([step('play'), step('set_volume', { volume: 30 }), step('play')])],
    });

    expect(twice.success).toBe(false);
    expect(twice.error?.issues[0]).toMatchObject({
      path: ['then', 0, 'commands', 2],
      message: 'This block sets play twice',
    });

    const seventeen = automationDefinitionSchema.safeParse({
      triggers: [{ type: 'manual' }],
      then: [block(Array.from({ length: 17 }, (unused, volume) => step('set_volume', { volume })))],
    });

    expect(seventeen.error?.issues[0]).toMatchObject({
      code: 'too_big',
      path: ['then', 0, 'commands'],
    });
  });

  it('sets a stored number helper, the one command a sensor reading takes', () => {
    expect(
      accepts({
        type: 'command',
        target: entityTarget('sensor.grid_power_limit'),
        commands: [{ capability: 'sensor_numeric', params: { command: 'set_value', value: 3000 } }],
      }),
    ).toBe(true);
  });

  it('refuses a command to a capability that only reports', () => {
    expect(
      accepts({
        type: 'command',
        target: entityTarget('sensor.lux'),
        commands: [{ capability: 'sensor_numeric', params: { command: 'set' } }],
      }),
    ).toBe(false);
  });

  it("calls a package's own services, never the platform's", () => {
    const call = { type: 'package_service', params: {} };

    expect(accepts({ ...call, packageId: 'nvr', service: 'record' })).toBe(true);
    expect(accepts({ ...call, packageId: 'supervisor', service: 'compose_remove' })).toBe(false);
    expect(accepts({ ...call, packageId: 'core', service: 'sync_alias' })).toBe(false);
    expect(accepts({ ...call, packageId: 'nvr', service: 'settings' })).toBe(false);
  });
});

describe('expression variables', () => {
  it('names entities the way an alias names its sources', () => {
    const parsed = conditionNodeSchema.parse({
      type: 'expression',
      expression: 'power > 2 * avg_power',
      variables: { power: 'sensor.house_power', avg_power: 'sensor.avg_power' },
    });

    expect(parsed).toMatchObject({ variables: { power: 'sensor.house_power' } });
  });

  it('refuses a name the language already means something by', () => {
    expect(
      conditionNodeSchema.safeParse({
        type: 'expression',
        expression: 'true',
        variables: { true: 'sensor.house_power' },
      }).success,
    ).toBe(false);
  });
});

describe('the calendar trigger', () => {
  const CALENDAR = '6f1c2a52-8a3e-4d6b-9b8e-2f1d3c4b5a69';

  it('fires at an edge of an event, at it unless an offset says otherwise', () => {
    expect(
      automationTriggerSchema.parse({ type: 'calendar', calendarId: CALENDAR, edge: 'start' }),
    ).toEqual({ type: 'calendar', calendarId: CALENDAR, edge: 'start', offsetMinutes: 0 });
  });

  it('reaches a day either side, and twenty models at most', () => {
    const trigger = { type: 'calendar', calendarId: CALENDAR, edge: 'end' };

    expect(automationTriggerSchema.safeParse({ ...trigger, offsetMinutes: -1440 }).success).toBe(
      true,
    );
    expect(automationTriggerSchema.safeParse({ ...trigger, offsetMinutes: 1441 }).success).toBe(
      false,
    );
    expect(
      automationTriggerSchema.safeParse({
        ...trigger,
        modelIds: Array.from({ length: 21 }, () => CALENDAR),
      }).success,
    ).toBe(false);
  });
});
