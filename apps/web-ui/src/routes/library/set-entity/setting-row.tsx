/**
 * One setting of an entity, or of several together, as a row of an editor's panel: its name and
 * the control for how it will be.
 *
 * A number that is dragged is a bar, a temperature a stepper, a colour its swatches, anything else
 * a choice in words of a state. Several entities that say different things show the range they
 * cover, or "Mixed", and a change sets the same thing on all of them.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { CommandStep, EntityView, JsonObject, SceneSettingKey } from '@nebulahome/contracts';
import {
  AppIcon,
  cn,
  PanelRow,
  Segmented,
  Slider,
  Stepper,
  type PanelRowProps,
  type SliderProps,
} from '@nebulahome/ui';

import { ColorPicker } from '@/components/color-picker';
import { colourName, LAMP_COLOURS } from '@/components/lamp-color-card';
import { text } from '@/i18n/messages';
import { stableJson } from '@/lib/stable-json';
import {
  hsColor,
  kelvinRangeOf,
  kelvinToMireds,
  miredsToKelvin,
  paramsOf,
  warmthGradient,
} from '@/library/entity-control';
import { temperatureText } from '@/library/reading-format';
import { OneOf } from '@/routes/library/automation-tree/panel/fields/one-of';
import { cardDef } from '@/routes/library/set-entity/cards';
import { choiceLabel, choicesOf, settingLabel } from '@/routes/library/set-entity/setting-choices';
import type { SettingValue } from '@/routes/library/set-entity/setting-value';
import { numberIn, percent } from '@/routes/library/set-entity/setting-words';

/** What a row needs. */
export type SettingRowProps = {
  readonly settingKey: SceneSettingKey;

  /** What it is set to: one command, or several when the entities differ. */
  readonly value: SettingValue;

  /** The entity, or what several have in common: its limits and its choices. */
  readonly entity: EntityView;

  /**
   * Called with the command that sets it; `field` names a control being dragged or stepped, so
   * all it changes is one step of Undo.
   */
  readonly onChange: (step: CommandStep, field?: string) => void;

  /** Leaves the setting alone; none for one that has to stay. */
  readonly onRemove?: (() => void) | undefined;
};

/** The colours of the dots a mixed colour shows, at most. */
const MOST_DOTS = 3;

/** A setting that is a number on a bar. */
type Bar = Pick<SliderProps, 'min' | 'max' | 'fill' | 'gradient'> & {
  readonly step: number;
  readonly read: (step: CommandStep) => number;
  readonly params: (value: number) => JsonObject;
  readonly text: (value: number) => string;
};

/**
 * A percentage on a bar.
 *
 * @param command - The command.
 * @param param - Its number.
 * @param fill - The bar's colour.
 * @returns The bar.
 */
function percentBar(command: string, param: string, fill: NonNullable<SliderProps['fill']>): Bar {
  return {
    min: 0,
    max: 100,
    step: 1,
    fill,
    text: percent,

    /**
     * Reads the number.
     *
     * @param step - The command.
     * @returns 0 to 100.
     */
    read: (step) => numberIn(step, param),

    /**
     * Writes the number.
     *
     * @param value - 0 to 100.
     * @returns The params.
     */
    params: (value) => ({ command, [param]: Math.round(value) }),
  };
}

/**
 * The bar of a setting that is one.
 *
 * @param key - The setting.
 * @param entity - What it is set on.
 * @returns The bar; null for any other setting.
 */
function barOf(key: SceneSettingKey, entity: EntityView): Bar | null {
  switch (key) {
    case 'level': {
      return percentBar('set_level', 'level', entity.domain === 'light' ? 'warm' : 'accent');
    }
    case 'white': {
      return percentBar('set_white', 'white', 'warm');
    }
    case 'position': {
      return percentBar('set_position', 'position', 'cyan');
    }
    case 'tilt': {
      return percentBar('set_tilt', 'tilt', 'cyan');
    }
    case 'volume': {
      return percentBar('set_volume', 'volume', 'violet');
    }
    case 'fspeed': {
      return percentBar('set_percentage', 'percentage', 'accent');
    }
    case 'ct': {
      const range = kelvinRangeOf(entity);

      return {
        min: range.min,
        max: range.max,
        step: 50,
        gradient: warmthGradient(range.min, range.max),

        /**
         * Reads the white, inside the lamp's range.
         *
         * @param step - The command.
         * @returns Kelvin.
         */
        read: (step) =>
          Math.min(range.max, Math.max(range.min, miredsToKelvin(numberIn(step, 'mireds')))),

        /**
         * Writes the white.
         *
         * @param value - Kelvin.
         * @returns The params.
         */
        params: (value) => ({ command: 'set_color_temp', mireds: kelvinToMireds(value) }),

        /**
         * Says the white.
         *
         * @param value - Kelvin.
         * @returns `2700 K`.
         */
        text: (value) => `${String(Math.round(value))} K`,
      };
    }
    default: {
      return null;
    }
  }
}

/** What the rows of a kind share: the frame, and the setting itself. */
type RowKindProps = SettingRowProps & {
  readonly frame: Pick<PanelRowProps, 'icon' | 'title' | 'note' | 'onRemove' | 'removeLabel'>;
  readonly label: string;

  /** What different values read, all together. */
  readonly mixed: string | null;
};

/**
 * A colour: its name and its swatch, the common lamp colours under it, and the colour card in
 * place of them when one of those will not do.
 *
 * @param props - See {@link RowKindProps}.
 * @returns The row.
 */
function ColorRow(props: RowKindProps) {
  const { value, frame, label, mixed, onChange } = props;
  const { t } = useTranslation();
  const colours = value.steps.map((step) => ({
    hue: numberIn(step, 'hue'),
    saturation: numberIn(step, 'saturation'),
  }));
  const [first = { hue: 28, saturation: 88 }] = colours;
  const [isOpen, setOpen] = useState(false);
  const [preview, setPreview] = useState<typeof first | null>(null);
  const shown = preview ?? first;

  /**
   * Sets a colour.
   *
   * @param color - The colour.
   * @param color.hue - Its hue.
   * @param color.saturation - Its saturation.
   */
  const choose = (color: { readonly hue: number; readonly saturation: number }): void => {
    setPreview(null);
    onChange({
      capability: 'color_hs',
      params: {
        command: 'set_color',
        hue: Math.round(color.hue),
        saturation: Math.round(color.saturation),
      },
    });
  };

  return (
    <PanelRow
      size="panel"
      {...frame}
      control={
        <span className="flex min-w-0 items-center gap-2 text-ui text-foreground-muted">
          <span aria-hidden="true" className="flex shrink-0 -space-x-1">
            {(mixed === null ? [shown] : colours.slice(0, MOST_DOTS)).map((color) => (
              <span
                key={`${String(color.hue)}-${String(color.saturation)}`}
                className="size-3.5 rounded-full ring-[1.5px] ring-surface"
                /* eslint-disable-next-line react/forbid-dom-props -- the light's own colour
                   (RULES.md 15.3). */
                style={{ backgroundColor: hsColor(color.hue, color.saturation) }}
              />
            ))}
          </span>
          <span className="truncate">{mixed ?? colourName(shown)}</span>
        </span>
      }
    >
      <div className="flex flex-col gap-3">
        <div role="group" aria-label={label} className="flex justify-between">
          {LAMP_COLOURS.map((colour) => {
            const isChosen =
              mixed === null && colour.hue === first.hue && colour.saturation === first.saturation;

            return (
              <button
                key={`${String(colour.hue)}-${String(colour.saturation)}`}
                type="button"
                aria-pressed={isChosen}
                aria-label={text(colour.name)}
                title={text(colour.name)}
                className="group/swatch flex h-9.5 min-w-0 grow basis-0 items-center justify-center focus-visible:outline-none"
                onClick={() => {
                  choose(colour);
                }}
              >
                <span
                  className={cn(
                    'size-6.5 rounded-full ring-1 ring-white/12 transition-[scale,box-shadow] duration-160 ring-inset',
                    'group-hover/swatch:scale-108 group-focus-visible/swatch:shadow-focus',
                    isChosen &&
                      'shadow-[0_0_0_2px_var(--color-surface),0_0_0_4px_var(--color-foreground)]',
                  )}
                  /* eslint-disable-next-line react/forbid-dom-props -- each swatch is its own
                     colour (RULES.md 15.3). */
                  style={{ backgroundColor: hsColor(colour.hue, colour.saturation) }}
                />
              </button>
            );
          })}
          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={t('entitySettings.anyColour', 'Any colour')}
            title={t('entitySettings.anyColour', 'Any colour')}
            className="group/swatch flex h-9.5 min-w-0 grow basis-0 items-center justify-center focus-visible:outline-none"
            onClick={() => {
              setOpen(!isOpen);
            }}
          >
            <span
              className={cn(
                'flex size-6.5 items-center justify-center rounded-full border border-dashed border-foreground-subtle text-foreground-muted transition-colors',
                'group-hover/swatch:border-foreground group-hover/swatch:text-foreground group-focus-visible/swatch:shadow-focus',
                isOpen && 'border-solid border-foreground text-foreground',
              )}
            >
              <AppIcon id={isOpen ? 'chevron-up' : 'plus'} size={13} />
            </span>
          </button>
        </div>
        {isOpen ? (
          <ColorPicker
            look="card"
            hasSwatches={false}
            value={shown}
            onChange={setPreview}
            onCommit={choose}
          />
        ) : null}
      </div>
    </PanelRow>
  );
}

/**
 * A temperature or a humidity: the number between two buttons.
 *
 * @param props - See {@link RowKindProps}.
 * @returns The row.
 */
function StepperRow(props: RowKindProps) {
  const { settingKey, value, entity, frame, label, mixed, onChange } = props;
  const { t } = useTranslation();
  const limits = paramsOf(entity, 'thermostat');
  const isHumidity = settingKey === 'humidity';
  const min = (isHumidity ? limits?.minHumidity : limits?.minTemperature) ?? (isHumidity ? 30 : 7);
  const max = (isHumidity ? limits?.maxHumidity : limits?.maxTemperature) ?? (isHumidity ? 99 : 30);
  const step = isHumidity ? 1 : (limits?.temperatureStep ?? 0.5);

  /**
   * Writes a number as the house reads it.
   *
   * @param number - The number.
   * @returns `21 °C`, `45%`.
   */
  const words = (number: number): string =>
    isHumidity ? percent(number) : temperatureText(number).text;

  if (settingKey === 'range') {
    const low = Math.min(...value.steps.map((each) => numberIn(each, 'low')));
    const high = Math.max(...value.steps.map((each) => numberIn(each, 'high')));

    /**
     * Sets both ends.
     *
     * @param ends - The one that moved.
     * @param ends.low - The lower one.
     * @param ends.high - The higher one.
     */
    const setEnds = (ends: { readonly low?: number; readonly high?: number }): void => {
      onChange(
        { capability: 'thermostat', params: { command: 'set_target_range', low, high, ...ends } },
        settingKey,
      );
    };

    return (
      <PanelRow
        size="panel"
        {...frame}
        {...(mixed === null
          ? {}
          : { control: <span className="text-ui text-foreground-muted">{mixed}</span> })}
      >
        <div className="grid grid-cols-2 gap-3">
          <Stepper
            size="field"
            label={t('automationCards.range.low', 'Heat below')}
            min={min}
            max={high}
            step={step}
            value={low}
            format={words}
            onChange={(next) => {
              setEnds({ low: next });
            }}
          />
          <Stepper
            size="field"
            label={t('automationCards.range.high', 'Cool above')}
            min={low}
            max={max}
            step={step}
            value={high}
            format={words}
            onChange={(next) => {
              setEnds({ high: next });
            }}
          />
        </div>
      </PanelRow>
    );
  }

  const param = isHumidity ? 'humidity' : 'temperature';

  return (
    <PanelRow
      size="panel"
      {...frame}
      control={
        <Stepper
          size="field"
          isLabelHidden
          label={label}
          min={min}
          max={max}
          step={step}
          value={Math.max(...value.steps.map((each) => numberIn(each, param)))}
          format={(number) => mixed ?? words(number)}
          onChange={(next) => {
            onChange(
              {
                capability: 'thermostat',
                params: { command: isHumidity ? 'set_humidity' : 'set_target', [param]: next },
              },
              settingKey,
            );
          }}
        />
      }
    />
  );
}

/**
 * One of a few states: two beside the name, more under it.
 *
 * @param props - See {@link RowKindProps}.
 * @returns The row.
 */
function ChoiceRow(props: RowKindProps) {
  const { settingKey, value, entity, frame, label, mixed, onChange } = props;
  const [step] = value.steps;
  const choices = choicesOf(settingKey, entity) ?? [];
  const chosen = mixed !== null || step === undefined ? '' : stableJson(step.params);
  const options = choices.map((choice) => ({
    value: stableJson(choice.params),
    label: choice.label,
  }));

  /**
   * Sets what was chosen.
   *
   * @param id - The choice.
   */
  const choose = (id: string): void => {
    const choice = choices.find((each) => stableJson(each.params) === id);

    if (choice !== undefined) {
      onChange({ capability: cardDef(settingKey).capability, params: choice.params });
    }
  };

  if (options.length <= 2) {
    return (
      <PanelRow
        size="panel"
        {...frame}
        control={
          <Segmented
            label={label}
            size="compact"
            tone="lane"
            options={options}
            value={chosen}
            onChange={choose}
          />
        }
      />
    );
  }

  return (
    <PanelRow size="panel" {...frame}>
      <OneOf
        label={label}
        isLabelHidden
        options={options}
        value={chosen}
        placeholder={
          mixed ?? (step === undefined ? undefined : choiceLabel(settingKey, step.params, entity))
        }
        onChange={choose}
      />
    </PanelRow>
  );
}

/**
 * Renders the row.
 *
 * @param props - See {@link SettingRowProps}.
 * @returns The row.
 */
export function SettingRow(props: SettingRowProps) {
  const { settingKey, value, entity, onChange, onRemove } = props;
  const { t } = useTranslation();
  const label = settingLabel(settingKey, entity);
  const isMixed = value.steps.length > 1;
  const mixed = isMixed ? t('entitySettings.mixed', 'Mixed') : null;
  const some =
    value.count === value.total
      ? undefined
      : t('entitySettings.some', 'Only {{some}} of {{all}}', {
          some: value.count,
          all: value.total,
        });
  const bar = barOf(settingKey, entity);
  const icon = <AppIcon id={cardDef(settingKey).icon} />;
  const removing = {
    onRemove,
    removeLabel: t('entitySettings.leave', 'Leave {{setting}} as it is', {
      setting: label.toLocaleLowerCase(),
    }),
  };

  if (bar !== null) {
    const values = value.steps.map((step) => bar.read(step));
    const high = Math.max(...values);
    const low = Math.min(...values);
    const words = isMixed ? `${String(Math.round(low))}–${bar.text(high)}` : bar.text(high);

    return (
      <PanelRow size="panel" isBar {...removing}>
        <Slider
          look="bar"
          size="row"
          isLabelHidden
          label={label}
          icon={icon}
          min={bar.min}
          max={bar.max}
          step={bar.step}
          value={high}
          low={isMixed ? low : undefined}
          display={[some, words].filter((each) => each !== undefined).join(' · ')}
          gradient={bar.gradient}
          {...(bar.fill === undefined ? {} : { fill: bar.fill })}
          onChange={(next) => {
            onChange(
              { capability: cardDef(settingKey).capability, params: bar.params(next) },
              settingKey,
            );
          }}
        />
      </PanelRow>
    );
  }

  const kind: RowKindProps = {
    ...props,
    label,
    mixed,
    frame: { icon, title: label, ...(some === undefined ? {} : { note: some }), ...removing },
  };

  switch (settingKey) {
    case 'color': {
      return <ColorRow {...kind} />;
    }
    case 'target':
    case 'range':
    case 'humidity': {
      return <StepperRow {...kind} />;
    }
    default: {
      return <ChoiceRow {...kind} />;
    }
  }
}
