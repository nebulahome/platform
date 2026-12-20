/**
 * The colour card (round 11): the colour a light will have, chosen the way it will look.
 *
 * From the top: a ring of hues with the light as it will be in its middle (its name and code, the
 * words dark on a pale light), the saturation as a bar filled in the hue chosen, the common lamp
 * colours, and a line to write the colour by hand - in Hex, or as hue and saturation - or to take
 * it from the screen. Ring and bar show the colour as they move and choose it once let go; the
 * arrows move them, ten steps at a time with Shift. Brightness is the light's own setting, so the
 * colour has none here: in HSL a line says so.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  cn,
  ColorWheel,
  IconButton,
  Segmented,
  Slider,
  TextField,
  type WheelColor,
} from '@nebulahome/ui';

import { HexField } from '@/components/hex-field';
import { defineMessage, text, type Message } from '@/i18n/messages';
import { hsColor, hsToHex } from '@/library/entity-control';

/** The common lamp colours, in tints a lamp gives; Candle is a warm white. */
export const LAMP_COLOURS: readonly {
  readonly name: Message;
  readonly hue: number;
  readonly saturation: number;
}[] = [
  { name: defineMessage('colours.red', 'Red'), hue: 0, saturation: 85 },
  { name: defineMessage('colours.orange', 'Orange'), hue: 28, saturation: 88 },
  { name: defineMessage('colours.amber', 'Amber'), hue: 45, saturation: 88 },
  { name: defineMessage('colours.green', 'Green'), hue: 125, saturation: 62 },
  { name: defineMessage('colours.teal', 'Teal'), hue: 175, saturation: 62 },
  { name: defineMessage('colours.blue', 'Blue'), hue: 215, saturation: 75 },
  { name: defineMessage('colours.violet', 'Violet'), hue: 268, saturation: 62 },
  { name: defineMessage('colours.pink', 'Pink'), hue: 322, saturation: 62 },
  { name: defineMessage('colours.candle', 'Candle'), hue: 32, saturation: 22 },
];

/** The names of the hues round the ring, each up to the hue it stops at. */
const HUE_NAMES: readonly (readonly [number, Message])[] = [
  [15, defineMessage('colours.red', 'Red')],
  [40, defineMessage('colours.orange', 'Orange')],
  [65, defineMessage('colours.yellow', 'Yellow')],
  [90, defineMessage('colours.lime', 'Lime')],
  [150, defineMessage('colours.green', 'Green')],
  [175, defineMessage('colours.teal', 'Teal')],
  [200, defineMessage('colours.cyan', 'Cyan')],
  [215, defineMessage('colours.sky', 'Sky')],
  [245, defineMessage('colours.blue', 'Blue')],
  [265, defineMessage('colours.indigo', 'Indigo')],
  [290, defineMessage('colours.purple', 'Purple')],
  [330, defineMessage('colours.pink', 'Pink')],
  [350, defineMessage('colours.rose', 'Rose')],
  [361, defineMessage('colours.red', 'Red')],
];

/** Pale: a hue at little saturation. */
const PALE = defineMessage('colours.pale', 'Pale {{colour}}');

/** Next to no saturation. */
const WHITE = defineMessage('colours.white', 'White');

/**
 * What a colour is called: a common colour's own name, else its hue's, pale when washed out.
 *
 * @param color - The colour.
 * @returns The name.
 */
export function colourName(color: WheelColor): string {
  const hue = Math.round(color.hue);
  const saturation = Math.round(color.saturation);
  const common = LAMP_COLOURS.find((each) => each.hue === hue && each.saturation === saturation);

  if (common !== undefined) {
    return text(common.name);
  }

  if (saturation < 10) {
    return text(WHITE);
  }

  const name = text(HUE_NAMES.find(([to]) => hue < to)?.[1] ?? WHITE);

  return saturation < 45 ? text(PALE, { colour: name.toLowerCase() }) : name;
}

/**
 * Whether a colour is pale enough that words on it are best dark.
 *
 * @param color - The colour.
 * @returns True on a pale light.
 */
export function isPaleLight(color: WheelColor): boolean {
  const hex = hsToHex(color.hue, color.saturation);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

/** What the card needs. */
export type LampColorCardProps = {
  /** The colour shown now. */
  readonly value: WheelColor;

  /** Called as the ring or the bar moves. */
  readonly onChange: (value: WheelColor) => void;

  /** Called with a colour chosen. */
  readonly onCommit: (value: WheelColor) => void;

  /** Whether nothing can be chosen. */
  readonly disabled: boolean;

  /** Whether the common colours show. */
  readonly hasSwatches: boolean;

  /** Takes a colour from the screen; absent where the browser cannot. */
  readonly onPickFromScreen: (() => Promise<void>) | undefined;
};

/** The ring's size, in pixels. */
const RING_SIZE = 168;

/**
 * A whole number typed in a field, kept as typed until it reads.
 *
 * @param props - The field.
 * @param props.label - What it is.
 * @param props.value - The number now.
 * @param props.max - The most it can be.
 * @param props.trail - Its unit.
 * @param props.onChange - Called with each number that reads.
 * @returns The field.
 */
function WholeField(props: {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly trail: string;
  readonly onChange: (value: number) => void;
}) {
  const { label, value, max, trail, onChange } = props;
  const [typed, setTyped] = useState<string | null>(null);

  return (
    <TextField
      label={label}
      isLabelHidden
      inputMode="numeric"
      size="compact"
      trail={trail}
      className="font-mono"
      value={typed ?? String(Math.round(value))}
      onChange={(event) => {
        const next = Number(event.target.value);

        setTyped(event.target.value);

        if (event.target.value.trim() !== '' && Number.isInteger(next) && next >= 0) {
          onChange(Math.min(max, next));
        }
      }}
      onBlur={() => {
        setTyped(null);
      }}
    />
  );
}

/**
 * Renders the card.
 *
 * @param props - See {@link LampColorCardProps}.
 * @returns The card.
 */
export function LampColorCard(props: LampColorCardProps) {
  const { value, onChange, onCommit, disabled, hasSwatches, onPickFromScreen } = props;
  const { t } = useTranslation();
  const [writing, setWriting] = useState<'hex' | 'hsl'>('hex');
  const hue = Math.round(value.hue);
  const saturation = Math.round(value.saturation);
  const name = colourName(value);
  const shown = hsColor(hue, saturation);

  /**
   * Chooses a colour at once: a common colour, a code typed.
   *
   * @param color - The colour.
   */
  const choose = (color: WheelColor): void => {
    onChange(color);
    onCommit(color);
  };

  return (
    <div className="flex flex-col gap-3">
      <ColorWheel
        shape="ring"
        size={RING_SIZE}
        className="mx-auto mt-0.5"
        label={t('colours.hue', 'Hue')}
        valueText={t('colours.ringValue', '{{name}}, hue {{hue}}°', { name, hue })}
        value={{ hue, saturation }}
        disabled={disabled}
        onChange={onChange}
        onCommit={(color) => {
          onCommit({ hue: Math.round(color.hue), saturation: Math.round(color.saturation) });
        }}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-8 flex flex-col items-center justify-center gap-px rounded-full',
            'shadow-[inset_0_0_0_1px_rgb(255_255_255/0.15)] transition-shadow duration-200',
            isPaleLight(value) ? 'text-[rgb(5_6_12)]' : 'text-white',
          )}
          /* eslint-disable-next-line react/forbid-dom-props -- the light as it will look, which is
             no token (RULES.md 15.3). */
          style={{
            background: `radial-gradient(circle at 50% 36%, color-mix(in srgb, ${shown} 55%, #fff), ${shown} 72%)`,
            boxShadow: `0 0 40px -6px ${shown}, inset 0 0 0 1px rgb(255 255 255 / 0.15)`,
          }}
        >
          <b className="text-ui font-medium">{name}</b>
          <small className="font-mono text-[11px] uppercase opacity-75">
            {hsToHex(hue, saturation)}
          </small>
        </span>
      </ColorWheel>

      <Slider
        look="bar"
        label={t('colours.saturation', 'Saturation')}
        caption={t('colours.saturation', 'Saturation')}
        icon={<AppIcon id="droplet" size={14} />}
        min={0}
        max={100}
        value={saturation}
        display={`${String(saturation)} %`}
        tint={`hsl(${String(hue)} 100% 50%)`}
        disabled={disabled}
        bigStep={10}
        isLabelHidden
        onChange={(next) => {
          onChange({ hue, saturation: next });
        }}
        onCommit={(next) => {
          onCommit({ hue, saturation: next });
        }}
      />

      {hasSwatches ? (
        <div
          role="radiogroup"
          aria-label={t('colours.common', 'Common colours')}
          className="flex items-center justify-between gap-1.5"
        >
          {LAMP_COLOURS.map((colour) => {
            const isChosen = colour.hue === hue && colour.saturation === saturation;

            return (
              <button
                key={`${String(colour.hue)}-${String(colour.saturation)}`}
                type="button"
                role="radio"
                aria-checked={isChosen}
                aria-label={text(colour.name)}
                title={text(colour.name)}
                disabled={disabled}
                className={cn(
                  'press-scale relative size-6.5 shrink-0 rounded-full ring-1 ring-white/12 ring-inset',
                  'transition-[scale] duration-160 hover:scale-108 disabled:cursor-not-allowed disabled:opacity-50',
                  isChosen &&
                    'shadow-[0_0_0_2px_var(--color-surface),0_0_0_3.5px_var(--color-foreground)]',
                )}
                /* eslint-disable-next-line react/forbid-dom-props -- each swatch is its own colour
                   (RULES.md 15.3). */
                style={{ backgroundColor: hsColor(colour.hue, colour.saturation) }}
                onClick={() => {
                  choose({ hue: colour.hue, saturation: colour.saturation });
                }}
              >
                {isChosen ? (
                  <span aria-hidden="true" className="absolute inset-2 rounded-full bg-canvas/55" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="flex items-start gap-1.5">
        <Segmented
          label={t('colours.writeAs', 'Write it as')}
          size="compact"
          className="shrink-0"
          options={[
            { value: 'hex', label: t('colours.hex', 'Hex') },
            { value: 'hsl', label: t('colours.hsl', 'HSL') },
          ]}
          value={writing}
          onChange={setWriting}
        />
        <div className="flex min-w-0 grow gap-1.5 [&>*]:min-w-0 [&>*]:grow">
          {writing === 'hex' ? (
            <HexField hue={hue} saturation={saturation} onChange={choose} isBare />
          ) : (
            <>
              <WholeField
                label={t('colours.hue', 'Hue')}
                value={hue}
                max={359}
                trail="°"
                onChange={(next) => {
                  choose({ hue: next, saturation });
                }}
              />
              <WholeField
                label={t('colours.saturation', 'Saturation')}
                value={saturation}
                max={100}
                trail="%"
                onChange={(next) => {
                  choose({ hue, saturation: next });
                }}
              />
            </>
          )}
        </div>
        {onPickFromScreen === undefined ? null : (
          <IconButton
            label={t('colours.pick', 'Pick a colour from the screen')}
            variant="raised"
            disabled={disabled}
            onClick={() => {
              void onPickFromScreen();
            }}
          >
            <AppIcon id="pipette" size={14} />
          </IconButton>
        )}
      </div>
      {writing === 'hsl' ? (
        <p className="text-caption text-foreground-subtle">
          {t('colours.lightnessNote', 'Lightness follows the Brightness card.')}
        </p>
      ) : null}
    </div>
  );
}
