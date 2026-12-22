/**
 * The things a Set entity block can set, one card each (Appendix B and C §11 of the tree editor's
 * plan): a lamp's power, its brightness, its colour; a thermostat's target, its mode; a robot's
 * rooms. A card is a capability and a group of its commands - Open / Close / Stop is one card,
 * Position another - and a block holds each card once, so it never sends a command twice.
 *
 * Which cards an entity offers is read from what it declares: the capability, and the device
 * limit the card needs (a white channel, a list of presets, a range of humidity). The words a
 * card shows - its header's value, and the block's sentence on the tree - are here too, so the
 * panel and the tree say the same thing.
 */
import {
  type CapabilityName,
  type CapabilityState,
  type CommandStep,
  type EntityView,
  type JsonObject,
  type JsonValue,
} from '@nebulahome/contracts';
import type { UiIconId } from '@nebulahome/ui';

import { numberFormat } from '@/i18n/formatters';
import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import { formatDuration } from '@/lib/duration';
import {
  hasCapability,
  isCommandable,
  miredsToKelvin,
  paramsOf,
  takesCommands,
} from '@/library/entity-control';
import { temperatureText, type ReadingText } from '@/library/reading-format';
import { clockOf, momentOf, wallOf } from '@/library/time-values';

/** Every card, in the order the "Add something to set" menu lists them. */
export const CARD_KEYS = [
  'power',
  'level',
  'color',
  'white',
  'ct',
  'effect',
  'cover',
  'position',
  'tilt',
  'lock',
  'target',
  'range',
  'hvac',
  'preset',
  'fanmode',
  'swing',
  'swingh',
  'humidity',
  'playback',
  'volume',
  'mute',
  'source',
  'sound',
  'shuffle',
  'repeat',
  'seek',
  'snapshot',
  'record',
  'motion',
  'press',
  'install',
  'mower',
  'vacuum',
  'rooms',
  'suction',
  'cmode',
  'water',
  'option',
  'number',
  'text',
  'tod',
  'date',
  'datetime',
  'fspeed',
  'fpreset',
  'osc',
  'dir',
  'custom',
  'helper',
] as const;

/** One card. */
export type CardKey = (typeof CARD_KEYS)[number];

/** What a card is. */
type CardDef = {
  readonly capability: CapabilityName;
  readonly label: Message;
  readonly icon: UiIconId;

  /** The commands it sends, one at a time; null for a package's own, which are its to name. */
  readonly commands: readonly string[] | null;

  /** The device limit it needs, by its name in the capability's params: a list with something in it, or true. */
  readonly needs: string | null;

  /** What it sends when added, before the entity's own limits adjust it. */
  readonly base: JsonObject;

  /** What it sets, in the "Add something to set" menu. */
  readonly line: Message;
};

/** The cards. */
const CARDS: Readonly<Record<CardKey, CardDef>> = {
  power: {
    capability: 'on_off',
    label: defineMessage('automationCards.power.label', 'Power'),
    icon: 'power',
    commands: ['turn_on', 'turn_off', 'toggle'],
    needs: null,
    base: { command: 'turn_on' },
    line: defineMessage('automationCards.power.line', 'Turn on, off or toggle'),
  },
  level: {
    capability: 'level',
    label: defineMessage('automationCards.level.label', 'Brightness'),
    icon: 'sun',
    commands: ['set_level'],
    needs: null,
    base: { command: 'set_level', level: 60 },
    line: defineMessage('automationCards.level.line', 'A level from 0 to 100 %'),
  },
  color: {
    capability: 'color_hs',
    label: defineMessage('automationCards.color.label', 'Colour'),
    icon: 'palette',
    commands: ['set_color'],
    needs: null,
    // Orange, the first warm one of the common lamp colours.
    base: { command: 'set_color', hue: 28, saturation: 88 },
    line: defineMessage('automationCards.color.line', 'A colour from the wheel'),
  },
  white: {
    capability: 'color_hs',
    label: defineMessage('automationCards.white.label', 'White channel'),
    icon: 'sun-medium',
    commands: ['set_white'],
    needs: 'hasWhiteChannel',
    base: { command: 'set_white', white: 80 },
    line: defineMessage('automationCards.white.line', 'The lamp’s white channel'),
  },
  ct: {
    capability: 'color_temp',
    label: defineMessage('automationCards.ct.label', 'Colour temperature'),
    icon: 'thermometer-sun',
    commands: ['set_color_temp'],
    needs: null,
    base: { command: 'set_color_temp', mireds: 370 },
    line: defineMessage('automationCards.ct.line', 'From warm to cool white'),
  },
  effect: {
    capability: 'effect',
    label: defineMessage('automationCards.effect.label', 'Effect'),
    icon: 'sparkles',
    commands: ['set_effect'],
    needs: 'effects',
    base: { command: 'set_effect', effect: null },
    line: defineMessage('automationCards.effect.line', 'One of the lamp’s effects'),
  },
  cover: {
    capability: 'cover',
    label: defineMessage('automationCards.cover.label', 'Open / close'),
    icon: 'blinds',
    commands: ['open', 'close', 'stop'],
    needs: null,
    base: { command: 'open' },
    line: defineMessage('automationCards.cover.line', 'Open, close or stop'),
  },
  position: {
    capability: 'cover',
    label: defineMessage('automationCards.position.label', 'Position'),
    icon: 'move-vertical',
    commands: ['set_position'],
    needs: 'hasPosition',
    base: { command: 'set_position', position: 50 },
    line: defineMessage('automationCards.position.line', 'How far open'),
  },
  tilt: {
    capability: 'cover',
    label: defineMessage('automationCards.tilt.label', 'Tilt'),
    icon: 'rotate-3d',
    commands: ['set_tilt'],
    needs: 'hasTilt',
    base: { command: 'set_tilt', tilt: 50 },
    line: defineMessage('automationCards.tilt.line', 'The angle of the slats'),
  },
  lock: {
    capability: 'lock',
    label: defineMessage('automationCards.lock.label', 'Lock'),
    icon: 'lock',
    commands: ['lock', 'unlock', 'open'],
    needs: null,
    base: { command: 'lock' },
    line: defineMessage('automationCards.lock.line', 'Lock, unlock or open'),
  },
  target: {
    capability: 'thermostat',
    label: defineMessage('automationCards.target.label', 'Target temperature'),
    icon: 'thermometer',
    commands: ['set_target'],
    needs: null,
    base: { command: 'set_target', temperature: 21 },
    line: defineMessage('automationCards.target.line', 'The temperature to reach'),
  },
  range: {
    capability: 'thermostat',
    label: defineMessage('automationCards.range.label', 'Target range'),
    icon: 'arrow-left-right',
    commands: ['set_target_range'],
    needs: 'hasTargetRange',
    base: { command: 'set_target_range', low: 19, high: 24 },
    line: defineMessage('automationCards.range.line', 'Heat below, cool above'),
  },
  hvac: {
    capability: 'thermostat',
    label: defineMessage('automationCards.hvac.label', 'Mode'),
    icon: 'flame',
    commands: ['set_mode'],
    needs: 'supportedModes',
    base: { command: 'set_mode', mode: 'heat' },
    line: defineMessage('automationCards.hvac.line', 'Heat, cool, auto…'),
  },
  preset: {
    capability: 'thermostat',
    label: defineMessage('automationCards.preset.label', 'Preset'),
    icon: 'bookmark',
    commands: ['set_preset'],
    needs: 'presets',
    base: { command: 'set_preset', preset: null },
    line: defineMessage('automationCards.preset.line', 'Eco, comfort, away…'),
  },
  fanmode: {
    capability: 'thermostat',
    label: defineMessage('automationCards.fanmode.label', 'Fan'),
    icon: 'fan',
    commands: ['set_fan_mode'],
    needs: 'fanModes',
    base: { command: 'set_fan_mode', fanMode: '' },
    line: defineMessage('automationCards.fanmode.line', 'Auto, low, medium, high'),
  },
  swing: {
    capability: 'thermostat',
    label: defineMessage('automationCards.swing.label', 'Swing'),
    icon: 'arrow-up-down',
    commands: ['set_swing'],
    needs: 'swingModes',
    base: { command: 'set_swing', swingMode: '' },
    line: defineMessage('automationCards.swing.line', 'Up and down'),
  },
  swingh: {
    capability: 'thermostat',
    label: defineMessage('automationCards.swingh.label', 'Horizontal swing'),
    icon: 'arrow-left-right',
    commands: ['set_swing_horizontal'],
    needs: 'swingHorizontalModes',
    base: { command: 'set_swing_horizontal', swingMode: '' },
    line: defineMessage('automationCards.swingh.line', 'Side to side'),
  },
  humidity: {
    capability: 'thermostat',
    label: defineMessage('automationCards.humidity.label', 'Target humidity'),
    icon: 'droplets',
    commands: ['set_humidity'],
    needs: 'hasTargetHumidity',
    base: { command: 'set_humidity', humidity: 45 },
    line: defineMessage('automationCards.humidity.line', 'The humidity to reach'),
  },
  playback: {
    capability: 'media_player',
    label: defineMessage('automationCards.playback.label', 'Playback'),
    icon: 'play',
    commands: ['play', 'pause', 'stop', 'next', 'previous'],
    needs: null,
    base: { command: 'play' },
    line: defineMessage('automationCards.playback.line', 'Play, pause, skip'),
  },
  volume: {
    capability: 'media_player',
    label: defineMessage('automationCards.volume.label', 'Volume'),
    icon: 'volume-2',
    commands: ['set_volume', 'volume_up', 'volume_down'],
    needs: 'hasVolume',
    base: { command: 'set_volume', volume: 30 },
    line: defineMessage('automationCards.volume.line', 'A level, or a step'),
  },
  mute: {
    capability: 'media_player',
    label: defineMessage('automationCards.mute.label', 'Mute'),
    icon: 'volume-x',
    commands: ['set_mute'],
    needs: 'hasVolume',
    base: { command: 'set_mute', isMuted: true },
    line: defineMessage('automationCards.mute.line', 'Mute or unmute'),
  },
  source: {
    capability: 'media_player',
    label: defineMessage('automationCards.source.label', 'Source'),
    icon: 'radio',
    commands: ['set_source'],
    needs: 'supportedSources',
    base: { command: 'set_source', source: '' },
    line: defineMessage('automationCards.source.line', 'Where the sound comes from'),
  },
  sound: {
    capability: 'media_player',
    label: defineMessage('automationCards.sound.label', 'Sound mode'),
    icon: 'audio-lines',
    commands: ['set_sound_mode'],
    needs: 'soundModes',
    base: { command: 'set_sound_mode', soundMode: '' },
    line: defineMessage('automationCards.sound.line', 'Music, movie, night…'),
  },
  shuffle: {
    capability: 'media_player',
    label: defineMessage('automationCards.shuffle.label', 'Shuffle'),
    icon: 'shuffle',
    commands: ['set_shuffle'],
    needs: 'hasShuffle',
    base: { command: 'set_shuffle', isShuffled: true },
    line: defineMessage('automationCards.shuffle.line', 'On or off'),
  },
  repeat: {
    capability: 'media_player',
    label: defineMessage('automationCards.repeat.label', 'Repeat'),
    icon: 'repeat',
    commands: ['set_repeat'],
    needs: 'hasRepeat',
    base: { command: 'set_repeat', repeat: 'all' },
    line: defineMessage('automationCards.repeat.line', 'Off, all or one'),
  },
  seek: {
    capability: 'media_player',
    label: defineMessage('automationCards.seek.label', 'Jump to'),
    icon: 'fast-forward',
    commands: ['seek'],
    needs: 'hasSeek',
    base: { command: 'seek', positionSeconds: 0 },
    line: defineMessage('automationCards.seek.line', 'A point in what is playing'),
  },
  snapshot: {
    capability: 'camera',
    label: defineMessage('automationCards.snapshot.label', 'Snapshot'),
    icon: 'camera',
    commands: ['snapshot'],
    needs: null,
    base: { command: 'snapshot' },
    line: defineMessage('automationCards.snapshot.line', 'A picture, now'),
  },
  record: {
    capability: 'camera',
    label: defineMessage('automationCards.record.label', 'Record'),
    icon: 'video',
    commands: ['record'],
    needs: null,
    base: { command: 'record', durationSeconds: 30 },
    line: defineMessage('automationCards.record.line', 'A clip of some seconds'),
  },
  motion: {
    capability: 'camera',
    label: defineMessage('automationCards.motion.label', 'Motion detection'),
    icon: 'scan-eye',
    commands: ['set_motion_detection'],
    needs: 'hasMotionDetection',
    base: { command: 'set_motion_detection', isOn: true },
    line: defineMessage('automationCards.motion.line', 'On or off'),
  },
  press: {
    capability: 'button',
    label: defineMessage('automationCards.press.label', 'Press'),
    icon: 'pointer',
    commands: ['press'],
    needs: null,
    base: { command: 'press' },
    line: defineMessage('automationCards.press.line', 'Press it'),
  },
  install: {
    capability: 'update',
    label: defineMessage('automationCards.install.label', 'Install'),
    icon: 'download',
    commands: ['install'],
    needs: null,
    base: { command: 'install' },
    line: defineMessage('automationCards.install.line', 'The latest version'),
  },
  mower: {
    capability: 'lawn_mower',
    label: defineMessage('automationCards.mower.label', 'Mower'),
    icon: 'tractor',
    commands: ['start', 'pause', 'stop', 'dock', 'resume'],
    needs: null,
    base: { command: 'start' },
    line: defineMessage('automationCards.mower.line', 'Start, pause, dock…'),
  },
  vacuum: {
    capability: 'vacuum',
    label: defineMessage('automationCards.vacuum.label', 'Vacuum'),
    icon: 'bot',
    commands: ['start', 'pause', 'stop', 'dock', 'locate', 'resume', 'clean_spot'],
    needs: null,
    base: { command: 'start' },
    line: defineMessage('automationCards.vacuum.line', 'Start, pause, dock…'),
  },
  rooms: {
    capability: 'vacuum',
    label: defineMessage('automationCards.rooms.label', 'Clean rooms'),
    icon: 'map',
    commands: ['clean_rooms'],
    needs: 'canCleanRooms',
    base: { command: 'clean_rooms', rooms: [] },
    line: defineMessage('automationCards.rooms.line', 'Some rooms of its map'),
  },
  suction: {
    capability: 'vacuum',
    label: defineMessage('automationCards.suction.label', 'Suction'),
    icon: 'wind',
    commands: ['set_fan_speed'],
    needs: 'fanSpeeds',
    base: { command: 'set_fan_speed', fanSpeed: '' },
    line: defineMessage('automationCards.suction.line', 'How strong'),
  },
  cmode: {
    capability: 'vacuum',
    label: defineMessage('automationCards.cmode.label', 'Clean mode'),
    icon: 'droplet',
    commands: ['set_clean_mode'],
    needs: 'cleanModes',
    base: { command: 'set_clean_mode', cleanMode: 'vacuum' },
    line: defineMessage('automationCards.cmode.line', 'Vacuum, mop or both'),
  },
  water: {
    capability: 'vacuum',
    label: defineMessage('automationCards.water.label', 'Water'),
    icon: 'droplets',
    commands: ['set_water_level'],
    needs: 'waterLevels',
    base: { command: 'set_water_level', waterLevel: '' },
    line: defineMessage('automationCards.water.line', 'How much water'),
  },
  option: {
    capability: 'select',
    label: defineMessage('automationCards.option.label', 'Option'),
    icon: 'list',
    commands: ['select_option'],
    needs: 'options',
    base: { command: 'select_option', option: '' },
    line: defineMessage('automationCards.option.line', 'One of its options'),
  },
  number: {
    capability: 'number',
    label: defineMessage('automationCards.number.label', 'Value'),
    icon: 'gauge',
    commands: ['set_value'],
    needs: null,
    base: { command: 'set_value', value: 0 },
    line: defineMessage('automationCards.number.line', 'A number in its range'),
  },
  text: {
    capability: 'sensor_text',
    label: defineMessage('automationCards.text.label', 'Text'),
    icon: 'type',
    commands: ['set_value'],
    needs: 'canSet',
    base: { command: 'set_value', value: '' },
    line: defineMessage('automationCards.text.line', 'A line of text'),
  },
  tod: {
    capability: 'time_of_day',
    label: defineMessage('automationCards.tod.label', 'Time'),
    icon: 'clock',
    commands: ['set_value'],
    needs: 'canSet',
    base: { command: 'set_value', value: '07:00' },
    line: defineMessage('automationCards.tod.line', 'A time of day'),
  },
  date: {
    capability: 'date',
    label: defineMessage('automationCards.date.label', 'Date'),
    icon: 'calendar',
    commands: ['set_value'],
    needs: 'canSet',
    base: { command: 'set_value', value: '' },
    line: defineMessage('automationCards.date.line', 'A day'),
  },
  datetime: {
    capability: 'datetime',
    label: defineMessage('automationCards.datetime.label', 'Date and time'),
    icon: 'calendar-clock',
    commands: ['set_value'],
    needs: 'canSet',
    base: { command: 'set_value', value: '' },
    line: defineMessage('automationCards.datetime.line', 'A day and a time'),
  },
  fspeed: {
    capability: 'fan',
    label: defineMessage('automationCards.fspeed.label', 'Speed'),
    icon: 'fan',
    commands: ['set_percentage'],
    needs: 'speedCount',
    base: { command: 'set_percentage', percentage: 50 },
    line: defineMessage('automationCards.fspeed.line', 'How fast'),
  },
  fpreset: {
    capability: 'fan',
    label: defineMessage('automationCards.fpreset.label', 'Preset'),
    icon: 'bookmark',
    commands: ['set_preset'],
    needs: 'presets',
    base: { command: 'set_preset', preset: '' },
    line: defineMessage('automationCards.fpreset.line', 'One of its presets'),
  },
  osc: {
    capability: 'fan',
    label: defineMessage('automationCards.osc.label', 'Oscillate'),
    icon: 'move-horizontal',
    commands: ['set_oscillating'],
    needs: 'canOscillate',
    base: { command: 'set_oscillating', isOscillating: true },
    line: defineMessage('automationCards.osc.line', 'On or off'),
  },
  dir: {
    capability: 'fan',
    label: defineMessage('automationCards.dir.label', 'Direction'),
    icon: 'rotate-cw',
    commands: ['set_direction'],
    needs: 'canReverse',
    base: { command: 'set_direction', direction: 'forward' },
    line: defineMessage('automationCards.dir.line', 'Forward or reverse'),
  },
  custom: {
    capability: 'custom',
    label: defineMessage('automationCards.custom.label', 'Command'),
    icon: 'terminal',
    commands: null,
    needs: null,
    base: { command: '', args: {} },
    line: defineMessage('automationCards.custom.line', 'One of the device’s commands'),
  },
  helper: {
    capability: 'sensor_numeric',
    label: defineMessage('automationCards.helper.label', 'Stored value'),
    icon: 'hash',
    commands: ['set_value'],
    needs: null,
    base: { command: 'set_value', value: 0 },
    line: defineMessage('automationCards.helper.line', 'A number the house keeps'),
  },
};

/** The Level card's name on anything but a light. */
const LEVEL_LABEL = defineMessage('automationCards.level.labelOther', 'Level');

/** What a card is read against: the entity, its state now, and the house's clock. */
export type CardContext = {
  /** The entity, while the house has it. */
  readonly entity: EntityView | undefined;

  /** Its state now. */
  readonly state: CapabilityState | undefined;

  /** The house's time zone. */
  readonly timeZone: string;

  /** The time now, in milliseconds since the epoch. */
  readonly now: number;
};

/** The fields each command takes besides its name: a body keeps only these. */
const COMMAND_FIELDS: Readonly<Record<string, readonly string[]>> = {
  set_level: ['level'],
  set_color: ['hue', 'saturation'],
  set_white: ['white'],
  set_color_temp: ['mireds'],
  set_effect: ['effect'],
  set_position: ['position'],
  set_tilt: ['tilt'],
  lock: ['code'],
  unlock: ['code'],
  open: ['code'],
  set_target: ['temperature'],
  set_target_range: ['low', 'high'],
  set_humidity: ['humidity'],
  set_mode: ['mode'],
  set_preset: ['preset'],
  set_fan_mode: ['fanMode'],
  set_swing: ['swingMode'],
  set_swing_horizontal: ['swingMode'],
  seek: ['positionSeconds'],
  set_volume: ['volume'],
  set_mute: ['isMuted'],
  set_source: ['source'],
  set_sound_mode: ['soundMode'],
  set_shuffle: ['isShuffled'],
  set_repeat: ['repeat'],
  record: ['durationSeconds'],
  set_motion_detection: ['isOn'],
  clean_rooms: ['rooms'],
  set_fan_speed: ['fanSpeed'],
  set_clean_mode: ['cleanMode'],
  set_water_level: ['waterLevel'],
  select_option: ['option'],
  set_value: ['value'],
  set_percentage: ['percentage'],
  set_oscillating: ['isOscillating'],
  set_direction: ['direction'],
};

/**
 * A card's definition.
 *
 * @param key - The card.
 * @returns What it is.
 */
export function cardDef(key: CardKey): CardDef {
  return CARDS[key];
}

/**
 * A card's name: the Level card is Brightness on a light only.
 *
 * @param key - The card.
 * @param entity - The entity, when known.
 * @returns The name.
 */
export function cardLabel(key: CardKey, entity: Pick<EntityView, 'domain'> | undefined): string {
  return key === 'level' && entity?.domain !== 'light' ? text(LEVEL_LABEL) : text(CARDS[key].label);
}

/**
 * What a card sets, as the "Add something to set" menu says it.
 *
 * @param key - The card.
 * @returns The line.
 */
export function cardLine(key: CardKey): string {
  return text(CARDS[key].line);
}

/**
 * Whether an entity is a stored number the house keeps (an alias's number), which takes a
 * `set_value` its readings would refuse.
 *
 * @param entity - The entity.
 * @returns True for one that may be one; a physical sensor never is.
 */
function isStoredNumber(
  entity: Pick<EntityView, 'entityId' | 'isEnabled' | 'capabilities'>,
): boolean {
  return (
    entity.isEnabled &&
    (entity.entityId as string).startsWith('alias.') &&
    hasCapability(entity, 'sensor_numeric')
  );
}

/**
 * Whether the device limit a card needs is there: a list with something in it, or a true.
 *
 * @param entity - The entity.
 * @param def - The card.
 * @returns True when the card can be offered.
 */
function hasLimit(entity: EntityView, def: CardDef): boolean {
  const params: unknown = paramsOf(entity, def.capability);

  if (params === null || typeof params !== 'object') {
    return false;
  }

  if (def.needs === null) {
    return true;
  }

  const limit: unknown = (params as Readonly<Record<string, unknown>>)[def.needs];

  return Array.isArray(limit) ? limit.length > 0 : Boolean(limit);
}

/**
 * The cards an entity (or group entity) offers: every card whose capability it declares and takes
 * commands on, and whose device limit it has.
 *
 * @param entity - The entity or synthetic group entity, or undefined while none is chosen.
 * @param members - Underlying group members when `entity` is synthetic, so stored-number alias
 *   groups still offer the `helper` card.
 * @returns The cards, in menu order; none for an entity that cannot be told anything.
 */
export function cardsFor(
  entity: EntityView | undefined,
  members?: readonly EntityView[],
): CardKey[] {
  if (entity === undefined) {
    return [];
  }

  const isStored =
    members !== undefined && members.length > 0
      ? members.every(isStoredNumber)
      : isStoredNumber(entity);

  if (!isCommandable(entity) && !isStored) {
    return [];
  }

  return CARD_KEYS.filter((key) => {
    const def = CARDS[key];

    if (key === 'helper') {
      return isStored;
    }

    return (
      hasCapability(entity, def.capability) &&
      takesCommands(entity, def.capability) &&
      hasLimit(entity, def)
    );
  });
}

/**
 * Whether an entity can be the target of a Set entity block: it offers at least one card.
 *
 * @param entity - The entity.
 * @returns True when it does.
 */
export function acceptsCards(entity: EntityView): boolean {
  return cardsFor(entity).length > 0;
}

/**
 * The card a command of the block is.
 *
 * @param step - The command.
 * @returns The card; undefined for a command no card sends.
 */
export function cardOf(step: CommandStep): CardKey | undefined {
  return CARD_KEYS.find((key) => {
    const def = CARDS[key];

    return (
      def.capability === step.capability &&
      (def.commands === null || def.commands.includes(String(step.params['command'])))
    );
  });
}

/**
 * The first of a list, or a fallback.
 *
 * @param list - The list.
 * @param fallback - What stands in when it is empty.
 * @returns The first.
 */
function firstOf<T>(list: readonly T[] | undefined, fallback: T): T {
  return list?.[0] ?? fallback;
}

/**
 * A number held between two others.
 *
 * @param value - The number.
 * @param min - The lowest.
 * @param max - The highest.
 * @returns It, clamped.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * A new card's command, at its defaults and fitted to the entity's own limits: its first preset,
 * a white inside the lamp's range, a target inside the thermostat's.
 *
 * @param key - The card.
 * @param context - The entity and the house's clock.
 * @returns The command to add to the block.
 */
export function cardNew(key: CardKey, context: CardContext): CommandStep {
  const { entity, state, timeZone, now } = context;
  const def = CARDS[key];
  const params: Record<string, JsonValue> = { ...def.base };

  if (entity !== undefined) {
    switch (key) {
      case 'effect': {
        params['effect'] = firstOf(paramsOf(entity, 'effect')?.effects, null);
        break;
      }
      case 'ct': {
        const limits = paramsOf(entity, 'color_temp');

        params['mireds'] = clamp(370, limits?.minMireds ?? 153, limits?.maxMireds ?? 500);
        break;
      }
      case 'hvac': {
        const modes = paramsOf(entity, 'thermostat')?.supportedModes ?? [];

        params['mode'] = modes.includes('heat') ? 'heat' : firstOf(modes, 'heat');
        break;
      }
      case 'target': {
        const limits = paramsOf(entity, 'thermostat');

        params['temperature'] = clamp(
          21,
          limits?.minTemperature ?? 7,
          limits?.maxTemperature ?? 30,
        );
        break;
      }
      case 'range': {
        const limits = paramsOf(entity, 'thermostat');
        const min = limits?.minTemperature ?? 7;
        const max = limits?.maxTemperature ?? 30;

        params['low'] = clamp(19, min, max);
        params['high'] = clamp(24, min, max);
        break;
      }
      case 'humidity': {
        const limits = paramsOf(entity, 'thermostat');

        params['humidity'] = clamp(45, limits?.minHumidity ?? 30, limits?.maxHumidity ?? 99);
        break;
      }
      case 'preset': {
        params['preset'] = firstOf(paramsOf(entity, 'thermostat')?.presets, null);
        break;
      }
      case 'fanmode': {
        params['fanMode'] = firstOf(paramsOf(entity, 'thermostat')?.fanModes, '');
        break;
      }
      case 'swing': {
        params['swingMode'] = firstOf(paramsOf(entity, 'thermostat')?.swingModes, '');
        break;
      }
      case 'swingh': {
        params['swingMode'] = firstOf(paramsOf(entity, 'thermostat')?.swingHorizontalModes, '');
        break;
      }
      case 'source': {
        params['source'] = firstOf(paramsOf(entity, 'media_player')?.supportedSources, '');
        break;
      }
      case 'sound': {
        params['soundMode'] = firstOf(paramsOf(entity, 'media_player')?.soundModes, '');
        break;
      }
      case 'suction': {
        const speeds = paramsOf(entity, 'vacuum')?.fanSpeeds ?? [];

        // The second of a robot's suctions is its usual one: Quiet, Standard, Strong, Max.
        params['fanSpeed'] = speeds[1] ?? firstOf(speeds, '');
        break;
      }
      case 'cmode': {
        params['cleanMode'] = firstOf(paramsOf(entity, 'vacuum')?.cleanModes, 'vacuum');
        break;
      }
      case 'water': {
        params['waterLevel'] = firstOf(paramsOf(entity, 'vacuum')?.waterLevels, '');
        break;
      }
      case 'rooms': {
        const room = state?.vacuum?.rooms[0];

        params['rooms'] = room === undefined ? [] : [room.id];
        break;
      }
      case 'option': {
        params['option'] = paramsOf(entity, 'select')?.options[0]?.value ?? '';
        break;
      }
      case 'number': {
        const limits = paramsOf(entity, 'number');

        if (limits !== null) {
          const steps = Math.round((limits.max - limits.min) / 2 / limits.step);

          params['value'] = clamp(limits.min + steps * limits.step, limits.min, limits.max);
        }
        break;
      }
      case 'fpreset': {
        params['preset'] = firstOf(paramsOf(entity, 'fan')?.presets, '');
        break;
      }
      default: {
        break;
      }
    }
  }

  const today = wallOf(now, timeZone).day;

  if (key === 'tod') {
    params['value'] = state?.time_of_day?.value ?? '07:00';
  } else if (key === 'date') {
    params['value'] = state?.date?.value ?? today;
  } else if (key === 'datetime') {
    params['value'] = state?.datetime?.value ?? momentOf(today, 7 * 3600, timeZone);
  }

  return { capability: def.capability, params };
}

/**
 * Replaces a string param with the first offered list value when it is not present in the list.
 *
 * @param params - Mutable command param copy.
 * @param field - Field name to check.
 * @param offered - Allowed values.
 * @param allowNull - Whether `null` is a valid sentinel value (for example clearing an effect).
 */
function fitListValue(
  params: Record<string, unknown>,
  field: string,
  offered: readonly string[] | undefined,
  allowNull = false,
): void {
  if (offered === undefined || offered.length === 0) {
    return;
  }

  const current = params[field];

  if (allowNull && current === null) {
    return;
  }

  if (typeof current !== 'string' || !offered.includes(current)) {
    const [first] = offered;

    if (first !== undefined) {
      params[field] = first;
    }
  }
}

/**
 * Clamps a numeric param into `[min, max]` when it is a number and at least one bound applies.
 *
 * @param params - Mutable command param copy.
 * @param field - Field name to clamp.
 * @param min - Lower bound.
 * @param max - Upper bound.
 */
function clampParam(
  params: Record<string, unknown>,
  field: string,
  min: number | undefined,
  max: number | undefined,
): void {
  const current = params[field];

  if (typeof current !== 'number' || !Number.isFinite(current)) {
    return;
  }

  let next = current;

  if (min !== undefined) {
    next = Math.max(min, next);
  }

  if (max !== undefined) {
    next = Math.min(max, next);
  }

  params[field] = next;
}

/**
 * Brings one kept command step's params into the target entity's (or group entity's) ranges and
 * offered lists.
 *
 * @param step - Command step whose card is still offered.
 * @param entity - Representative entity (single member or `groupEntityOf`).
 * @returns The reconciled step (original reference when nothing changed).
 */
export function fitStepToEntity(step: CommandStep, entity: EntityView | undefined): CommandStep {
  const key = cardOf(step);

  if (entity === undefined || key === undefined) {
    return step;
  }

  const params: Record<string, unknown> = { ...step.params };

  switch (key) {
    case 'effect': {
      fitListValue(params, 'effect', paramsOf(entity, 'effect')?.effects, true);
      break;
    }
    case 'ct': {
      const limits = paramsOf(entity, 'color_temp');

      if (limits !== null) {
        clampParam(params, 'mireds', limits.minMireds, limits.maxMireds);
      }
      break;
    }
    case 'hvac': {
      fitListValue(params, 'mode', paramsOf(entity, 'thermostat')?.supportedModes);
      break;
    }
    case 'target': {
      const limits = paramsOf(entity, 'thermostat');

      if (limits !== null) {
        clampParam(params, 'temperature', limits.minTemperature, limits.maxTemperature);
      }
      break;
    }
    case 'range': {
      const limits = paramsOf(entity, 'thermostat');

      if (limits !== null) {
        clampParam(params, 'low', limits.minTemperature, limits.maxTemperature);
        clampParam(params, 'high', limits.minTemperature, limits.maxTemperature);

        if (
          typeof params['low'] === 'number' &&
          typeof params['high'] === 'number' &&
          params['low'] > params['high']
        ) {
          params['high'] = params['low'];
        }
      }
      break;
    }
    case 'humidity': {
      const limits = paramsOf(entity, 'thermostat');

      if (limits !== null) {
        clampParam(params, 'humidity', limits.minHumidity, limits.maxHumidity);
      }
      break;
    }
    case 'preset': {
      fitListValue(params, 'preset', paramsOf(entity, 'thermostat')?.presets, true);
      break;
    }
    case 'fanmode': {
      fitListValue(params, 'fanMode', paramsOf(entity, 'thermostat')?.fanModes);
      break;
    }
    case 'swing': {
      fitListValue(params, 'swingMode', paramsOf(entity, 'thermostat')?.swingModes);
      break;
    }
    case 'swingh': {
      fitListValue(params, 'swingMode', paramsOf(entity, 'thermostat')?.swingHorizontalModes);
      break;
    }
    case 'source': {
      fitListValue(params, 'source', paramsOf(entity, 'media_player')?.supportedSources);
      break;
    }
    case 'sound': {
      fitListValue(params, 'soundMode', paramsOf(entity, 'media_player')?.soundModes);
      break;
    }
    case 'suction': {
      fitListValue(params, 'fanSpeed', paramsOf(entity, 'vacuum')?.fanSpeeds);
      break;
    }
    case 'cmode': {
      fitListValue(params, 'cleanMode', paramsOf(entity, 'vacuum')?.cleanModes);
      break;
    }
    case 'water': {
      fitListValue(params, 'waterLevel', paramsOf(entity, 'vacuum')?.waterLevels);
      break;
    }
    case 'option': {
      fitListValue(
        params,
        'option',
        paramsOf(entity, 'select')?.options.map((entry) => entry.value),
      );
      break;
    }
    case 'number': {
      const limits = paramsOf(entity, 'number');

      if (limits !== null) {
        clampParam(params, 'value', limits.min, limits.max);
      }
      break;
    }
    case 'fpreset': {
      fitListValue(params, 'preset', paramsOf(entity, 'fan')?.presets);
      break;
    }
    default: {
      break;
    }
  }

  return { ...step, params };
}

/**
 * A command whose name changed, with only the fields the new command takes - so the body always
 * fits its schema. A volume set from a step starts at 30.
 *
 * @param step - The command, its new name already in it.
 * @returns The command fitted.
 */
export function fitParams(step: CommandStep): CommandStep {
  const keep =
    step.capability === 'custom'
      ? ['args']
      : (COMMAND_FIELDS[String(step.params['command'])] ?? []);
  const params: Record<string, unknown> = Object.fromEntries(
    Object.entries(step.params).filter(([key]) => key === 'command' || keep.includes(key)),
  );

  if (params['command'] === 'set_volume' && typeof params['volume'] !== 'number') {
    params['volume'] = 30;
  }

  return { ...step, params };
}

/**
 * A word with its first letter raised.
 *
 * @param word - The word.
 * @returns It, capitalised.
 */
export function upperFirst(word: string): string {
  return word.charAt(0).toLocaleUpperCase() + word.slice(1);
}

/** Colour names by the hue they end below, as the wheel goes round. */
const HUE_NAMES: readonly (readonly [number, Message])[] = [
  [15, defineMessage('colours.red', 'Red')],
  [40, defineMessage('colours.orange', 'Orange')],
  [65, defineMessage('colours.yellow', 'Yellow')],
  [90, defineMessage('colours.lime', 'Lime')],
  [150, defineMessage('colours.green', 'Green')],
  [175, defineMessage('colours.teal', 'Teal')],
  [200, defineMessage('colours.cyan', 'Cyan')],
  [215, defineMessage('automationCards.colours.sky', 'Sky')],
  [245, defineMessage('colours.blue', 'Blue')],
  [265, defineMessage('colours.indigo', 'Indigo')],
  [290, defineMessage('colours.purple', 'Purple')],
  [330, defineMessage('colours.pink', 'Pink')],
  [350, defineMessage('automationCards.colours.rose', 'Rose')],
  [361, defineMessage('colours.red', 'Red')],
];

/**
 * A colour's name, as a person would call it: "Orange", "Pale blue", "White".
 *
 * @param hue - 0 to 360.
 * @param saturation - 0 to 100.
 * @returns The name.
 */
export function colourName(hue: number, saturation: number): string {
  if (saturation < 10) {
    return translate('automationCards.colours.white', 'White');
  }

  const named = HUE_NAMES.find(([below]) => hue < below)?.[1] ?? HUE_NAMES[0]?.[1];
  const name = named === undefined ? '' : text(named);

  return saturation < 45
    ? translate('automationCards.colours.pale', 'Pale {{name}}', {
        name: name.toLocaleLowerCase(),
      })
    : name;
}

/** What a card says: a noun its value follows on the tree ("brightness"), and the value. */
export type CardWords = {
  readonly noun: string | null;
  readonly value: string;
};

/**
 * A temperature a block sets, as the house reads it.
 *
 * @param value - The temperature, in °C.
 * @returns It, written; a dash before one is set.
 */
function degrees(value: unknown): Pick<ReadingText, 'figure' | 'text'> {
  return typeof value === 'number' ? temperatureText(value) : { figure: '–', text: '–' };
}

/**
 * A number as the interface writes it, to a tenth at most.
 *
 * @param value - The number.
 * @returns It, written.
 */
function figure(value: unknown): string {
  return typeof value === 'number'
    ? numberFormat({ maximumFractionDigits: 1, useGrouping: false }).format(value)
    : '–';
}

/**
 * A string param, or empty.
 *
 * @param value - The param.
 * @returns It, as text.
 */
function word(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Seconds as minutes and seconds: `1:30`.
 *
 * @param seconds - The seconds.
 * @returns The position.
 */
export function minutesAndSeconds(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));

  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * The words of the commands that only do something: "turn on", "open the door", "spot clean".
 *
 * @param key - The card.
 * @param command - The command.
 * @returns The words.
 */
export function commandWords(key: CardKey, command: string): string {
  switch (command) {
    case 'turn_on': {
      return translate('automationCards.words.turnOn', 'turn on');
    }
    case 'turn_off': {
      return translate('automationCards.words.turnOff', 'turn off');
    }
    case 'toggle': {
      return translate('automationCards.words.toggle', 'toggle');
    }
    case 'open': {
      return key === 'lock'
        ? translate('automationCards.words.openTheDoor', 'open the door')
        : translate('automationCards.words.open', 'open');
    }
    case 'close': {
      return translate('automationCards.words.close', 'close');
    }
    case 'stop': {
      return translate('automationCards.words.stop', 'stop');
    }
    case 'lock': {
      return translate('automationCards.words.lock', 'lock');
    }
    case 'unlock': {
      return translate('automationCards.words.unlock', 'unlock');
    }
    case 'play': {
      return translate('automationCards.words.play', 'play');
    }
    case 'pause': {
      return translate('automationCards.words.pause', 'pause');
    }
    case 'next': {
      return translate('automationCards.words.next', 'next track');
    }
    case 'previous': {
      return translate('automationCards.words.previous', 'previous track');
    }
    case 'start': {
      return translate('automationCards.words.start', 'start');
    }
    case 'resume': {
      return translate('automationCards.words.resume', 'resume');
    }
    case 'dock': {
      return translate('automationCards.words.dock', 'back to the dock');
    }
    case 'locate': {
      return translate('automationCards.words.locate', 'locate');
    }
    case 'clean_spot': {
      return translate('automationCards.words.cleanSpot', 'spot clean');
    }
    default: {
      return command;
    }
  }
}

/** The thermostat's modes, as the Mode card names them. */
export const HVAC_MODES: Readonly<Record<string, Message>> = {
  off: defineMessage('automationCards.hvac.off', 'Off'),
  heat: defineMessage('automationCards.hvac.heat', 'Heat'),
  cool: defineMessage('automationCards.hvac.cool', 'Cool'),
  auto: defineMessage('automationCards.hvac.auto', 'Auto'),
  fan_only: defineMessage('automationCards.hvac.fanOnly', 'Fan only'),
  dry: defineMessage('automationCards.hvac.dry', 'Dry'),
};

/** A robot's clean modes, as the Clean mode card names them. */
export const CLEAN_MODES: Readonly<Record<string, Message>> = {
  vacuum: defineMessage('automationCards.cmode.vacuum', 'Vacuum'),
  mop: defineMessage('automationCards.cmode.mop', 'Mop'),
  vacuum_and_mop: defineMessage('automationCards.cmode.both', 'Vacuum and mop'),
};

/**
 * On or off, as a card's words say it.
 *
 * @param value - The flag.
 * @returns "on" or "off".
 */
function onOff(value: unknown): string {
  return value === true
    ? translate('automationCards.words.on', 'on')
    : translate('automationCards.words.off', 'off');
}

/**
 * What a card says of its command: the noun and the value, as the header and the tree read it.
 *
 * @param key - The card.
 * @param params - Its command body.
 * @param context - The entity and the house's clock.
 * @returns The words.
 */
export function cardWords(
  key: CardKey,
  params: Readonly<Record<string, unknown>>,
  context: Pick<CardContext, 'entity' | 'state' | 'timeZone'>,
): CardWords {
  const { entity, state, timeZone } = context;
  const command = word(params['command']);

  /**
   * Words with a noun before the value.
   *
   * @param name - The noun.
   * @param value - The value.
   * @returns The words.
   */
  const named = (name: string, value: string): CardWords => ({ noun: name, value });

  /**
   * Words that are the value alone.
   *
   * @param value - The value.
   * @returns The words.
   */
  const bare = (value: string): CardWords => ({ noun: null, value });

  switch (key) {
    case 'power':
    case 'cover':
    case 'lock':
    case 'playback':
    case 'mower':
    case 'vacuum': {
      return bare(commandWords(key, command));
    }
    case 'level': {
      return named(
        entity?.domain === 'light'
          ? translate('automationCards.nouns.brightness', 'brightness')
          : translate('automationCards.nouns.level', 'level'),
        `${figure(params['level'])}%`,
      );
    }
    case 'color': {
      const hue = typeof params['hue'] === 'number' ? params['hue'] : 0;
      const saturation = typeof params['saturation'] === 'number' ? params['saturation'] : 100;

      return bare(colourName(hue, saturation).toLocaleLowerCase());
    }
    case 'white': {
      return named(
        translate('automationCards.nouns.white', 'white'),
        `${figure(params['white'])}%`,
      );
    }
    case 'ct': {
      return bare(
        typeof params['mireds'] === 'number'
          ? `${String(miredsToKelvin(params['mireds']))} K`
          : '–',
      );
    }
    case 'effect': {
      return typeof params['effect'] === 'string'
        ? named(translate('automationCards.nouns.effect', 'effect'), params['effect'])
        : bare(translate('automationCards.words.stopEffect', 'stop the effect'));
    }
    case 'position': {
      return named(
        translate('automationCards.nouns.position', 'position'),
        `${figure(params['position'])}%`,
      );
    }
    case 'tilt': {
      return named(translate('automationCards.nouns.tilt', 'tilt'), `${figure(params['tilt'])}%`);
    }
    case 'target': {
      return bare(degrees(params['temperature']).text);
    }
    case 'range': {
      return bare(`${degrees(params['low']).figure}–${degrees(params['high']).text}`);
    }
    case 'hvac': {
      const mode = HVAC_MODES[word(params['mode'])];

      return named(
        translate('automationCards.nouns.mode', 'mode'),
        mode === undefined ? word(params['mode']) : text(mode).toLocaleLowerCase(),
      );
    }
    case 'preset':
    case 'fpreset': {
      return named(
        translate('automationCards.nouns.preset', 'preset'),
        word(params['preset']).toLocaleLowerCase(),
      );
    }
    case 'fanmode': {
      return named(translate('automationCards.nouns.fan', 'fan'), word(params['fanMode']));
    }
    case 'swing':
    case 'swingh': {
      return named(translate('automationCards.nouns.swing', 'swing'), word(params['swingMode']));
    }
    case 'humidity': {
      return named(
        translate('automationCards.nouns.humidity', 'humidity'),
        `${figure(params['humidity'])}%`,
      );
    }
    case 'volume': {
      return command === 'set_volume'
        ? named(translate('automationCards.nouns.volume', 'volume'), `${figure(params['volume'])}%`)
        : named(
            translate('automationCards.nouns.volume', 'volume'),
            command === 'volume_up'
              ? translate('automationCards.words.up', 'up')
              : translate('automationCards.words.down', 'down'),
          );
    }
    case 'mute': {
      return bare(
        params['isMuted'] === true
          ? translate('automationCards.words.mute', 'mute')
          : translate('automationCards.words.unmute', 'unmute'),
      );
    }
    case 'source': {
      return named(translate('automationCards.nouns.source', 'source'), word(params['source']));
    }
    case 'sound': {
      return named(
        translate('automationCards.nouns.sound', 'sound'),
        word(params['soundMode']).toLocaleLowerCase(),
      );
    }
    case 'shuffle': {
      return named(
        translate('automationCards.nouns.shuffle', 'shuffle'),
        onOff(params['isShuffled']),
      );
    }
    case 'repeat': {
      return named(
        translate('automationCards.nouns.repeat', 'repeat'),
        params['repeat'] === 'one'
          ? translate('automationCards.words.one', 'one')
          : params['repeat'] === 'off'
            ? translate('automationCards.words.off', 'off')
            : translate('automationCards.words.all', 'all'),
      );
    }
    case 'seek': {
      const seconds = typeof params['positionSeconds'] === 'number' ? params['positionSeconds'] : 0;

      return named(
        translate('automationCards.nouns.jumpTo', 'jump to'),
        minutesAndSeconds(seconds),
      );
    }
    case 'snapshot': {
      return bare(translate('automationCards.words.snapshot', 'snapshot'));
    }
    case 'record': {
      const seconds = typeof params['durationSeconds'] === 'number' ? params['durationSeconds'] : 0;

      return named(
        translate('automationCards.nouns.record', 'record'),
        formatDuration(seconds * 1000),
      );
    }
    case 'motion': {
      return named(
        translate('automationCards.nouns.motion', 'motion detection'),
        onOff(params['isOn']),
      );
    }
    case 'press': {
      return bare(translate('automationCards.words.press', 'press'));
    }
    case 'install': {
      return bare(translate('automationCards.words.install', 'install the update'));
    }
    case 'rooms': {
      const known = state?.vacuum?.rooms ?? [];
      const rooms = Array.isArray(params['rooms']) ? params['rooms'] : [];
      const names = rooms.map((id) => known.find((room) => room.id === id)?.name ?? word(id));

      return bare(
        names.length === 0
          ? translate('automationCards.words.cleanNoRoom', 'clean no room')
          : translate('automationCards.words.cleanRooms', 'clean {{rooms}}', {
              rooms: names.join(', '),
            }),
      );
    }
    case 'suction': {
      return named(
        translate('automationCards.nouns.suction', 'suction'),
        word(params['fanSpeed']).toLocaleLowerCase(),
      );
    }
    case 'cmode': {
      const mode = CLEAN_MODES[word(params['cleanMode'])];

      return bare(mode === undefined ? word(params['cleanMode']) : text(mode).toLocaleLowerCase());
    }
    case 'water': {
      return named(
        translate('automationCards.nouns.water', 'water'),
        word(params['waterLevel']).toLocaleLowerCase(),
      );
    }
    case 'option': {
      const options = entity === undefined ? [] : (paramsOf(entity, 'select')?.options ?? []);
      const value = word(params['option']);

      return bare(`“${options.find((option) => option.value === value)?.label ?? value}”`);
    }
    case 'number': {
      const unit = entity?.unitOfMeasurement ?? '';

      return bare(`${figure(params['value'])} ${unit}`.trim());
    }
    case 'text': {
      return bare(`“${word(params['value'])}”`);
    }
    case 'tod':
    case 'date': {
      const value = word(params['value']);

      return bare(value === '' ? translate('automationCards.words.noValue', 'no value') : value);
    }
    case 'datetime': {
      const at = Date.parse(word(params['value']));

      if (Number.isNaN(at)) {
        return bare(translate('automationCards.words.noValue', 'no value'));
      }

      const wall = wallOf(at, timeZone);

      return bare(`${wall.day} ${clockOf(wall.seconds, false)}`);
    }
    case 'fspeed': {
      return named(
        translate('automationCards.nouns.speed', 'speed'),
        `${figure(params['percentage'])}%`,
      );
    }
    case 'osc': {
      return named(
        translate('automationCards.nouns.oscillate', 'oscillate'),
        onOff(params['isOscillating']),
      );
    }
    case 'dir': {
      return bare(
        params['direction'] === 'reverse'
          ? translate('automationCards.words.reverse', 'reverse')
          : translate('automationCards.words.forward', 'forward'),
      );
    }
    case 'custom': {
      return bare(
        command === '' ? translate('automationCards.words.aCommand', 'a command') : command,
      );
    }
    case 'helper': {
      return named(translate('automationCards.nouns.value', 'value'), figure(params['value']));
    }
  }
}

/**
 * What a card's header says: its value, the noun the header already names left out.
 *
 * @param key - The card.
 * @param params - Its command body.
 * @param context - The entity and the house's clock.
 * @returns "70%", "Heat", "Turn on".
 */
export function cardValue(
  key: CardKey,
  params: Readonly<Record<string, unknown>>,
  context: Pick<CardContext, 'entity' | 'state' | 'timeZone'>,
): string {
  return upperFirst(cardWords(key, params, context).value);
}

/**
 * What one command says on the tree: "brightness 70%", "turn on", "2700 K".
 *
 * @param step - The command.
 * @param context - The entity and the house's clock.
 * @returns The words; the command's name for one no card sends.
 */
export function cardSummary(
  step: CommandStep,
  context: Pick<CardContext, 'entity' | 'state' | 'timeZone'>,
): string {
  const key = cardOf(step);

  if (key === undefined) {
    return word(step.params['command']) || step.capability;
  }

  const words = cardWords(key, step.params, context);

  return words.noun === null
    ? words.value
    : translate('automationCards.words.pair', '{{noun}} {{value}}', {
        noun: words.noun,
        value: words.value,
      });
}

/**
 * Reads a position typed as minutes and seconds.
 *
 * @param typed - `1:30`, or a number of seconds.
 * @returns The seconds, or null when it is neither.
 */
export function readMinutesAndSeconds(typed: string): number | null {
  const parts = /^(\d+):([0-5]?\d)$/u.exec(typed.trim());

  if (parts !== null) {
    return Number(parts[1]) * 60 + Number(parts[2]);
  }

  return /^\d+$/u.test(typed.trim()) ? Number(typed.trim()) : null;
}
