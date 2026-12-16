/**
 * The picture of a radio: a ring, with a dot in it when chosen. Only the picture - the control is
 * whatever holds it - so every place that draws one draws the same.
 *
 * A 16px ring with a 1px edge round an 8px dot leaves three whole pixels on each side. An edge of a
 * pixel and a half left three and a half, and the dot sat off its centre.
 *
 * The dot is always there, shrunk to nothing until its choice is picked: picked, it grows into the
 * ring as the ring takes the colour.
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
        'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-160',
        props.isChosen ? 'border-primary' : 'border-foreground-subtle',
        props.className,
      )}
    >
      <span
        className={cn(
          'radio-dot size-2 rounded-full bg-primary transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
          props.isChosen ? 'scale-100' : 'scale-0',
        )}
      />
    </span>
  );
}
