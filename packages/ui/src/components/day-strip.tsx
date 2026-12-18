/**
 * A day from midnight to midnight, the windows that count tinted and now marked.
 *
 * A 30px strip with a faint line every hour, a window drawn in the lane's colour with its two
 * edges marked - one that crosses midnight is two pieces, each marked on its outer edge - and a
 * thin bar where now is. The hours go under it: 00, 06, 12, 18, 24. A picture: a screen reader
 * hears the sentence the caller passes as its label.
 */
import { cn } from '../lib/cn.js';

/** The minutes in a day. */
const DAY_MINUTES = 1440;

/** The hours written under the strip. */
const TICKS = ['00', '06', '12', '18', '24'] as const;

/** What the strip needs. */
export type DayStripProps = {
  /** The sentence a screen reader hears: "From 17:00 to 23:30; now 18:42". */
  readonly label: string;

  /** The windows, in minutes from midnight; one whose `to` is before its `from` crosses midnight. */
  readonly windows: readonly { readonly from: number; readonly to: number }[];

  /** Now, in minutes from midnight. */
  readonly now?: number;
};

/** One piece of a window, as shares of the day, and which of its edges are the window's own. */
type Piece = {
  readonly left: number;
  readonly width: number;
  readonly edges: 'both' | 'start' | 'end';
};

/**
 * A time of day as a share of the day.
 *
 * @param minutes - Minutes from midnight.
 * @returns From 0 to 100.
 */
function share(minutes: number): number {
  return (minutes / DAY_MINUTES) * 100;
}

/**
 * Cuts a window into the pieces the strip draws.
 *
 * @param window - The window, in minutes.
 * @param window.from - Its start.
 * @param window.to - Its end.
 * @returns One piece, or two when it crosses midnight.
 */
function piecesOf(window: { readonly from: number; readonly to: number }): Piece[] {
  if (window.to >= window.from) {
    return [{ left: share(window.from), width: share(window.to - window.from), edges: 'both' }];
  }

  return [
    { left: share(window.from), width: 100 - share(window.from), edges: 'start' },
    { left: 0, width: share(window.to), edges: 'end' },
  ];
}

/** The edge lines of each piece. */
const EDGES: Readonly<Record<Piece['edges'], string>> = {
  both: 'shadow-[inset_2px_0_0_var(--now-mark,var(--lane)),inset_-2px_0_0_var(--now-mark,var(--lane))]',
  start: 'shadow-[inset_2px_0_0_var(--now-mark,var(--lane))]',
  end: 'shadow-[inset_-2px_0_0_var(--now-mark,var(--lane))]',
};

/**
 * Renders the strip.
 *
 * @param props - See {@link DayStripProps}.
 * @returns The strip.
 */
export function DayStrip(props: DayStripProps) {
  const { label, windows, now } = props;

  return (
    <div role="img" aria-label={label}>
      <div className="relative h-7.5 overflow-hidden rounded-[9px] bg-[var(--now-track,var(--color-surface-high))] bg-[repeating-linear-gradient(90deg,transparent_0,transparent_calc(100%/24-1px),rgb(255_255_255/0.05)_calc(100%/24-1px),rgb(255_255_255/0.05)_calc(100%/24))]">
        {windows.flatMap(piecesOf).map((piece) => (
          <span
            key={`${String(piece.left)}-${piece.edges}`}
            /* eslint-disable-next-line react/forbid-dom-props -- a window of the day the block
               sets: a share no class can carry. */
            style={{ left: `${String(piece.left)}%`, width: `${String(piece.width)}%` }}
            className={cn(
              'absolute inset-y-0 bg-[color-mix(in_srgb,var(--now-mark,var(--lane))_36%,transparent)]',
              EDGES[piece.edges],
            )}
          />
        ))}
        {now === undefined ? null : (
          <span
            /* eslint-disable-next-line react/forbid-dom-props -- where now is in the day. */
            style={{ left: `${String(share(now))}%` }}
            className="absolute inset-y-0.75 w-0.5 -translate-x-1/2 rounded-pill bg-foreground"
          />
        )}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[11px] text-foreground-subtle">
        {TICKS.map((tick) => (
          <span key={tick}>{tick}</span>
        ))}
      </div>
    </div>
  );
}
