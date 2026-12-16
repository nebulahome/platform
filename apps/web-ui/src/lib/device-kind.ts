/**
 * What kind of thing a device is - a light, a plug, a thermometer - read from its entities, since a
 * device has no kind of its own: the Areas and Tags dialogs group devices by it ("Lights") and name
 * each with it ("Light · Shelly"). The first rule that fits wins, so a plug that also measures its
 * power is a plug, and a sensor of temperature or humidity is climate rather than any sensor.
 */
import type { EntityView } from '@nebulahome/contracts';

import { defineMessage, type Message } from '@/i18n/messages';

/** The groups a device can fall in. */
export type DeviceGroup = 'light' | 'climate' | 'cover' | 'media' | 'power' | 'sensor' | 'other';

/** Display order of the groups. */
export const DEVICE_GROUPS: readonly DeviceGroup[] = [
  'light',
  'climate',
  'cover',
  'media',
  'power',
  'sensor',
  'other',
];

/** Sensor classes that make a device climate rather than any sensor. */
const CLIMATE_CLASSES = new Set(['temperature', 'humidity']);

/**
 * The group a device falls in, from its entities.
 *
 * @param entities - Its entities' domains and classes.
 * @returns The first group that fits: light, climate, cover, media, power, sensor, else other.
 */
export function deviceGroupOf(
  entities: readonly Pick<EntityView, 'domain' | 'deviceClass'>[],
): DeviceGroup {
  /**
   * Whether any of its entities is of a domain.
   *
   * @param domain - The domain.
   * @returns True when one is.
   */
  const has = (domain: string): boolean => entities.some((entity) => entity.domain === domain);

  if (has('light')) {
    return 'light';
  }

  if (
    has('climate') ||
    entities.some(
      (entity) =>
        entity.domain === 'sensor' &&
        entity.deviceClass !== null &&
        CLIMATE_CLASSES.has(entity.deviceClass),
    )
  ) {
    return 'climate';
  }

  if (has('cover')) {
    return 'cover';
  }

  if (has('media_player')) {
    return 'media';
  }

  if (has('switch')) {
    return 'power';
  }

  return has('sensor') || has('binary_sensor') ? 'sensor' : 'other';
}

/** Plural heading: Lights, Climate, Covers, Media, Plugs and switches, Sensors, Other. */
export const DEVICE_GROUP_TITLES: Record<DeviceGroup, Message> = {
  light: defineMessage('deviceKind.groups.light', 'Lights'),
  climate: defineMessage('deviceKind.groups.climate', 'Climate'),
  cover: defineMessage('deviceKind.groups.cover', 'Covers'),
  media: defineMessage('deviceKind.groups.media', 'Media'),
  power: defineMessage('deviceKind.groups.power', 'Plugs and switches'),
  sensor: defineMessage('deviceKind.groups.sensor', 'Sensors'),
  other: defineMessage('deviceKind.groups.other', 'Other'),
};

/** Singular kind: Light, Climate sensor, Cover, Media player, Plug or switch, Sensor, Device. */
export const DEVICE_KIND_NAMES: Record<DeviceGroup, Message> = {
  light: defineMessage('deviceKind.names.light', 'Light'),
  climate: defineMessage('deviceKind.names.climate', 'Climate sensor'),
  cover: defineMessage('deviceKind.names.cover', 'Cover'),
  media: defineMessage('deviceKind.names.media', 'Media player'),
  power: defineMessage('deviceKind.names.power', 'Plug or switch'),
  sensor: defineMessage('deviceKind.names.sensor', 'Sensor'),
  other: defineMessage('deviceKind.names.other', 'Device'),
};
