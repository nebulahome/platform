/**
 * A round mark with a dot in it: a state at a glance - running, failing, waiting - with the word
 * in its tooltip and for a screen reader. Bare, the dot alone, for a cell where a word follows.
 */
import { cn } from '../lib/cn.js';
import { TONE_DOT, type DotTone } from '../lib/tone-dot.js';

/** How a dot reads. */
export type StatusDotTone = DotTone;

/** What a dot needs. */
export type StatusDotProps = {
  /** Its colour. */
  readonly tone: StatusDotTone;

  /** What it means, for the tooltip and a screen reader. */
  readonly title: string;

  /** Whether it pulses: something is being done. */
  readonly isBusy?: boolean;

  /** Just the dot, without its ring: beside a word in a table cell, as a last run is. */
  readonly isBare?: boolean;
};

/**
 * Renders the mark.
 *
 * @param props - See {@link StatusDotProps}.
 * @returns The mark.
 */
export function StatusDot(props: StatusDotProps) {
  if (props.isBare === true) {
    return (
      <span
        role="img"
        aria-label={props.title}
        title={props.title}
        className={cn('size-1.5 shrink-0 rounded-full', TONE_DOT[props.tone])}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={props.title}
      title={props.title}
      className="inline-flex size-6.5 shrink-0 items-center justify-center rounded-full border border-border-strong"
    >
      <span
        className={cn(
          'size-2 rounded-full',
          TONE_DOT[props.tone],
          props.isBusy === true ? 'animate-pulse' : null,
        )}
      />
    </span>
  );
}
