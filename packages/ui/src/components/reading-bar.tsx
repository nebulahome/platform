/**
 * Where a reading stands on a scale: the stretch that counts tinted, a line, the reading now.
 *
 * A threshold drawn rather than written: an 8px track from the scale's low end to its high one,
 * the stretch that makes a block hold tinted, a 2px line where the threshold is with its value
 * in a chip above, and a dot where the reading is now. The scale's ends - and a middle word - go
 * under it. It is a picture: a screen reader hears the sentence the caller passes as its label.
 */
import { cn } from '../lib/cn.js';

/** How a stretch of the scale is tinted. */
export type ReadingBarZoneTone = 'lane' | 'heat' | 'cyan';

/** The tint of each zone. */
const ZONE_TONES: Readonly<Record<ReadingBarZoneTone, string>> = {
  lane: 'bg-[color-mix(in_srgb,var(--now-mark,var(--lane))_42%,transparent)]',
  heat: 'bg-[color-mix(in_srgb,var(--color-heat)_45%,transparent)]',
  cyan: 'bg-[color-mix(in_srgb,var(--color-cyan)_45%,transparent)]',
};

/** What the bar needs. */
export type ReadingBarProps = {
  /** The sentence a screen reader hears: "Living room lux is 32; it holds below 50". */
  readonly label: string;

  /** The scale's low end. */
  readonly min: number;

  /** The scale's high end. */
  readonly max: number;

  /** The unit, for nothing but the caller's words: the scale's labels come from `ends`. */
  readonly unit?: string;

  /** Where the reading is now; null or left out when it is not known. */
  readonly reading?: number | null;

  /** The threshold: where its line is and what its chip says ("50 lx"). */
  readonly line?: { readonly at: number; readonly text: string } | null;

  /** The stretches that count, tinted. */
  readonly zones: readonly {
    readonly from: number;
    readonly to: number;
    readonly tone: ReadingBarZoneTone;
  }[];

  /** The words under each end: "0 lx", "200 lx". */
  readonly ends?: readonly [string, string];

  /** A word under the middle: "now 20.5 °C". */
  readonly middle?: string;
};

/**
 * Where a value falls along the scale, as a share of it.
 *
 * @param value - The value.
 * @param min - The low end.
 * @param max - The high end.
 * @returns From 0 to 100.
 */
function percentOf(value: number, min: number, max: number): number {
  if (max <= min) {
    return 0;
  }

  return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
}

/**
 * Renders the bar.
 *
 * @param props - See {@link ReadingBarProps}.
 * @returns The bar.
 */
export function ReadingBar(props: ReadingBarProps) {
  const { label, min, max, reading = null, line = null, zones, ends, middle } = props;

  return (
    <div role="img" aria-label={label} className="px-0.5 pt-6">
      <div className="relative h-2 rounded-pill bg-[var(--now-track,var(--color-surface-high))]">
        {zones.map((zone) => {
          const from = percentOf(Math.min(zone.from, zone.to), min, max);
          const to = percentOf(Math.max(zone.from, zone.to), min, max);

          return (
            <span
              key={`${String(zone.from)}-${String(zone.to)}`}
              /* eslint-disable-next-line react/forbid-dom-props -- a stretch of a scale the
                 reading sets: a share no class can carry. */
              style={{ left: `${String(from)}%`, width: `${String(to - from)}%` }}
              className={cn('absolute inset-y-0 rounded-pill', ZONE_TONES[zone.tone])}
            />
          );
        })}
        {line === null ? null : (
          <span
            /* eslint-disable-next-line react/forbid-dom-props -- where the threshold falls. */
            style={{ left: `${String(percentOf(line.at, min, max))}%` }}
            className="absolute -inset-y-1.5 w-0.5 -translate-x-1/2 bg-[var(--now-mark,var(--lane))]"
          >
            <span className="absolute bottom-3.25 left-1/2 -translate-x-1/2 rounded-[6px] bg-[var(--now-mark,var(--lane))] px-1.5 py-px font-mono text-[11px] font-medium whitespace-nowrap text-canvas">
              {line.text}
            </span>
          </span>
        )}
        {reading === null ? null : (
          <span
            /* eslint-disable-next-line react/forbid-dom-props -- where the reading is now. */
            style={{ left: `${String(percentOf(reading, min, max))}%` }}
            className="absolute top-1/2 size-3 -translate-1/2 rounded-full bg-foreground shadow-[0_0_0_3px_var(--now-ground,var(--color-surface))]"
          />
        )}
      </div>
      {ends === undefined ? null : (
        <div className="mt-2.25 flex justify-between font-mono text-[11px] text-foreground-subtle">
          <span>{ends[0]}</span>
          {middle === undefined ? null : <span>{middle}</span>}
          <span>{ends[1]}</span>
        </div>
      )}
    </div>
  );
}
