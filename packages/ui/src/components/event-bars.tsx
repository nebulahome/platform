/**
 * How many things happened over time: a row of bars of the same width, each stacked by kind, over
 * an axis of a few times. A stretch where nothing happened is a hairline, so the row has no holes.
 *
 * With `onPress` a bar is a button that narrows what is under the chart to its stretch, and the
 * others step back while one is chosen.
 */
import { cn } from '../lib/cn.js';

/** The fill of each kind. */
const TONE_CLASSES = {
  primary: 'bg-primary',
  'tag-orange': 'bg-tag-orange',
  warning: 'bg-warning',
  danger: 'bg-danger',
} as const;

/** The colour of one kind. */
export type EventBarTone = keyof typeof TONE_CLASSES;

/** One stretch of time. */
export type EventBar = {
  readonly key: string;

  /** What it holds, in words: "08:00, 3 errors". Read out, and shown over it. */
  readonly label: string;

  /** How many of each kind, from the top of the bar down. */
  readonly parts: readonly { readonly tone: EventBarTone; readonly count: number }[];
};

/** What the bars need. */
export type EventBarsProps = {
  /** Oldest first. */
  readonly bars: readonly EventBar[];

  /** The times under them, spread from the first bar to the last. */
  readonly axis: readonly string[];

  /** What the chart is, for a reader who cannot see it; needed with `onPress`. */
  readonly label?: string;

  /** The bar chosen; null for none. */
  readonly chosen?: string | null;

  /** Chooses a bar; absent for a chart that is only looked at. */
  readonly onPress?: ((key: string) => void) | undefined;
};

/**
 * Renders the bars.
 *
 * @param props - See {@link EventBarsProps}.
 * @returns The chart.
 */
export function EventBars(props: EventBarsProps) {
  const { bars, axis, label, chosen = null, onPress } = props;
  const max = Math.max(
    1,
    ...bars.map((bar) => bar.parts.reduce((total, part) => total + part.count, 0)),
  );

  return (
    <div className="flex flex-col gap-1.5">
      <div
        className="flex h-14 items-end gap-0.5"
        {...(onPress === undefined
          ? { 'aria-hidden': true }
          : { role: 'group', 'aria-label': label })}
      >
        {bars.map((bar) => {
          const filled = bar.parts.filter((part) => part.count > 0);
          const className = cn(
            'flex h-full min-w-0 flex-1 flex-col justify-end overflow-hidden rounded-t-[3px]',
            chosen !== null && chosen !== bar.key && 'opacity-35',
          );
          const stack =
            filled.length === 0 ? (
              <span className="h-0.5 bg-border-strong" />
            ) : (
              filled.map((part) => (
                <span
                  key={part.tone}
                  className={cn('min-h-0.5', TONE_CLASSES[part.tone])}
                  // eslint-disable-next-line react/forbid-dom-props -- the height is the count
                  style={{ height: `${String((part.count / max) * 100)}%` }}
                />
              ))
            );

          return onPress === undefined ? (
            <span key={bar.key} className={className}>
              {stack}
            </span>
          ) : (
            <button
              key={bar.key}
              type="button"
              aria-label={bar.label}
              aria-pressed={chosen === bar.key}
              title={bar.label}
              className={cn(className, 'transition-opacity hover:bg-surface-raised')}
              onClick={() => {
                onPress(bar.key);
              }}
            >
              {stack}
            </button>
          );
        })}
      </div>
      <div className="flex justify-between font-mono text-caption text-foreground-subtle">
        {axis.map((label, index) => (
          // eslint-disable-next-line react/no-array-index-key -- places on an axis never move
          <span key={index}>{label}</span>
        ))}
      </div>
    </div>
  );
}
