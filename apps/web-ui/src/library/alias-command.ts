/**
 * Setting one value of an alias as a dashboard would: the command that brings a part to a value,
 * and whether there is one at all.
 *
 * A command is what an alias's actions answer to, so a value is set by one wherever its type has
 * one; what no command sets - a thermostat's "Heating now", a media title - is stored by the
 * alias alone, and set on its own route.
 */
import type {
  AliasPartConfig,
  AliasPartDef,
  CapabilityName,
  JsonObject,
  JsonValue,
} from '@nebulahome/contracts';

/** A command, with the capability it goes to. */
export type AliasCommand = { readonly capability: CapabilityName; readonly command: JsonObject };

/** The command that sets each part, by the part's key, and the field that carries the value. */
const SETTERS: Readonly<Record<string, readonly [command: string, field: string]>> = {
  brightness: ['set_level', 'level'],
  color_temp: ['set_color_temp', 'mireds'],
  white: ['set_white', 'white'],
  effect: ['set_effect', 'effect'],
  speed: ['set_percentage', 'percentage'],
  oscillating: ['set_oscillating', 'isOscillating'],
  direction: ['set_direction', 'direction'],
  position: ['set_position', 'position'],
  tilt: ['set_tilt', 'tilt'],
  option: ['select_option', 'option'],
  target_temperature: ['set_target', 'temperature'],
  mode: ['set_mode', 'mode'],
  target_humidity: ['set_humidity', 'humidity'],
  fan_mode: ['set_fan_mode', 'fanMode'],
  swing_mode: ['set_swing', 'swingMode'],
  swing_horizontal_mode: ['set_swing_horizontal', 'swingMode'],
  volume: ['set_volume', 'volume'],
  muted: ['set_mute', 'isMuted'],
  source: ['set_source', 'source'],
  sound_mode: ['set_sound_mode', 'soundMode'],
  shuffled: ['set_shuffle', 'isShuffled'],
  repeat: ['set_repeat', 'repeat'],
  media_position: ['seek', 'positionSeconds'],
  motion_detection: ['set_motion_detection', 'isOn'],
  fan_speed: ['set_fan_speed', 'fanSpeed'],
  clean_mode: ['set_clean_mode', 'cleanMode'],
  water_level: ['set_water_level', 'waterLevel'],
  value: ['set_value', 'value'],
  zone: ['set_value', 'value'],
};

/** The plain command each name stands for, for a part that is told what to do. */
const ORDERS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  motion: { opening: 'open', closing: 'close', stopped: 'stop' },
  lock_state: { locked: 'lock', unlocked: 'unlock' },
  playback: { playing: 'play', paused: 'pause', stopped: 'stop' },
  activity: { cleaning: 'start', mowing: 'start', paused: 'pause', docked: 'dock', idle: 'stop' },
};

/** The capabilities that are readings: only a stored one is set, and only on an alias. */
const READINGS: ReadonlySet<string> = new Set([
  'sensor_numeric',
  'sensor_binary',
  'sensor_text',
  'location',
]);

/**
 * The body of the command that brings a part to a value.
 *
 * @param key - The part.
 * @param value - The value wanted.
 * @returns The body, or null for a value no command brings about.
 */
function bodyOf(key: string, value: JsonValue): JsonObject | null {
  if (key === 'press') {
    return { command: 'press' };
  }

  if (key === 'color') {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? { command: 'set_color', hue: value['hue'] ?? 0, saturation: value['saturation'] ?? 0 }
      : null;
  }

  const order = typeof value === 'string' ? ORDERS[key]?.[value] : undefined;

  if (order !== undefined) {
    return { command: order };
  }

  const [command, field] = SETTERS[key] ?? [];

  // Only an effect is set to none.
  return command === undefined || field === undefined || (value === null && key !== 'effect')
    ? null
    : { command, [field]: value };
}

/**
 * The command that brings a part to a value.
 *
 * @param def - The part.
 * @param value - The value wanted.
 * @returns The command, or null when none does.
 */
export function commandFor(def: AliasPartDef, value: JsonValue): AliasCommand | null {
  if (def.key === 'on') {
    return def.capability === 'sensor_binary'
      ? { capability: def.capability, command: { command: 'set_value', value } }
      : {
          capability: def.capability,
          command: { command: value === true ? 'turn_on' : 'turn_off' },
        };
  }

  // A fan's preset has a command of its own, that takes no "none".
  if (def.key === 'preset') {
    return def.capability === 'fan' && value === null
      ? null
      : { capability: def.capability, command: { command: 'set_preset', preset: value } };
  }

  const command = hasCommand(def) ? bodyOf(def.key, value) : null;

  return command === null ? null : { capability: def.capability, command };
}

/**
 * Whether a part is one a command sets, whatever its value.
 *
 * @param def - The part.
 * @returns True when its type has a command for it.
 */
export function hasCommand(def: AliasPartDef): boolean {
  return (
    def.capability !== 'custom' &&
    // A lock moves by itself, between locked and unlocked; a cover is told to.
    !(def.key === 'motion' && def.capability !== 'cover') &&
    (['on', 'preset', 'press', 'color'].includes(def.key) ||
      def.key in SETTERS ||
      def.key in ORDERS)
  );
}

/**
 * Whether somebody can set a part now: it is stored, or a command goes on to what it follows. One
 * worked out by a formula or by code only answers to a command with an action.
 *
 * @param def - The part.
 * @param config - Its configuration.
 * @returns True when they can.
 */
export function canSet(def: AliasPartDef, config: AliasPartConfig): boolean {
  if (config.from === 'stored') {
    return true;
  }

  if (!hasCommand(def) || READINGS.has(def.capability)) {
    return false;
  }

  return (
    config.from === 'entity' ||
    config.from === 'entities' ||
    (config.actions ?? []).some((action) => action.when.kind === 'command')
  );
}

/**
 * Whether an action of a part may wait for somebody to set it: every part a command names, but a
 * reading only while it is stored.
 *
 * @param def - The part.
 * @param config - Its configuration.
 * @returns True when it may.
 */
export function takesCommand(def: AliasPartDef, config: AliasPartConfig): boolean {
  return config.from === 'stored' || !READINGS.has(def.capability);
}
