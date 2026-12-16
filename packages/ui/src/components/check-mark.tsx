/**
 * The picture of a checkbox: an 18px box, filled and ticked when chosen, filled with a dash when
 * partly chosen. Only the picture - the control is whatever holds it: a native checkbox
 * (`Checkbox`), a row that is itself a `checkbox` or an `option` (the pickers). The sibling of
 * `RadioMark`.
 */
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';

/** What the mark needs. */
export type CheckMarkProps = {
  /** Ticked, empty, or partly ticked (a dash). */
  readonly state: boolean | 'mixed';

  /** `warning` paints it like a warning checkbox. */
  readonly tone?: 'primary' | 'warning';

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
  const { state, tone = 'primary', className } = props;

  // The width in brackets: Tailwind 4 makes no class of `border-1.5`, and an empty box with no edge
  // was simply not there.
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-4.5 shrink-0 items-center justify-center rounded-check border-[1.5px] transition-colors',
        state === false
          ? 'border-border-strong bg-transparent'
          : tone === 'warning'
            ? 'border-warning bg-warning text-canvas'
            : 'border-primary bg-primary text-primary-foreground',
        className,
      )}
    >
      {state === 'mixed' ? (
        <AppIcon id="minus" size={12} strokeWidth={2.5} />
      ) : state ? (
        <AppIcon id="check" size={12} strokeWidth={2.5} />
      ) : null}
    </span>
  );
}
