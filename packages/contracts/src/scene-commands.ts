/**
 * What a scene can set, one setting a row: the commands that set it, how it reads from a state,
 * and in what order the commands go out.
 *
 * A scene stores commands that leave an entity in a known state - "on", "40 %", "Eco" - and never
 * one whose end depends on where it started: no toggle, no next track. This one table says which,
 * and everything that has to do with them reads it: what a member may hold (`scene-members.ts`),
 * what "as it is now" takes from an entity, whether an entity already is as a scene wants it, and
 * what a rollback puts back, for a scene and for a Set entity block alike.
 */
import type { CommandStep } from './automation-actions.js';
import {
  coverParamsSchema,
  mediaPlayerParamsSchema,
  type CapabilityName,
  type CapabilityState,
} from './capabilities.js';
import type { JsonObject } from './json.js';

/** One thing a scene can set. The names are those of the interface's setting cards. */
export type SceneSettingKey =
  | 'power'
  | 'level'
  | 'effect'
  | 'color'
  | 'ct'
  | 'white'
  | 'position'
  | 'cover'
  | 'tilt'
  | 'lock'
  | 'hvac'
  | 'target'
  | 'range'
  | 'preset'
  | 'fanmode'
  | 'swing'
  | 'swingh'
  | 'humidity'
  | 'playback'
  | 'volume'
  | 'mute'
  | 'source'
  | 'sound'
  | 'shuffle'
  | 'repeat'
  | 'fspeed'
  | 'fpreset'
  | 'osc'
  | 'dir';

/** The limits an entity declared for one of its capabilities; undefined when it has none. */
export type ParamsOf = (capability: CapabilityName) => JsonObject | undefined;

/** One row of the table. */
export type SceneSetting = {
  readonly key: SceneSettingKey;
  readonly capability: CapabilityName;

  /** The commands a scene may send for it. */
  readonly sets: readonly string[];

  /** Other commands that move it: a rollback has to put it back after them too. */
  readonly movedBy: readonly string[];

  /**
   * Settings of one group stand in for each other: a lamp shows a colour or a white or an effect,
   * a thermostat keeps one target or a range. A member sets one of them.
   */
  readonly group: 'shade' | 'position' | 'target' | 'speed' | null;

  /** Whether "as it is now" takes it by itself; the others only when the member already sets them. */
  readonly isCaptured: boolean;

  /**
   * The command's params that bring an entity to what a state says; null when the state does not
   * say, or says it is not what the entity shows.
   */
  readonly read: (state: CapabilityState, paramsOf: ParamsOf) => JsonObject | null;

  /**
   * The params that bring an entity back to doing none of it - no effect, no preset, a player with
   * nothing on - when that is what a state says. A rollback sends them; "as it is now" does not,
   * having nothing to say of it.
   */
  readonly readNone?: (state: CapabilityState, paramsOf: ParamsOf) => JsonObject | null;
};

/**
 * Whether a lamp shows its colour rather than a white: what it says when it can do both - the
 * white when it says nothing - and the colour when a colour is all it reports.
 *
 * @param state - Its state.
 * @returns True when it shows a colour.
 */
export function showsColor(state: Pick<CapabilityState, 'color_hs' | 'color_temp'>): boolean {
  return (
    state.color_temp === undefined ||
    state.color_hs?.isActive === true ||
    state.color_temp.isActive === false
  );
}

/** How a setting reads from a state. */
type Reader = SceneSetting['read'];

/**
 * A setting that is one value of the state, sent as one param.
 *
 * @param command - The command.
 * @param name - The param.
 * @param valueOf - Finds the value; nothing where the entity does not say.
 * @returns How it reads.
 */
function reads(
  command: string,
  name: string,
  valueOf: (
    state: CapabilityState,
    paramsOf: ParamsOf,
  ) => string | number | boolean | null | undefined,
): Reader {
  return (state, paramsOf) => {
    const value = valueOf(state, paramsOf);

    return value === undefined || value === null || value === ''
      ? null
      : { command, [name]: value };
  };
}

/**
 * A setting whose value may be none of its choices, which the same command takes: no effect.
 *
 * @param command - The command.
 * @param name - The param.
 * @param valueOf - Finds the value: null when the entity says it is none.
 * @returns How it reads; null when it is one of them, or the entity does not say.
 */
function readsNone(
  command: string,
  name: string,
  valueOf: (state: CapabilityState) => string | null | undefined,
): Reader {
  return (state) => (valueOf(state) === null ? { command, [name]: null } : null);
}

/**
 * A setting that is the command itself: on, closed, playing.
 *
 * @param commandOf - Finds the command; nothing where the entity does not say.
 * @returns How it reads.
 */
function says(
  commandOf: (state: CapabilityState, paramsOf: ParamsOf) => string | undefined,
): Reader {
  return (state, paramsOf) => {
    const command = commandOf(state, paramsOf);

    return command === undefined ? null : { command };
  };
}

/**
 * Whether a cover can be sent to a position, rather than only opened and closed.
 *
 * @param paramsOf - Its limits.
 * @returns True when it can; one that does not say, can.
 */
function hasPosition(paramsOf: ParamsOf): boolean {
  return coverParamsSchema.safeParse(paramsOf('cover') ?? {}).data?.hasPosition ?? true;
}

/**
 * Whether a player's volume is a level, rather than none or a step up and down.
 *
 * @param paramsOf - Its limits.
 * @returns True when it is; one that does not say, has one.
 */
function hasVolume(paramsOf: ParamsOf): boolean {
  return mediaPlayerParamsSchema.safeParse(paramsOf('media_player') ?? {}).data?.hasVolume ?? true;
}

/**
 * Whether a player can be stopped, rather than only paused.
 *
 * @param paramsOf - Its limits.
 * @returns True when it can; one that does not say, can.
 */
function canStop(paramsOf: ParamsOf): boolean {
  return mediaPlayerParamsSchema.safeParse(paramsOf('media_player') ?? {}).data?.canStop ?? true;
}

/** The transport command that leaves a player in each state; none for one between two states. */
const TRANSPORT: Readonly<Record<string, string>> = {
  playing: 'play',
  paused: 'pause',
  stopped: 'stop',
};

/**
 * The colour a lamp shows.
 *
 * @param state - Its state.
 * @returns The command that brings it back; null while it shows a white.
 */
const readColor: Reader = (state) =>
  state.color_hs === undefined || !showsColor(state)
    ? null
    : { command: 'set_color', hue: state.color_hs.hue, saturation: state.color_hs.saturation };

/**
 * The low and the high a thermostat keeps between.
 *
 * @param state - Its state.
 * @returns The command that brings them back; null for one that keeps a single target.
 */
const readRange: Reader = (state) => {
  const low = state.thermostat?.targetTemperatureLow;
  const high = state.thermostat?.targetTemperatureHigh;

  return low === undefined || high === undefined
    ? null
    : { command: 'set_target_range', low, high };
};

/**
 * Every setting, in the order its command goes out: switched on before it is dimmed, the mode
 * before the temperature.
 */
export const SCENE_SETTINGS: readonly SceneSetting[] = [
  {
    key: 'power',
    capability: 'on_off',
    sets: ['turn_on', 'turn_off'],
    movedBy: ['toggle'],
    group: null,
    isCaptured: true,
    read: says((state) =>
      state.on_off === undefined ? undefined : state.on_off.isOn ? 'turn_on' : 'turn_off',
    ),
  },
  {
    key: 'level',
    capability: 'level',
    sets: ['set_level'],
    movedBy: [],
    group: null,
    isCaptured: true,
    read: reads('set_level', 'level', (state) => state.level?.level),
  },
  {
    key: 'effect',
    capability: 'effect',
    sets: ['set_effect'],
    movedBy: [],
    group: 'shade',
    isCaptured: true,
    read: reads('set_effect', 'effect', (state) => state.effect?.effect),
    readNone: readsNone('set_effect', 'effect', (state) => state.effect?.effect),
  },
  {
    key: 'color',
    capability: 'color_hs',
    sets: ['set_color'],
    movedBy: [],
    group: 'shade',
    isCaptured: true,
    read: readColor,
  },
  {
    key: 'ct',
    capability: 'color_temp',
    sets: ['set_color_temp'],
    movedBy: [],
    group: 'shade',
    isCaptured: true,
    read: reads('set_color_temp', 'mireds', (state) =>
      showsColor(state) ? null : state.color_temp?.mireds,
    ),
  },
  {
    key: 'white',
    capability: 'color_hs',
    sets: ['set_white'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads('set_white', 'white', (state) => state.color_hs?.white),
  },
  {
    key: 'position',
    capability: 'cover',
    sets: ['set_position'],
    movedBy: [],
    group: 'position',
    isCaptured: true,
    read: reads('set_position', 'position', (state, paramsOf) =>
      hasPosition(paramsOf) ? state.cover?.position : null,
    ),
  },
  {
    key: 'cover',
    capability: 'cover',
    sets: ['open', 'close'],
    movedBy: ['stop'],
    group: 'position',
    isCaptured: true,
    read: says((state, paramsOf) =>
      state.cover === undefined || hasPosition(paramsOf)
        ? undefined
        : state.cover.position > 0
          ? 'open'
          : 'close',
    ),
  },
  {
    key: 'tilt',
    capability: 'cover',
    sets: ['set_tilt'],
    movedBy: [],
    group: null,
    isCaptured: true,
    read: reads('set_tilt', 'tilt', (state) => state.cover?.tilt),
  },
  {
    key: 'lock',
    capability: 'lock',
    sets: ['lock', 'unlock'],
    movedBy: ['open'],
    group: null,
    isCaptured: true,
    read: says((state) =>
      state.lock === undefined || state.lock.lockState === 'jammed'
        ? undefined
        : state.lock.lockState === 'locked'
          ? 'lock'
          : 'unlock',
    ),
  },
  {
    key: 'hvac',
    capability: 'thermostat',
    sets: ['set_mode'],
    movedBy: [],
    group: null,
    isCaptured: true,
    read: reads('set_mode', 'mode', (state) => state.thermostat?.mode),
  },
  {
    key: 'range',
    capability: 'thermostat',
    sets: ['set_target_range'],
    movedBy: [],
    group: 'target',
    isCaptured: true,
    read: readRange,
  },
  {
    key: 'target',
    capability: 'thermostat',
    sets: ['set_target'],
    movedBy: [],
    group: 'target',
    isCaptured: true,
    read: reads('set_target', 'temperature', (state) => state.thermostat?.targetTemperature),
  },
  {
    key: 'preset',
    capability: 'thermostat',
    sets: ['set_preset'],
    movedBy: [],
    group: null,
    isCaptured: true,
    read: reads('set_preset', 'preset', (state) => state.thermostat?.preset),
    readNone: readsNone('set_preset', 'preset', (state) => state.thermostat?.preset),
  },
  {
    key: 'fanmode',
    capability: 'thermostat',
    sets: ['set_fan_mode'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads('set_fan_mode', 'fanMode', (state) => state.thermostat?.fanMode),
  },
  {
    key: 'swing',
    capability: 'thermostat',
    sets: ['set_swing'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads('set_swing', 'swingMode', (state) => state.thermostat?.swingMode),
  },
  {
    key: 'swingh',
    capability: 'thermostat',
    sets: ['set_swing_horizontal'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads(
      'set_swing_horizontal',
      'swingMode',
      (state) => state.thermostat?.swingHorizontalMode,
    ),
  },
  {
    key: 'humidity',
    capability: 'thermostat',
    sets: ['set_humidity'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads('set_humidity', 'humidity', (state) => state.thermostat?.targetHumidity),
  },
  {
    key: 'playback',
    capability: 'media_player',
    sets: ['play', 'pause', 'stop'],
    movedBy: ['next', 'previous'],
    group: null,
    isCaptured: true,
    read: says((state) => TRANSPORT[state.media_player?.playback ?? '']),
    readNone: says((state, paramsOf) =>
      state.media_player?.playback === 'idle' ? (canStop(paramsOf) ? 'stop' : 'pause') : undefined,
    ),
  },
  {
    key: 'volume',
    capability: 'media_player',
    sets: ['set_volume'],
    movedBy: ['volume_up', 'volume_down'],
    group: null,
    isCaptured: true,
    read: reads('set_volume', 'volume', (state, paramsOf) =>
      hasVolume(paramsOf) ? state.media_player?.volume : null,
    ),
  },
  {
    key: 'mute',
    capability: 'media_player',
    sets: ['set_mute'],
    movedBy: [],
    group: null,
    isCaptured: true,
    read: reads('set_mute', 'isMuted', (state, paramsOf) =>
      hasVolume(paramsOf) ? state.media_player?.isMuted : null,
    ),
  },
  {
    key: 'source',
    capability: 'media_player',
    sets: ['set_source'],
    movedBy: [],
    group: null,
    isCaptured: true,
    read: reads('set_source', 'source', (state) => state.media_player?.source),
  },
  {
    key: 'sound',
    capability: 'media_player',
    sets: ['set_sound_mode'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads('set_sound_mode', 'soundMode', (state) => state.media_player?.soundMode),
  },
  {
    key: 'shuffle',
    capability: 'media_player',
    sets: ['set_shuffle'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads('set_shuffle', 'isShuffled', (state) => state.media_player?.isShuffled),
  },
  {
    key: 'repeat',
    capability: 'media_player',
    sets: ['set_repeat'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads('set_repeat', 'repeat', (state) => state.media_player?.repeat),
  },
  {
    key: 'fpreset',
    capability: 'fan',
    sets: ['set_preset'],
    movedBy: [],
    group: 'speed',
    isCaptured: true,
    read: reads('set_preset', 'preset', (state) => state.fan?.preset),
  },
  {
    key: 'fspeed',
    capability: 'fan',
    sets: ['set_percentage'],
    movedBy: [],
    group: 'speed',
    isCaptured: true,
    read: reads('set_percentage', 'percentage', (state) => state.fan?.percentage),
  },
  {
    key: 'osc',
    capability: 'fan',
    sets: ['set_oscillating'],
    movedBy: [],
    group: null,
    isCaptured: true,
    read: reads('set_oscillating', 'isOscillating', (state) => state.fan?.isOscillating),
  },
  {
    key: 'dir',
    capability: 'fan',
    sets: ['set_direction'],
    movedBy: [],
    group: null,
    isCaptured: false,
    read: reads('set_direction', 'direction', (state) => state.fan?.direction),
  },
];

/**
 * The name of a command, as the audit log records it.
 *
 * @param command - The command body.
 * @returns Its `command` field.
 */
export function commandNameOf(command: Readonly<Record<string, unknown>>): string {
  const name = command['command'];

  return typeof name === 'string' ? name : '';
}

/**
 * The setting a command sets, for a command a scene may send.
 *
 * @param step - The command.
 * @returns The setting; undefined for a command whose end a scene cannot know.
 */
export function sceneSettingOf(step: CommandStep): SceneSetting | undefined {
  const name = commandNameOf(step.params);

  return SCENE_SETTINGS.find(
    (setting) => setting.capability === step.capability && setting.sets.includes(name),
  );
}

/**
 * Whether a command leaves the entity off: switched off, or its thermostat's mode off.
 *
 * @param step - The command.
 * @returns True for either.
 */
export function isOffStep(step: CommandStep): boolean {
  return (
    (step.capability === 'on_off' && step.params['command'] === 'turn_off') ||
    (step.capability === 'thermostat' && step.params['mode'] === 'off')
  );
}

/**
 * Commands as they are to be sent: in the settings' order, and nothing after an off - a level or a
 * colour sent then would turn most lamps straight back on.
 *
 * @param steps - The commands.
 * @returns Those to send; a command no setting has is left out.
 */
export function inSendingOrder(steps: readonly CommandStep[]): CommandStep[] {
  const ordered = SCENE_SETTINGS.flatMap((setting) =>
    steps.filter((step) => sceneSettingOf(step) === setting),
  );
  const off = ordered.find(isOffStep);

  return off === undefined
    ? ordered
    : ordered.filter(
        (step) =>
          step === off || (off.capability !== 'on_off' && step.capability !== off.capability),
      );
}

/**
 * Reads settings from a state, one of each group: the first that reads.
 *
 * @param settings - Which.
 * @param state - The state.
 * @param paramsOf - The entity's limits.
 * @returns The commands that bring the entity there.
 */
function readSettings(
  settings: readonly SceneSetting[],
  state: CapabilityState,
  paramsOf: ParamsOf,
): CommandStep[] {
  const taken = new Set<string>();

  return settings.flatMap((setting) => {
    const params =
      setting.group !== null && taken.has(setting.group) ? null : setting.read(state, paramsOf);

    if (params === null) {
      return [];
    }

    if (setting.group !== null) {
      taken.add(setting.group);
    }

    return [{ capability: setting.capability, params }];
  });
}

/**
 * The commands that bring an entity to how it is now, for "as it is now".
 *
 * @param state - Its state.
 * @param paramsOf - Its limits.
 * @param also - Settings to take besides the usual ones: those the member already sets.
 * @returns The commands, in the order to send them; none for an entity that reports nothing a
 *   scene can set.
 */
export function captureCommands(
  state: CapabilityState,
  paramsOf: ParamsOf,
  also: ReadonlySet<SceneSettingKey> = new Set(),
): CommandStep[] {
  return inSendingOrder(
    readSettings(
      SCENE_SETTINGS.filter((setting) => setting.isCaptured || also.has(setting.key)),
      state,
      paramsOf,
    ),
  );
}

/**
 * The commands that undo others: each setting they moved, as it was - and only those, since
 * sending the rest again, a volume nobody asked about, would be a change of its own.
 *
 * A lamp that was off is only switched off, whatever was sent to it. One that showed a colour is
 * given its colour back, not its white; one that ran no effect is told to stop the one it was
 * given. A thermostat sent one target is given its target back, also when it reports a range.
 *
 * @param before - The entity's state before.
 * @param sent - What was sent to it.
 * @param paramsOf - Its limits.
 * @returns The commands, in the order to send them; none when there is nothing to go back to.
 */
export function restoreCommandsFor(
  before: CapabilityState,
  sent: readonly CommandStep[],
  paramsOf: ParamsOf,
): CommandStep[] {
  const moved = SCENE_SETTINGS.filter((setting) =>
    sent.some((step) => {
      const name = commandNameOf(step.params);

      return (
        step.capability === setting.capability &&
        (setting.sets.includes(name) || setting.movedBy.includes(name))
      );
    }),
  );

  if (moved.length === 0) {
    return [];
  }

  const isOff = before.on_off?.isOn === false;
  const restored = readSettings(
    SCENE_SETTINGS.filter(
      (setting) =>
        moved.includes(setting) ||
        (setting.key === 'power' && isOff) ||
        (setting.group !== null &&
          moved.some(
            (other) =>
              other.group === setting.group &&
              (setting.group !== 'target' || other.read(before, paramsOf) === null),
          )),
    ),
    before,
    paramsOf,
  );
  const stopped = moved.flatMap((setting): CommandStep[] => {
    const params = setting.readNone?.(before, paramsOf) ?? null;

    return params === null ? [] : [{ capability: setting.capability, params }];
  });

  return inSendingOrder([...restored, ...stopped]);
}

/** How far apart two readings of one value may be and still be the same; 1 for the others. */
const NEAR: Readonly<Record<string, number>> = {
  hue: 2,
  mireds: 3,
  temperature: 0.1,
  low: 0.1,
  high: 0.1,
};

/**
 * Whether an entity already is what a command would make it. Devices round what they are told, so
 * a value a hair away counts as the same.
 *
 * @param state - The entity's state.
 * @param step - The command.
 * @param paramsOf - Its limits.
 * @returns True when sending it would change nothing.
 */
export function isAlreadySo(
  state: CapabilityState,
  step: CommandStep,
  paramsOf: ParamsOf,
): boolean {
  const setting = sceneSettingOf(step);

  if (setting === undefined) {
    return false;
  }

  const now = setting.read(state, paramsOf) ?? setting.readNone?.(state, paramsOf) ?? null;

  return (
    now !== null &&
    Object.entries(step.params).every(([name, wanted]) => {
      const value = now[name];

      if (typeof wanted !== 'number' || typeof value !== 'number') {
        return wanted === value;
      }

      const apart = Math.abs(wanted - value);

      // Hue is a circle: 359 is next to 0.
      return (name === 'hue' ? Math.min(apart, 360 - apart) : apart) <= (NEAR[name] ?? 1);
    })
  );
}
