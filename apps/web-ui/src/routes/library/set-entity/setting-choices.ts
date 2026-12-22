/**
 * The settings that are one choice of a few, in words of a state: On, Closed, Playing, Eco. The
 * cards beside this say what a block does ("Turn on"); this says how the entity ends up, which is
 * what a scene stores.
 */
import {
  SCENE_SETTINGS,
  sceneSettingOf,
  type CapabilityState,
  type CommandStep,
  type EntityView,
  type JsonObject,
  type SceneSettingKey,
} from '@nebulahome/contracts';

import { text, translate } from '@/i18n/messages';
import { humanise } from '@/lib/command-choices';
import { paramsOf } from '@/library/entity-control';
import {
  cardDef,
  cardLabel,
  cardNew,
  cardsFor,
  HVAC_MODES,
} from '@/routes/library/set-entity/cards';

/** One choice, and the command's params that make it. */
export type SettingChoice = {
  readonly label: string;
  readonly params: JsonObject;
};

/**
 * On and off, for a flag.
 *
 * @param command - The command.
 * @param field - The flag's param.
 * @returns The two choices.
 */
function onOff(command: string, field: string): SettingChoice[] {
  return [
    { label: translate('entitySettings.words.on', 'On'), params: { command, [field]: true } },
    { label: translate('entitySettings.words.off', 'Off'), params: { command, [field]: false } },
  ];
}

/**
 * A device's own names, written as they are.
 *
 * @param command - The command.
 * @param field - The name's param.
 * @param names - The names it declares.
 * @returns A choice for each.
 */
function named(
  command: string,
  field: string,
  names: readonly string[] | undefined,
): SettingChoice[] {
  return (names ?? []).map((name) => ({
    label: humanise(name),
    params: { command, [field]: name },
  }));
}

/**
 * The choices of a setting.
 *
 * @param key - The setting.
 * @param entity - What it is set on: an entity, or what several have in common.
 * @returns The choices, in order; null for a setting that is a number or a colour.
 */
export function choicesOf(
  key: SceneSettingKey,
  entity: Pick<EntityView, 'capabilities'>,
): SettingChoice[] | null {
  switch (key) {
    case 'power': {
      return [
        { label: translate('entitySettings.words.on', 'On'), params: { command: 'turn_on' } },
        { label: translate('entitySettings.words.off', 'Off'), params: { command: 'turn_off' } },
      ];
    }
    case 'cover': {
      return [
        { label: translate('entitySettings.words.open', 'Open'), params: { command: 'open' } },
        { label: translate('entitySettings.words.closed', 'Closed'), params: { command: 'close' } },
      ];
    }
    case 'lock': {
      return [
        { label: translate('entitySettings.words.locked', 'Locked'), params: { command: 'lock' } },
        {
          label: translate('entitySettings.words.unlocked', 'Unlocked'),
          params: { command: 'unlock' },
        },
      ];
    }
    case 'playback': {
      const canStop = paramsOf(entity, 'media_player')?.canStop ?? true;

      return [
        {
          label: translate('entitySettings.words.playing', 'Playing'),
          params: { command: 'play' },
        },
        { label: translate('entitySettings.words.paused', 'Paused'), params: { command: 'pause' } },
        ...(canStop
          ? [
              {
                label: translate('entitySettings.words.stopped', 'Stopped'),
                params: { command: 'stop' },
              },
            ]
          : []),
      ];
    }
    case 'mute': {
      return onOff('set_mute', 'isMuted');
    }
    case 'shuffle': {
      return onOff('set_shuffle', 'isShuffled');
    }
    case 'osc': {
      return onOff('set_oscillating', 'isOscillating');
    }
    case 'repeat': {
      return [
        {
          label: translate('entitySettings.words.repeatOff', 'Off'),
          params: { command: 'set_repeat', repeat: 'off' },
        },
        {
          label: translate('entitySettings.words.repeatAll', 'All'),
          params: { command: 'set_repeat', repeat: 'all' },
        },
        {
          label: translate('entitySettings.words.repeatOne', 'One'),
          params: { command: 'set_repeat', repeat: 'one' },
        },
      ];
    }
    case 'dir': {
      return [
        {
          label: translate('entitySettings.words.forward', 'Forward'),
          params: { command: 'set_direction', direction: 'forward' },
        },
        {
          label: translate('entitySettings.words.reverse', 'Reverse'),
          params: { command: 'set_direction', direction: 'reverse' },
        },
      ];
    }
    case 'hvac': {
      return (paramsOf(entity, 'thermostat')?.supportedModes ?? []).map((mode) => {
        const name = HVAC_MODES[mode];

        return {
          label: name === undefined ? humanise(mode) : text(name),
          params: { command: 'set_mode', mode },
        };
      });
    }
    case 'effect': {
      return [
        {
          label: translate('entitySettings.words.noEffect', 'None'),
          params: { command: 'set_effect', effect: null },
        },
        ...(paramsOf(entity, 'effect')?.effects ?? []).map((effect) => ({
          // The device's own name for it, never touched.
          label: effect,
          params: { command: 'set_effect', effect },
        })),
      ];
    }
    case 'preset': {
      return named('set_preset', 'preset', paramsOf(entity, 'thermostat')?.presets);
    }
    case 'fanmode': {
      return named('set_fan_mode', 'fanMode', paramsOf(entity, 'thermostat')?.fanModes);
    }
    case 'swing': {
      return named('set_swing', 'swingMode', paramsOf(entity, 'thermostat')?.swingModes);
    }
    case 'swingh': {
      return named(
        'set_swing_horizontal',
        'swingMode',
        paramsOf(entity, 'thermostat')?.swingHorizontalModes,
      );
    }
    case 'source': {
      return (paramsOf(entity, 'media_player')?.supportedSources ?? []).map((source) => ({
        label: source,
        params: { command: 'set_source', source },
      }));
    }
    case 'sound': {
      return named('set_sound_mode', 'soundMode', paramsOf(entity, 'media_player')?.soundModes);
    }
    case 'fpreset': {
      return named('set_preset', 'preset', paramsOf(entity, 'fan')?.presets);
    }
    default: {
      return null;
    }
  }
}

/**
 * A choice's params as one string, whatever order they were written in.
 *
 * @param params - The params.
 * @returns The string: two choices with the same are the same.
 */
export function choiceId(params: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(Object.entries(params).toSorted(([a], [b]) => a.localeCompare(b)));
}

/**
 * What a command chooses, in words.
 *
 * @param key - Its setting.
 * @param params - Its params.
 * @param entity - What it is set on.
 * @returns The choice's label; the value itself when the entity no longer offers it.
 */
export function choiceLabel(
  key: SceneSettingKey,
  params: Readonly<Record<string, unknown>>,
  entity: Pick<EntityView, 'capabilities'>,
): string {
  const wanted = choiceId(params);
  const chosen = choicesOf(key, entity)?.find((choice) => choiceId(choice.params) === wanted);

  if (chosen !== undefined) {
    return chosen.label;
  }

  const [, value] = Object.entries(params).find(([name]) => name !== 'command') ?? [];

  return typeof value === 'string' ? humanise(value) : '';
}

/**
 * The settings an entity takes, in the order they are sent. A cover that goes to a position is not
 * offered Open and Closed too, which are two of its positions.
 *
 * @param entity - The entity, or what several have in common; none while there is none.
 * @param members - The entities behind a common one.
 * @returns The settings.
 */
export function settingsOf(
  entity: EntityView | undefined,
  members?: readonly EntityView[],
): SceneSettingKey[] {
  const offered = new Set<string>(cardsFor(entity, members));

  return SCENE_SETTINGS.map((setting) => setting.key).filter(
    (key) => offered.has(key) && !(key === 'cover' && offered.has('position')),
  );
}

/**
 * What a setting is called: a cover's Open or Closed is its position.
 *
 * @param key - The setting.
 * @param entity - What it is set on.
 * @returns The name.
 */
export function settingLabel(
  key: SceneSettingKey,
  entity: Pick<EntityView, 'domain'> | undefined,
): string {
  return cardLabel(key === 'cover' ? 'position' : key, entity);
}

/**
 * A setting just added: as the entity is now when it says, else at its usual start, inside the
 * entity's own limits.
 *
 * @param key - The setting.
 * @param entity - What it is set on.
 * @param state - Its state now, for one entity.
 * @returns The command.
 */
export function newStep(
  key: SceneSettingKey,
  entity: EntityView | undefined,
  state?: CapabilityState,
): CommandStep {
  const now =
    state === undefined
      ? null
      : (SCENE_SETTINGS.find((setting) => setting.key === key)?.read(
          state,
          (capability) =>
            entity?.capabilities.find((entry) => entry.capability === capability)?.params,
        ) ?? null);

  if (now !== null) {
    return { capability: cardDef(key).capability, params: now };
  }

  // The clock is only for the cards that set a time, which no setting here is.
  const step = cardNew(key, { entity, state, timeZone: 'UTC', now: 0 });

  if (sceneSettingOf(step)?.key === key) {
    return step;
  }

  const [first] = (entity === undefined ? null : choicesOf(key, entity)) ?? [];

  return first === undefined ? step : { capability: step.capability, params: first.params };
}
