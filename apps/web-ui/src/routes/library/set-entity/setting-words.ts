/**
 * How an entity will be, in words and in a colour: "On · 40% · Amber", "Closed", "Heat to 21 °C".
 * The one place that says it, for a scene's blocks, its panel and its history.
 */
import {
  isOffStep,
  sceneSettingOf,
  type CommandStep,
  type EntityView,
  type SceneSettingKey,
} from '@nebulahome/contracts';

import { colourName } from '@/components/lamp-color-card';
import { numberFormat } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import { hsColor, kelvinColor, miredsToKelvin } from '@/library/entity-control';
import { temperatureText } from '@/library/reading-format';
import { choiceLabel, settingLabel } from '@/routes/library/set-entity/setting-choices';

/**
 * A number param.
 *
 * @param step - The command.
 * @param name - Which.
 * @returns The number; 0 when it is none.
 */
export function numberIn(step: CommandStep, name: string): number {
  const value = step.params[name];

  return typeof value === 'number' ? value : 0;
}

/**
 * A percentage, as the interface writes it.
 *
 * @param value - 0 to 100.
 * @returns `40%`.
 */
export function percent(value: number): string {
  return `${numberFormat({ maximumFractionDigits: 0 }).format(value)}%`;
}

/**
 * What one command sets, in words that need no name before them.
 *
 * @param key - Its setting.
 * @param step - The command.
 * @param entity - What it is set on.
 * @returns "40%", "Amber", "Closed"; empty for what goes without saying: not muted, still.
 */
export function settingValue(
  key: SceneSettingKey,
  step: CommandStep,
  entity: Pick<EntityView, 'capabilities'>,
): string {
  switch (key) {
    case 'level': {
      return percent(numberIn(step, 'level'));
    }
    case 'white': {
      return percent(numberIn(step, 'white'));
    }
    case 'color': {
      return colourName({ hue: numberIn(step, 'hue'), saturation: numberIn(step, 'saturation') });
    }
    case 'ct': {
      return `${String(miredsToKelvin(numberIn(step, 'mireds')))} K`;
    }
    case 'position': {
      const position = Math.round(numberIn(step, 'position'));

      return position === 0
        ? translate('entitySettings.words.closed', 'Closed')
        : position === 100
          ? translate('entitySettings.words.open', 'Open')
          : translate('entitySettings.words.partlyOpen', '{{value}} open', {
              value: percent(position),
            });
    }
    case 'tilt': {
      return percent(numberIn(step, 'tilt'));
    }
    case 'target': {
      return temperatureText(numberIn(step, 'temperature')).text;
    }
    case 'range': {
      return translate('entitySettings.words.range', '{{low}} to {{high}}', {
        low: temperatureText(numberIn(step, 'low')).figure,
        high: temperatureText(numberIn(step, 'high')).text,
      });
    }
    case 'humidity': {
      return percent(numberIn(step, 'humidity'));
    }
    case 'volume': {
      return percent(numberIn(step, 'volume'));
    }
    case 'fspeed': {
      return percent(numberIn(step, 'percentage'));
    }
    default: {
      return choiceLabel(key, step.params, entity);
    }
  }
}

/** Settings whose value says nothing without their name: "Volume 30%", not "30%". */
const NAMED: ReadonlySet<SceneSettingKey> = new Set([
  'white',
  'tilt',
  'humidity',
  'fanmode',
  'swing',
  'swingh',
  'volume',
  'sound',
  'shuffle',
  'repeat',
  'dir',
]);

/**
 * How an entity will be, all its commands together.
 *
 * @param steps - The commands.
 * @param entity - What they are set on.
 * @returns "On · 40% · Amber"; "Off" alone for what will be off.
 */
export function settingWords(
  steps: readonly CommandStep[],
  entity: Pick<EntityView, 'capabilities' | 'domain'>,
): string {
  if (steps.some((step) => isOffStep(step))) {
    return translate('entitySettings.words.off', 'Off');
  }

  const target = steps.find((step) =>
    ['target', 'range'].includes(sceneSettingOf(step)?.key ?? ''),
  );

  return steps
    .flatMap((step) => {
      const key = sceneSettingOf(step)?.key;

      if (key === undefined) {
        return [];
      }

      // The mode and the temperature are one thing to say.
      if (key === 'hvac' && target !== undefined) {
        return [
          translate('entitySettings.words.modeTo', '{{mode}} to {{temperature}}', {
            mode: settingValue(key, step, entity),
            temperature: settingValue(sceneSettingOf(target)?.key ?? 'target', target, entity),
          }),
        ];
      }

      if (step === target && steps.some((other) => sceneSettingOf(other)?.key === 'hvac')) {
        return [];
      }

      if (key === 'mute') {
        return step.params['isMuted'] === true
          ? [translate('entitySettings.words.muted', 'Muted')]
          : [];
      }

      if (key === 'osc') {
        return step.params['isOscillating'] === true
          ? [translate('entitySettings.words.oscillating', 'Oscillating')]
          : [];
      }

      const value = settingValue(key, step, entity);

      return [
        NAMED.has(key)
          ? translate('entitySettings.words.named', '{{name}} {{value}}', {
              name: settingLabel(key, entity),
              value: value.toLocaleLowerCase(),
            })
          : value,
      ];
    })
    .filter((words) => words !== '')
    .join(' · ');
}

/** The colour of each domain's blocks, for what has no colour of its own. */
const DOMAIN_TINTS: Readonly<Record<string, string>> = {
  light: 'var(--color-lamp)',
  cover: 'var(--color-cyan)',
  media_player: 'var(--color-violet)',
  lock: 'var(--color-success)',
};

/** The colour of each mode of a thermostat; heat for any other. */
const MODE_TINTS: Readonly<Record<string, string>> = {
  cool: 'var(--color-cyan)',
  dry: 'var(--color-cyan)',
  fan_only: 'var(--color-cyan)',
};

/**
 * A lamp's own colour as it can be read: words, icons and a ring are drawn in it, and on the light
 * theme's white most lamps' colours would hardly show.
 *
 * @param colour - The colour.
 * @returns It, darker in the light theme.
 */
function legible(colour: string): string {
  return `light-dark(color-mix(in oklab, ${colour} 55%, black), ${colour})`;
}

/**
 * The colour an entity will have: a lamp's own light, a thermostat's mode, its kind's; grey for
 * what will be off.
 *
 * @param steps - The commands.
 * @param domain - What kind of thing it is.
 * @returns A CSS colour.
 */
export function settingTint(steps: readonly CommandStep[], domain: string): string {
  if (steps.some((step) => isOffStep(step))) {
    return 'var(--color-foreground-subtle)';
  }

  for (const step of steps) {
    const key = sceneSettingOf(step)?.key;

    if (key === 'color') {
      return legible(hsColor(numberIn(step, 'hue'), numberIn(step, 'saturation')));
    }

    if (key === 'ct') {
      return legible(kelvinColor(miredsToKelvin(numberIn(step, 'mireds'))));
    }

    if (key === 'hvac') {
      return MODE_TINTS[String(step.params['mode'])] ?? 'var(--color-heat)';
    }
  }

  return domain === 'climate'
    ? 'var(--color-heat)'
    : (DOMAIN_TINTS[domain] ?? 'var(--color-primary)');
}
