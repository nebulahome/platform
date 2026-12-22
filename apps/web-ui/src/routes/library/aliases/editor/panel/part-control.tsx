/**
 * Setting a value of the alias right now, as any dashboard would: a command where its type has
 * one, so its actions answer it, and otherwise the value the alias keeps. Nothing here is part of
 * what Save writes.
 */
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  aliasPartValueSchema,
  type AliasPartConfig,
  type AliasPartDef,
  type JsonValue,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  DateField,
  PanelRow,
  Segmented,
  SelectField,
  Slider,
  Stepper,
  TextField,
  TimeField,
  toast,
} from '@nebulahome/ui';

import { ColorPicker } from '@/components/color-picker';
import { whyFailed } from '@/lib/error-message';
import { commandFor } from '@/library/alias-command';
import { formatPartValue, partLabel } from '@/library/alias-model';
import { namesOf } from '@/library/alias-starts';
import { setAliasValue } from '@/library/api';
import { clockOf, momentOf, wallOf } from '@/library/time-values';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useEntityCommand } from '@/routes/library/entity/use-entity-command';

/** How long a control is still before what it says is sent. */
const STILL_MS = 350;

/** How long what was asked is shown while the house has not said it took it. */
const PENDING_MS = 4000;

/** Up to this many steps a number is stepped; past it, a bar. */
const STEPPER_STEPS = 60;

/** What the control needs. */
export type PartControlProps = {
  readonly def: AliasPartDef;

  /** The value's configuration, as saved: what is running now. */
  readonly config: AliasPartConfig;
};

/**
 * Sends a value once the control it comes from is still, and shows it until the house answers.
 *
 * @param props - The value.
 * @returns What it is, as asked or as it is, and what sets it.
 */
function useSetting(props: PartControlProps) {
  const { def } = props;
  const { t } = useTranslation();
  const { detail, valueOf } = useAliasScope();
  const { alias } = detail;
  const commander = useEntityCommand(alias.entityId);
  const now = valueOf(def);
  const [asked, setAsked] = useState<{ readonly value: JsonValue; readonly was: unknown } | null>(
    null,
  );
  // Not cleared when the panel closes: a bar just let go of is still sent.
  const timer = useRef<number | undefined>(undefined);
  const store = useMutation({
    /**
     * Puts the value in the alias itself.
     *
     * @param value - The value.
     * @returns What it holds now.
     */
    mutationFn: async (value: JsonValue) =>
      setAliasValue(alias.id, def.key, aliasPartValueSchema.parse(value)),
    /**
     * Says why it was refused.
     *
     * @param error - What the server answered.
     */
    onError: (error) => {
      setAsked(null);
      toast.error({
        title: t('aliasEditor.now.failed', 'It was not set'),
        ...whyFailed(error),
      });
    },
  });

  // What was asked stands for a moment, then the house has the word again.
  useEffect(() => {
    if (asked === null) {
      return undefined;
    }

    const forget = window.setTimeout(() => {
      setAsked(null);
    }, PENDING_MS);

    return () => {
      window.clearTimeout(forget);
    };
  }, [asked]);

  /**
   * Sets the value.
   *
   * @param value - The value.
   * @param isLive - Whether the control is still moving: sent once it is still.
   */
  const set = (value: JsonValue, isLive = false): void => {
    setAsked({ value, was: now });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => {
        const command = commandFor(def, value);

        if (command === null) {
          store.mutate(value);
        } else {
          commander.send(command.capability, command.command);
        }
      },
      isLive ? STILL_MS : 0,
    );
  };
  const isSettled = asked === null || JSON.stringify(now) !== JSON.stringify(asked.was);

  return { value: isSettled ? now : asked.value, set };
}

/**
 * Renders the control of a value, by what it is.
 *
 * @param props - See {@link PartControlProps}.
 * @returns The control, as rows of the panel.
 */
export function PartControl(props: PartControlProps) {
  const { def, config } = props;
  const { t } = useTranslation();
  const { reading, house } = useAliasScope();
  const { value, set } = useSetting(props);
  const label = partLabel(def);
  const [typed, setTyped] = useState<string | null>(null);

  switch (def.kind) {
    case 'press': {
      return (
        <div className="p-2.5">
          <Button
            variant="soft"
            className="w-full justify-center"
            onClick={() => {
              set(null);
            }}
          >
            <AppIcon id="mouse-pointer-click" size={15} />
            {t('aliasEditor.head.press', 'Press')}
          </Button>
        </div>
      );
    }
    case 'boolean': {
      return (
        <PanelRow
          size="panel"
          title={label}
          control={
            <Segmented
              label={label}
              size="compact"
              tone="lane"
              options={[
                { value: 'on', label: formatPartValue(def, true) },
                { value: 'off', label: formatPartValue(def, false) },
              ]}
              value={value === true ? 'on' : 'off'}
              onChange={(next) => {
                set(next === 'on');
              }}
            />
          }
        />
      );
    }
    case 'number': {
      return (
        <NumberControl
          def={def}
          config={config}
          label={label}
          value={typeof value === 'number' ? value : undefined}
          format={(number) => formatPartValue(def, number, reading)}
          onSet={set}
        />
      );
    }
    case 'enum': {
      const names = namesOf(def, config) ?? [];
      // Only what a command brings about, where one is needed: nobody asks a lock to jam.
      const options = [
        ...(def.isNullable === true && def.key !== 'motion'
          ? [{ value: '', label: t('aliasEditor.now.none', 'None') }]
          : []),
        ...names,
      ].filter(
        (option) =>
          config.from === 'stored' ||
          commandFor(def, option.value === '' ? null : option.value) !== null,
      );
      const chosen = typeof value === 'string' ? value : '';
      /**
       * Sets a name.
       *
       * @param next - The name, empty for none.
       */
      const choose = (next: string): void => {
        set(next === '' ? null : next);
      };

      return options.length > 0 && options.length <= 3 ? (
        <div className="p-2">
          <Segmented
            label={label}
            size="compact"
            tone="lane"
            isFilled
            options={options}
            value={chosen}
            onChange={choose}
          />
        </div>
      ) : (
        <PanelRow
          size="panel"
          title={label}
          control={
            <span className="w-44">
              <SelectField
                label={label}
                isLabelHidden
                size="compact"
                tone="lane"
                options={options}
                value={chosen}
                onChange={choose}
              />
            </span>
          }
        />
      );
    }
    case 'color': {
      const colour =
        typeof value === 'object' && value !== null && 'hue' in value && 'saturation' in value
          ? { hue: Number(value.hue), saturation: Number(value.saturation) }
          : { hue: 0, saturation: 0 };

      return <ColourControl colour={colour} onSet={set} />;
    }
    case 'text': {
      const written = typeof value === 'string' ? value : '';

      if (def.capability === 'time_of_day') {
        return (
          <PanelRow
            size="panel"
            title={label}
            control={
              <span className="w-32">
                <TimeField
                  label={label}
                  isLabelHidden
                  value={written.slice(0, 5)}
                  onChange={(clock) => {
                    set(clock);
                  }}
                />
              </span>
            }
          />
        );
      }

      if (def.capability === 'date') {
        return (
          <PanelRow
            size="panel"
            title={label}
            control={
              <span className="w-44">
                <DateField
                  label={label}
                  isLabelHidden
                  value={written === '' ? null : written}
                  onChange={(day) => {
                    set(day);
                  }}
                />
              </span>
            }
          />
        );
      }

      if (def.capability === 'datetime') {
        return <MomentControl written={written} timeZone={house.timeZone} onSet={set} />;
      }

      return (
        <div className="p-2.5">
          <TextField
            label={label}
            isLabelHidden
            size="compact"
            value={typed ?? written}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur();
              }
            }}
            // Sent when it is finished, not at each letter.
            onBlur={() => {
              if (typed !== null && typed !== written) {
                set(typed);
              }

              setTyped(null);
            }}
          />
        </div>
      );
    }
    case 'picture':
    case 'rooms': {
      return null;
    }
  }
}

/**
 * A number: a bar over a range of many steps, else a stepper.
 *
 * @param props - The number.
 * @param props.def - What it is.
 * @param props.config - Its range.
 * @param props.label - Its name.
 * @param props.value - What it is now.
 * @param props.format - How it is written.
 * @param props.onSet - Sets it.
 * @returns The row.
 */
function NumberControl(props: {
  readonly def: AliasPartDef;
  readonly config: AliasPartConfig;
  readonly label: string;
  readonly value: number | undefined;
  readonly format: (value: number) => string;
  readonly onSet: (value: number, isLive?: boolean) => void;
}) {
  const { def, config, label, value, format, onSet } = props;
  const low = config.min ?? def.bounds?.min;
  const high = config.max ?? def.bounds?.max;
  const step = config.step ?? (def.unit === '%' || def.key === 'color_temp' ? 1 : 0.5);

  if (low !== undefined && high !== undefined && (high - low) / step > STEPPER_STEPS) {
    // A white tone is kept in mireds: the bar runs from the warmest, as people read it.
    const isTurned = def.key === 'color_temp';
    /**
     * The value at a place of the bar, and the place of a value: the same either way.
     *
     * @param number - One.
     * @returns The other.
     */
    const turn = (number: number): number => (isTurned ? low + high - number : number);

    return (
      <PanelRow size="panel" isBar>
        <Slider
          look="bar"
          size="row"
          isLabelHidden
          label={label}
          min={low}
          max={high}
          step={step}
          value={turn(value ?? low)}
          display={value === undefined ? '—' : format(value)}
          onChange={(next) => {
            onSet(turn(next), true);
          }}
        />
      </PanelRow>
    );
  }

  return (
    <PanelRow
      size="panel"
      title={label}
      control={
        <Stepper
          size="field"
          isLabelHidden
          label={label}
          min={low ?? -Infinity}
          max={high ?? Infinity}
          step={step}
          value={value ?? low ?? 0}
          format={format}
          onChange={(next) => {
            onSet(next, true);
          }}
        />
      }
    />
  );
}

/**
 * A colour: it shows as the knob moves and is sent once let go.
 *
 * @param props - The colour.
 * @param props.colour - What it is now.
 * @param props.colour.hue - Its hue.
 * @param props.colour.saturation - Its saturation.
 * @param props.onSet - Sets it.
 * @returns The picker.
 */
function ColourControl(props: {
  readonly colour: { readonly hue: number; readonly saturation: number };
  readonly onSet: (value: JsonValue) => void;
}) {
  const { colour, onSet } = props;
  const [preview, setPreview] = useState<typeof colour | null>(null);

  return (
    <div className="p-2.5">
      <ColorPicker
        look="card"
        value={preview ?? colour}
        onChange={setPreview}
        onCommit={(next) => {
          setPreview(null);
          onSet({ hue: Math.round(next.hue), saturation: Math.round(next.saturation) });
        }}
      />
    </div>
  );
}

/**
 * A day and a time, in the house's own clock.
 *
 * @param props - The moment.
 * @param props.written - What it is now, as the house keeps it.
 * @param props.timeZone - The house's zone.
 * @param props.onSet - Sets it.
 * @returns The row.
 */
function MomentControl(props: {
  readonly written: string;
  readonly timeZone: string;
  readonly onSet: (value: string) => void;
}) {
  const { written, timeZone, onSet } = props;
  const { t } = useTranslation();
  // The day a moment not set yet starts from: when the panel opened is near enough.
  const [opened] = useState(() => Date.now());
  const at = Date.parse(written);
  const wall = wallOf(Number.isNaN(at) ? opened : at, timeZone);

  return (
    <div className="grid grid-cols-2 gap-2.5 p-2.5">
      <DateField
        label={t('automationCards.datetime.day', 'Date')}
        isLabelHidden
        value={wall.day}
        onChange={(day) => {
          onSet(momentOf(day, wall.seconds, timeZone));
        }}
      />
      <TimeField
        label={t('automationCards.datetime.time', 'Time')}
        isLabelHidden
        value={clockOf(wall.seconds, false)}
        onChange={(clock) => {
          const [hours = 0, minutes = 0] = clock.split(':').map(Number);

          onSet(momentOf(wall.day, hours * 3600 + minutes * 60, timeZone));
        }}
      />
    </div>
  );
}
