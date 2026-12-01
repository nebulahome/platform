/**
 * A bar parted into coloured segments, each as long as its share: a disk's use by kind, a
 * country's traffic by kind. A picture of numbers the page also writes out, so a screen reader
 * skips it.
 *
 * `thin` (6px) sits in a row of a list, on the `well`; `thick` (12px) is a card's gauge, framed,
 * on `surface-high`.
 */
import { cn } from '../lib/cn.js';

/** One segment of a bar. */
export type BarSegment = {
  /** Tells the segments apart. */
  readonly id: string;

  /** Its length, from 0 to 1 of the bar. */
  readonly share: number;

  /** Its colour, as a background class: a kind's own tone. */
  readonly fill: string;
};

/** What a segment bar needs. */
export type SegmentBarProps = {
  /** The segments, in order. */
  readonly segments: readonly BarSegment[];

  /** `thin` in a row, `thick` as a card's gauge. */
  readonly size?: 'thin' | 'thick';

  /** Whether a change of length slides; off where the person asked for less motion. */
  readonly isAnimated?: boolean;
};

/** The track of each size. */
const TRACK = {
  thin: 'h-1.5 rounded-[3px] bg-well',
  thick: 'h-3 rounded-full border border-border bg-surface-high',
} as const;

/** A segment of each size: a thin one never thinner than 3px, a thick one rounded at the ends. */
const SEGMENT = {
  thin: 'min-w-0.75',
  thick: 'h-full first:rounded-l-full last:rounded-r-full',
} as const;

/**
 * Renders the bar.
 *
 * @param props - See {@link SegmentBarProps}.
 * @returns The bar.
 */
export function SegmentBar(props: SegmentBarProps) {
  const { segments, size = 'thin', isAnimated = false } = props;

  return (
    <span aria-hidden="true" className={cn('flex w-full gap-px overflow-hidden', TRACK[size])}>
      {segments.map((segment) => (
        <span
          key={segment.id}
          className={cn(
            SEGMENT[size],
            segment.fill,
            isAnimated ? 'transition-[width] duration-700 ease-out' : undefined,
          )}
          /* eslint-disable-next-line react/forbid-dom-props -- a segment's length is its share,
             read from the data. */
          style={{ width: `${String(segment.share * 100)}%` }}
        />
      ))}
    </span>
  );
}
