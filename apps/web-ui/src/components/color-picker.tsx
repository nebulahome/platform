/**
 * Choosing a light's colour: the wheel, a row of common colours, and - where the browser can -
 * the dropper that takes a colour from anywhere on the screen.
 *
 * Shared by every place a colour is chosen - a light's own page, its dashboard card, a scene -
 * so the three work the same way. The dropper's colour is read as a hue and a saturation, its
 * brightness left out: brightness is the light's own setting.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, cn, Collapse, ColorWheel, IconButton, type WheelColor } from '@nebulahome/ui';

import { HexField } from '@/components/hex-field';
import { defineMessage, text } from '@/i18n/messages';
import { useEyeDropper } from '@/lib/use-eye-dropper';
import { hexToHs, hsColor } from '@/library/entity-control';

/** The colours offered in a press. */
const PRESETS = [
  { name: defineMessage('colours.red', 'Red'), hue: 0 },
  { name: defineMessage('colours.orange', 'Orange'), hue: 30 },
  { name: defineMessage('colours.yellow', 'Yellow'), hue: 55 },
  { name: defineMessage('colours.green', 'Green'), hue: 120 },
  { name: defineMessage('colours.cyan', 'Cyan'), hue: 185 },
  { name: defineMessage('colours.blue', 'Blue'), hue: 230 },
  { name: defineMessage('colours.purple', 'Purple'), hue: 275 },
  { name: defineMessage('colours.pink', 'Pink'), hue: 320 },
] as const;

/** What the picker needs. */
export type ColorPickerProps = {
  /** The colour shown now: what the knob points at. */
  readonly value: WheelColor;

  /** Called as the knob moves, to show the colour before it is sent. */
  readonly onChange: (value: WheelColor) => void;

  /** Called with a colour chosen: the knob let go, a preset, a key, the dropper. */
  readonly onCommit: (value: WheelColor) => void;

  /** Whether nothing can be chosen. */
  readonly disabled?: boolean;

  /** The wheel's size, in pixels. */
  readonly size?: number;

  /**
   * How it is laid out: the wheel over the common colours (`stacked`, the default), or a card's
   * row of common colours whose last button, Any colour, folds the wheel open beside a preview,
   * the hue and saturation in figures, the HEX code and the dropper (`card`).
   */
  readonly look?: 'stacked' | 'card';
};

/**
 * Renders the picker.
 *
 * @param props - See {@link ColorPickerProps}.
 * @returns The picker.
 */
export function ColorPicker(props: ColorPickerProps) {
  const { t } = useTranslation();
  const { value, onChange, onCommit, disabled = false, size, look = 'stacked' } = props;
  const dropper = useEyeDropper();
  const [isOpen, setOpen] = useState(false);

  /** Takes a colour from the screen, and chooses it. */
  const pickFromScreen = async (): Promise<void> => {
    const picked = await dropper.pick();
    const color = picked === null ? null : hexToHs(picked);

    if (color !== null) {
      onChange(color);
      onCommit(color);
    }
  };

  /**
   * Chooses a colour at once: a preset, a code, the dropper.
   *
   * @param color - The colour.
   */
  const choose = (color: WheelColor): void => {
    onChange(color);
    onCommit(color);
  };

  if (look === 'card') {
    const isPreset = value.saturation === 100 && PRESETS.some((preset) => preset.hue === value.hue);
    const chosenRing =
      'shadow-[0_0_0_2px_var(--color-surface),0_0_0_3.5px_var(--color-foreground)]';

    return (
      <div className="flex flex-col gap-3">
        <div
          role="group"
          aria-label={t('colours.common', 'Common colours')}
          className="flex items-center gap-1.5"
        >
          {PRESETS.map((preset) => {
            const isChosen = value.saturation === 100 && value.hue === preset.hue;

            return (
              <button
                key={preset.hue}
                type="button"
                aria-label={text(preset.name)}
                aria-pressed={isChosen}
                title={text(preset.name)}
                disabled={disabled}
                className={cn(
                  'press-scale relative size-7 shrink-0 rounded-full ring-1 ring-white/12 ring-inset',
                  'transition-[scale] duration-160 hover:scale-108 disabled:cursor-not-allowed disabled:opacity-50',
                  isChosen ? chosenRing : undefined,
                )}
                /* eslint-disable-next-line react/forbid-dom-props -- each swatch is its own colour
                   (RULES.md 15.3). */
                style={{ backgroundColor: hsColor(preset.hue, 100) }}
                onClick={() => {
                  choose({ hue: preset.hue, saturation: 100 });
                }}
              >
                {isChosen ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-2.25 rounded-full bg-canvas/55"
                  />
                ) : null}
              </button>
            );
          })}
          <button
            type="button"
            aria-label={t('colours.any', 'Any colour')}
            title={t('colours.any', 'Any colour')}
            aria-expanded={isOpen}
            aria-pressed={!isPreset}
            disabled={disabled}
            onClick={() => {
              setOpen(!isOpen);
            }}
            className={cn(
              'press-scale ml-auto flex size-7 shrink-0 items-center justify-center rounded-full',
              'bg-[conic-gradient(from_90deg,#ff3b3b,#ffd23b,#3bff6b,#3bd8ff,#3b5bff,#d23bff,#ff3b3b)] p-0.75',
              'disabled:cursor-not-allowed disabled:opacity-50',
              isPreset ? undefined : chosenRing,
            )}
          >
            <span className="flex size-full items-center justify-center rounded-full bg-surface text-foreground">
              <AppIcon
                id="plus"
                size={14}
                className={cn(
                  'transition-transform duration-260',
                  isOpen ? 'rotate-45' : undefined,
                )}
              />
            </span>
          </button>
        </div>
        <Collapse isOpen={isOpen}>
          <div className="grid grid-cols-[auto_1fr] items-center gap-3.5 rounded-tile border border-border bg-canvas p-3">
            <ColorWheel
              label={t('colours.label', 'Colour')}
              value={value}
              onChange={onChange}
              onCommit={onCommit}
              disabled={disabled}
              size={148}
            />
            <div className="flex min-w-0 flex-col gap-2.5">
              <span
                aria-hidden="true"
                className="h-11 rounded-field ring-1 ring-white/12 ring-inset"
                /* eslint-disable-next-line react/forbid-dom-props -- the colour chosen, which is
                   no token. */
                style={{
                  backgroundColor: hsColor(value.hue, value.saturation),
                  boxShadow: `0 8px 18px -10px ${hsColor(value.hue, value.saturation)}`,
                }}
              />
              <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 text-caption text-foreground-subtle">
                <dt>{t('colours.hue', 'Hue')}</dt>
                <dd className="text-right font-mono font-medium text-foreground">
                  {Math.round(value.hue)}°
                </dd>
                <dt>{t('colours.saturation', 'Saturation')}</dt>
                <dd className="text-right font-mono font-medium text-foreground">
                  {Math.round(value.saturation)}%
                </dd>
              </dl>
              <div className="flex items-start gap-1.5">
                <HexField hue={value.hue} saturation={value.saturation} onChange={choose} isBare />
                {dropper.isSupported ? (
                  <IconButton
                    label={t('colours.pick', 'Pick a colour from the screen')}
                    variant="raised"
                    disabled={disabled}
                    onClick={() => {
                      void pickFromScreen();
                    }}
                  >
                    <AppIcon id="pipette" size={14} />
                  </IconButton>
                ) : null}
              </div>
            </div>
          </div>
        </Collapse>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <ColorWheel
        label={t('colours.label', 'Colour')}
        value={value}
        onChange={onChange}
        onCommit={onCommit}
        disabled={disabled}
        {...(size === undefined ? {} : { size })}
      />

      <div className="flex w-full flex-wrap items-center justify-center gap-2">
        <div
          role="group"
          aria-label={t('colours.common', 'Common colours')}
          className="flex flex-wrap gap-2"
        >
          {PRESETS.map((preset) => (
            <button
              key={preset.hue}
              type="button"
              aria-label={text(preset.name)}
              title={text(preset.name)}
              disabled={disabled}
              className="press-scale size-7 rounded-full ring-1 ring-border-strong transition-shadow hover:ring-2 hover:ring-foreground-muted focus-visible:ring-3 focus-visible:ring-primary/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              /* eslint-disable-next-line react/forbid-dom-props -- each swatch is its own colour
                 (RULES.md 15.3). */
              style={{ backgroundColor: hsColor(preset.hue, 100) }}
              onClick={() => {
                const color = { hue: preset.hue, saturation: 100 };

                onChange(color);
                onCommit(color);
              }}
            />
          ))}
        </div>

        {dropper.isSupported ? (
          <IconButton
            label={t('colours.pick', 'Pick a colour from the screen')}
            variant="raised"
            size="small"
            disabled={disabled}
            onClick={() => {
              void pickFromScreen();
            }}
          >
            <AppIcon id="pipette" size={14} />
          </IconButton>
        ) : null}
      </div>
    </div>
  );
}
