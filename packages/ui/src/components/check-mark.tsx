/**
 * The picture of a checkbox: an 18px box, filled and ticked when chosen, filled with a dash when
 * partly chosen. Only the picture - the control is whatever holds it: a native checkbox
 * (`Checkbox`), a row that is itself a `checkbox` or an `option` (the pickers). The sibling of
 * `RadioMark`.
 *
 * Its tick and its dash are drawn, not swapped in: both are always there (`CheckGlyph`), and the
 * one that shows draws itself in while the other draws itself out, as the box fills or empties.
 */
import { cn } from '../lib/cn.js';

/** What the drawn tick needs. */
export type CheckGlyphProps = {
  /** Whether it is shown: drawn in when it turns true, drawn out when it turns false. */
  readonly isShown?: boolean;

  /** A tick, or the dash of a group partly ticked. */
  readonly shape?: 'tick' | 'dash';

  /** In pixels; 12 by default. */
  readonly size?: number;

  /** 2.2 by default. */
  readonly strokeWidth?: number;

  /** Its colour (it draws in `currentColor`), and where it sits. */
  readonly className?: string;
};

/**
 * The tick (or the dash), drawn in when shown and drawn out when hidden. Kept mounted and toggled,
 * which is what lets it draw both ways; one that is shown from the start simply is there.
 *
 * Its stroke is the picture: a line drawn along a path, as the selection marks of the pickers are.
 *
 * @param props - See {@link CheckGlyphProps}.
 * @returns The mark, hidden from a screen reader.
 */
export function CheckGlyph(props: CheckGlyphProps) {
  const { isShown = true, shape = 'tick', size = 12, strokeWidth = 2.2, className } = props;

  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-shown={isShown ? '' : undefined}
      className={cn('check-glyph shrink-0', className)}
    >
      <path d={shape === 'tick' ? 'M3.5 8.5l3 3 6-6.5' : 'M4 8h8'} />
    </svg>
  );
}

/** What the mark needs. */
export type CheckMarkProps = {
  /** Ticked, empty, or partly ticked (a dash). */
  readonly state: boolean | 'mixed';

  /** `warning` paints it like a warning checkbox. */
  readonly tone?: 'primary' | 'warning';

  /** The box of a list, or a round mark of 24 pixels on the corner of a card. */
  readonly shape?: 'square' | 'round';

  /** The caller's classes: where it sits, what it does on focus. */
  readonly className?: string;
};

/**
 * Renders the box.
 *
 * @param props - See {@link CheckMarkProps}.
 * @returns The box, hidden from a screen reader.
 */
export function CheckMark(props: CheckMarkProps) {
  const { state, tone = 'primary', shape = 'square', className } = props;

  // The width in brackets: Tailwind 4 makes no class of `border-1.5`, and an empty box with no edge
  // was simply not there.
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative flex shrink-0 items-center justify-center border-[1.5px] transition-colors duration-120',
        shape === 'round' ? 'size-6 rounded-pill' : 'size-4.5 rounded-check',
        state === false
          ? 'border-border-strong bg-transparent'
          : tone === 'warning'
            ? 'border-warning bg-warning text-canvas'
            : 'border-primary bg-primary text-primary-foreground',
        className,
      )}
    >
      <CheckGlyph isShown={state === true} />
      <CheckGlyph shape="dash" isShown={state === 'mixed'} className="absolute" />
    </span>
  );
}
