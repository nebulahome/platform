import { describe, expect, it } from 'vitest';

import {
  aliasActionReads,
  aliasActionSchema,
  aliasCommandMatches,
  aliasStepTargets,
  type AliasAction,
} from './alias-actions.js';
import { partCommands } from './alias-commands.js';
import { replaceAliasEntity, type AliasFileEntry } from './alias-file.js';
import { aliasPartIssues, aliasPartsSchema, type AliasParts } from './alias-parts.js';
import { aliasType, aliasTypeParts } from './alias-types.js';
import {
  aliasConditionSchema,
  aliasStepSchema,
  automationActionSchema,
} from './automation-actions.js';

const LIGHT = aliasType('light');
const setLevel = (level: unknown) => ({
  type: 'command',
  target: { kind: 'entity', entityId: 'light.kitchen_island' },
  commands: [{ capability: 'level', params: { command: 'set_level', level } }],
});
const action = (over: Partial<AliasAction> = {}): AliasAction => ({
  id: 'a1',
  when: { kind: 'command', command: 'set_level', isInstead: false },
  if: [],
  then: [aliasStepSchema.parse(setLevel({ formula: 'value * 0.6' }))],
  ...over,
});
const lightParts = (brightness: Partial<AliasParts[string]> = {}): AliasParts =>
  aliasPartsSchema.parse({
    on: { from: 'entities', entities: ['light.hall', 'light.stairs'], rule: 'any' },
    brightness: { from: 'entity', entity: 'light.living_pendant', ...brightness },
  });

describe('alias actions', () => {
  it('takes a formula in a command param only in an alias step', () => {
    expect(aliasStepSchema.safeParse(setLevel({ formula: 'value * 0.6' })).success).toBe(true);
    expect(automationActionSchema.safeParse(setLevel({ formula: 'value * 0.6' })).success).toBe(
      false,
    );
    expect(automationActionSchema.safeParse(setLevel(60)).success).toBe(true);
    // The rest of the body still has to be a command the capability takes.
    expect(
      aliasStepSchema.safeParse({
        ...setLevel({ formula: '1' }),
        commands: [{ capability: 'level', params: { command: 'nope', level: { formula: '1' } } }],
      }).success,
    ).toBe(false);
  });

  it('refuses area and tag targets in alias steps and nested conditions or triggers', () => {
    const areaCommand = aliasStepSchema.safeParse({
      type: 'command',
      target: { kind: 'area', areaKey: 'kitchen', domain: 'light', exclude: [] },
      commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
    });
    expect(areaCommand.success).toBe(false);
    expect(areaCommand.error?.issues[0]?.message).toBe('An alias acts on named entities only');

    const nestedCondition = aliasStepSchema.safeParse({
      type: 'if',
      conditions: [
        {
          type: 'entity',
          target: { kind: 'tag', tagKey: 'down', domain: 'binary_sensor', exclude: [] },
          match: { kind: 'state', states: ['on'] },
        },
      ],
      then: [setLevel(50)],
    });
    expect(nestedCondition.success).toBe(false);
    expect(nestedCondition.error?.issues[0]?.message).toBe('An alias acts on named entities only');

    const nestedWaitTrigger = aliasStepSchema.safeParse({
      type: 'wait_for_trigger',
      trigger: {
        type: 'entity',
        target: { kind: 'area', areaKey: 'hall', domain: 'binary_sensor', exclude: [] },
        change: { kind: 'state', to: 'on' },
      },
      timeoutMs: 5_000,
    });
    expect(nestedWaitTrigger.success).toBe(false);
    expect(nestedWaitTrigger.error?.issues[0]?.message).toBe(
      'An alias acts on named entities only',
    );
  });

  it('offers a part the commands that reach it', () => {
    const defs = aliasTypeParts(LIGHT);
    const parts = lightParts();

    expect(partCommands(defs, parts, 'on')).toEqual(['turn_on', 'turn_off']);
    expect(partCommands(defs, parts, 'brightness')).toEqual(['set_level']);
    expect(partCommands(defs, parts, 'color_temp')).toEqual([]);
  });

  it('checks the actions of a part against what it takes', () => {
    const issues = (actions: AliasAction[]) =>
      aliasPartIssues(LIGHT, lightParts({ actions })).map((issue) => issue.message);

    expect(issues([action()])).toEqual([]);
    expect(
      issues([action({ when: { kind: 'command', command: 'turn_on', isInstead: false } })]),
    ).toEqual(['Brightness takes no turn_on']);
    expect(issues([action({ then: [] })])).toEqual(['Brightness: an action has nothing to do']);
    expect(
      issues([action({ then: [aliasStepSchema.parse(setLevel({ formula: 'value * (2' }))] })]),
    ).toEqual(['Brightness: Expected ) in expression']);
    expect(
      issues([action({ then: [aliasStepSchema.parse(setLevel({ formula: 'level * 2' }))] })]),
    ).toEqual(['Brightness: Unknown variable level']);
    expect(
      aliasPartIssues(
        LIGHT,
        aliasPartsSchema.parse({
          on: {
            from: 'stored',
            actions: [
              action({
                when: { kind: 'change', change: { kind: 'numeric', operator: 'gt', value: 1 } },
                then: [aliasStepSchema.parse(setLevel(10))],
              }),
            ],
          },
        }),
      ).map((issue) => issue.message),
    ).toEqual(['On / off is not a number to compare']);
  });

  it('takes conditions on named entities, and none by default', () => {
    const read = (nodes?: unknown) =>
      aliasActionSchema.safeParse({
        id: 'a',
        when: { kind: 'command', command: 'set_level' },
        ...(nodes === undefined ? {} : { if: nodes }),
        then: [setLevel(10)],
      });
    const inRoom = {
      type: 'entity',
      target: { kind: 'area', areaKey: 'hall', domain: 'binary_sensor', exclude: [] },
      match: { kind: 'state', states: ['on'] },
    };

    expect(read().data).toMatchObject({ if: [], when: { isInstead: false } });
    expect(read([{ type: 'and', conditions: [inRoom] }]).error?.issues[0]?.message).toBe(
      'An alias acts on named entities only',
    );
  });

  it('offers a value only the commands that set it', () => {
    const thermostat = aliasType('thermostat');
    const commands = (keys: string[], key: string) =>
      partCommands(
        aliasTypeParts(thermostat),
        Object.fromEntries(keys.map((each) => [each, { from: 'stored' as const }])),
        key,
      );

    // The commands of a value the alias has not are nobody's.
    expect(commands(['target_temperature', 'mode'], 'target_temperature')).toEqual(['set_target']);
    expect(commands(['target_temperature', 'target_humidity'], 'target_humidity')).toEqual([
      'set_humidity',
    ]);

    // A press sets no field, and a stored reading can be set.
    const press = aliasType('button');
    expect(partCommands(aliasTypeParts(press), { press: { from: 'stored' } }, 'press')).toEqual([
      'press',
    ]);
    const sensor = aliasType('sensor');
    expect(partCommands(aliasTypeParts(sensor), { value: { from: 'stored' } }, 'value')).toEqual([
      'set_value',
    ]);
  });

  it('waits only for a change the value can make', () => {
    const check = (
      type: Parameters<typeof aliasType>[0],
      key: string,
      change: unknown,
      forMs?: number,
    ) =>
      aliasPartIssues(
        aliasType(type),
        aliasPartsSchema.parse({
          [key]: {
            from: 'stored',
            ...(key === 'mode' ? { offered: ['off', 'heat'] } : {}),
            actions: [{ id: 'a', when: { kind: 'change', change, forMs }, then: [setLevel(1)] }],
          },
        }),
      )
        .filter((issue) => issue.part === key)
        .map((issue) => issue.message);
    const any = { kind: 'state' };

    expect(check('thermostat', 'mode', { kind: 'state', from: 'off', to: 'heat' })).toEqual([]);
    expect(check('thermostat', 'mode', { kind: 'state', to: 'cool' })).toEqual([
      'Mode is never cool',
    ]);
    expect(check('light', 'on', { kind: 'state', to: 'on' }, 5_000)).toEqual([]);
    expect(check('light', 'on', { kind: 'state', from: 'off' })).toEqual([
      'On / off is not one of a few names to leave',
    ]);
    expect(check('light', 'on', any, 5_000)).toEqual([
      'On / off: only a value it becomes can last',
    ]);
    expect(check('number', 'value', { kind: 'numeric', operator: 'gt', value: 5 }, 5_000)).toEqual(
      [],
    );
    expect(check('number', 'value', { kind: 'state', to: '5' })).toHaveLength(1);
    expect(check('text', 'value', { kind: 'state', to: 'ready' })).toEqual([]);
    expect(check('date', 'value', { kind: 'state', to: '2026-12-25' })).toHaveLength(1);
    expect(check('date', 'value', any)).toEqual([]);
  });

  it('matches a command by name and by its match', () => {
    const when = {
      kind: 'command',
      command: 'set_level',
      match: { operator: 'gt', value: 60 },
      isInstead: false,
    } as const;

    expect(aliasCommandMatches(when, 'set_level', 72)).toBe(true);
    expect(aliasCommandMatches(when, 'set_level', 40)).toBe(false);
    expect(aliasCommandMatches(when, 'turn_on', true)).toBe(false);
  });

  it('lists what the steps act on and the entities their formulas read', () => {
    const steps = [
      aliasStepSchema.parse({
        type: 'command',
        target: {
          kind: 'entities',
          entityIds: ['light.kitchen_island', 'light.kitchen_pendant'],
          domain: 'light',
        },
        commands: [
          {
            capability: 'level',
            params: {
              command: 'set_level',
              level: { formula: 'sensor.lux / 10 + value - climate.hall.mode' },
            },
          },
        ],
      }),
      aliasStepSchema.parse({ type: 'scene', sceneKey: 'evening_downstairs' }),
      aliasStepSchema.parse({
        type: 'if',
        conditions: [
          {
            type: 'entity',
            target: { kind: 'entity', entityId: 'binary_sensor.window' },
            match: { kind: 'state', states: ['on'] },
          },
        ],
        then: [aliasStepSchema.parse({ type: 'automation', automationKey: 'night' })],
      }),
      aliasStepSchema.parse({
        type: 'switch',
        entityId: 'select.house_mode',
        cases: [{ value: 'away', actions: [] }],
      }),
    ];

    expect(aliasStepTargets(steps)).toEqual({
      entities: ['light.kitchen_island', 'light.kitchen_pendant'],
      scenes: ['evening_downstairs'],
      automations: ['night'],
    });
    // A branch reads the entity it is taken by: it does not command it.
    expect(
      aliasActionReads({
        if: [
          aliasConditionSchema.parse({
            type: 'entity',
            target: { kind: 'entity', entityId: 'light.porch' },
            match: { kind: 'state', states: ['on'] },
          }),
        ],
        then: steps,
      }).sort(),
    ).toEqual([
      'binary_sensor.window',
      'climate.hall',
      'light.porch',
      'select.house_mode',
      'sensor.lux',
    ]);
  });

  it('replaces an entity inside the actions on import', () => {
    const entry = {
      key: 'downstairs',
      name: 'Downstairs',
      behavesAs: 'light',
      parts: lightParts({
        actions: [
          action({ then: [aliasStepSchema.parse(setLevel({ formula: 'light.kitchen_island' }))] }),
        ],
      }),
      code: [],
    } as unknown as AliasFileEntry;

    const replaced = replaceAliasEntity(entry, 'light.kitchen_island', 'light.island');

    expect(replaced.parts['brightness']?.actions?.[0]?.then[0]).toMatchObject({
      target: { kind: 'entity', entityId: 'light.island' },
      commands: [{ params: { level: { formula: 'light.island' } } }],
    });
  });
});
