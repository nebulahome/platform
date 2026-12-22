/**
 * What sits under each Set entity card's header (Appendix B of the tree editor's plan): the
 * control for what the card sets, drawn from the kit's field primitives and from the entity's own
 * limits - a lamp's whites, a thermostat's range, a robot's rooms.
 *
 * One choice goes through {@link OneOf}, so a short list is a row of buttons and a long one a
 * menu. A command that changes - Open to Close, Set to Step up - keeps only the fields the new
 * one takes ({@link fitParams}). A bar dragged or a field typed in names itself as it changes, so
 * the drag or the word is one Undo step.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { secondsOfDay } from '@nebulahome/contracts';
import {
  AppIcon,
  DateField,
  ReadingBar,
  Slider,
  Stepper,
  TextField,
  TimeField,
  type WheelColor,
} from '@nebulahome/ui';

import { ColorPicker } from '@/components/color-picker';
import { numberFormat } from '@/i18n/formatters';
import { text } from '@/i18n/messages';
import { humanise } from '@/lib/command-choices';
import {
  isPasswordText,
  kelvinRangeOf,
  kelvinToMireds,
  miredsToKelvin,
  paramsOf,
  warmthGradient,
} from '@/library/entity-control';
import { temperatureText } from '@/library/reading-format';
import { clockOf, momentOf, wallOf } from '@/library/time-values';
import { OneOf, type ChoiceOption } from '@/routes/library/automation-tree/panel/fields/one-of';
import { CustomCommandFields } from '@/routes/library/automation-tree/panel/set-entity/custom-command-fields';
import { VacuumRoomPick } from '@/routes/library/entity/controls/vacuum-control';

import {
  CLEAN_MODES,
  cardLabel,
  fitParams,
  HVAC_MODES,
  minutesAndSeconds,
  readMinutesAndSeconds,
  type CardContext,
  type CardKey,
} from './cards';

/** The value that stands for "no effect" among a lamp's effects, which no effect is called. */
const NO_EFFECT = '\u0000';

/** What a card's body needs. */
export type CardBodyProps = {
  readonly cardKey: CardKey;

  /** The capability its command goes to. */
  readonly capability: string;

  /** Its command body. */
  readonly params: Readonly<Record<string, unknown>>;

  /** The entity and the house's clock. */
  readonly context: CardContext;

  /**
   * Called with the body as it now stands; `field` names the one being dragged or typed in, so
   * the changes it makes are one Undo step.
   */
  readonly onChange: (params: Readonly<Record<string, unknown>>, field?: string) => void;
};

/**
 * Options for a row of buttons or a menu: glyphs only in a menu, as the board draws them.
 *
 * @param options - The options, with their glyphs.
 * @returns The options for {@link OneOf}.
 */
function choices(options: readonly ChoiceOption[]): ChoiceOption[] {
  return options.length > 4 ? [...options] : options.map(({ value, label }) => ({ value, label }));
}

/**
 * A plain line under a control: what it cannot say itself.
 *
 * @param props - The line.
 * @param props.children - What it says.
 * @returns The line.
 */
function Hint(props: { readonly children: ReactNode }) {
  return <p className="-mt-1 text-caption text-foreground-subtle">{props.children}</p>;
}

/**
 * The words under a bar's ends - and its middle, when it has one.
 *
 * @param props - The words.
 * @param props.words - From left to right.
 * @returns The row.
 */
function EndLabels(props: { readonly words: readonly string[] }) {
  return (
    <div
      aria-hidden="true"
      className="-mt-1.5 flex justify-between gap-2 font-mono text-micro text-foreground-subtle tabular"
    >
      {props.words.map((each) => (
        <span key={each}>{each}</span>
      ))}
    </div>
  );
}

/**
 * A number written as the interface writes it, to a tenth at most.
 *
 * @param value - The number.
 * @returns It, written.
 */
function figure(value: number): string {
  return numberFormat({ maximumFractionDigits: 1, useGrouping: false }).format(value);
}

/**
 * A number param, or a fallback.
 *
 * @param value - The param.
 * @param fallback - What stands in when it is not a number.
 * @returns The number.
 */
function numberOf(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * The colour card (`lamp-color-card.tsx`): ring, light, saturation, common colours, Hex or HSL and
 * the dropper. It shows the colour as it moves and writes it once let go.
 *
 * @param props - The colour and where it goes.
 * @param props.hue - Its hue.
 * @param props.saturation - Its saturation.
 * @param props.onCommit - Called with the colour chosen.
 * @returns The picker.
 */
function ColorCard(props: {
  readonly hue: number;
  readonly saturation: number;
  readonly onCommit: (color: WheelColor) => void;
}) {
  const { hue, saturation, onCommit } = props;
  const [preview, setPreview] = useState<WheelColor | null>(null);

  return (
    <ColorPicker
      look="card"
      value={preview ?? { hue, saturation }}
      onChange={setPreview}
      onCommit={(color) => {
        setPreview(null);
        onCommit({ hue: Math.round(color.hue), saturation: Math.round(color.saturation) });
      }}
    />
  );
}

/**
 * A number typed as text, kept as typed until it reads, so `4,` can become `4,5`.
 *
 * @param props - The field.
 * @param props.label - What it is.
 * @param props.value - The number now.
 * @param props.show - How the number is written in the box.
 * @param props.read - Reads what is typed; null while it does not read.
 * @param props.trail - The unit at its right.
 * @param props.hint - A line under it.
 * @param props.onChange - Called with each number that reads.
 * @returns The field.
 */
function TypedNumber(props: {
  readonly label: string;
  readonly value: number;
  readonly show: (value: number) => string;
  readonly read: (typed: string) => number | null;
  readonly trail: string;
  readonly hint: string;
  readonly onChange: (value: number) => void;
}) {
  const { label, value, show, read, trail, hint, onChange } = props;
  const [typed, setTyped] = useState<string | null>(null);

  return (
    <TextField
      label={label}
      isLabelHidden
      inputMode="decimal"
      autoComplete="off"
      className="font-mono"
      trail={trail}
      hint={hint}
      value={typed ?? show(value)}
      onChange={(event) => {
        setTyped(event.target.value);
        const next = read(event.target.value);

        if (next !== null) {
          onChange(next);
        }
      }}
      onBlur={() => {
        setTyped(null);
      }}
    />
  );
}

/**
 * Reads a decimal typed with a point or a comma.
 *
 * @param typed - As typed.
 * @returns The number, or null.
 */
function readDecimal(typed: string): number | null {
  const trimmed = typed.trim().replace(',', '.');
  const value = Number(trimmed);

  return trimmed === '' || !Number.isFinite(value) ? null : value;
}

/**
 * Renders one card's body.
 *
 * @param props - See {@link CardBodyProps}.
 * @returns The controls; null for a card with nothing to set.
 */
export function CardBody(props: CardBodyProps) {
  const { t } = useTranslation();
  const { cardKey, capability, params, context, onChange } = props;
  const { entity, state, timeZone } = context;
  const label = cardLabel(cardKey, entity);
  const command = typeof params['command'] === 'string' ? params['command'] : '';

  /**
   * Sets one field of the body.
   *
   * @param field - Which.
   * @param value - Its value.
   * @param isLive - Whether it is being dragged or typed: one Undo step for all of it.
   */
  const set = (field: string, value: unknown, isLive = false): void => {
    onChange({ ...params, [field]: value }, isLive ? field : undefined);
  };

  /**
   * Switches the command, keeping only the fields the new one takes.
   *
   * @param next - The command.
   */
  const setCommand = (next: string): void => {
    onChange(fitParams({ capability, params: { ...params, command: next } }).params);
  };

  /**
   * A choice between two, written as true or false.
   *
   * @param field - The flag.
   * @param yes - What true reads.
   * @param no - What false reads.
   * @returns The control.
   */
  const flag = (field: string, yes: string, no: string): ReactNode => (
    <OneOf
      label={label}
      isLabelHidden
      options={[
        { value: 'true', label: yes },
        { value: 'false', label: no },
      ]}
      value={params[field] === true ? 'true' : 'false'}
      onChange={(next) => {
        set(field, next === 'true');
      }}
    />
  );

  /**
   * One of a list of names, written as it is.
   *
   * @param field - The field.
   * @param names - The device's names.
   * @param icon - Their glyph, in a menu.
   * @returns The control.
   */
  const named = (
    field: string,
    names: readonly string[],
    icon?: ChoiceOption['icon'],
  ): ReactNode => (
    <OneOf
      label={label}
      isLabelHidden
      options={choices(
        names.map((name) => ({
          value: name,
          label: humanise(name),
          ...(icon === undefined ? {} : { icon }),
        })),
      )}
      value={typeof params[field] === 'string' ? params[field] : ''}
      onChange={(next) => {
        set(field, next);
      }}
    />
  );

  /**
   * The commands of a card, as a row or a menu.
   *
   * @param options - The commands it may send.
   * @returns The control.
   */
  const commands = (options: readonly ChoiceOption[]): ReactNode => (
    <OneOf
      label={label}
      isLabelHidden
      options={choices(options)}
      value={command}
      onChange={setCommand}
    />
  );

  switch (cardKey) {
    case 'power': {
      return commands([
        { value: 'turn_on', label: t('automationCards.power.turnOn', 'Turn on') },
        { value: 'turn_off', label: t('automationCards.power.turnOff', 'Turn off') },
        { value: 'toggle', label: t('automationCards.power.toggle', 'Toggle') },
      ]);
    }
    case 'level': {
      const level = numberOf(params['level'], 0);
      const isLight = entity?.domain === 'light';

      return (
        <Slider
          look="bar"
          isLabelHidden
          label={label}
          min={0}
          max={100}
          value={level}
          display={`${String(Math.round(level))} %`}
          fill={isLight ? 'warm' : 'accent'}
          icon={<AppIcon id="sun" size={14} />}
          onChange={(next) => {
            set('level', Math.round(next), true);
          }}
        />
      );
    }
    case 'color': {
      return (
        <ColorCard
          hue={numberOf(params['hue'], 0)}
          saturation={numberOf(params['saturation'], 100)}
          onCommit={(color) => {
            onChange({ ...params, hue: color.hue, saturation: color.saturation });
          }}
        />
      );
    }
    case 'white': {
      const white = numberOf(params['white'], 0);

      return (
        <>
          <Slider
            look="bar"
            isLabelHidden
            label={t('automationCards.white.bar', 'White')}
            min={0}
            max={100}
            value={white}
            display={`${String(Math.round(white))} %`}
            fill="warm"
            icon={<AppIcon size={14} id="sun-medium" />}
            onChange={(next) => {
              set('white', Math.round(next), true);
            }}
          />
          <Hint>
            {t('automationCards.white.hint', 'The lamp’s own white channel, beside its colour.')}
          </Hint>
        </>
      );
    }
    case 'ct': {
      const range = kelvinRangeOf(entity);
      const kelvin = Math.min(
        range.max,
        Math.max(range.min, miredsToKelvin(numberOf(params['mireds'], 370))),
      );
      const presets = [
        { kelvin: 2700, label: t('automationCards.ct.warm', 'Warm') },
        { kelvin: 4000, label: t('automationCards.ct.neutral', 'Neutral') },
        { kelvin: 6500, label: t('automationCards.ct.daylight', 'Daylight') },
      ].filter((preset) => preset.kelvin >= range.min && preset.kelvin <= range.max);

      return (
        <>
          <Slider
            look="bar"
            isLabelHidden
            label={t('automationCards.ct.bar', 'Warm · cool')}
            caption={label}
            min={range.min}
            max={range.max}
            step={50}
            value={kelvin}
            display={`${String(kelvin)} K`}
            gradient={warmthGradient(range.min, range.max)}
            onChange={(next) => {
              set('mireds', kelvinToMireds(next), true);
            }}
          />
          <EndLabels words={[`${String(range.min)} K`, `${String(range.max)} K`]} />
          {presets.length === 0 ? null : (
            <OneOf
              label={t('automationCards.ct.presets', 'Common whites')}
              isLabelHidden
              options={presets.map((preset) => ({
                value: String(kelvinToMireds(preset.kelvin)),
                label: preset.label,
              }))}
              value={String(numberOf(params['mireds'], 0))}
              onChange={(next) => {
                set('mireds', Number(next));
              }}
            />
          )}
        </>
      );
    }
    case 'effect': {
      const effects = entity === undefined ? [] : (paramsOf(entity, 'effect')?.effects ?? []);

      return (
        <OneOf
          label={label}
          isLabelHidden
          options={choices([
            ...effects.map((effect) => ({
              value: effect,
              label: effect,
              icon: 'sparkles' as const,
            })),
            {
              value: NO_EFFECT,
              label: t('automationCards.effect.stop', 'Stop the effect'),
              icon: 'circle-slash',
              note: t('automationCards.effect.stopNote', 'Back to a plain light'),
            },
          ])}
          value={typeof params['effect'] === 'string' ? params['effect'] : NO_EFFECT}
          onChange={(next) => {
            set('effect', next === NO_EFFECT ? null : next);
          }}
        />
      );
    }
    case 'cover': {
      return commands([
        { value: 'open', label: t('automationCards.cover.open', 'Open') },
        { value: 'close', label: t('automationCards.cover.close', 'Close') },
        { value: 'stop', label: t('automationCards.cover.stop', 'Stop') },
      ]);
    }
    case 'position':
    case 'tilt': {
      const isPosition = cardKey === 'position';
      const value = numberOf(params[cardKey], 0);

      return (
        <>
          <Slider
            look="bar"
            isLabelHidden
            label={
              isPosition
                ? t('automationCards.position.bar', 'Open')
                : t('automationCards.tilt.bar', 'Tilt')
            }
            caption={label}
            min={0}
            max={100}
            value={value}
            display={`${String(Math.round(value))} %`}
            fill="cyan"
            icon={<AppIcon size={14} id={isPosition ? 'blinds' : 'rotate-3d'} />}
            onChange={(next) => {
              set(cardKey, Math.round(next), true);
            }}
          />
          <EndLabels
            words={
              isPosition
                ? [
                    t('automationCards.position.closed', 'Closed'),
                    t('automationCards.position.open', 'Open'),
                  ]
                : [t('automationCards.tilt.shut', 'Shut'), t('automationCards.tilt.open', 'Open')]
            }
          />
        </>
      );
    }
    case 'lock': {
      const limits = entity === undefined ? null : paramsOf(entity, 'lock');
      const length = limits?.codeLength;

      return (
        <>
          {commands([
            { value: 'lock', label: t('automationCards.lock.lock', 'Lock') },
            { value: 'unlock', label: t('automationCards.lock.unlock', 'Unlock') },
            ...(limits?.canOpen === true
              ? [{ value: 'open', label: t('automationCards.lock.open', 'Open the door') }]
              : []),
          ])}
          {limits?.hasCode === true ? (
            <TextField
              label={t('automationCards.lock.code', 'Code')}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={length ?? 16}
              placeholder={'•'.repeat(length ?? 4)}
              className="font-mono tracking-widest"
              hint={
                length === undefined
                  ? t('automationCards.lock.codeHint', 'When the lock asks for one.')
                  : t('automationCards.lock.codeDigits', {
                      count: length,
                      defaultValue_one: '{{count}} digit, when the lock asks for one.',
                      defaultValue_other: '{{count}} digits, when the lock asks for one.',
                    })
              }
              value={typeof params['code'] === 'string' ? params['code'] : ''}
              onChange={(event) => {
                const code = event.target.value;
                const rest = Object.fromEntries(
                  Object.entries(params).filter(([field]) => field !== 'code'),
                );

                onChange(code === '' ? rest : { ...rest, code }, 'code');
              }}
            />
          ) : null}
        </>
      );
    }
    case 'target': {
      const limits = entity === undefined ? null : paramsOf(entity, 'thermostat');
      const min = limits?.minTemperature ?? 7;
      const max = limits?.maxTemperature ?? 30;
      const now = state?.thermostat?.currentTemperature;

      return (
        <>
          <Stepper
            size="large"
            label={label}
            min={min}
            max={max}
            step={limits?.temperatureStep ?? 0.5}
            value={numberOf(params['temperature'], 21)}
            format={(value) => temperatureText(value).text}
            onChange={(value) => {
              set('temperature', value);
            }}
          />
          <EndLabels
            words={[
              temperatureText(min).text,
              ...(now === undefined
                ? []
                : [
                    t('automationCards.target.now', 'now {{value}} in the room', {
                      value: temperatureText(now).text,
                    }),
                  ]),
              temperatureText(max).text,
            ]}
          />
        </>
      );
    }
    case 'range': {
      const limits = entity === undefined ? null : paramsOf(entity, 'thermostat');
      const min = limits?.minTemperature ?? 7;
      const max = limits?.maxTemperature ?? 30;
      const step = limits?.temperatureStep ?? 0.5;
      const low = numberOf(params['low'], 19);
      const high = numberOf(params['high'], 24);
      const now = state?.thermostat?.currentTemperature;

      return (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Stepper
              size="field"
              label={t('automationCards.range.low', 'Heat below')}
              min={min}
              max={high}
              step={step}
              value={low}
              format={(value) => temperatureText(value).text}
              onChange={(value) => {
                set('low', value);
              }}
            />
            <Stepper
              size="field"
              label={t('automationCards.range.high', 'Cool above')}
              min={low}
              max={max}
              step={step}
              value={high}
              format={(value) => temperatureText(value).text}
              onChange={(value) => {
                set('high', value);
              }}
            />
          </div>
          <ReadingBar
            label={t(
              'automationCards.range.reading',
              'It heats below {{low}} and cools above {{high}}',
              { low: temperatureText(low).text, high: temperatureText(high).text },
            )}
            min={min}
            max={max}
            reading={now ?? null}
            zones={[
              { from: min, to: low, tone: 'heat' },
              { from: high, to: max, tone: 'cyan' },
            ]}
            ends={[temperatureText(min).text, temperatureText(max).text]}
            {...(now === undefined
              ? {}
              : {
                  middle: t('automationCards.range.now', 'now {{value}}', {
                    value: temperatureText(now).text,
                  }),
                })}
          />
        </>
      );
    }
    case 'hvac': {
      const modes =
        entity === undefined ? [] : (paramsOf(entity, 'thermostat')?.supportedModes ?? []);
      const looks: Readonly<Record<string, { icon: ChoiceOption['icon']; note: string }>> = {
        off: { icon: 'power-off', note: t('automationCards.hvac.offNote', 'Nothing runs') },
        heat: { icon: 'flame', note: t('automationCards.hvac.heatNote', 'Warm to the target') },
        cool: { icon: 'snowflake', note: t('automationCards.hvac.coolNote', 'Cool to the target') },
        auto: {
          icon: 'refresh-cw',
          note: t('automationCards.hvac.autoNote', 'Heat or cool as needed'),
        },
        fan_only: { icon: 'fan', note: t('automationCards.hvac.fanOnlyNote', 'Air only') },
        dry: { icon: 'droplet', note: t('automationCards.hvac.dryNote', 'Take moisture out') },
      };

      return (
        <OneOf
          label={label}
          isLabelHidden
          options={choices(
            modes.map((mode) => {
              const name = HVAC_MODES[mode];
              const look = looks[mode];

              return {
                value: mode,
                label: name === undefined ? humanise(mode) : text(name),
                ...(look?.icon === undefined ? {} : { icon: look.icon }),
                ...(look === undefined ? {} : { note: look.note }),
              };
            }),
          )}
          value={typeof params['mode'] === 'string' ? params['mode'] : ''}
          onChange={(next) => {
            set('mode', next);
          }}
        />
      );
    }
    case 'preset': {
      return named(
        'preset',
        entity === undefined ? [] : (paramsOf(entity, 'thermostat')?.presets ?? []),
        'bookmark',
      );
    }
    case 'fanmode': {
      return named(
        'fanMode',
        entity === undefined ? [] : (paramsOf(entity, 'thermostat')?.fanModes ?? []),
      );
    }
    case 'swing': {
      return named(
        'swingMode',
        entity === undefined ? [] : (paramsOf(entity, 'thermostat')?.swingModes ?? []),
      );
    }
    case 'swingh': {
      return named(
        'swingMode',
        entity === undefined ? [] : (paramsOf(entity, 'thermostat')?.swingHorizontalModes ?? []),
        'arrow-left-right',
      );
    }
    case 'humidity': {
      const limits = entity === undefined ? null : paramsOf(entity, 'thermostat');
      const min = limits?.minHumidity ?? 30;
      const max = limits?.maxHumidity ?? 99;
      const humidity = numberOf(params['humidity'], 45);

      return (
        <>
          <Slider
            look="bar"
            isLabelHidden
            label={t('automationCards.humidity.bar', 'Humidity')}
            caption={label}
            min={min}
            max={max}
            value={humidity}
            display={`${String(Math.round(humidity))} %`}
            fill="cyan"
            icon={<AppIcon size={14} id="droplets" />}
            onChange={(next) => {
              set('humidity', Math.round(next), true);
            }}
          />
          <EndLabels words={[`${figure(min)} %`, `${figure(max)} %`]} />
        </>
      );
    }
    case 'playback': {
      const limits = entity === undefined ? null : paramsOf(entity, 'media_player');
      const canStop = limits?.canStop ?? true;
      const canSkip = limits?.canSkip ?? true;

      return (
        <>
          {commands([
            {
              value: 'play',
              label: t('automationCards.playback.play', 'Play'),
              icon: 'play',
              note: t('automationCards.playback.playNote', 'What was playing last'),
            },
            { value: 'pause', label: t('automationCards.playback.pause', 'Pause'), icon: 'pause' },
            ...(canStop
              ? [
                  {
                    value: 'stop',
                    label: t('automationCards.playback.stop', 'Stop'),
                    icon: 'square' as const,
                  },
                ]
              : []),
            ...(canSkip
              ? [
                  {
                    value: 'next',
                    label: t('automationCards.playback.next', 'Next track'),
                    icon: 'skip-forward' as const,
                  },
                  {
                    value: 'previous',
                    label: t('automationCards.playback.previous', 'Previous track'),
                    icon: 'skip-back' as const,
                  },
                ]
              : []),
          ])}
          {command === 'play' ? (
            <Hint>
              {t(
                'automationCards.playback.hint',
                'To pick the music, use the Music package’s service.',
              )}
            </Hint>
          ) : null}
        </>
      );
    }
    case 'volume': {
      const limits = entity === undefined ? null : paramsOf(entity, 'media_player');
      const volume = numberOf(params['volume'], 30);

      return (
        <>
          {commands([
            { value: 'set_volume', label: t('automationCards.volume.set', 'Set') },
            ...(limits?.hasVolumeStep === true
              ? [
                  { value: 'volume_up', label: t('automationCards.volume.up', 'Step up') },
                  { value: 'volume_down', label: t('automationCards.volume.down', 'Step down') },
                ]
              : []),
          ])}
          {command === 'set_volume' ? (
            <Slider
              look="bar"
              isLabelHidden
              label={label}
              min={0}
              max={100}
              value={volume}
              display={`${String(Math.round(volume))} %`}
              fill="violet"
              icon={<AppIcon size={14} id="volume-2" />}
              onChange={(next) => {
                set('volume', Math.round(next), true);
              }}
            />
          ) : null}
        </>
      );
    }
    case 'mute': {
      return flag(
        'isMuted',
        t('automationCards.mute.mute', 'Mute'),
        t('automationCards.mute.unmute', 'Unmute'),
      );
    }
    case 'source': {
      return named(
        'source',
        entity === undefined ? [] : (paramsOf(entity, 'media_player')?.supportedSources ?? []),
        'radio',
      );
    }
    case 'sound': {
      return named(
        'soundMode',
        entity === undefined ? [] : (paramsOf(entity, 'media_player')?.soundModes ?? []),
        'audio-lines',
      );
    }
    case 'shuffle':
    case 'osc': {
      return flag(
        cardKey === 'shuffle' ? 'isShuffled' : 'isOscillating',
        t('automationCards.flag.on', 'On'),
        t('automationCards.flag.off', 'Off'),
      );
    }
    case 'repeat': {
      return (
        <OneOf
          label={label}
          isLabelHidden
          options={[
            { value: 'off', label: t('automationCards.repeat.off', 'Off') },
            { value: 'all', label: t('automationCards.repeat.all', 'All') },
            { value: 'one', label: t('automationCards.repeat.one', 'One') },
          ]}
          value={typeof params['repeat'] === 'string' ? params['repeat'] : 'all'}
          onChange={(next) => {
            set('repeat', next);
          }}
        />
      );
    }
    case 'seek': {
      return (
        <TypedNumber
          label={t('automationCards.seek.position', 'Position')}
          value={numberOf(params['positionSeconds'], 0)}
          show={minutesAndSeconds}
          read={readMinutesAndSeconds}
          trail={t('automationCards.seek.unit', 'min : s')}
          hint={t('automationCards.seek.hint', 'From the start of what is playing.')}
          onChange={(value) => {
            set('positionSeconds', value, true);
          }}
        />
      );
    }
    case 'snapshot': {
      return (
        <Hint>
          {t(
            'automationCards.snapshot.hint',
            'Nothing to set: it takes a picture when the block runs. It shows on the camera’s page.',
          )}
        </Hint>
      );
    }
    case 'record': {
      return (
        <>
          <OneOf
            label={label}
            isLabelHidden
            options={[
              { value: '10', label: t('automationCards.record.s10', '10 s') },
              { value: '30', label: t('automationCards.record.s30', '30 s') },
              { value: '60', label: t('automationCards.record.min1', '1 min') },
              { value: '300', label: t('automationCards.record.min5', '5 min') },
            ]}
            value={String(numberOf(params['durationSeconds'], 30))}
            onChange={(next) => {
              set('durationSeconds', Number(next));
            }}
          />
          <Hint>{t('automationCards.record.hint', 'Up to an hour.')}</Hint>
        </>
      );
    }
    case 'motion': {
      return flag(
        'isOn',
        t('automationCards.motion.on', 'Turn on'),
        t('automationCards.motion.off', 'Turn off'),
      );
    }
    case 'press': {
      return (
        <Hint>
          {t(
            'automationCards.press.hint',
            'Nothing to set: it presses the button when the block runs.',
          )}
        </Hint>
      );
    }
    case 'install': {
      const installed = state?.update?.installedVersion ?? null;
      const latest = state?.update?.latestVersion ?? null;
      const isKnown = installed !== null && latest !== null;

      // Plain like the other cards: the version it goes from and to, then a line on what happens.
      return (
        <>
          {isKnown ? (
            <div
              aria-label={t('automationCards.install.fromTo', 'From {{from}} to {{to}}', {
                from: installed,
                to: latest,
              })}
              className="flex h-10 items-center gap-2.5 rounded-field border border-border bg-surface-raised px-3 font-mono text-ui-sm text-foreground-subtle"
            >
              <span>{installed}</span>
              <AppIcon id="arrow-right" size={14} />
              <b className="font-medium text-foreground">{latest}</b>
            </div>
          ) : null}
          <Hint>
            {isKnown
              ? t(
                  'automationCards.install.hintVersion',
                  'It installs this version when the block runs. The device may restart.',
                )
              : t(
                  'automationCards.install.hintLatest',
                  'It installs the latest version when the block runs. The device may restart.',
                )}
          </Hint>
        </>
      );
    }
    case 'mower': {
      const limits = entity === undefined ? null : paramsOf(entity, 'lawn_mower');

      return commands([
        { value: 'start', label: t('automationCards.mower.start', 'Start'), icon: 'play' },
        ...((limits?.canPause ?? true)
          ? [
              {
                value: 'pause',
                label: t('automationCards.mower.pause', 'Pause'),
                icon: 'pause' as const,
              },
            ]
          : []),
        ...(limits?.canResume === true
          ? [
              {
                value: 'resume',
                label: t('automationCards.mower.resume', 'Resume'),
                icon: 'rotate-ccw' as const,
              },
            ]
          : []),
        ...((limits?.canStop ?? true)
          ? [
              {
                value: 'stop',
                label: t('automationCards.mower.stop', 'Stop'),
                icon: 'square' as const,
              },
            ]
          : []),
        ...((limits?.canDock ?? true)
          ? [
              {
                value: 'dock',
                label: t('automationCards.mower.dock', 'Back to the dock'),
                icon: 'house' as const,
              },
            ]
          : []),
      ]);
    }
    case 'vacuum': {
      const limits = entity === undefined ? null : paramsOf(entity, 'vacuum');

      return commands([
        {
          value: 'start',
          label: t('automationCards.vacuum.start', 'Start'),
          icon: 'play',
          note: t('automationCards.vacuum.startNote', 'The whole house'),
        },
        ...((limits?.canPause ?? true)
          ? [
              {
                value: 'pause',
                label: t('automationCards.vacuum.pause', 'Pause'),
                icon: 'pause' as const,
              },
            ]
          : []),
        ...(limits?.canResume === true
          ? [
              {
                value: 'resume',
                label: t('automationCards.vacuum.resume', 'Resume'),
                icon: 'rotate-ccw' as const,
              },
            ]
          : []),
        ...((limits?.canStop ?? true)
          ? [
              {
                value: 'stop',
                label: t('automationCards.vacuum.stop', 'Stop'),
                icon: 'square' as const,
              },
            ]
          : []),
        ...((limits?.canDock ?? true)
          ? [
              {
                value: 'dock',
                label: t('automationCards.vacuum.dock', 'Back to the dock'),
                icon: 'house' as const,
              },
            ]
          : []),
        ...(limits?.canLocate === true
          ? [
              {
                value: 'locate',
                label: t('automationCards.vacuum.locate', 'Locate'),
                icon: 'map-pin' as const,
                note: t('automationCards.vacuum.locateNote', 'It makes a sound'),
              },
            ]
          : []),
        ...(limits?.canCleanSpot === true
          ? [
              {
                value: 'clean_spot',
                label: t('automationCards.vacuum.spot', 'Spot clean'),
                icon: 'target' as const,
                note: t('automationCards.vacuum.spotNote', 'Around where it is'),
              },
            ]
          : []),
      ]);
    }
    case 'rooms': {
      const rooms = state?.vacuum?.rooms ?? [];
      const picked = Array.isArray(params['rooms'])
        ? params['rooms'].filter((room): room is string => typeof room === 'string')
        : [];

      return (
        <>
          <VacuumRoomPick
            rooms={rooms}
            value={picked}
            onChange={(next) => {
              set('rooms', next);
            }}
          />
          <Hint>
            {picked.length === 0
              ? t('automationCards.rooms.none', 'Pick at least one room.')
              : t('automationCards.rooms.picked', {
                  count: picked.length,
                  defaultValue_one: '{{count}} picked, cleaned in this order.',
                  defaultValue_other: '{{count}} picked, cleaned in this order.',
                })}
          </Hint>
        </>
      );
    }
    case 'suction': {
      return named(
        'fanSpeed',
        entity === undefined ? [] : (paramsOf(entity, 'vacuum')?.fanSpeeds ?? []),
        'wind',
      );
    }
    case 'cmode': {
      const modes = entity === undefined ? [] : (paramsOf(entity, 'vacuum')?.cleanModes ?? []);

      return (
        <OneOf
          label={label}
          isLabelHidden
          options={modes.map((mode) => {
            const name = CLEAN_MODES[mode];

            return {
              value: mode,
              label:
                mode === 'vacuum_and_mop'
                  ? t('automationCards.cmode.bothShort', 'Both')
                  : name === undefined
                    ? humanise(mode)
                    : text(name),
            };
          })}
          value={typeof params['cleanMode'] === 'string' ? params['cleanMode'] : ''}
          onChange={(next) => {
            set('cleanMode', next);
          }}
        />
      );
    }
    case 'water': {
      return named(
        'waterLevel',
        entity === undefined ? [] : (paramsOf(entity, 'vacuum')?.waterLevels ?? []),
        'droplets',
      );
    }
    case 'option': {
      const options = entity === undefined ? [] : (paramsOf(entity, 'select')?.options ?? []);

      return (
        <OneOf
          label={label}
          isLabelHidden
          options={choices(
            options.map((option) => ({ value: option.value, label: option.label, icon: 'list' })),
          )}
          value={typeof params['option'] === 'string' ? params['option'] : ''}
          onChange={(next) => {
            set('option', next);
          }}
        />
      );
    }
    case 'number': {
      const limits = (entity === undefined ? null : paramsOf(entity, 'number')) ?? {
        min: 0,
        max: 100,
        step: 1,
        mode: 'auto' as const,
      };
      const unit = entity?.unitOfMeasurement ?? null;
      const value = numberOf(params['value'], limits.min);

      /**
       * A number with the entity's unit.
       *
       * @param number - The number.
       * @returns It, with its unit.
       */
      const withUnit = (number: number): string =>
        unit === null ? figure(number) : `${figure(number)} ${unit}`;

      return limits.mode === 'box' ? (
        <Stepper
          size="field"
          label={label}
          min={limits.min}
          max={limits.max}
          step={limits.step}
          value={value}
          format={withUnit}
          onChange={(next) => {
            set('value', next);
          }}
        />
      ) : (
        <>
          <Slider
            look="bar"
            isLabelHidden
            label={label}
            min={limits.min}
            max={limits.max}
            step={limits.step}
            value={value}
            display={withUnit(value)}
            onChange={(next) => {
              set('value', next, true);
            }}
          />
          <EndLabels words={[withUnit(limits.min), withUnit(limits.max)]} />
        </>
      );
    }
    case 'text': {
      const limits = entity === undefined ? null : paramsOf(entity, 'sensor_text');
      const max = limits?.maxLength ?? 512;
      const value = typeof params['value'] === 'string' ? params['value'] : '';

      return (
        <TextField
          label={label}
          isLabelHidden
          type={entity !== undefined && isPasswordText(entity) ? 'password' : 'text'}
          autoComplete="off"
          maxLength={max}
          placeholder={t('automationCards.text.placeholder', 'The text to set')}
          hint={`${String(value.length)} / ${String(max)}`}
          value={value}
          onChange={(event) => {
            set('value', event.target.value, true);
          }}
        />
      );
    }
    case 'tod': {
      return (
        <TimeField
          label={label}
          isLabelHidden
          value={typeof params['value'] === 'string' ? params['value'].slice(0, 5) : ''}
          onChange={(clock) => {
            set('value', clock);
          }}
        />
      );
    }
    case 'date': {
      const limits = entity === undefined ? null : paramsOf(entity, 'date');
      const value =
        typeof params['value'] === 'string' && params['value'] !== '' ? params['value'] : null;

      return (
        <DateField
          label={label}
          isLabelHidden
          min={limits?.min}
          max={limits?.max}
          value={value}
          onChange={(day) => {
            set('value', day);
          }}
        />
      );
    }
    case 'datetime': {
      const at = Date.parse(typeof params['value'] === 'string' ? params['value'] : '');
      const wall = Number.isNaN(at) ? wallOf(context.now, timeZone) : wallOf(at, timeZone);
      const clock = clockOf(wall.seconds, false);

      return (
        <>
          <div className="grid grid-cols-2 gap-3">
            <DateField
              label={t('automationCards.datetime.day', 'Date')}
              isLabelHidden
              value={wall.day}
              onChange={(day) => {
                set('value', momentOf(day, secondsOfDay(clock), timeZone));
              }}
            />
            <TimeField
              label={t('automationCards.datetime.time', 'Time')}
              isLabelHidden
              value={clock}
              onChange={(next) => {
                set('value', momentOf(wall.day, secondsOfDay(next), timeZone));
              }}
            />
          </div>
          <Hint>{t('automationCards.datetime.hint', 'In the house’s time zone.')}</Hint>
        </>
      );
    }
    case 'fspeed': {
      const count = (entity === undefined ? null : paramsOf(entity, 'fan'))?.speedCount ?? 4;
      const percentage = numberOf(params['percentage'], 50);

      return (
        <>
          <Slider
            look="bar"
            isLabelHidden
            label={t('automationCards.fspeed.bar', 'Speed')}
            caption={label}
            min={0}
            max={100}
            step={Math.max(1, Math.round(100 / Math.max(1, count)))}
            value={percentage}
            display={`${String(Math.round(percentage))} %`}
            fill="cyan"
            icon={<AppIcon size={14} id="fan" />}
            onChange={(next) => {
              set('percentage', Math.round(next), true);
            }}
          />
          <EndLabels
            words={[
              t('automationCards.fspeed.off', 'Off'),
              t('automationCards.fspeed.speeds', {
                count,
                defaultValue_one: '{{count}} speed',
                defaultValue_other: '{{count}} speeds',
              }),
            ]}
          />
        </>
      );
    }
    case 'fpreset': {
      return named(
        'preset',
        entity === undefined ? [] : (paramsOf(entity, 'fan')?.presets ?? []),
        'bookmark',
      );
    }
    case 'dir': {
      return (
        <OneOf
          label={label}
          isLabelHidden
          options={[
            { value: 'forward', label: t('automationCards.dir.forward', 'Forward') },
            { value: 'reverse', label: t('automationCards.dir.reverse', 'Reverse') },
          ]}
          value={params['direction'] === 'reverse' ? 'reverse' : 'forward'}
          onChange={(next) => {
            set('direction', next);
          }}
        />
      );
    }
    case 'custom': {
      return (
        <CustomCommandFields
          params={params}
          onChange={(next) => {
            onChange(next);
          }}
        />
      );
    }
    case 'helper': {
      return (
        <TypedNumber
          label={label}
          value={numberOf(params['value'], 0)}
          show={figure}
          read={readDecimal}
          trail={entity?.unitOfMeasurement ?? t('automationCards.helper.unit', 'number')}
          hint={t(
            'automationCards.helper.hint',
            'A number the house keeps. A physical sensor refuses it.',
          )}
          onChange={(value) => {
            set('value', value, true);
          }}
        />
      );
    }
  }
}
