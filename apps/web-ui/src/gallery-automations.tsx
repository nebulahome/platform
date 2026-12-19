/**
 * The automation pages in the gallery, on sample data: the list with every kind of last run, the
 * editor on the board's Evening lights - every lane, a renamed block and one turned off, AND and OR
 * groups with a NOT, the sun, an if/else, a loop and parallel branches - the editor on "Every
 * block" (one block of each kind) as it opens, on its History and on a run, the list with no match
 * and on four pages, and the three empty states. Development only, like the rest of the gallery:
 * the pages read a cache filled here, and never ask the API.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';

import {
  entityIdSchema,
  type AutomationRun,
  type AutomationView,
  type JsonObject,
  type SceneView,
} from '@nebulahome/contracts';

import { PACKAGE_QUERY_KEYS } from '@/extensions/api';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { useRunningAutomations } from '@/live/use-running-automations';
import { CALENDAR_QUERY_KEYS } from '@/routes/calendar/api';
import { AliasesPage } from '@/routes/library/aliases/aliases-page';
import type { EditorEntry } from '@/routes/library/automation-row';
import { TreeEditorPage } from '@/routes/library/automation-tree/tree-editor-page';
import { AutomationsPage } from '@/routes/library/automations-page';
import { ScenePage } from '@/routes/library/scene-page';
import { ScenesPage } from '@/routes/library/scenes-page';
import { SETTINGS_QUERY_KEYS } from '@/settings/api';
import {
  SAMPLE_CALENDAR_ID,
  everyBlockDefinition,
  everyBlockEntities,
} from '@/testing/automation-samples';
import { sampleCalendars } from '@/testing/calendar-samples';
import { anArea, anEntity } from '@/testing/fixtures';
import { aPackage } from '@/testing/package-fixtures';

/**
 * An address, as the format holds one.
 *
 * @param value - The address.
 * @returns It, checked.
 */
const entity = (value: string) => entityIdSchema.parse(value);

/** The editor's sample: the board's Evening lights. */
const EVENING_ID = '00000000-0000-4000-8000-0000000000e1';

/**
 * A moment some minutes ago.
 *
 * @param minutes - How many.
 * @returns The moment.
 */
const ago = (minutes: number): Date => new Date(Date.now() - minutes * 60_000);

/**
 * An automation of the list.
 *
 * @param id - Its id's last digits.
 * @param name - Its name.
 * @param overrides - Anything else.
 * @returns The automation.
 */
function anAutomation(
  id: string,
  name: string,
  overrides: Partial<AutomationView> = {},
): AutomationView {
  return {
    id: `00000000-0000-4000-8000-0000000000${id}`,
    key: name.toLowerCase().replaceAll(' ', '_'),
    name,
    description: '',
    icon: null,
    definition: {
      triggers: [
        {
          type: 'entity',
          target: { kind: 'entity', entityId: entity('binary_sensor.lr_motion') },
          change: { kind: 'state', to: 'on' },
        },
      ],
      then: [{ type: 'scene', sceneKey: 'evening' }],
    },
    mode: 'single',
    maxRuntimeMs: 300_000,
    isEnabled: true,
    lastTriggeredAt: null,
    lastRun: null,
    recentRuns: [],
    missing: { entities: [], areas: [], tags: [] },
    ...overrides,
    ...(overrides.recentRuns === undefined && overrides.lastRun
      ? { recentRuns: recentRunsEnding(overrides.lastRun.result) }
      : {}),
  };
}

/**
 * The last runs of a sample, ending in the given result: eight that did their job, one skipped.
 *
 * @param last - How the newest ended.
 * @returns Nine runs, oldest first.
 */
function recentRunsEnding(last: AutomationRun['result']): AutomationView['recentRuns'] {
  return Array.from({ length: 9 }, (unused, index) => ({
    id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`,
    time: ago((9 - index) * 600),
    result: index === 8 ? last : index === 3 ? 'condition_not_met' : 'success',
  }));
}

/**
 * A last run.
 *
 * @param result - How it ended.
 * @param minutes - How long ago.
 * @returns The run.
 */
function lastRun(result: AutomationRun['result'], minutes: number): AutomationView['lastRun'] {
  return {
    id: '00000000-0000-4000-8000-0000000000f1',
    time: ago(minutes),
    finishedAt: ago(minutes),
    result,
  };
}

/** The board's Evening lights. */
const EVENING: AutomationView = anAutomation('e1', 'Evening lights', {
  id: EVENING_ID,
  description: 'Warm light in the living room when someone comes in after sunset.',
  mode: 'restart',
  lastRun: lastRun('success', 20),
  missing: { entities: [], areas: [], tags: [] },
  definition: {
    triggers: [
      {
        type: 'entity',
        target: { kind: 'entity', entityId: entity('binary_sensor.lr_motion') },
        change: { kind: 'state', to: 'on' },
        name: 'Someone comes in',
      },
      { type: 'sun', event: 'sunset', offsetMinutes: -15 },
      {
        type: 'time',
        at: { kind: 'clock', time: '18:30', weekdays: ['saturday', 'sunday'] },
        isEnabled: false,
      },
      { type: 'time', at: { kind: 'cron', expression: '0 */2 * * 1-5' } },
    ],
    if: [
      { type: 'time', from: '16:00', to: '23:30', days: ['monday', 'tuesday', 'wednesday'] },
      { type: 'sun', phase: 'below', elevation: 6 },
      {
        type: 'or',
        conditions: [
          {
            type: 'entity',
            target: { kind: 'entity', entityId: entity('person.anna') },
            members: 'all',
            match: { kind: 'state', states: ['on'] },
          },
          {
            type: 'entity',
            target: { kind: 'entity', entityId: entity('person.bobby') },
            members: 'all',
            match: { kind: 'state', states: ['on'] },
          },
        ],
      },
      {
        type: 'and',
        isNot: true,
        conditions: [
          {
            type: 'entity',
            target: { kind: 'entity', entityId: entity('sensor.lr_lux') },
            members: 'all',
            match: { kind: 'numeric', operator: 'gt', value: 200 },
          },
          { type: 'time', days: ['saturday', 'sunday'] },
        ],
      },
    ],
    then: [
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('light.living_room') },
        onFailure: 'partial',
        commands: [{ capability: 'level', params: { command: 'set_level', level: 60 } }],
        name: 'Warm the room',
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('light.lr_strip') },
        onFailure: 'partial',
        commands: [
          { capability: 'color_hs', params: { command: 'set_color', hue: 28, saturation: 80 } },
        ],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('cover.lr_blinds') },
        onFailure: 'partial',
        commands: [{ capability: 'cover', params: { command: 'set_position', position: 40 } }],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('lock.front_door') },
        onFailure: 'partial',
        commands: [{ capability: 'lock', params: { command: 'lock' } }],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('climate.hall') },
        onFailure: 'partial',
        commands: [
          { capability: 'thermostat', params: { command: 'set_target', temperature: 21 } },
        ],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('media_player.speaker') },
        onFailure: 'partial',
        commands: [{ capability: 'media_player', params: { command: 'set_volume', volume: 30 } }],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('select.fan_speed') },
        onFailure: 'partial',
        commands: [
          { capability: 'select', params: { command: 'select_option', option: 'medium' } },
        ],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('vacuum.robbie') },
        onFailure: 'partial',
        commands: [
          {
            capability: 'vacuum',
            params: { command: 'clean_rooms', rooms: ['kitchen', 'hallway'] },
          },
        ],
      },
      {
        type: 'command',
        target: { kind: 'entity', entityId: entity('number.grid_limit') },
        onFailure: 'partial',
        commands: [{ capability: 'number', params: { command: 'set_value', value: 3000 } }],
      },
      { type: 'wait_duration', durationMs: 600_000 },
      {
        type: 'if',
        conditions: [
          {
            type: 'entity',
            target: { kind: 'entity', entityId: entity('sensor.lr_lux') },
            members: 'all',
            match: { kind: 'numeric', operator: 'lt', value: 50 },
          },
        ],
        then: [{ type: 'scene', sceneKey: 'evening' }],
        else: [
          {
            type: 'notify',
            channel: 'telegram',
            message: 'Evening lights skipped: it is still bright',
            isEnabled: false,
          },
        ],
      },
      {
        type: 'parallel',
        branches: [
          [{ type: 'scene', sceneKey: 'evening' }],
          [{ type: 'wait_duration', durationMs: 5_000 }],
        ],
      },
      {
        type: 'while',
        conditions: [
          {
            type: 'entity',
            target: { kind: 'entity', entityId: entity('binary_sensor.lr_motion') },
            members: 'all',
            match: { kind: 'state', states: ['on'] },
          },
        ],
        actions: [{ type: 'wait_duration', durationMs: 60_000 }],
      },
      { type: 'stop' },
    ],
  },
});

/** Its runs, for the Last runs card. */
const EVENING_RUNS: AutomationRun[] = [
  {
    id: '00000000-0000-4000-8000-0000000000a1',
    automationId: EVENING_ID,
    time: ago(20),
    trigger: { kind: 'entity', entityId: 'binary_sensor.lr_motion', from: 'off', to: 'on' },
    result: 'success',
    finishedAt: ago(10),
    durationMs: 600_400,
    trace: [
      {
        path: 'triggers.0',
        kind: 'trigger',
        type: 'entity',
        at: ago(20),
        durationMs: 0,
        result: 'ok',
        entities: [{ entityId: 'binary_sensor.lr_motion', result: 'ok' }],
        detail: 'off → on',
      },
      {
        path: 'if.0',
        kind: 'condition',
        type: 'time',
        at: ago(20),
        durationMs: 0,
        result: 'true',
        detail: 'it is 19:42',
      },
      {
        path: 'then.0',
        kind: 'action',
        type: 'command',
        at: ago(20),
        durationMs: 120,
        result: 'ok',
        entities: [{ entityId: 'light.living_room', result: 'ok' }],
        detail: 'sent set_level',
      },
    ],
    error: null,
  },
  {
    id: '00000000-0000-4000-8000-0000000000a2',
    automationId: EVENING_ID,
    time: ago(60 * 26),
    trigger: { kind: 'sun', path: 'triggers.1' },
    result: 'condition_not_met',
    finishedAt: ago(60 * 26),
    durationMs: 4,
    trace: [
      {
        path: 'if.2.conditions.1',
        kind: 'condition',
        type: 'entity',
        at: ago(60 * 26),
        durationMs: 0,
        result: 'false',
        entities: [{ entityId: 'person.bobby', result: 'false' }],
        detail: 'off',
      },
    ],
    error: null,
  },
  {
    id: '00000000-0000-4000-8000-0000000000a3',
    automationId: EVENING_ID,
    time: ago(60 * 50),
    trigger: { kind: 'manual' },
    result: 'failed',
    finishedAt: ago(60 * 50),
    durationMs: 5_012,
    trace: [],
    error: 'No reply on nebula.v1.svc.govee.command within 5000ms',
  },
];

/** The time the samples are built at. */
const NOW = Date.now();

/** The entities "Every block" names. */
const EVERY_ENTITIES = everyBlockEntities(NOW);

/** "Every block": one block of each kind, to try every panel. */
const EVERY_ID = '00000000-0000-4000-8000-0000000000e7';

/** The sample with one block of each kind. */
const EVERY: AutomationView = anAutomation('e7', 'Every block', {
  id: EVERY_ID,
  description: 'A sample with one of each block, to try every panel.',
  isEnabled: false,
  lastRun: lastRun('failed', 45),
  // The view carries its document as the JSON it travels as.
  definition: everyBlockDefinition(EVERY_ENTITIES, NOW) as unknown as JsonObject,
});

/**
 * A step of a run of "Every block".
 *
 * @param path - The block.
 * @param kind - Its part of the document.
 * @param type - Its kind.
 * @param result - How it went.
 * @param minutes - How long ago.
 * @returns The step.
 */
const step = (
  path: string,
  kind: AutomationRun['trace'][number]['kind'],
  type: string,
  result: AutomationRun['trace'][number]['result'],
  minutes = 45,
): AutomationRun['trace'][number] => ({
  path,
  kind,
  type,
  at: ago(minutes),
  durationMs: kind === 'action' ? 140 : 0,
  result,
});

/** Its runs: the latest stopped at the speaker, the one before went to the end. */
const EVERY_RUNS: AutomationRun[] = [
  {
    id: '00000000-0000-4000-8000-0000000000b1',
    automationId: EVERY_ID,
    time: ago(45),
    trigger: { kind: 'entity', entityId: 'binary_sensor.front_door', from: 'off', to: 'on' },
    result: 'failed',
    finishedAt: ago(45),
    durationMs: 1_240,
    trace: [
      step('triggers.0', 'trigger', 'entity', 'ok'),
      ...Array.from({ length: 9 }, (unused, index) =>
        step(`if.${String(index)}`, 'condition', 'entity', 'true'),
      ),
      step('then.0', 'action', 'if', 'true'),
      step('then.0.then.0', 'action', 'command', 'ok'),
      step('then.0.then.1', 'action', 'command', 'ok'),
      step('then.1', 'action', 'sequence', 'ok'),
      step('then.1.actions.0', 'action', 'command', 'ok'),
      step('then.1.actions.1', 'action', 'command', 'ok'),
      step('then.1.actions.2', 'action', 'command', 'ok'),
      step('then.2', 'action', 'command', 'ok'),
      step('then.3', 'action', 'command', 'failed'),
    ],
    error: 'No reply from the Kitchen speaker within 5000 ms',
  },
  {
    id: '00000000-0000-4000-8000-0000000000b2',
    automationId: EVERY_ID,
    time: ago(60 * 20),
    trigger: { kind: 'manual' },
    result: 'success',
    finishedAt: ago(60 * 20),
    durationMs: 92_400,
    trace: [step('triggers.12', 'trigger', 'manual', 'ok', 60 * 20)],
    error: null,
  },
];

/** The list: one of each kind of last run, and one never run. */
const AUTOMATIONS: AutomationView[] = [
  EVENING,
  EVERY,
  anAutomation('e8', 'Goodnight', { lastRun: lastRun('success', 60 * 14) }),
  anAutomation('e9', 'Lights follow presence', { lastRun: lastRun('success', 5) }),
  anAutomation('e2', 'Bathroom fan after a shower', {
    mode: 'restart',
    lastRun: lastRun('success', 90),
    missing: { entities: [], areas: [], tags: [] },
  }),
  anAutomation('e3', 'Dehumidifier in the cellar', {
    lastRun: lastRun('failed', 300),
    missing: { entities: [entity('sensor.cellar_humidity')], areas: [], tags: [] },
  }),
  anAutomation('e4', 'Garden irrigation', {
    mode: 'queued',
    lastRun: lastRun('condition_not_met', 600),
    missing: { entities: [], areas: [], tags: [] },
  }),
  anAutomation('e5', 'Christmas lights', { isEnabled: false }),
  anAutomation('e6', 'Doorbell on the TV', {
    mode: 'parallel',
    lastRun: lastRun('cancelled', 60 * 30),
    missing: { entities: [], areas: [], tags: [] },
  }),
];

/** The second scene the samples name. */
const WELCOME_ID = '00000000-0000-4000-8000-0000000000c2';

/** A scene the blocks name. */
const EVENING_SCENE: SceneView = {
  id: '00000000-0000-4000-8000-0000000000c1',
  key: 'evening',
  name: 'Evening',
  icon: null,
  areaKey: 'living_room',
  onFailure: 'partial',
  unresolvedMembers: [],
  members: [],
};

/**
 * A cache that never goes stale, filled with the house the samples name.
 *
 * @param automations - The automations it lists.
 * @returns The cache.
 */
function automationCache(automations: readonly AutomationView[]): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(LIBRARY_QUERY_KEYS.automations, automations);
  client.setQueryData([...LIBRARY_QUERY_KEYS.automations, EVENING_ID], EVENING);
  client.setQueryData([...LIBRARY_QUERY_KEYS.automationRuns, EVENING_ID], { items: EVENING_RUNS });
  // Developer mode, for the tree editor's Code view.
  client.setQueryData(SETTINGS_QUERY_KEYS.server, {
    items: [{ key: 'system.developer_mode', value: true }],
  });
  // The tree editor's History reads its runs a page at a time.
  client.setQueryData([...LIBRARY_QUERY_KEYS.automationRuns, EVENING_ID, 'history'], {
    pages: [{ items: EVENING_RUNS }],
    pageParams: [undefined],
  });
  client.setQueryData([...LIBRARY_QUERY_KEYS.automations, EVERY_ID], EVERY);
  client.setQueryData([...LIBRARY_QUERY_KEYS.automationRuns, EVERY_ID], { items: EVERY_RUNS });
  client.setQueryData([...LIBRARY_QUERY_KEYS.automationRuns, EVERY_ID, 'history'], {
    pages: [{ items: EVERY_RUNS }],
    pageParams: [undefined],
  });
  client.setQueryData(
    LIBRARY_QUERY_KEYS.scenes,
    automations.length === 0
      ? []
      : [
          EVENING_SCENE,
          { ...EVENING_SCENE, id: WELCOME_ID, key: 'welcome_guests', name: 'Welcome guests' },
        ],
  );
  client.setQueryData(LIBRARY_QUERY_KEYS.aliases, []);
  client.setQueryData(LIBRARY_QUERY_KEYS.webhooks, []);
  client.setQueryData(PACKAGE_QUERY_KEYS.list, [aPackage({ id: 'music', name: 'Music' })]);
  client.setQueryData(CALENDAR_QUERY_KEYS.calendars, [
    ...sampleCalendars().map((calendar, index) =>
      index === 0 ? { ...calendar, id: SAMPLE_CALENDAR_ID, name: 'Bins' } : calendar,
    ),
  ]);
  client.setQueryData(LIBRARY_QUERY_KEYS.devices, []);
  client.setQueryData(LIBRARY_QUERY_KEYS.automationHouse, {
    timeZone: 'Europe/Rome',
    position: { latitude: 41.9, longitude: 12.5 },
  });
  client.setQueryData(LIBRARY_QUERY_KEYS.areas, [
    anArea('home', 'house', null, { latitude: 41.9, longitude: 12.5 }),
    anArea('ground_floor', 'floor', 'home'),
    anArea('living_room', 'room', 'ground_floor', { name: 'Living room' }),
  ]);
  client.setQueryData(LIBRARY_QUERY_KEYS.entities, [
    ...EVERY_ENTITIES,
    anEntity({
      entityId: 'binary_sensor.lr_motion',
      name: 'Living room motion',
      deviceClass: 'motion',
      capabilities: [{ capability: 'sensor_binary', params: {} }],
      state: { sensor_binary: { isOn: false } },
    }),
    anEntity({
      entityId: 'light.living_room',
      name: 'Living room ceiling',
      capabilities: [
        { capability: 'on_off', params: {} },
        { capability: 'level', params: {} },
      ],
      state: { on_off: { isOn: true }, level: { level: 60 } },
    }),
    anEntity({
      entityId: 'light.lr_strip',
      name: 'Living room strip',
      capabilities: [
        { capability: 'on_off', params: {} },
        { capability: 'color_hs', params: {} },
      ],
      state: { on_off: { isOn: false }, color_hs: { hue: 28, saturation: 80 } },
    }),
    anEntity({
      entityId: 'sensor.lr_lux',
      name: 'Living room lux',
      deviceClass: 'illuminance',
      unitOfMeasurement: 'lx',
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
      state: { sensor_numeric: { value: 32 } },
    }),
    anEntity({
      entityId: 'cover.lr_blinds',
      name: 'Blinds',
      capabilities: [{ capability: 'cover', params: { hasTilt: true } }],
      state: { cover: { position: 40, tilt: 20, motion: 'stopped' } },
    }),
    anEntity({
      entityId: 'lock.front_door',
      name: 'Front door',
      capabilities: [{ capability: 'lock', params: {} }],
      state: { lock: { lockState: 'locked' } },
    }),
    anEntity({
      entityId: 'climate.hall',
      name: 'Thermostat',
      capabilities: [
        {
          capability: 'thermostat',
          params: {
            supportedModes: ['off', 'heat', 'cool', 'auto'],
            minTemperature: 7,
            maxTemperature: 30,
            temperatureStep: 0.5,
          },
        },
      ],
      state: {
        thermostat: { currentTemperature: 20, targetTemperature: 21, mode: 'heat', action: 'idle' },
      },
    }),
    anEntity({
      entityId: 'media_player.speaker',
      name: 'Speaker',
      capabilities: [{ capability: 'media_player', params: {} }],
      state: { media_player: { playback: 'playing', volume: 30, isMuted: false } },
    }),
    anEntity({
      entityId: 'select.fan_speed',
      name: 'Fan speed',
      capabilities: [
        {
          capability: 'select',
          params: {
            options: ['off', 'low', 'medium', 'high', 'auto'].map((value) => ({
              value,
              label: value.charAt(0).toUpperCase() + value.slice(1),
            })),
          },
        },
      ],
      state: { select: { option: 'medium' } },
    }),
    anEntity({
      entityId: 'vacuum.robbie',
      name: 'Robbie',
      capabilities: [{ capability: 'vacuum', params: { canCleanRooms: true } }],
      state: {
        vacuum: {
          activity: 'docked',
          rooms: [
            { id: 'kitchen', name: 'Kitchen' },
            { id: 'living', name: 'Living room' },
            { id: 'hallway', name: 'Hallway' },
            { id: 'office', name: 'Office' },
          ],
          isResumable: false,
        },
      },
    }),
    anEntity({
      entityId: 'number.grid_limit',
      name: 'Grid power limit',
      unitOfMeasurement: 'W',
      capabilities: [{ capability: 'number', params: { min: 0, max: 5000, step: 50 } }],
      state: { number: { value: 3000 } },
    }),
    anEntity({
      entityId: 'person.anna',
      name: 'Anna',
      deviceClass: 'presence',
      capabilities: [{ capability: 'sensor_binary', params: {} }],
      state: { sensor_binary: { isOn: true } },
    }),
    anEntity({
      entityId: 'person.bobby',
      name: 'Bobby',
      deviceClass: 'presence',
      capabilities: [{ capability: 'sensor_binary', params: {} }],
      state: { sensor_binary: { isOn: false } },
    }),
  ]);

  return client;
}

/** The board's Evening scene: one member of every kind, and one waiting for an entity. */
const SCENE_PAGE: SceneView = {
  ...EVENING_SCENE,
  members: [
    {
      entityId: entity('light.living_room'),
      entityName: 'Living room ceiling',
      targetState: { on_off: { isOn: true }, level: { level: 40 } },
    },
    {
      entityId: entity('light.lr_strip'),
      entityName: 'Living room strip',
      targetState: { on_off: { isOn: true }, color_hs: { hue: 235, saturation: 80 } },
    },
    {
      entityId: entity('cover.lr_blinds'),
      entityName: 'Blinds',
      targetState: { cover: { position: 0, tilt: 30, motion: 'stopped' } },
    },
    {
      entityId: entity('climate.hall'),
      entityName: 'Thermostat',
      targetState: {
        thermostat: { currentTemperature: 20, targetTemperature: 21, mode: 'heat', action: 'idle' },
      },
    },
    {
      entityId: entity('media_player.speaker'),
      entityName: 'Speaker',
      targetState: { media_player: { playback: 'playing', volume: 30, isMuted: false } },
    },
    {
      entityId: entity('lock.front_door'),
      entityName: 'Front door',
      targetState: { lock: { lockState: 'locked' } },
    },
  ],
  unresolvedMembers: [
    {
      entityId: entity('light.garden'),
      targetState: { on_off: { isOn: true } },
    },
  ],
};

/** The cache of the list and the editor. */
const FULL_CACHE = automationCache(AUTOMATIONS);

FULL_CACHE.setQueryData(LIBRARY_QUERY_KEYS.scenes, [SCENE_PAGE]);

/** The cache of a house with nothing yet. */
const EMPTY_CACHE = automationCache([]);

/** The ways the many automations' last runs ended, in turn. */
const MANY_RESULTS: readonly AutomationRun['result'][] = [
  'success',
  'success',
  'condition_not_met',
  'failed',
  'success',
  'cancelled',
];

/** A house with 61 automations: the list has four pages. */
const MANY_CACHE = automationCache([
  ...AUTOMATIONS,
  ...Array.from({ length: 61 - AUTOMATIONS.length }, (unused, index) =>
    anAutomation(String(20 + index), `Room ${String(index + 1)} lights`, {
      isEnabled: index % 5 !== 0,
      mode: index % 7 === 0 ? 'queued' : 'single',
      lastRun:
        index % 9 === 0
          ? null
          : lastRun(MANY_RESULTS[index % MANY_RESULTS.length] ?? 'success', 30 * (index + 1)),
    }),
  ),
]);

// The bathroom fan is running: the list rings its row.
useRunningAutomations.setState({
  running: new Map([
    [
      '00000000-0000-4000-8000-0000000000e2',
      { runId: '00000000-0000-4000-8000-0000000000f2', since: ago(16) },
    ],
  ]),
});

/**
 * A page of the application, framed the way the shell frames it.
 *
 * @param props - The page and where it is.
 * @param props.path - The route the page answers.
 * @param props.at - Where the router starts.
 * @param props.cache - The cache it reads.
 * @param props.children - The page.
 * @param props.nested - Routes under the page's own, shown in its outlet.
 * @param props.entry - How the editor is opened, as a row of the list opens it.
 * @returns The framed page.
 */
function Frame(props: {
  readonly path: string;
  readonly at: string;
  readonly cache: QueryClient;
  readonly children: React.ReactNode;

  /** Routes under the page's own, which it shows in its outlet. */
  readonly nested?: React.ReactNode;

  /** How the editor is opened: on its History, or on a run. */
  readonly entry?: Omit<EditorEntry, 'morphFrom'>;
}) {
  const { path, at, cache, children, nested, entry } = props;

  return (
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={[entry === undefined ? at : { pathname: at, state: entry }]}>
        {/* Wider than the gallery's column: the editor's side column wants a window's width. */}
        <div
          data-sample={at}
          className="relative left-1/2 flex h-[56rem] w-[min(94vw,90rem)] shrink-0 -translate-x-1/2 overflow-hidden rounded-panel border border-border bg-canvas"
        >
          <Routes>
            <Route path={path} element={children}>
              {nested}
            </Route>
          </Routes>
        </div>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/**
 * The automation list on sample data.
 *
 * @returns The page.
 */
export function AutomationsListSample() {
  return (
    <Frame path="/automations" at="/automations" cache={FULL_CACHE}>
      <AutomationsPage />
    </Frame>
  );
}

/**
 * The list in its other states: a search that matches nothing, and a house with four pages.
 *
 * @returns The pages.
 */
export function AutomationsListStatesSample() {
  return (
    <div className="flex w-full flex-col gap-6">
      <Frame path="/automations" at="/automations?q=sauna" cache={FULL_CACHE}>
        <AutomationsPage />
      </Frame>
      <Frame path="/automations" at="/automations" cache={MANY_CACHE}>
        <AutomationsPage />
      </Frame>
    </div>
  );
}

/**
 * The editor on "Every block", three ways: as it opens, on its History, and on its latest run.
 *
 * @returns The pages.
 */
export function EveryBlockEditorSample() {
  const editor = <Route path=":automationId" element={<TreeEditorPage />} />;

  return (
    <div className="flex w-full flex-col gap-6">
      <Frame path="/automations" at={`/automations/${EVERY_ID}`} cache={FULL_CACHE} nested={editor}>
        <AutomationsPage />
      </Frame>
      <Frame
        path="/automations"
        at={`/automations/${EVERY_ID}`}
        cache={FULL_CACHE}
        nested={editor}
        entry={{ overlay: 'history' }}
      >
        <AutomationsPage />
      </Frame>
      <Frame
        path="/automations"
        at={`/automations/${EVERY_ID}`}
        cache={FULL_CACHE}
        nested={editor}
        entry={{ showRun: 0 }}
      >
        <AutomationsPage />
      </Frame>
    </div>
  );
}

/**
 * The automation editor on the board's Evening lights.
 *
 * @returns The page.
 */
export function AutomationEditorSample() {
  return (
    <Frame
      path="/automations"
      at={`/automations/${EVENING_ID}`}
      cache={FULL_CACHE}
      nested={<Route path=":automationId" element={<TreeEditorPage />} />}
    >
      <AutomationsPage />
    </Frame>
  );
}

/**
 * The three empty states: a house with no automations, no scenes and no aliases.
 *
 * @returns The pages.
 */
export function EmptyLibrarySample() {
  return (
    <div className="flex w-full flex-col gap-6">
      <Frame path="/automations" at="/automations" cache={EMPTY_CACHE}>
        <AutomationsPage />
      </Frame>
      <Frame path="/scenes" at="/scenes" cache={EMPTY_CACHE}>
        <ScenesPage />
      </Frame>
      <Frame path="/aliases" at="/aliases" cache={EMPTY_CACHE}>
        <AliasesPage />
      </Frame>
    </div>
  );
}

/**
 * A scene's own page, on the board's Evening.
 *
 * @returns The page.
 */
export function ScenePageSample() {
  return (
    <Frame path="/scenes/:sceneId" at={`/scenes/${SCENE_PAGE.id}`} cache={FULL_CACHE}>
      <ScenePage />
    </Frame>
  );
}
