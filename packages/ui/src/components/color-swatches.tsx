/**
 * The tag palette, laid out to pick from: twelve round swatches, one chosen.
 *
 * A radio group, like {@link Segmented}, and for the same reasons: the arrow keys move between
 * the swatches, the whole row is one tab stop, and a screen reader hears "Colour, teal, 7 of
 * 12" rather than twelve unrelated buttons. Each swatch is a native radio input hidden under
 * a painted label, so none of that has to be reimplemented.
 *
 * The chosen swatch carries a tick and a ring, not only a larger size: a bigger circle among
 * small ones is a difference nobody is sure they are seeing, and the palette's two blues are
 * close enough that the ring is what says "this one".
 *
 * A caller can offer only some of the colours (`colors`), and an "Auto" choice before them
 * (`auto`): one more radio of the same group, chosen while nothing else is - a room whose colour
 * follows its icon.
 */
import { useId } from 'react';

import { TAG_COLORS, type TagColor } from '@nebulahome/contracts';

import { cn } from '../lib/cn.js';
import { TAG_FILL_CLASSES } from '../lib/tag-colors.js';

import { CheckGlyph } from './check-mark.js';
import { FIELD_LABEL_CLASSES } from './field-shell.js';
import { GroupLabel } from './group-label.js';

/** What the swatches need. */
export type ColorSwatchesProps = {
  /** What the choice is for; announced, and drawn unless hidden. */
  readonly label: string;

  /** Whether the label is drawn, or only announced. */
  readonly isLabelHidden?: boolean;

  /** Which colour is chosen, or null for none yet. */
  readonly value: TagColor | null;

  /** Called with the colour chosen. */
  readonly onChange: (color: TagColor) => void;

  /** Whether the choice can be made at all. */
  readonly disabled?: boolean;

  /** Anything extra for the group. */
  readonly className?: string;

  /** The colours offered, in this order; every palette colour when left out. */
  readonly colors?: readonly TagColor[];

  /**
   * An "Auto" choice before the swatches: chosen while `value` is null. `color` is what Auto stands
   * for now (a room's icon hue), drawn as its dot; null draws a neutral dot.
   */
  readonly auto?: {
    readonly label: string;
    readonly color: TagColor | null;
    readonly onChoose: () => void;
  };

  /**
   * small: 28 px swatches (today); medium: a 36 px target round a 26 px colour, ringed when chosen
   * (the areas and tags boards).
   */
  readonly size?: 'small' | 'medium';

  /** How the label reads: a group's small capitals (the default), or a field's label. */
  readonly labelLook?: 'group' | 'field';
};

/**
 * Renders the palette.
 *
 * @param props - See {@link ColorSwatchesProps}.
 * @returns The radio group.
 */
export function ColorSwatches(props: ColorSwatchesProps) {
  const {
    label,
    isLabelHidden = false,
    value,
    onChange,
    disabled = false,
    className,
    colors = TAG_COLORS,
    auto,
    size = 'small',
    labelLook = 'group',
  } = props;
  const name = useId();
  const labelId = `${name}-label`;
  const isMedium = size === 'medium';

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {labelLook === 'field' ? (
        <span id={labelId} className={cn(FIELD_LABEL_CLASSES, isLabelHidden && 'sr-only')}>
          {label}
        </span>
      ) : (
        <GroupLabel id={labelId} className={isLabelHidden ? 'sr-only' : undefined}>
          {label}
        </GroupLabel>
      )}
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        // Medium is tighter so the whole palette fits one row of a brief dialog (12 × 36 px); with
        // Auto it is a room's eight colours, which fit at the boards' 8 px.
        className={cn(
          'flex flex-wrap items-center',
          isMedium && auto === undefined ? 'gap-1.5' : 'gap-2',
        )}
      >
        {auto === undefined ? null : (
          <label
            className={cn(
              'relative flex cursor-pointer items-center gap-2 rounded-pill border text-ui-sm font-medium transition-colors',
              'has-focus-visible:ring-3 has-focus-visible:ring-primary/35',
              isMedium ? 'h-9 pr-3.25 pl-2.25' : 'h-7 pr-3.5 pl-2',
              value === null
                ? 'border-primary bg-primary/12'
                : 'border-border-strong bg-surface-raised',
              disabled && 'cursor-not-allowed opacity-50',
            )}
          >
            <input
              type="radio"
              name={name}
              value=""
              checked={value === null}
              disabled={disabled}
              onChange={auto.onChoose}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className={cn(
                'size-4.5 rounded-full transition-colors duration-200',
                auto.color === null ? 'bg-foreground-muted' : TAG_FILL_CLASSES[auto.color],
              )}
            />
            {auto.label}
          </label>
        )}
        {colors.map((color) => {
          const isChosen = color === value;

          return (
            <label
              key={color}
              title={color}
              className={cn(
                'relative flex cursor-pointer items-center justify-center rounded-full',
                'has-focus-visible:ring-3 has-focus-visible:ring-primary/35',
                isMedium
                  ? // The colour fills the content box only: a 3 px gap, then the 2 px ring.
                    cn(
                      'size-9 border-2 bg-clip-content p-0.75 transition-[border-color,scale] duration-120 active:scale-94',
                      isChosen
                        ? 'border-foreground/70'
                        : 'border-transparent hover:border-border-strong',
                    )
                  : cn(
                      'size-7 transition-transform',
                      isChosen
                        ? 'ring-2 ring-foreground/70 ring-offset-2 ring-offset-surface'
                        : 'hover:scale-110',
                    ),
                disabled && 'cursor-not-allowed opacity-50 hover:scale-100',
                TAG_FILL_CLASSES[color],
              )}
            >
              <input
                type="radio"
                name={name}
                value={color}
                aria-label={color}
                checked={isChosen}
                disabled={disabled}
                onChange={() => {
                  onChange(color);
                }}
                className="sr-only"
              />
              <CheckGlyph size={14} strokeWidth={3} isShown={isChosen} className="text-surface" />
            </label>
          );
        })}
      </div>
    </div>
  );
}
