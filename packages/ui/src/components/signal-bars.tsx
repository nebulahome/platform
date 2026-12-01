/**
 * Ascending bars, so many lit: a Bluetooth signal, a Thread link's quality. Told in the text's
 * colour, or the warning's when weak.
 */
import { cn } from '../lib/cn.js';

/**
 * The colour a signal is told in: the text's, or the warning's when it is weak.
 *
 * @param lit - The bars lit.
 * @param of - Out of how many.
 * @returns The text class.
 */
function signalTone(lit: number, of: number): string {
  return lit / of > 0.3 ? 'text-foreground' : 'text-warning';
}

/** What the bars need. */
export type SignalBarsProps = {
  /** The bars lit. */
  readonly lit: number;

  /** The bars drawn; four when not said. */
  readonly of?: number;

  /** What they say, to a screen reader and on hover. */
  readonly label: string;
};

/**
 * Renders the bars.
 *
 * @param props - See {@link SignalBarsProps}.
 * @returns The bars.
 */
export function SignalBars(props: SignalBarsProps) {
  const { lit, of = 4, label } = props;

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn('inline-flex h-3.5 items-end gap-0.5', signalTone(lit, of))}
    >
      {Array.from({ length: of }, (slot, position) => position).map((index) => (
        <span
          key={index}
          className={cn(
            'w-0.75 rounded-[1px]',
            ['h-1', 'h-1.75', 'h-2.5', 'h-3.5'][Math.round(((index + 1) / of) * 4) - 1] ?? 'h-3.5',
            index < lit ? 'bg-current' : 'bg-border-strong',
          )}
        />
      ))}
    </span>
  );
}
