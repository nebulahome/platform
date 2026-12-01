/**
 * A lamp, as the canvas draws it (`N-Entity-Modal-Lights`, `N-Entity-Light-Colour`,
 * `N-Entity-Light-More`). On and off is always there; everything else is added by what the lamp
 * declares:
 *
 * - only on and off: the round power target;
 * - a level: the big percentage, its switch, the wide bar, and 25 / 50 / 75 / 100 when the level
 *   is all there is;
 * - a colour temperature: the warm-to-cool bar within the lamp's own range;
 * - a colour: twelve swatches, the last one any colour; White | Colour between them when the lamp
 *   has both;
 * - a white channel beside the colour: its own thin slider;
 * - effects: chips by the list rule, "None" first.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { CapabilityState, EntityView } from '@nebulahome/contracts';
import { AppIcon, ColorWheel, cn } from '@nebulahome/ui';

import { defineMessage, text, translate } from '@/i18n/messages';
import {
  hasCapability,
  hexToHs,
  hsColor,
  kelvinToMireds,
  miredsToKelvin,
  paramsOf,
} from '@/library/entity-control';
import { isBusy } from '@/routes/library/entity/controls/control-block';
import { OnOffBody } from '@/routes/library/entity/sheet/bodies/switch-body';
import { OptionList } from '@/routes/library/entity/sheet/parts/option-list';
import {
  BlockHead,
  LevelBar,
  QuickPicks,
  ThinSlider,
  useSinceLine,
} from '@/routes/library/entity/sheet/parts/sheet-controls';
import { BigSwitch, ValueHead } from '@/routes/library/entity/sheet/parts/sheet-parts';
import type { SheetBodyProps } from '@/routes/library/entity/sheet/sheet-types';
import { usePendingValue } from '@/routes/library/entity/use-pending-value';

/** The swatches, as the canvas draws them: eleven colours and any colour. */
const SWATCHES = [
  ['rose', defineMessage('entity.sheet.light.rose', 'Rose'), '#ff5c9d'],
  ['coral', defineMessage('entity.sheet.light.coral', 'Coral'), '#ff8a4c'],
  ['amber', defineMessage('entity.sheet.light.amber', 'Amber'), '#ffc247'],
  ['green', defineMessage('entity.sheet.light.green', 'Green'), '#52cd86'],
  ['cyan', defineMessage('entity.sheet.light.cyan', 'Cyan'), '#4fd0ee'],
  ['indigo', defineMessage('entity.sheet.light.indigo', 'Indigo'), '#7c86ff'],
  ['violet', defineMessage('entity.sheet.light.violet', 'Violet'), '#a78bfa'],
  ['red', defineMessage('entity.sheet.light.red', 'Red'), '#f75d59'],
  ['blush', defineMessage('entity.sheet.light.blush', 'Blush'), '#ffd1e3'],
  ['ice', defineMessage('entity.sheet.light.ice', 'Ice'), '#b3f0ff'],
  ['lavender', defineMessage('entity.sheet.light.lavender', 'Lavender'), '#e2e5ff'],
] as const;

/**
 * The swatch a colour is, when it is one of them.
 *
 * @param hue - The colour's hue.
 * @param saturation - Its saturation.
 * @returns The swatch, or undefined for a colour of its own.
 */
function swatchOf(hue: number, saturation: number): (typeof SWATCHES)[number] | undefined {
  return SWATCHES.find(([, , hex]) => {
    const hs = hexToHs(hex);

    return (
      hs !== null &&
      Math.abs(((hs.hue - hue + 540) % 360) - 180) < 6 &&
      Math.abs(hs.saturation - saturation) < 6
    );
  });
}

/** The colour-temperature bar's stops, warm to cool, as its gradient draws them. */
const WHITES = [
  [255, 159, 67],
  [255, 241, 220],
  [201, 220, 255],
] as const;

/**
 * The colour of the bar at a point, so its knob takes the white it stands on.
 *
 * @param at - Where along the bar, from 0 (warm) to 1 (cool).
 * @returns The colour, `rgb(…)`.
 */
function whiteAt(at: number): string {
  const [from, to] = at < 0.5 ? [WHITES[0], WHITES[1]] : [WHITES[1], WHITES[2]];
  const part = at < 0.5 ? at * 2 : (at - 0.5) * 2;
  const channels = from.map((channel, index) =>
    Math.round(channel + ((to[index] ?? channel) - channel) * part),
  );

  return `rgb(${channels.join(' ')})`;
}

/**
 * Whether a lamp shows a colour rather than a white: what it says when it can do both - the white
 * when it says nothing - and the colour when a colour is all it has.
 *
 * @param entity - The lamp.
 * @param state - Its state.
 * @returns True when it shows a colour.
 */
function showsColorOf(entity: EntityView, state: CapabilityState): boolean {
  return (
    paramsOf(entity, 'color_hs') !== null &&
    (paramsOf(entity, 'color_temp') === null ||
      state.color_hs?.isActive === true ||
      state.color_temp?.isActive === false)
  );
}

/**
 * How far along the colour-temperature bar a white is, from warm (0) to cool (1).
 *
 * @param kelvin - The white's temperature.
 * @param range - The lamp's warmest and coolest, in kelvin.
 * @param range.minKelvin - Its warmest.
 * @param range.maxKelvin - Its coolest.
 * @returns The place.
 */
function warmthOf(kelvin: number, range: { minKelvin: number; maxKelvin: number }): number {
  return Math.min(
    1,
    Math.max(0, (kelvin - range.minKelvin) / Math.max(1, range.maxKelvin - range.minKelvin)),
  );
}

/**
 * The lamp's warmest and coolest white, in kelvin.
 *
 * @param entity - The lamp.
 * @returns Its range; 2200-6500 K for one that does not say.
 */
function kelvinRangeOf(entity: EntityView): { minKelvin: number; maxKelvin: number } {
  const temp = paramsOf(entity, 'color_temp');

  return temp === null
    ? { minKelvin: 2200, maxKelvin: 6500 }
    : { minKelvin: miredsToKelvin(temp.maxMireds), maxKelvin: miredsToKelvin(temp.minMireds) };
}

/**
 * The light a lamp gives as it reports it: its colour, or the white of its temperature as the
 * bar draws it - the brightness bar, the switch and the header tile all take it.
 *
 * @param entity - The lamp.
 * @param state - Its state.
 * @param isColor - Whether it shows its colour; what it says when not given.
 * @returns The colour, `hsl(…)` or `rgb(…)`; undefined for a lamp that reports neither.
 */
function shineOf(
  entity: EntityView,
  state: CapabilityState,
  isColor = showsColorOf(entity, state),
): string | undefined {
  if (isColor) {
    return hsColor(state.color_hs?.hue ?? 0, state.color_hs?.saturation ?? 0);
  }

  const mireds = state.color_temp?.mireds;

  return mireds === undefined || paramsOf(entity, 'color_temp') === null
    ? undefined
    : whiteAt(warmthOf(miredsToKelvin(Math.round(mireds)), kelvinRangeOf(entity)));
}

/**
 * The light a lamp gives while it is on, for the dialog's header tile.
 *
 * @param entity - The lamp.
 * @param state - Its state.
 * @returns The colour, or undefined for a lamp off or one that reports no colour or white.
 */
export function lampColorOf(entity: EntityView, state: CapabilityState): string | undefined {
  return state.on_off?.isOn === true ? shineOf(entity, state) : undefined;
}

/**
 * Says how warm a white is.
 *
 * @param kelvin - Its temperature.
 * @returns "Warm white", "Neutral white" or "Cool white".
 */
function whiteWord(kelvin: number): string {
  if (kelvin < 3300) {
    return translate('entity.sheet.light.warmWhite', 'Warm white');
  }

  return kelvin < 4800
    ? translate('entity.sheet.light.neutralWhite', 'Neutral white')
    : translate('entity.sheet.light.coolWhite', 'Cool white');
}

/**
 * The body of a lamp.
 *
 * @param props - See {@link SheetBodyProps}.
 * @returns The body.
 */
export function LightBody(props: SheetBodyProps) {
  const { t } = useTranslation();
  const { entity, state, commander, disabled, reportedAt } = props;
  const since = useSinceLine(entity);
  const hasLevel = hasCapability(entity, 'level');
  const temp = paramsOf(entity, 'color_temp');
  const hs = paramsOf(entity, 'color_hs');
  const effects = paramsOf(entity, 'effect');
  const isOn = state.on_off?.isOn === true;
  const level = usePendingValue(state.level?.level ?? 0, reportedAt, commander.busy.has('level'));
  const mireds = usePendingValue(
    state.color_temp?.mireds ?? temp?.maxMireds ?? 370,
    reportedAt,
    commander.busy.has('color_temp'),
  );

  /**
   * Sends the colour temperature the slider was let go at, by pointer or by key.
   *
   * @param kelvin - Where the slider stands.
   */
  const sendKelvin = (kelvin: number): void => {
    const next = kelvinToMireds(kelvin);

    mireds.sent(next);
    commander.send('color_temp', { command: 'set_color_temp', mireds: next });
  };
  const white = usePendingValue(
    state.color_hs?.white ?? 0,
    reportedAt,
    commander.busy.has('color_hs'),
  );
  const picked = usePendingValue(
    { hue: state.color_hs?.hue ?? 0, saturation: state.color_hs?.saturation ?? 0 },
    reportedAt,
    commander.busy.has('color_hs'),
  );
  // White or colour: the one pressed shows at once, until the lamp says which it shows.
  const mode = usePendingValue<'white' | 'colour'>(
    showsColorOf(entity, state) ? 'colour' : 'white',
    reportedAt,
    commander.busy.has('color_temp') || commander.busy.has('color_hs'),
  );
  // shortcut: a lamp that never says which it shows (none of the integrations does yet) keeps the
  // one pressed here while the dialog is open; drop this once they report `isActive`.
  const [chosen, setChosen] = useState<'white' | 'colour' | null>(null);
  const [isPicking, setIsPicking] = useState(false);

  if (!hasLevel && temp === null && hs === null) {
    return <OnOffBody {...props} tone="lamp" />;
  }

  const { hue, saturation } = picked.shown;
  // Which of white and colour the controls are for: the one pressed, or what the lamp says.
  const isModeReported =
    state.color_hs?.isActive !== undefined || state.color_temp?.isActive !== undefined;
  const isColorShown =
    hs !== null && (isModeReported ? mode.shown : (chosen ?? mode.shown)) === 'colour';
  // The light the lamp gives, as it reports it - its colour or the white of its temperature: the
  // bar, the switch and the header tile all take it at the same moment. The swatches, the wheel
  // and the temperature bar answer the finger at once instead.
  const color = shineOf(
    entity,
    state,
    isModeReported || chosen === null ? undefined : isColorShown,
  );
  const swatch = isColorShown ? swatchOf(hue, saturation) : undefined;
  const kelvin = miredsToKelvin(Math.round(mireds.shown));
  const { minKelvin, maxKelvin } = kelvinRangeOf(entity);
  // How far along the bar the temperature is, from warm (0) to cool (1).
  const warmth = warmthOf(kelvin, { minKelvin, maxKelvin });
  const isOnlyLevel = temp === null && hs === null && effects === null;
  const isSending = (['on_off', 'level', 'color_temp', 'color_hs', 'effect'] as const).some(
    (capability) => isBusy(props, capability),
  );
  const line = !isOn
    ? since
    : isColorShown
      ? [
          swatch === undefined ? t('entity.sheet.light.colour', 'Colour') : text(swatch[1]),
          hs.hasWhiteChannel && (state.color_hs?.white ?? 0) > 0
            ? t('entity.sheet.light.whiteAt', 'white at {{value}}%', {
                value: Math.round(white.shown),
              })
            : null,
        ]
          .filter(Boolean)
          .join(', ')
      : temp !== null
        ? whiteWord(kelvin)
        : since;

  /**
   * Picks a colour, from a swatch or the picker.
   *
   * @param next - Its hue and saturation.
   * @param next.hue - The hue.
   * @param next.saturation - The saturation.
   */
  const setColor = (next: { hue: number; saturation: number }): void => {
    picked.sent(next);
    commander.send('color_hs', { command: 'set_color', ...next });
  };

  return (
    <div className="flex grow flex-col justify-center gap-5">
      <ValueHead
        value={
          !isOn
            ? t('common.off', 'Off')
            : hasLevel
              ? t('entity.sheet.percent', '{{value}}%', { value: Math.round(level.shown) })
              : t('common.on', 'On')
        }
        line={line}
        trail={
          <BigSwitch
            {...(color === undefined ? {} : { color })}
            label={entity.name}
            isOn={isOn}
            isSending={isSending}
            tone="lamp"
            disabled={disabled}
            onChange={(next) => {
              commander.send('on_off', { command: next ? 'turn_on' : 'turn_off' });
            }}
          />
        }
      />

      {hasLevel ? (
        <LevelBar
          label={t('entity.sheet.light.brightness', 'Brightness')}
          value={Math.round(level.shown)}
          isOn={isOn}
          tone="lamp"
          {...(color === undefined ? {} : { color })}
          disabled={disabled}
          onChange={level.hold}
          onCommit={(next) => {
            level.sent(next);
            commander.send('level', { command: 'set_level', level: next });
          }}
        />
      ) : null}

      {isOnlyLevel ? (
        <QuickPicks
          values={[25, 50, 75, 100]}
          value={isOn ? Math.round(level.shown) : null}
          tone="lamp"
          disabled={disabled}
          onPick={(next) => {
            level.sent(next);
            commander.send('level', { command: 'set_level', level: next });
          }}
        />
      ) : null}

      {temp !== null && hs !== null ? (
        <OptionList
          title={t('entity.sheet.light.mode', 'Mode')}
          options={[
            { value: 'white', label: t('entity.sheet.light.white', 'White') },
            { value: 'colour', label: t('entity.sheet.light.colour', 'Colour') },
          ]}
          value={isColorShown ? 'colour' : 'white'}
          tone="lamp"
          disabled={disabled}
          onPick={(next) => {
            mode.sent(next === 'colour' ? 'colour' : 'white');
            setChosen(next === 'colour' ? 'colour' : 'white');

            if (next === 'colour') {
              setColor({ hue, saturation: Math.max(saturation, 60) });
            } else {
              commander.send('color_temp', {
                command: 'set_color_temp',
                mireds: Math.round(mireds.shown),
              });
            }
          }}
        />
      ) : null}

      {temp !== null && !isColorShown ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <span className="text-ui">
              {t('entity.sheet.light.colourTemperature', 'Colour temperature')}
            </span>
            <span className="font-mono text-mono-caption text-foreground-muted">
              {t('entity.sheet.light.kelvin', '{{kelvin}} K', { kelvin })}
            </span>
          </div>
          <div className="entity-slider group relative h-12">
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-card bg-linear-to-r from-art-kelvin-warm via-art-kelvin-mid to-art-kelvin-cool shadow-[inset_0_1px_0_rgb(255_255_255/0.35),inset_0_0_0_1px_rgb(0_0_0/0.18)] transition-[filter] duration-200 group-hover:brightness-105"
            />
            {(['left-1/4', 'left-1/2', 'left-3/4'] as const).map((place) => (
              <span
                key={place}
                aria-hidden="true"
                className={cn('absolute top-1/2 h-3 w-px -translate-y-1/2 bg-black/12', place)}
              />
            ))}
            {/* An upright bar in the white it stands on: it grows under the pointer and while held. */}
            <span
              aria-hidden="true"
              className={cn(
                'entity-track pointer-events-none absolute top-1/2 h-[calc(100%+6px)] w-3.5 -translate-1/2 rounded-pill border-[3px] border-white',
                'shadow-[0_0_0_1px_rgb(0_0_0/0.22),0_6px_16px_rgb(0_0_0/0.4)]',
                'group-hover:h-[calc(100%+12px)] group-has-[input:active]:h-[calc(100%+16px)] group-has-[input:active]:w-4.5',
              )}
              // eslint-disable-next-line react/forbid-dom-props -- the bar sits at the lamp's temperature, in its colour
              style={{
                left: `calc(9px + (100% - 18px) * ${String(warmth)})`,
                background: whiteAt(warmth),
              }}
            />
            <input
              type="range"
              min={minKelvin}
              max={maxKelvin}
              step={50}
              value={kelvin}
              disabled={disabled}
              aria-label={t('entity.sheet.light.colourTemperature', 'Colour temperature')}
              onChange={(event) => {
                mireds.hold(kelvinToMireds(Number(event.target.value)));
              }}
              onPointerUp={(event) => {
                sendKelvin(Number(event.currentTarget.value));
              }}
              onKeyUp={(event) => {
                sendKelvin(Number(event.currentTarget.value));
              }}
              className="entity-range absolute inset-0 m-0 size-full cursor-grab opacity-0 active:cursor-grabbing"
            />
          </div>
          <div className="flex justify-between font-mono text-micro text-foreground-subtle">
            <span>{t('entity.sheet.light.warm', 'Warm')}</span>
            <span>{t('entity.sheet.light.neutral', 'Neutral')}</span>
            <span>{t('entity.sheet.light.cool', 'Cool')}</span>
          </div>
        </div>
      ) : null}

      {isColorShown && isPicking ? (
        // Any colour: the wheel in place of the swatches, the lamp following the knob as it moves.
        <div className="entity-slide flex flex-col items-center gap-3.5 rounded-panel border border-border bg-well p-4">
          <div className="flex w-full items-center justify-between gap-3">
            <span className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="size-4 rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.16)] transition-colors duration-200"
                // eslint-disable-next-line react/forbid-dom-props -- the colour being picked
                style={{ background: hsColor(hue, saturation) }}
              />
              <span className="text-ui">
                {t('entity.sheet.light.anyColour', 'Pick any colour')}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setIsPicking(false);
              }}
              className="press h-8 cursor-pointer rounded-pill border border-border-strong bg-surface-raised px-3.5 text-ui-sm font-medium text-foreground transition-colors duration-200 hover:border-foreground-subtle"
            >
              {t('entity.sheet.light.done', 'Done')}
            </button>
          </div>
          <ColorWheel
            label={t('entity.sheet.light.anyColour', 'Pick any colour')}
            value={{ hue, saturation }}
            size={232}
            disabled={disabled}
            onChange={picked.hold}
            onCommit={setColor}
          />
        </div>
      ) : isColorShown ? (
        <div className="grid grid-cols-6 justify-items-center gap-x-2 gap-y-3">
          {SWATCHES.map(([key, name, hex]) => {
            const isChosen = swatch?.[0] === key;

            return (
              <button
                key={key}
                type="button"
                aria-label={text(name)}
                aria-pressed={isChosen}
                disabled={disabled}
                onClick={() => {
                  const next = hexToHs(hex);

                  if (next !== null) {
                    setColor(next);
                  }
                }}
                className={cn(
                  'press-scale size-11 cursor-pointer rounded-full p-0 transition-shadow duration-300',
                  'hover:shadow-[0_0_0_3px_var(--color-surface),0_0_0_5px_var(--color-border-strong)]',
                  isChosen
                    ? 'entity-pop shadow-[0_0_0_3px_var(--color-surface),0_0_0_5px_var(--color-foreground)]'
                    : 'shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)]',
                )}
                // eslint-disable-next-line react/forbid-dom-props -- a swatch is its colour
                style={{ background: hex }}
              />
            );
          })}
          <button
            type="button"
            aria-label={t('entity.sheet.light.anyColour', 'Pick any colour')}
            aria-pressed={swatch === undefined}
            disabled={disabled}
            onClick={() => {
              setIsPicking(true);
            }}
            className={cn(
              'press-scale flex size-11 cursor-pointer items-center justify-center rounded-full p-0 text-canvas transition-shadow duration-300',
              'bg-[conic-gradient(var(--color-art-hue-red),var(--color-art-hue-amber),var(--color-art-hue-green),var(--color-art-hue-cyan),var(--color-art-hue-indigo),var(--color-art-hue-violet),var(--color-art-hue-rose),var(--color-art-hue-red))]',
              swatch === undefined
                ? 'shadow-[0_0_0_3px_var(--color-surface),0_0_0_5px_var(--color-foreground)]'
                : 'hover:shadow-[0_0_0_3px_var(--color-surface),0_0_0_5px_var(--color-border-strong)]',
            )}
          >
            <AppIcon id="plus" size={18} />
          </button>
        </div>
      ) : null}

      {isColorShown && hs.hasWhiteChannel ? (
        <div className="flex flex-col gap-2.5">
          <BlockHead
            title={t('entity.sheet.light.whiteChannel', 'White channel')}
            aside={t('entity.sheet.percent', '{{value}}%', { value: Math.round(white.shown) })}
          />
          <ThinSlider
            label={t('entity.sheet.light.whiteChannel', 'White channel')}
            value={Math.round(white.shown)}
            disabled={disabled}
            onChange={white.hold}
            onCommit={(next) => {
              white.sent(next);
              commander.send('color_hs', { command: 'set_white', white: next });
            }}
          />
        </div>
      ) : null}

      {effects === null ? null : (
        <div className="flex flex-col gap-2.5">
          <BlockHead
            title={t('entity.sheet.light.effect', 'Effect')}
            aside={t('entity.sheet.light.fromTheLight', '{{count}} from the light', {
              count: effects.effects.length,
            })}
          />
          <OptionList
            title={t('entity.sheet.light.effect', 'Effect')}
            options={[
              { value: '', label: t('entity.sheet.light.none', 'None') },
              ...effects.effects.map((value) => ({ value })),
            ]}
            value={state.effect?.effect ?? ''}
            tone="lamp"
            hasIcons={false}
            disabled={disabled}
            onPick={(next) => {
              commander.send('effect', {
                command: 'set_effect',
                effect: next === '' ? null : next,
              });
            }}
          />
        </div>
      )}
    </div>
  );
}
