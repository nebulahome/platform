/**
 * The picture of a radio: a ring, with a dot in it when chosen. Only the picture - the control is
 * whatever holds it - so every place that draws one draws the same.
 *
 * A 16px ring with a 1px edge round an 8px dot leaves three whole pixels on each side. An edge of a
 * pixel and a half left three and a half, and the dot sat off its centre.
 */
import { cn } from '../lib/cn.js';

/** What the mark needs. */
export type RadioMarkProps = {
  /** Whether its choice is the one picked. */
  readonly isChosen: boolean;

  /** The caller's classes: where it sits, what it does on focus. */
  readonly className?: string;
};

/**
 * Renders the mark.
 *
 * @param props - See {@link RadioMarkProps}.
 * @returns The ring, hidden from a screen reader.
 */
export function RadioMark(props: RadioMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
        props.isChosen ? 'border-primary' : 'border-foreground-subtle',
        props.className,
      )}
    >
      {props.isChosen ? <span className="size-2 rounded-full bg-primary" /> : null}
    </span>
  );
}
