/**
 * A sample house and its scenes, for the scene editor's tests, its lab page and the gallery: a few
 * rooms on two floors with one of each kind of thing a scene sets, a lamp that cannot be reached,
 * a tag, and an answer for Try and Apply that works out each entity as the core does.
 */
import type { QueryClient } from '@tanstack/react-query';

import {
  houseChecks,
  missingOf,
  ownersOf,
  referencesOfScene,
  sceneMemberKey,
  sceneViewSchema,
  type AreaView,
  type CapabilityState,
  type DeviceView,
  type EntityCapability,
  type EntityView,
  type SceneMember,
  type SceneOutcome,
  type SceneRun,
  type SceneView,
  type TagView,
} from '@nebulahome/contracts';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { targetHouseOfViews } from '@/library/target-house';
import { SETTINGS_QUERY_KEYS } from '@/settings/api';
import { aDevice, anArea, anEntity, aTag } from '@/testing/fixtures';

/**
 * An area's id, from its place in the list.
 *
 * @param index - Its place.
 * @returns The id.
 */
const areaId = (index: number): string => `00000000-0000-4000-8000-0000000000a${String(index)}`;

/** The areas: key, what each is, the place of the one it is in, and its name. */
const PLACES = [
  ['home', 'house', null, 'Home'],
  ['ground_floor', 'floor', 0, 'Ground floor'],
  ['upstairs', 'floor', 0, 'Upstairs'],
  ['living_room', 'room', 1, 'Living room'],
  ['kitchen', 'room', 1, 'Kitchen'],
  ['hall', 'room', 1, 'Hall'],
  ['bedroom', 'room', 2, 'Bedroom'],
] as const;

/** The rooms, as the API returns them. */
export const SCENE_AREAS: readonly AreaView[] = PLACES.map(([key, kind, parent, name], index) =>
  anArea(areaId(index), kind, parent === null ? null : areaId(parent), { key, name }),
);

/** The tag. */
export const SCENE_TAGS: readonly TagView[] = [
  aTag('night_lights', { name: 'Night lights', color: 'amber' }),
];

/** One thing of the house: the device it is, where, and what it takes and says. */
type Thing = {
  readonly entityId: string;
  readonly device: string;
  readonly area: string;

  /** The entity's own name, when it is not the device's. */
  readonly name?: string;
  readonly capabilities: readonly (readonly [string, Record<string, unknown>?])[];
  readonly state: CapabilityState;
  readonly isAvailable?: boolean;
  readonly tags?: readonly string[];
};

/** What a colour lamp takes. */
const COLOUR_LAMP: Thing['capabilities'] = [
  ['on_off'],
  ['level'],
  ['color_hs'],
  ['color_temp', { minMireds: 153, maxMireds: 454 }],
];

/** The things. */
const THINGS: readonly Thing[] = [
  {
    entityId: 'light.floor_lamp',
    device: 'Floor lamp',
    area: 'living_room',
    capabilities: COLOUR_LAMP,
    state: { on_off: { isOn: false }, level: { level: 40 }, color_hs: { hue: 45, saturation: 88 } },
  },
  {
    entityId: 'light.side_lamp',
    device: 'Side lamp',
    area: 'living_room',
    capabilities: COLOUR_LAMP,
    state: { on_off: { isOn: true }, level: { level: 60 }, color_temp: { mireds: 370 } },
  },
  {
    entityId: 'light.tv_strip',
    device: 'TV strip',
    name: 'Light',
    area: 'living_room',
    capabilities: [
      ['on_off'],
      ['level'],
      ['color_hs'],
      ['effect', { effects: ['Fireplace', 'Rainbow', 'Candle', 'Ocean', 'Party'] }],
    ],
    state: { on_off: { isOn: true }, level: { level: 30 }, color_hs: { hue: 268, saturation: 62 } },
  },
  {
    entityId: 'light.kitchen_spots',
    device: 'Kitchen spots',
    area: 'kitchen',
    capabilities: [['on_off'], ['level'], ['color_temp', { minMireds: 153, maxMireds: 370 }]],
    state: { on_off: { isOn: true }, level: { level: 100 }, color_temp: { mireds: 250 } },
  },
  {
    entityId: 'light.kitchen_counter',
    device: 'Counter light',
    area: 'kitchen',
    capabilities: [['on_off'], ['level']],
    state: { on_off: { isOn: false }, level: { level: 80 } },
    isAvailable: false,
  },
  {
    entityId: 'light.hall',
    device: 'Hall light',
    area: 'hall',
    capabilities: [['on_off'], ['level']],
    state: { on_off: { isOn: false }, level: { level: 10 } },
    tags: ['night_lights'],
  },
  {
    entityId: 'light.bedside_left',
    device: 'Bedside lamp, left',
    area: 'bedroom',
    capabilities: COLOUR_LAMP,
    state: { on_off: { isOn: false }, level: { level: 15 } },
    tags: ['night_lights'],
  },
  {
    entityId: 'light.bedside_right',
    device: 'Bedside lamp, right',
    area: 'bedroom',
    capabilities: COLOUR_LAMP,
    state: { on_off: { isOn: false }, level: { level: 15 } },
    tags: ['night_lights'],
  },
  {
    entityId: 'switch.coffee',
    device: 'Coffee machine',
    area: 'kitchen',
    capabilities: [['on_off']],
    state: { on_off: { isOn: false } },
  },
  {
    entityId: 'cover.living_blinds',
    device: 'Living room blinds',
    area: 'living_room',
    capabilities: [['cover', { hasPosition: true, hasTilt: true }]],
    state: { cover: { position: 100, tilt: 50, motion: 'stopped' } },
  },
  {
    entityId: 'cover.kitchen_blind',
    device: 'Kitchen blind',
    area: 'kitchen',
    capabilities: [['cover', { hasPosition: true }]],
    state: { cover: { position: 60, motion: 'stopped' } },
  },
  {
    entityId: 'cover.awning',
    device: 'Awning',
    area: 'bedroom',
    capabilities: [['cover', { hasPosition: false }]],
    state: { cover: { position: 100, motion: 'stopped' } },
  },
  {
    entityId: 'media_player.tv',
    device: 'TV',
    area: 'living_room',
    capabilities: [
      ['on_off'],
      [
        'media_player',
        { supportedSources: ['HDMI 1', 'HDMI 2', 'Netflix', 'YouTube', 'Live TV'], canStop: true },
      ],
    ],
    state: {
      on_off: { isOn: true },
      media_player: { playback: 'playing', volume: 25, isMuted: false, source: 'HDMI 1' },
    },
  },
  {
    entityId: 'climate.hall',
    device: 'Thermostat',
    area: 'hall',
    capabilities: [
      [
        'thermostat',
        {
          supportedModes: ['off', 'heat', 'cool', 'auto'],
          minTemperature: 7,
          maxTemperature: 30,
          temperatureStep: 0.5,
          hasTargetRange: true,
          presets: ['home', 'away', 'sleep'],
        },
      ],
    ],
    state: {
      thermostat: { currentTemperature: 20, targetTemperature: 21, mode: 'heat', action: 'idle' },
    },
  },
  {
    entityId: 'fan.bedroom',
    device: 'Ceiling fan',
    area: 'bedroom',
    capabilities: [
      ['on_off'],
      ['fan', { speedCount: 100, presets: ['breeze', 'sleep'], canOscillate: true }],
    ],
    state: { on_off: { isOn: true }, fan: { percentage: 40, isOscillating: false } },
  },
  {
    entityId: 'lock.front_door',
    device: 'Front door',
    area: 'hall',
    capabilities: [['lock', { hasCode: true }]],
    state: { lock: { lockState: 'unlocked' } },
  },
];

/**
 * A thing's device id.
 *
 * @param thing - The thing.
 * @returns The id.
 */
const deviceIdOf = (thing: Thing): string => `sample-${thing.entityId.replace('.', '-')}`;

/** The entities. */
export const SCENE_ENTITIES: readonly EntityView[] = THINGS.map((thing) =>
  anEntity({
    entityId: thing.entityId,
    name: thing.name ?? thing.device,
    source: deviceIdOf(thing),
    areaKey: thing.area,
    areaName: SCENE_AREAS.find((area) => area.key === thing.area)?.name ?? null,
    capabilities: thing.capabilities.map(([capability, params = {}]): EntityCapability => ({
      capability: capability as EntityCapability['capability'],
      params: params as EntityCapability['params'],
    })),
    state: thing.state as NonNullable<EntityView['state']>,
    isAvailable: thing.isAvailable ?? true,
    tagIds: SCENE_TAGS.filter((tag) => thing.tags?.includes(tag.key)).map((tag) => tag.id),
  }),
);

/** The devices, one to a thing. */
export const SCENE_DEVICES: readonly DeviceView[] = THINGS.map((thing) =>
  aDevice({
    id: deviceIdOf(thing),
    name: thing.device,
    icon: null,
    areaKey: thing.area,
    areaId: SCENE_AREAS.find((area) => area.key === thing.area)?.id ?? null,
    areaName: SCENE_AREAS.find((area) => area.key === thing.area)?.name ?? null,
    entityIds: SCENE_ENTITIES.flatMap((entity) =>
      entity.source === deviceIdOf(thing) ? [entity.entityId] : [],
    ),
  }),
);

/** The house, resolved. */
export const SCENE_HOUSE = targetHouseOfViews(
  SCENE_ENTITIES,
  SCENE_DEVICES,
  SCENE_AREAS,
  SCENE_TAGS,
);

/** A member as it is written by hand: its commands' params alone. */
type Written = readonly [
  target: Record<string, unknown>,
  ...commands: (readonly [capability: string, params: Record<string, unknown>])[],
];

/**
 * A scene of the house, checked as the API checks one.
 *
 * @param id - Its id's last digits.
 * @param name - Its name.
 * @param written - What it sets.
 * @param overrides - What else differs.
 * @returns The scene.
 */
export function aScene(
  id: string,
  name: string,
  written: readonly Written[],
  overrides: Partial<SceneView> = {},
): SceneView {
  const scene = sceneViewSchema.parse({
    id: `00000000-0000-4000-8000-0000000000${id}`,
    key: name.toLowerCase().replaceAll(' ', '_'),
    name,
    icon: null,
    areaKey: null,
    onFailure: 'partial',
    members: written.map(([target, ...commands]) => ({
      target,
      commands: commands.map(([capability, params]) => ({ capability, params })),
    })),
    missing: { entities: [], areas: [], tags: [] },
    counts: [],
    lastRun: null,
    ...overrides,
  });
  const owned = [...ownersOf(scene.members, SCENE_HOUSE).keys()].map(
    (entityId) => SCENE_ENTITIES.find((entity) => entity.entityId === entityId)?.domain ?? '',
  );

  return {
    ...scene,
    counts: [...new Set(owned)].map((domain) => ({
      domain,
      count: owned.filter((each) => each === domain).length,
    })),
    missing: missingOf(referencesOfScene(scene.members), houseChecks(SCENE_HOUSE)),
  };
}

/** Turned on, and off. */
const ON = ['on_off', { command: 'turn_on' }] as const;
const OFF = ['on_off', { command: 'turn_off' }] as const;

/**
 * An entity, as a target.
 *
 * @param entityId - The entity.
 * @returns The target.
 */
const one = (entityId: string) => ({ kind: 'entity', entityId });

/** A scene with every kind of block: colours, a floor, the house, a tag, a player, a thermostat. */
export const MOVIE_NIGHT = aScene(
  'd1',
  'Movie night',
  [
    [
      one('light.floor_lamp'),
      ON,
      ['level', { command: 'set_level', level: 40 }],
      ['color_hs', { command: 'set_color', hue: 45, saturation: 88 }],
    ],
    [
      one('light.side_lamp'),
      ON,
      ['level', { command: 'set_level', level: 40 }],
      ['color_hs', { command: 'set_color', hue: 45, saturation: 88 }],
    ],
    [
      one('light.tv_strip'),
      ON,
      ['level', { command: 'set_level', level: 30 }],
      ['color_hs', { command: 'set_color', hue: 268, saturation: 62 }],
    ],
    [{ kind: 'area', areaKey: 'ground_floor', domain: 'light', exclude: [] }, OFF],
    [
      { kind: 'tag', tagKey: 'night_lights', domain: 'light', exclude: [] },
      ON,
      ['level', { command: 'set_level', level: 10 }],
    ],
    [
      { kind: 'area', areaKey: 'home', domain: 'cover', exclude: [] },
      ['cover', { command: 'close' }],
    ],
    [
      one('media_player.tv'),
      ON,
      ['media_player', { command: 'set_volume', volume: 25 }],
      ['media_player', { command: 'set_source', source: 'HDMI 1' }],
    ],
    [
      one('climate.hall'),
      ['thermostat', { command: 'set_mode', mode: 'heat' }],
      ['thermostat', { command: 'set_target', temperature: 21 }],
    ],
  ],
  {
    icon: 'clapperboard',
    areaKey: 'living_room',
    lastRun: { id: '00000000-0000-4000-8000-0000000000f1', time: new Date(), result: 'applied' },
  },
);

/** One that names a lamp and a room the house no longer has. */
export const GUESTS = aScene('d2', 'Guests', [
  [one('light.floor_lamp'), ON, ['level', { command: 'set_level', level: 70 }]],
  [one('light.guest_room'), ON, ['level', { command: 'set_level', level: 50 }]],
  [{ kind: 'area', areaKey: 'cellar', domain: 'light', exclude: [] }, OFF],
  [one('light.kitchen_counter'), ON],
  [one('lock.front_door'), ['lock', { command: 'lock' }]],
]);

/** The scenes of the house. */
export const SCENES: readonly SceneView[] = [MOVIE_NIGHT, GUESTS];

/**
 * How sending some members went: every entity answers but those named, and one that cannot be
 * reached.
 *
 * @param members - The scene's members.
 * @param only - The keys of those sent; all when not given.
 * @param silent - The entities that do not answer.
 * @param onFailure - What a failure does to the rest.
 * @returns The outcome.
 */
export function outcomeOf(
  members: readonly SceneMember[],
  only?: readonly string[],
  silent: ReadonlySet<string> = new Set(),
  onFailure: SceneView['onFailure'] = 'partial',
): SceneOutcome {
  const sent = [...ownersOf(members, SCENE_HOUSE)].filter(
    ([, member]) => only === undefined || only.includes(sceneMemberKey(member.target)),
  );

  /**
   * Whether an entity does not answer.
   *
   * @param entityId - The entity.
   * @returns True for one named, or one that cannot be reached.
   */
  const isSilent = (entityId: string): boolean =>
    silent.has(entityId) ||
    SCENE_ENTITIES.find((entity) => entity.entityId === entityId)?.isAvailable === false;
  const failed = sent.filter(([entityId]) => isSilent(entityId)).length;
  const isPutBack = failed > 0 && onFailure === 'rollback';

  return {
    result:
      failed === 0
        ? 'applied'
        : isPutBack
          ? 'rolled_back'
          : failed === sent.length
            ? 'failed'
            : 'partial',
    durationMs: 800,
    entities: sent.map(([entityId, member]) => ({
      entityId,
      member: sceneMemberKey(member.target),
      ...(isSilent(entityId)
        ? { result: 'failed' as const, error: 'It did not answer within 5 s' }
        : { result: isPutBack ? ('rolled_back' as const) : ('ok' as const) }),
    })),
  };
}

/**
 * The times a scene was applied, one of each ending.
 *
 * @param scene - The scene.
 * @param now - The time now.
 * @returns The times, newest first.
 */
export function runsOf(scene: SceneView, now: number): SceneRun[] {
  const minutes = [12, 60 * 5, 60 * 26, 60 * 50, 60 * 75];

  return minutes.map((ago, index) => ({
    id: `00000000-0000-4000-8000-0000000000f${String(index + 1)}`,
    sceneId: scene.id,
    time: new Date(now - ago * 60_000),
    ...outcomeOf(
      scene.members,
      undefined,
      new Set(index === 1 ? ['light.kitchen_spots'] : index === 3 ? ['media_player.tv'] : []),
      index === 3 ? 'rollback' : 'partial',
    ),
    startedBy: { kind: index === 2 ? 'automation' : index === 4 ? 'alias' : 'manual' },
    startedByName: index === 4 ? null : index === 2 ? 'TV turns on after sunset' : 'Anna',
  }));
}

/**
 * Fills a cache with the house and its scenes.
 *
 * @param client - The cache.
 * @param scenes - The scenes.
 */
export function seedSceneHouse(client: QueryClient, scenes: readonly SceneView[] = SCENES): void {
  client.setQueryData(LIBRARY_QUERY_KEYS.areas, SCENE_AREAS);
  client.setQueryData(LIBRARY_QUERY_KEYS.devices, SCENE_DEVICES);
  client.setQueryData(LIBRARY_QUERY_KEYS.entities, SCENE_ENTITIES);
  client.setQueryData(LIBRARY_QUERY_KEYS.tags, SCENE_TAGS);
  client.setQueryData(LIBRARY_QUERY_KEYS.automations, []);
  client.setQueryData(LIBRARY_QUERY_KEYS.scenes, scenes);
  client.setQueryData(SETTINGS_QUERY_KEYS.server, {
    items: [{ key: 'system.developer_mode', value: true }],
  });

  for (const scene of scenes) {
    client.setQueryData([...LIBRARY_QUERY_KEYS.scenes, scene.id], scene);
    client.setQueryData([...LIBRARY_QUERY_KEYS.scenes, scene.id, 'runs'], {
      pages: [{ items: scene === MOVIE_NIGHT ? runsOf(scene, Date.now()) : [] }],
      pageParams: [undefined],
    });
  }
}
