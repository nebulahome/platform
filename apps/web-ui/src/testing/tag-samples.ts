/**
 * The tag mockups' sample tags, for the gallery: the "few" set (ten tags, three of them empty and
 * one carried by a role), and a small house of devices and entities that carry them.
 */
import type { QueryClient } from '@tanstack/react-query';

import {
  entityIdSchema,
  type AreaView,
  type DeviceView,
  type EntityView,
  type IntegrationVendorView,
  type RoleView,
  type TagView,
} from '@nebulahome/contracts';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { SETTINGS_QUERY_KEYS } from '@/settings/api';
import { aDevice, anArea, anEntity, aVendor } from '@/testing/fixtures';

/**
 * A sample tag.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param color - Its colour.
 * @param icon - Its icon, or null.
 * @param deviceCount - How many devices carry it.
 * @param entityCount - How many entities carry it.
 * @returns The tag.
 */
function sample(
  id: string,
  name: string,
  color: TagView['color'],
  icon: string | null,
  deviceCount: number,
  entityCount: number,
): TagView {
  return {
    id,
    key: name.toLowerCase().replaceAll(' ', '_'),
    name,
    color,
    icon,
    deviceCount,
    entityCount,
  };
}

/** Esterno, the first of the "few" set. */
export const ESTERNO_TAG = sample('t1', 'Esterno', 'green', 'trees', 4, 1);

/** The "few" set. */
export const FEW_TAGS: readonly TagView[] = [
  ESTERNO_TAG,
  sample('t2', 'Batteria', 'amber', 'battery-medium', 6, 4),
  sample('t3', 'Luci notte', 'indigo', 'moon', 3, 0),
  sample('t4', 'Consumi', 'orange', 'zap', 0, 4),
  sample('t5', 'Sicurezza', 'red', 'shield', 4, 1),
  sample('t6', 'Vacanza', 'cyan', 'plane', 5, 0),
  sample('t7', 'Clima', 'teal', 'thermometer', 2, 3),
  sample('t8', 'Ospiti', 'pink', 'users', 4, 0),
  sample('t9', 'aaa', 'red', null, 0, 0),
  sample('t10', 'Natale', 'yellow', 'gift', 0, 0),
];

/** The sample house's areas: two floors, five rooms. */
export const TAG_SAMPLE_AREAS: readonly AreaView[] = [
  anArea('casa', 'house', null, { name: 'Casa' }),
  anArea('piano_terra', 'floor', 'casa', { name: 'Piano Terra', level: 0 }),
  anArea('primo_piano', 'floor', 'casa', { name: 'Primo Piano', level: 1 }),
  anArea('cucina', 'room', 'piano_terra', { name: 'Cucina', sortOrder: 0 }),
  anArea('soggiorno', 'room', 'piano_terra', { name: 'Soggiorno', sortOrder: 1 }),
  anArea('giardino', 'room', 'piano_terra', { name: 'Giardino', sortOrder: 2 }),
  anArea('camera', 'room', 'primo_piano', { name: 'Camera', sortOrder: 0 }),
  anArea('bagno', 'room', 'primo_piano', { name: 'Bagno', sortOrder: 1 }),
];

/** One sample entity of a device: `[domain, suffix, name, icon, tag ids]`. */
type EntitySample = readonly [string, string, string, string, readonly string[]];

/** One sample device: `[id, name, icon, vendor, room, tag ids, entities]`. */
type DeviceSample = readonly [
  string,
  string,
  string,
  string,
  string | null,
  readonly string[],
  readonly EntitySample[],
];

/** The sample house's devices and their entities, the tag mockup's "few" house cut down. */
const DEVICE_SAMPLES: readonly DeviceSample[] = [
  [
    'luce-giardino',
    'Luce giardino',
    'lightbulb',
    'shelly',
    'giardino',
    ['t1', 't3'],
    [['light', '', 'Light', 'lightbulb', []]],
  ],
  [
    'irrigazione',
    'Irrigazione',
    'droplets',
    'shelly',
    'giardino',
    ['t1'],
    [['switch', '', 'Switch', 'droplets', []]],
  ],
  ['telecamera', 'Telecamera ingresso', 'cctv', 'onvif', 'giardino', ['t1', 't5'], []],
  [
    'sensore-porta',
    'Sensore porta',
    'door-closed',
    'shelly',
    'soggiorno',
    ['t2', 't5'],
    [
      ['binary_sensor', '', 'Contact', 'door-closed', []],
      ['sensor', 'batteria', 'Battery', 'battery-medium', ['t2']],
    ],
  ],
  [
    'sensore-movimento',
    'Sensore movimento',
    'footprints',
    'shelly',
    'soggiorno',
    ['t2', 't5'],
    [
      ['binary_sensor', '', 'Motion', 'footprints', []],
      ['sensor', 'batteria', 'Battery', 'battery-medium', ['t2']],
    ],
  ],
  ['tv-soggiorno', 'TV soggiorno', 'tv', 'shelly', 'soggiorno', ['t6'], []],
  [
    'termometro-cucina',
    'Termometro cucina',
    'thermometer',
    'esphome',
    'cucina',
    ['t2'],
    [
      ['sensor', 'temperatura', 'Temperature', 'thermometer', ['t7']],
      ['sensor', 'umidita', 'Humidity', 'droplets', ['t7']],
      ['sensor', 'batteria', 'Battery', 'battery-medium', ['t2']],
    ],
  ],
  [
    'lampada-comodino',
    'Lampada comodino',
    'lamp',
    'shelly',
    'camera',
    ['t3', 't6', 't8'],
    [['light', '', 'Light', 'lamp', []]],
  ],
  [
    'termometro-camera',
    'Termometro camera',
    'thermometer',
    'esphome',
    'camera',
    ['t2', 't7'],
    [
      ['sensor', 'temperatura', 'Temperature', 'thermometer', []],
      ['sensor', 'batteria', 'Battery', 'battery-medium', ['t2']],
    ],
  ],
  [
    'sensore-finestra',
    'Sensore finestra',
    'app-window',
    'shelly',
    'camera',
    ['t2', 't5'],
    [
      ['binary_sensor', '', 'Contact', 'app-window', []],
      ['sensor', 'batteria', 'Battery', 'battery-medium', ['t2']],
    ],
  ],
  [
    'presa-lavatrice',
    'Presa lavatrice',
    'plug',
    'shelly',
    'bagno',
    [],
    [
      ['switch', '', 'Switch', 'plug', []],
      ['sensor', 'potenza', 'Power', 'zap', ['t4']],
      ['sensor', 'energia', 'Energy', 'zap', ['t4']],
    ],
  ],
  [
    'valvola-termo',
    'Valvola termosifone',
    'heater',
    'shelly',
    null,
    ['t2'],
    [['sensor', 'batteria', 'Battery', 'battery-medium', ['t2']]],
  ],
];

/**
 * An address from a device's name and a suffix: `sensor.termometro_cucina_batteria`.
 *
 * @param domain - The domain.
 * @param device - The device's name.
 * @param suffix - What follows it, or nothing.
 * @returns The address.
 */
function addressOf(domain: string, device: string, suffix: string): string {
  const slug = device.toLowerCase().replaceAll(' ', '_');

  return `${domain}.${slug}${suffix === '' ? '' : `_${suffix}`}`;
}

/** The sample house's devices. */
export const TAG_SAMPLE_DEVICES: readonly DeviceView[] = DEVICE_SAMPLES.map(
  ([id, name, icon, vendorId, areaId, tagIds, entities]) =>
    aDevice({
      id,
      name,
      icon,
      vendorId,
      areaId,
      tagIds: [...tagIds],
      entityIds: entities.map(([domain, suffix]) =>
        entityIdSchema.parse(addressOf(domain, name, suffix)),
      ),
    }),
);

/** The sample house's entities. */
export const TAG_SAMPLE_ENTITIES: readonly EntityView[] = DEVICE_SAMPLES.flatMap(
  ([id, deviceName, , , , , entities]) =>
    entities.map(([domain, suffix, name, icon, tagIds]) =>
      anEntity({
        entityId: addressOf(domain, deviceName, suffix),
        name,
        icon,
        source: id,
        deviceClass: suffix === 'temperatura' ? 'temperature' : null,
        tagIds: [...tagIds],
      }),
    ),
);

/** The sample house's integrations, for "Light · Shelly". */
export const TAG_SAMPLE_VENDORS: readonly IntegrationVendorView[] = [
  aVendor(),
  aVendor({ id: 'esphome', name: 'ESPHome' }),
  aVendor({ id: 'onvif', name: 'ONVIF' }),
];

/** A role that grants only what carries Ospiti. */
export const OSPITI_ROLE: RoleView = {
  id: '00000000-0000-4000-8000-0000000000a1',
  key: 'ospiti',
  name: 'Ospiti',
  description: '',
  icon: null,
  isBuiltin: false,
  sortOrder: 10,
  permissions: [{ key: 'entity:control', scope: 'tag.ospiti', effect: 'allow' }],
  userCount: 1,
};

/** The "few" tags, each counting what carries it in the sample house. */
export const TAG_SAMPLE_TAGS: readonly TagView[] = FEW_TAGS.map((tag) => ({
  ...tag,
  deviceCount: TAG_SAMPLE_DEVICES.filter((device) => device.tagIds.includes(tag.id)).length,
  entityCount: TAG_SAMPLE_ENTITIES.filter((entity) => entity.tagIds.includes(tag.id)).length,
}));

/**
 * Fills a cache with the sample house, so the Tags page reads it without a hub.
 *
 * @param cache - The cache.
 * @param tags - The tags it lists; the "few" set counted in the house by default.
 * @returns The same cache.
 */
export function seedTagSamples(
  cache: QueryClient,
  tags: readonly TagView[] = TAG_SAMPLE_TAGS,
): QueryClient {
  cache.setQueryData(LIBRARY_QUERY_KEYS.tags, tags);
  cache.setQueryData(LIBRARY_QUERY_KEYS.devices, TAG_SAMPLE_DEVICES);
  cache.setQueryData(LIBRARY_QUERY_KEYS.entities, TAG_SAMPLE_ENTITIES);
  cache.setQueryData(LIBRARY_QUERY_KEYS.areas, TAG_SAMPLE_AREAS);
  cache.setQueryData(LIBRARY_QUERY_KEYS.vendors, TAG_SAMPLE_VENDORS);
  cache.setQueryData(SETTINGS_QUERY_KEYS.roles, [OSPITI_ROLE]);

  return cache;
}
