/**
 * The areas mockups' sample house, for the gallery and the tests: Casa on two floors (Piano Terra
 * and Secondo Piano, each with a Bagno), its devices - six of them in no room - and a taller house
 * whose floors fill a list.
 */
import type { QueryClient } from '@tanstack/react-query';

import type {
  AreaView,
  DeviceView,
  EntityView,
  IntegrationVendorView,
} from '@nebulahome/contracts';

import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { aDevice, anArea, anEntity, aVendor } from '@/testing/fixtures';

/** The sample house's areas: two floors, five rooms, two of them called Bagno. */
export const AREA_SAMPLE_AREAS: readonly AreaView[] = [
  anArea('casa', 'house', null, {
    name: 'Casa',
    icon: 'house',
    latitude: 45.3452,
    longitude: 10.7368,
    radius: 250,
  }),
  anArea('piano_terra', 'floor', 'casa', { name: 'Piano Terra', level: 0 }),
  anArea('secondo_piano', 'floor', 'casa', { name: 'Secondo Piano', level: 1 }),
  anArea('cucina', 'room', 'piano_terra', {
    name: 'Cucina',
    icon: 'cooking-pot',
    sortOrder: 10,
    deviceCount: 4,
  }),
  anArea('bagno', 'room', 'piano_terra', {
    name: 'Bagno',
    icon: 'bath',
    sortOrder: 20,
    deviceCount: 1,
  }),
  anArea('sala', 'room', 'piano_terra', {
    name: 'Sala',
    icon: 'sofa',
    sortOrder: 30,
    deviceCount: 14,
  }),
  anArea('camera', 'room', 'secondo_piano', {
    name: 'Camera',
    icon: 'bed-double',
    sortOrder: 10,
    deviceCount: 3,
  }),
  anArea('bagno_2', 'room', 'secondo_piano', { name: 'Bagno', icon: 'bath', sortOrder: 20 }),
];

/** A house of six floors and a few more rooms: lists that scroll, recents that show. */
export const TALL_AREA_SAMPLES: readonly AreaView[] = [
  ...AREA_SAMPLE_AREAS,
  anArea('cantina', 'floor', 'casa', { name: 'Cantina', level: -1 }),
  anArea('terzo_piano', 'floor', 'casa', { name: 'Terzo Piano', level: 2 }),
  anArea('quarto_piano', 'floor', 'casa', { name: 'Quarto Piano', level: 3 }),
  anArea('mansarda', 'floor', 'casa', { name: 'Mansarda', level: 4 }),
  anArea('studio', 'room', 'terzo_piano', { name: 'Studio', icon: 'briefcase', deviceCount: 2 }),
  anArea('lavanderia', 'room', 'cantina', { name: 'Lavanderia', icon: 'washing-machine' }),
  anArea('garage', 'room', 'cantina', { name: 'Garage', icon: 'car', color: 'blue' }),
];

/** What a sample device is, by the entities it gets. */
type SampleKind = 'light' | 'switch' | 'climate' | 'cover' | 'media' | 'sensor' | 'other';

/** One sample device: `[id, name, icon, vendor, room, kind, on or the climate it reads]`. */
type DeviceSample = readonly [
  string,
  string,
  string,
  string,
  string | null,
  SampleKind,
  (boolean | readonly [number, number])?,
];

/** The mockup's devices, by room; the last six are in no room. */
const DEVICE_SAMPLES: readonly DeviceSample[] = [
  ['luce-cucina', 'Luce cucina', 'lightbulb', 'shelly', 'cucina', 'light', true],
  ['presa-forno', 'Presa forno', 'plug', 'shelly', 'cucina', 'switch', false],
  [
    'termometro-cucina',
    'Termometro cucina',
    'thermometer',
    'matter',
    'cucina',
    'climate',
    [22.4, 48],
  ],
  ['tapparella-cucina', 'Tapparella cucina', 'blinds', 'switchbot', 'cucina', 'cover'],
  ['sensore-bagno', 'Sensore bagno', 'droplets', 'switchbot', 'bagno', 'sensor'],
  ['lampada-sala', 'Lampada sala', 'lamp', 'shelly', 'sala', 'light', true],
  ['faretti-sala', 'Faretti sala', 'lightbulb', 'matter', 'sala', 'light'],
  ['striscia-led', 'Striscia LED', 'lightbulb', 'esphome', 'sala', 'light', true],
  ['applique', 'Applique', 'lamp', 'matter', 'sala', 'light'],
  ['lampadina-lettura', 'Lampadina lettura', 'lightbulb', 'matter', 'sala', 'light'],
  ['termostato-sala', 'Termometro sala', 'thermometer', 'matter', 'sala', 'climate', [21.4, 51]],
  ['tapparella-sala', 'Tapparella sala', 'blinds', 'shelly', 'sala', 'cover'],
  ['tenda', 'Tenda', 'blinds', 'shelly', 'sala', 'cover'],
  ['tv', 'TV', 'tv', 'broadlink', 'sala', 'media', true],
  ['soundbar', 'Soundbar', 'speaker', 'esphome', 'sala', 'media'],
  ['sensore-porta', 'Sensore porta', 'door-closed', 'switchbot', 'sala', 'sensor'],
  ['sensore-movimento', 'Sensore movimento', 'footprints', 'switchbot', 'sala', 'sensor'],
  ['presa-tv', 'Presa TV', 'plug', 'shelly', 'sala', 'switch', true],
  ['presa-lampada', 'Presa lampada', 'plug', 'shelly', 'sala', 'switch'],
  ['lampada-comodino', 'Lampada comodino', 'lamp', 'matter', 'camera', 'light'],
  ['tapparella-camera', 'Tapparella camera', 'blinds', 'shelly', 'camera', 'cover'],
  [
    'termometro-camera',
    'Termometro camera',
    'thermometer',
    'switchbot',
    'camera',
    'climate',
    [19.8, 55],
  ],
  ['shelly-ingresso', 'Shelly ingresso', 'toggle-right', 'shelly', null, 'switch'],
  ['router', 'Router', 'router', 'esphome', null, 'other'],
  ['inverter', 'Inverter SolaX', 'sun', 'solax', null, 'other'],
  ['stampante', 'Stampante X1 Carbon', 'printer', 'bambulab', null, 'other'],
  ['ups-studio', 'UPS studio', 'battery-charging', 'nut', null, 'switch', true],
  ['telecamera', 'Telecamera cortile', 'cctv', 'onvif', null, 'other'],
];

/**
 * The entities a sample device gets.
 *
 * @param sample - The device.
 * @returns Its entities.
 */
function entitiesOf(sample: DeviceSample): EntityView[] {
  const [id, name, icon, , room, kind, state] = sample;
  const slug = id.replaceAll('-', '_');
  const common = { name, icon, source: id, areaKey: room, areaName: room };
  const isOn = state === true;

  switch (kind) {
    case 'light':
    case 'switch': {
      return [
        anEntity({
          ...common,
          entityId: `${kind}.${slug}`,
          state: { on_off: { isOn } },
        }),
      ];
    }
    case 'climate': {
      const [temperature, humidity] = typeof state === 'object' ? state : [20, 50];

      return [
        anEntity({
          ...common,
          entityId: `sensor.${slug}_temperature`,
          deviceClass: 'temperature',
          capabilities: [{ capability: 'sensor_numeric', params: {} }],
          state: { sensor_numeric: { value: temperature } },
        }),
        anEntity({
          ...common,
          entityId: `sensor.${slug}_humidity`,
          deviceClass: 'humidity',
          capabilities: [{ capability: 'sensor_numeric', params: {} }],
          state: { sensor_numeric: { value: humidity } },
        }),
      ];
    }
    case 'cover': {
      return [
        anEntity({
          ...common,
          entityId: `cover.${slug}`,
          capabilities: [{ capability: 'cover', params: {} }],
          state: { cover: { position: 0, motion: 'stopped' } },
        }),
      ];
    }
    case 'media': {
      return [
        anEntity({
          ...common,
          entityId: `media_player.${slug}`,
          capabilities: [{ capability: 'media_player', params: {} }],
          state: {
            media_player: { playback: isOn ? 'playing' : 'idle', volume: 20, isMuted: false },
          },
        }),
      ];
    }
    case 'sensor': {
      return [
        anEntity({
          ...common,
          entityId: `binary_sensor.${slug}`,
          capabilities: [{ capability: 'sensor_binary', params: {} }],
          state: { sensor_binary: { isOn: false } },
        }),
      ];
    }
    default: {
      return [];
    }
  }
}

/** The sample house's devices. */
export const AREA_SAMPLE_DEVICES: readonly DeviceView[] = DEVICE_SAMPLES.map(
  ([id, name, icon, vendorId, room], index) =>
    aDevice({
      id,
      name,
      icon,
      vendorId,
      areaId: room,
      areaKey: room,
      areaName: AREA_SAMPLE_AREAS.find((area) => area.id === room)?.name ?? null,
      createdAt: new Date(Date.UTC(2026, 10, 1 + index)),
    }),
);

/** The sample house's entities. */
export const AREA_SAMPLE_ENTITIES: readonly EntityView[] = DEVICE_SAMPLES.flatMap(entitiesOf);

/** The integrations the sample devices belong to. */
export const AREA_SAMPLE_VENDORS: readonly IntegrationVendorView[] = [
  aVendor(),
  aVendor({ id: 'matter', name: 'Matter' }),
  aVendor({ id: 'switchbot', name: 'SwitchBot' }),
  aVendor({ id: 'esphome', name: 'ESPHome' }),
  aVendor({ id: 'broadlink', name: 'Broadlink' }),
  aVendor({ id: 'solax', name: 'SolaX' }),
  aVendor({ id: 'bambulab', name: 'Bambu Lab' }),
  aVendor({ id: 'nut', name: 'NUT' }),
  aVendor({ id: 'onvif', name: 'ONVIF' }),
];

/**
 * Fills a cache with the sample house, so the Areas page reads it without a hub.
 *
 * @param cache - The cache.
 * @param areas - The house's areas; the sample house by default.
 * @param devices - Its devices; the sample house's by default.
 * @returns The same cache.
 */
export function seedAreaSamples(
  cache: QueryClient,
  areas: readonly AreaView[] = AREA_SAMPLE_AREAS,
  devices: readonly DeviceView[] = AREA_SAMPLE_DEVICES,
): QueryClient {
  cache.setQueryData(LIBRARY_QUERY_KEYS.areas, areas);
  cache.setQueryData(LIBRARY_QUERY_KEYS.devices, devices);
  cache.setQueryData(LIBRARY_QUERY_KEYS.entities, AREA_SAMPLE_ENTITIES);
  cache.setQueryData(LIBRARY_QUERY_KEYS.vendors, AREA_SAMPLE_VENDORS);
  cache.setQueryData([...LIBRARY_QUERY_KEYS.tiles, 'casa'], { cached: 10, total: 10 });

  return cache;
}
