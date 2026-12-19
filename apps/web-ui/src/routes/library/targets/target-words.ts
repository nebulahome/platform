/**
 * Human words and icons for target domains, counts, and short target labels, plus the icons used
 * by the target picker's kind dropdown.
 *
 * Domain order matches the binding tie-break order for automatic domain selection.
 */
import type { Target, TargetChoice, TargetDomain } from '@nebulahome/contracts';
import type { UiIconId } from '@nebulahome/ui';

import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import type { EntityFamily } from '@/library/entity-kind';

/** Display metadata for one target domain. */
export type DomainWordsEntry = {
  readonly icon: UiIconId;
  readonly label: Message;
  readonly nounOne: Message;
  readonly nounOther: Message;
};

/**
 * Binding order of target domains, used to break ties when picking a default domain for a group.
 */
export const DOMAIN_ORDER = [
  'light',
  'switch',
  'cover',
  'lock',
  'climate',
  'fan',
  'media_player',
  'sensor',
  'binary_sensor',
  'camera',
  'button',
  'event',
  'vacuum',
  'lawn_mower',
  'select',
  'number',
  'time',
  'calendar',
  'update',
  'device_tracker',
  'geo_location',
  'image',
  'custom',
] as const satisfies readonly TargetDomain[];

/** Icon, plural label, and singular/plural nouns for every target domain. */
export const DOMAIN_WORDS: Readonly<Record<TargetDomain, DomainWordsEntry>> = {
  light: {
    icon: 'lightbulb',
    label: defineMessage('targets.domain.light.label', 'Lights'),
    nounOne: defineMessage('targets.domain.light.nounOne', 'light'),
    nounOther: defineMessage('targets.domain.light.nounOther', 'lights'),
  },
  switch: {
    icon: 'plug',
    label: defineMessage('targets.domain.switch.label', 'Switches'),
    nounOne: defineMessage('targets.domain.switch.nounOne', 'switch'),
    nounOther: defineMessage('targets.domain.switch.nounOther', 'switches'),
  },
  cover: {
    icon: 'blinds',
    label: defineMessage('targets.domain.cover.label', 'Covers'),
    nounOne: defineMessage('targets.domain.cover.nounOne', 'cover'),
    nounOther: defineMessage('targets.domain.cover.nounOther', 'covers'),
  },
  lock: {
    icon: 'lock',
    label: defineMessage('targets.domain.lock.label', 'Locks'),
    nounOne: defineMessage('targets.domain.lock.nounOne', 'lock'),
    nounOther: defineMessage('targets.domain.lock.nounOther', 'locks'),
  },
  climate: {
    icon: 'flame',
    label: defineMessage('targets.domain.climate.label', 'Climate'),
    nounOne: defineMessage('targets.domain.climate.nounOne', 'thermostat'),
    nounOther: defineMessage('targets.domain.climate.nounOther', 'thermostats'),
  },
  fan: {
    icon: 'fan',
    label: defineMessage('targets.domain.fan.label', 'Fans'),
    nounOne: defineMessage('targets.domain.fan.nounOne', 'fan'),
    nounOther: defineMessage('targets.domain.fan.nounOther', 'fans'),
  },
  media_player: {
    icon: 'tv',
    label: defineMessage('targets.domain.media_player.label', 'Media players'),
    nounOne: defineMessage('targets.domain.media_player.nounOne', 'media player'),
    nounOther: defineMessage('targets.domain.media_player.nounOther', 'media players'),
  },
  sensor: {
    icon: 'gauge',
    label: defineMessage('targets.domain.sensor.label', 'Sensors'),
    nounOne: defineMessage('targets.domain.sensor.nounOne', 'sensor'),
    nounOther: defineMessage('targets.domain.sensor.nounOther', 'sensors'),
  },
  binary_sensor: {
    icon: 'circle-dot',
    label: defineMessage('targets.domain.binary_sensor.label', 'Binary sensors'),
    nounOne: defineMessage('targets.domain.binary_sensor.nounOne', 'binary sensor'),
    nounOther: defineMessage('targets.domain.binary_sensor.nounOther', 'binary sensors'),
  },
  camera: {
    icon: 'cctv',
    label: defineMessage('targets.domain.camera.label', 'Cameras'),
    nounOne: defineMessage('targets.domain.camera.nounOne', 'camera'),
    nounOther: defineMessage('targets.domain.camera.nounOther', 'cameras'),
  },
  button: {
    icon: 'pointer',
    label: defineMessage('targets.domain.button.label', 'Buttons'),
    nounOne: defineMessage('targets.domain.button.nounOne', 'button'),
    nounOther: defineMessage('targets.domain.button.nounOther', 'buttons'),
  },
  event: {
    icon: 'radio-tower',
    label: defineMessage('targets.domain.event.label', 'Events'),
    nounOne: defineMessage('targets.domain.event.nounOne', 'event entity'),
    nounOther: defineMessage('targets.domain.event.nounOther', 'event entities'),
  },
  vacuum: {
    icon: 'bot',
    label: defineMessage('targets.domain.vacuum.label', 'Vacuums'),
    nounOne: defineMessage('targets.domain.vacuum.nounOne', 'vacuum'),
    nounOther: defineMessage('targets.domain.vacuum.nounOther', 'vacuums'),
  },
  lawn_mower: {
    icon: 'sprout',
    label: defineMessage('targets.domain.lawn_mower.label', 'Lawn mowers'),
    nounOne: defineMessage('targets.domain.lawn_mower.nounOne', 'lawn mower'),
    nounOther: defineMessage('targets.domain.lawn_mower.nounOther', 'lawn mowers'),
  },
  select: {
    icon: 'list',
    label: defineMessage('targets.domain.select.label', 'Selects'),
    nounOne: defineMessage('targets.domain.select.nounOne', 'select'),
    nounOther: defineMessage('targets.domain.select.nounOther', 'selects'),
  },
  number: {
    icon: 'hash',
    label: defineMessage('targets.domain.number.label', 'Numbers'),
    nounOne: defineMessage('targets.domain.number.nounOne', 'number'),
    nounOther: defineMessage('targets.domain.number.nounOther', 'numbers'),
  },
  time: {
    icon: 'clock',
    label: defineMessage('targets.domain.time.label', 'Times'),
    nounOne: defineMessage('targets.domain.time.nounOne', 'time'),
    nounOther: defineMessage('targets.domain.time.nounOther', 'times'),
  },
  calendar: {
    icon: 'calendar',
    label: defineMessage('targets.domain.calendar.label', 'Calendars'),
    nounOne: defineMessage('targets.domain.calendar.nounOne', 'calendar'),
    nounOther: defineMessage('targets.domain.calendar.nounOther', 'calendars'),
  },
  update: {
    icon: 'download',
    label: defineMessage('targets.domain.update.label', 'Updates'),
    nounOne: defineMessage('targets.domain.update.nounOne', 'update'),
    nounOther: defineMessage('targets.domain.update.nounOther', 'updates'),
  },
  device_tracker: {
    icon: 'map-pin',
    label: defineMessage('targets.domain.device_tracker.label', 'Trackers'),
    nounOne: defineMessage('targets.domain.device_tracker.nounOne', 'tracker'),
    nounOther: defineMessage('targets.domain.device_tracker.nounOther', 'trackers'),
  },
  geo_location: {
    icon: 'locate',
    label: defineMessage('targets.domain.geo_location.label', 'Locations'),
    nounOne: defineMessage('targets.domain.geo_location.nounOne', 'location'),
    nounOther: defineMessage('targets.domain.geo_location.nounOther', 'locations'),
  },
  image: {
    icon: 'image',
    label: defineMessage('targets.domain.image.label', 'Images'),
    nounOne: defineMessage('targets.domain.image.nounOne', 'image'),
    nounOther: defineMessage('targets.domain.image.nounOther', 'images'),
  },
  custom: {
    icon: 'puzzle',
    label: defineMessage('targets.domain.custom.label', 'Custom'),
    nounOne: defineMessage('targets.domain.custom.nounOne', 'custom entity'),
    nounOther: defineMessage('targets.domain.custom.nounOther', 'custom entities'),
  },
};

/** Icons shown beside each family in the target picker's Kind dropdown. */
export const FAMILY_ICONS: Readonly<Record<EntityFamily, UiIconId>> = {
  lights: 'lightbulb',
  switches: 'plug',
  sensors: 'gauge',
  covers: 'blinds',
  climate: 'flame',
  locks: 'lock',
  media: 'tv',
  cameras: 'cctv',
  garden: 'sprout',
  aliases: 'sigma',
};

/**
 * Looks up a domain's metadata when it is one of {@link DOMAIN_WORDS}.
 *
 * @param domain - Effective domain string.
 * @returns The entry, or undefined for an unknown domain.
 */
function entryOf(domain: string): DomainWordsEntry | undefined {
  return Object.hasOwn(DOMAIN_WORDS, domain) ? DOMAIN_WORDS[domain as TargetDomain] : undefined;
}

/**
 * Returns the plural display label for a domain (for example `"Lights"`).
 *
 * @param domain - Effective domain string.
 * @returns The translated label, or a capitalised fallback for unknown domains.
 */
export function domainLabel(domain: string): string {
  const entry = entryOf(domain);

  if (entry !== undefined) {
    return text(entry.label);
  }

  return domain.charAt(0).toUpperCase() + domain.slice(1).replaceAll('_', ' ');
}

/**
 * Returns the UI icon id representing a domain.
 *
 * @param domain - Effective domain string.
 * @returns The registered icon id, or `'box'` for an unknown domain.
 */
export function domainIcon(domain: string): UiIconId {
  return entryOf(domain)?.icon ?? 'box';
}

/**
 * Returns the singular or plural noun for a domain (for example `"light"` / `"lights"`).
 *
 * @param domain - Effective domain string.
 * @param count - Member count deciding singular vs plural.
 * @returns The translated noun, or the lower-cased domain fallback for unknown domains.
 */
export function domainNoun(domain: string, count: number): string {
  const entry = entryOf(domain);

  if (entry !== undefined) {
    return text(count === 1 ? entry.nounOne : entry.nounOther);
  }

  return domain.replaceAll('_', ' ');
}

/**
 * Formats a member count with its domain noun, or as `"N entities"` when no domain is given.
 *
 * @param count - Number of members.
 * @param domain - Optional effective domain.
 * @returns The formatted phrase.
 */
export function countWords(count: number, domain?: string): string {
  if (domain === undefined || entryOf(domain) === undefined) {
    return translate('targets.field.count', {
      count,
      defaultValue_one: '{{count}} entity',
      defaultValue_other: '{{count}} entities',
    });
  }

  return `${String(count)} ${domainNoun(domain, count)}`;
}

/** Name lookup callbacks used by {@link targetShort}. */
export type TargetNames = {
  readonly entity: (entityId: string) => string | undefined;
  readonly area: (areaKey: string) => string | undefined;
  readonly tag: (tagKey: string) => string | undefined;
};

/**
 * Returns a short label naming a target: the entity name, `"N nouns"`, area name, or tag name.
 *
 * @param target - Target or picker choice.
 * @param names - Resolvers for entity, area, and tag display names.
 * @returns Short label for summaries and chips.
 */
export function targetShort(target: Target | TargetChoice, names: TargetNames): string {
  switch (target.kind) {
    case 'entity':
      return names.entity(target.entityId) ?? target.entityId;
    case 'entities':
      return countWords(target.entityIds.length, 'domain' in target ? target.domain : undefined);
    case 'area':
      return names.area(target.areaKey) ?? target.areaKey;
    case 'tag':
      return names.tag(target.tagKey) ?? target.tagKey;
  }
}
