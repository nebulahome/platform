import { describe, expect, it } from 'vitest';

import { automationDefinitionSchema, renameReferences } from '@nebulahome/contracts';

import { GUESTS } from '@/testing/scene-samples';

import { durationMsOf } from './ha-import';
import { automationsFile, readLibraryFile, scenesFile } from './library-file';

const NONE = { automations: [], scenes: [] };

/** An automations.yaml in both syntaxes, with something of every kind the port handles. */
const AUTOMATIONS_YAML = `
- id: '1700000000000'
  alias: Evening lights
  description: Warm light at sunset
  mode: restart
  trigger:
    - platform: sun
      event: sunset
      offset: "-00:15:00"
    - platform: state
      entity_id: binary_sensor.door, binary_sensor.back_door
      to: "on"
      for: { minutes: 2 }
    - platform: template
      value_template: "{{ true }}"
  condition:
    - condition: time
      after: "17:00"
      weekday: [mon, tue]
    - condition: not
      conditions:
        - condition: state
          entity_id: input_boolean.guest
          state: "on"
    - condition: sun
      after: sunset
  action:
    - service: light.turn_on
      target:
        entity_id: light.living
        area_id: kitchen
      data:
        brightness_pct: 60
        kelvin: 2700
        transition: 2
    - delay: "00:00:30"
    - condition: state
      entity_id: person.anna
      state: home
    - choose:
        - conditions:
            - condition: numeric_state
              entity_id: sensor.lux
              below: 50
          sequence:
            - service: scene.turn_on
              target: { entity_id: scene.evening }
      default:
        - action: notify.mobile_app
          data: { message: Hi }
- alias: New syntax
  triggers:
    - trigger: time_pattern
      minutes: /5
    - trigger: numeric_state
      entity_id: sensor.temp
      above: 20
      below: 25
  actions:
    - repeat:
        until:
          - condition: state
            entity_id: cover.blind
            state: closed
        sequence:
          - action: cover.close_cover
            entity_id: cover.blind
    - parallel:
        - action: climate.set_temperature
          target: { entity_id: climate.hall }
          data: { temperature: 21, hvac_mode: heat_cool }
        - sequence:
            - action: media_player.volume_set
              target: { entity_id: media_player.kitchen }
              data: { volume_level: 0.3 }
    - variables: { a: 1 }
- alias: Blueprinted
  use_blueprint: { path: motion.yaml }
`;

describe('readLibraryFile with Home Assistant automations', async () => {
  const reading = await readLibraryFile(AUTOMATIONS_YAML, {
    automations: ['evening_lights'],
    scenes: [],
  });

  if (!reading.ok || reading.file.kind !== 'automations') {
    throw new Error('Should have read as automations');
  }

  const [evening, newer] = reading.file.items;
  const items = reading.file.items;

  it('ports every automation but the blueprint, with keys that are free', () => {
    expect(reading.file.items.map((item) => item.key)).toEqual(['evening_lights_2', 'new_syntax']);
    expect(reading.file.notes.some((note) => note.item === 'Blueprinted')).toBe(true);
    expect(evening).toMatchObject({ name: 'Evening lights', mode: 'restart' });
  });

  it('writes documents the format accepts', () => {
    for (const item of items) {
      expect(automationDefinitionSchema.safeParse(item.definition).success).toBe(true);
    }
  });

  it('carries triggers over as targets, and notes the template', () => {
    expect(evening?.definition['triggers']).toEqual([
      { type: 'sun', event: 'sunset', offsetMinutes: -15 },
      {
        type: 'entity',
        target: {
          kind: 'entities',
          entityIds: ['binary_sensor.door', 'binary_sensor.back_door'],
          domain: 'binary_sensor',
        },
        change: { kind: 'state', to: 'on' },
        forMs: 120_000,
      },
    ]);
    expect(reading.file.notes.some((note) => note.message.includes('"template"'))).toBe(true);
  });

  it('carries conditions over: time with days, NOT as a negated OR, the sun below the horizon', () => {
    expect(evening?.definition['if']).toEqual([
      { type: 'time', from: '17:00', days: ['monday', 'tuesday'] },
      {
        type: 'or',
        isNot: true,
        conditions: [
          {
            type: 'entity',
            target: { kind: 'entity', entityId: 'input_boolean.guest' },
            members: 'all',
            match: { kind: 'state', states: ['on'] },
          },
        ],
      },
      { type: 'sun', phase: 'below', elevation: -0.833 },
    ]);
  });

  it('splits a light call, keeps area targets, and turns a condition step into an If over what follows', () => {
    const then = evening?.definition['then'] as Record<string, unknown>[];

    expect(then[0]).toEqual({
      type: 'command',
      target: { kind: 'entity', entityId: 'light.living' },
      onFailure: 'partial',
      commands: [{ capability: 'level', params: { command: 'set_level', level: 60 } }],
    });
    expect(then[1]).toMatchObject({
      commands: [{ capability: 'color_temp', params: { mireds: 370 } }],
    });
    // The area it was also aimed at becomes its own area target, mapped on import if missing.
    expect(then[2]).toMatchObject({
      target: { kind: 'area', areaKey: 'kitchen', domain: 'light', exclude: [] },
      onFailure: 'partial',
      commands: [{ capability: 'level' }],
    });
    expect(then[4]).toEqual({ type: 'wait_duration', durationMs: 30_000 });
    expect(then[5]).toMatchObject({
      type: 'if',
      conditions: [
        { type: 'entity', target: { kind: 'entity', entityId: 'person.anna' }, members: 'all' },
      ],
      then: [
        {
          type: 'if',
          conditions: [{ match: { kind: 'numeric', operator: 'lt', value: 50 } }],
          then: [{ type: 'scene', sceneKey: 'evening' }],
          else: [{ type: 'notify', channel: 'mobile_app', message: 'Hi' }],
        },
      ],
    });
  });

  it('reads the new syntax: cron, a window kept as above, until as a negated AND, parallel', () => {
    expect(newer?.definition['triggers']).toEqual([
      { type: 'time', at: { kind: 'cron', expression: '*/5 * * * *' } },
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'sensor.temp' },
        change: { kind: 'numeric', operator: 'gt', value: 20 },
      },
    ]);

    const then = newer?.definition['then'] as Record<string, unknown>[];

    expect(then[0]).toMatchObject({
      type: 'do_while',
      conditions: [{ type: 'and', isNot: true }],
      actions: [{ commands: [{ capability: 'cover', params: { command: 'close' } }] }],
    });
    expect(then[1]).toMatchObject({
      type: 'parallel',
      branches: [
        [
          { commands: [{ params: { command: 'set_mode', mode: 'auto' } }] },
          { commands: [{ params: { command: 'set_target', temperature: 21 } }] },
        ],
        [{ commands: [{ params: { command: 'set_volume', volume: 30 } }] }],
      ],
    });
    expect(then).toHaveLength(2);
  });

  it('lets renamed entities, areas, and tags through to the document', () => {
    const renamed = renameReferences(evening?.definition ?? {}, {
      entities: new Map([['light.living', 'light.soggiorno']]),
      areas: new Map([['kitchen', 'cucina']]),
    });

    expect(JSON.stringify(renamed)).toContain('light.soggiorno');
    expect(JSON.stringify(renamed)).not.toContain('light.living');
    expect(JSON.stringify(renamed)).toContain('cucina');
    expect(JSON.stringify(renamed)).not.toContain('"kitchen"');
  });
});

describe('readLibraryFile with what Home Assistant names by device, area and zone', async () => {
  const reading = await readLibraryFile(
    `
- alias: Shower light
  triggers:
    - trigger: device
      type: turned_on
      device_id: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
      entity_id: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
      domain: light
    - trigger: device
      type: battery_level
      device_id: cccccccccccccccccccccccccccccccc
      entity_id: dddddddddddddddddddddddddddddddd
      domain: sensor
      below: 90
      for: { minutes: 3 }
    - trigger: occupancy.detected
      target: { area_id: [bath, hall] }
      options: { behavior: first }
    - trigger: illuminance.changed
      target: { entity_id: sensor.bath_lux }
      options:
        threshold: { type: below, value: { active_choice: number, number: 78 } }
    - trigger: zone
      entity_id: person.anna
      zone: zone.home
      event: enter
    - trigger: numeric_state
      entity_id: light.bed
      attribute: brightness
      above: 77
  conditions:
    - condition: device
      type: is_off
      device_id: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
      entity_id: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
      domain: light
    - condition: occupancy.is_detected
      target: { area_id: [bath, hall] }
      options: { behavior: any }
    - condition: temperature.is_value
      target: { entity_id: sensor.garden }
      options:
        threshold: { type: above, value: { number: 15 } }
    - condition: sun.is_set
  actions:
    - action: light.turn_on
      target: { device_id: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa }
      data: { brightness_pct: 30 }
    - action: valve.open_valve
      target: { device_id: eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee }
    - type: turn_off
      device_id: ffffffffffffffffffffffffffffffff
      entity_id: 1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a
      domain: switch
    - device_id: 22222222222222222222222222222222
      domain: mobile_app
      type: notify
      message: Power is out
`,
    NONE,
  );

  if (!reading.ok || reading.file.kind !== 'automations') {
    throw new Error('Should have read as automations');
  }

  const [item] = reading.file.items;
  const definition = item?.definition ?? {};

  it('ports every block onto targets and stand-ins the dialog describes', () => {
    expect(automationDefinitionSchema.safeParse(definition).success).toBe(true);
    expect(definition['triggers']).toEqual([
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'light.ha_bbbbbbbbbbbb' },
        change: { kind: 'state', to: 'on' },
      },
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'sensor.ha_dddddddddddd' },
        change: { kind: 'numeric', operator: 'lt', value: 90 },
        forMs: 180_000,
      },
      {
        type: 'entity',
        target: { kind: 'area', areaKey: 'bath', domain: 'binary_sensor', exclude: [] },
        change: { kind: 'state', to: 'on' },
      },
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'sensor.bath_lux' },
        change: { kind: 'numeric', operator: 'lt', value: 78 },
      },
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'person.anna' },
        change: { kind: 'state', to: 'on' },
      },
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'light.bed' },
        change: { kind: 'numeric', operator: 'gt', value: 30 },
      },
    ]);
    expect(reading.file.notes.some((note) => note.message.includes('bath'))).toBe(true);
    expect(reading.file.hints['light.ha_bbbbbbbbbbbb']).toContain('Shower light');
  });

  it('ports device and purpose-specific conditions, and the sun', () => {
    expect(definition['if']).toEqual([
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'light.ha_bbbbbbbbbbbb' },
        members: 'all',
        match: { kind: 'state', states: ['off'] },
      },
      {
        type: 'entity',
        target: { kind: 'area', areaKey: 'bath', domain: 'binary_sensor', exclude: [] },
        members: 'any',
        match: { kind: 'state', states: ['on'] },
      },
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'sensor.garden' },
        members: 'all',
        match: { kind: 'numeric', operator: 'gt', value: 15 },
      },
      { type: 'sun', phase: 'below', elevation: -0.833 },
    ]);
  });

  it('aims a call at a device on the stand-in of its entity, and turns device actions into commands', () => {
    expect(definition['then']).toEqual([
      {
        type: 'command',
        target: { kind: 'entity', entityId: 'light.ha_bbbbbbbbbbbb' },
        onFailure: 'partial',
        commands: [{ capability: 'level', params: { command: 'set_level', level: 30 } }],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: 'valve.ha_eeeeeeeeeeee' },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_on' } }],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: 'switch.ha_1a1a1a1a1a1a' },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
      },
      { type: 'notify', channel: 'mobile_app', message: 'Power is out' },
    ]);
  });
});

describe('readLibraryFile with Home Assistant scenes', () => {
  it('reads each entity into the commands that bring it there', async () => {
    const reading = await readLibraryFile(
      `
- id: '1'
  name: Romantic
  entities:
    light.tv:
      state: "on"
      brightness: 128
      rgb_color: [255, 0, 0]
    switch.fan: "off"
    cover.blind:
      state: closed
    media_player.kitchen:
      state: playing
      volume_level: 0.25
    sensor.thing:
      state: "12"
`,
      NONE,
    );

    expect(reading.ok && reading.file.kind === 'scenes' ? reading.file.items[0] : null).toEqual({
      key: 'romantic',
      name: 'Romantic',
      icon: null,
      areaKey: null,
      onFailure: 'partial',
      members: [
        {
          target: { kind: 'entity', entityId: 'light.tv' },
          commands: [
            { capability: 'on_off', params: { command: 'turn_on' } },
            { capability: 'level', params: { command: 'set_level', level: 50 } },
            { capability: 'color_hs', params: { command: 'set_color', hue: 0, saturation: 100 } },
          ],
        },
        {
          target: { kind: 'entity', entityId: 'switch.fan' },
          commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
        },
        {
          target: { kind: 'entity', entityId: 'cover.blind' },
          commands: [{ capability: 'cover', params: { command: 'close' } }],
        },
        {
          target: { kind: 'entity', entityId: 'media_player.kitchen' },
          commands: [
            { capability: 'media_player', params: { command: 'play' } },
            { capability: 'media_player', params: { command: 'set_volume', volume: 25 } },
            { capability: 'media_player', params: { command: 'set_mute', isMuted: false } },
          ],
        },
      ],
    });
  });

  it('reads the scene section of a configuration.yaml, keeping !secret as text', async () => {
    const reading = await readLibraryFile(
      'homeassistant:\n  name: !secret name\nscene:\n  - name: Off\n    entities:\n      light.a: "off"\n',
      NONE,
    );

    expect(reading.ok && reading.file.kind === 'scenes' ? reading.file.items.length : 0).toBe(1);
  });
});

describe('our own files', () => {
  it('reads back what it writes, renaming a key that is taken', async () => {
    const file = automationsFile([
      {
        key: 'porch',
        name: 'Porch',
        description: '',
        mode: 'single',
        maxRuntimeMs: 60_000,
        isEnabled: true,
        definition: { triggers: [{ type: 'manual' }], then: [{ type: 'stop' }] },
      },
    ]);
    const reading = await readLibraryFile(JSON.stringify(file), {
      automations: ['porch'],
      scenes: [],
    });

    expect(reading.ok && reading.file.items[0]).toMatchObject({ key: 'porch_2', name: 'Porch' });
  });

  it('writes a scene as it is, what the house lacks included', async () => {
    const file = scenesFile([GUESTS]);
    const reading = await readLibraryFile(JSON.stringify(file), NONE);

    expect(
      reading.ok && reading.file.kind === 'scenes' ? reading.file.items[0]?.members : [],
    ).toEqual(GUESTS.members);
  });

  it('leaves out a scene written before members had targets, and says so', async () => {
    const reading = await readLibraryFile(
      JSON.stringify({
        format: 'nebula-home/scenes',
        version: 2,
        scenes: [
          { key: 'old', name: 'Old', members: [{ entityId: 'light.a', targetState: {} }] },
          ...(scenesFile([GUESTS])['scenes'] as unknown[]),
        ],
      }),
      NONE,
    );

    expect(reading.ok && reading.file.items.map((item) => item.key)).toEqual(['guests']);
    expect(reading.ok && reading.file.notes).toHaveLength(1);
  });

  it('refuses any version other than 2, and one that is something else', async () => {
    expect(
      (
        await readLibraryFile(
          JSON.stringify({ format: 'nebula-home/scenes', version: 9, scenes: [] }),
          NONE,
        )
      ).ok,
    ).toBe(false);
    expect(
      await readLibraryFile(
        JSON.stringify({ format: 'nebula-home/scenes', version: 1, scenes: [] }),
        NONE,
      ),
    ).toEqual({
      ok: false,
      problem: 'This file comes from another version of Nebula Home and cannot be read.',
    });
    expect(
      (await readLibraryFile(JSON.stringify({ format: 'nebula-home/dashboard' }), NONE)).ok,
    ).toBe(false);
    expect((await readLibraryFile('just: words', NONE)).ok).toBe(false);
  });

  it('ports area, floor, and label targets in order for commands and keeps only the first for triggers', async () => {
    const reading = await readLibraryFile(
      `
- alias: Targets order
  triggers:
    - trigger: state
      target:
        label_id: night
        floor_id: upstairs
        area_id: kitchen
        entity_id: binary_sensor.hall
      to: "on"
  actions:
    - action: light.turn_off
      target:
        label_id: night
        floor_id: upstairs
        area_id: kitchen
        entity_id: light.desk
`,
      NONE,
    );

    if (!reading.ok || reading.file.kind !== 'automations') {
      throw new Error('Should have read as automations');
    }

    const [item] = reading.file.items;
    expect(item?.definition['triggers']).toEqual([
      {
        type: 'entity',
        target: { kind: 'entity', entityId: 'binary_sensor.hall' },
        change: { kind: 'state', to: 'on' },
      },
    ]);
    expect(item?.definition['then']).toEqual([
      {
        type: 'command',
        target: { kind: 'entity', entityId: 'light.desk' },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
      },
      {
        type: 'command',
        target: { kind: 'area', areaKey: 'kitchen', domain: 'light', exclude: [] },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
      },
      {
        type: 'command',
        target: { kind: 'area', areaKey: 'upstairs', domain: 'light', exclude: [] },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
      },
      {
        type: 'command',
        target: { kind: 'tag', tagKey: 'night', domain: 'light', exclude: [] },
        onFailure: 'partial',
        commands: [{ capability: 'on_off', params: { command: 'turn_off' } }],
      },
    ]);
    expect(reading.file.notes.some((note) => note.message.includes('binary_sensor.hall'))).toBe(
      true,
    );
  });
});

describe('durationMsOf', () => {
  it('reads every way Home Assistant writes a duration', () => {
    expect(durationMsOf(90)).toBe(90_000);
    expect(durationMsOf('01:02:03')).toBe(3_723_000);
    expect(durationMsOf('-00:15:00')).toBe(-900_000);
    expect(durationMsOf({ minutes: 1, milliseconds: 500 })).toBe(60_500);
    expect(durationMsOf('{{ states("input_number.x") }}')).toBeNull();
  });
});
