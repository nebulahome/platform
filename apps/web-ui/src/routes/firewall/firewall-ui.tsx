/**
 * The firewall page's small parts (boards FW-Page, FW-States): its cards, the legend chips that are also filters,
 * the sparklines of its tiles, a country's code. The colours of the traffic are the theme's: let in is the
 * primary, stopped orange (the firewall working, not an error), going out cyan, your network teal.
 */
import type { ReactNode } from 'react';

import { cn } from '@nebulahome/ui';

/** The colour of each kind of traffic, as a CSS value of the theme. */
export const TRAFFIC_TONE = {
  in: 'var(--color-primary)',
  stop: 'var(--color-tag-orange)',
  out: 'var(--color-tag-cyan)',
  lan: 'var(--color-tag-teal)',
} as const;

/** One of {@link TRAFFIC_TONE}. */
export type TrafficTone = keyof typeof TRAFFIC_TONE;

/** The same colours as classes: a fill, a text colour, a soft background, a border. */
export const TONE_CLASS = {
  in: { bg: 'bg-primary', text: 'text-primary', soft: 'bg-primary/12', border: 'border-primary' },
  stop: {
    bg: 'bg-tag-orange',
    text: 'text-tag-orange',
    soft: 'bg-tag-orange/12',
    border: 'border-tag-orange',
  },
  out: {
    bg: 'bg-tag-cyan',
    text: 'text-tag-cyan',
    soft: 'bg-tag-cyan/12',
    border: 'border-tag-cyan',
  },
  lan: {
    bg: 'bg-tag-teal',
    text: 'text-tag-teal',
    soft: 'bg-tag-teal/12',
    border: 'border-tag-teal',
  },
} as const satisfies Record<
  TrafficTone,
  { bg: string; text: string; soft: string; border: string }
>;

/**
 * A card of the page, with its title, its line and what sits on its right.
 *
 * @param props - The card.
 * @param props.title - Its title.
 * @param props.sub - The line under it.
 * @param props.right - Controls on the right of the title.
 * @param props.children - The content, under the head.
 * @param props.className - Extra classes.
 * @returns The card.
 */
export function FirewallCard(props: {
  readonly title: ReactNode;
  readonly sub?: ReactNode;
  readonly right?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-card border border-border bg-surface shadow-edge',
        props.className,
      )}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 pt-4.5">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
          <h3 className="m-0 text-subhead font-medium text-foreground">{props.title}</h3>
          {props.sub === undefined ? null : (
            <span className="text-ui-sm text-foreground-subtle">{props.sub}</span>
          )}
        </div>
        {props.right === undefined ? null : (
          <div className="flex flex-wrap items-center gap-2">{props.right}</div>
        )}
      </div>
      {props.children}
    </section>
  );
}

/**
 * A chip with a coloured dot and a count: a legend that is also a filter.
 *
 * @param props - The chip.
 * @param props.label - What it names.
 * @param props.count - Its count, already written.
 * @param props.tone - Its colour.
 * @param props.isOn - Whether its kind is shown.
 * @param props.onToggle - Shows or hides its kind; absent for a legend that is only a legend.
 * @returns The chip.
 */
export function LegendChip(props: {
  readonly label: string;
  readonly count: string;
  readonly tone: TrafficTone;
  readonly isOn: boolean;
  readonly onToggle?: (() => void) | undefined;
}) {
  const { label, count, tone, isOn, onToggle } = props;
  return (
    <button
      type="button"
      aria-pressed={isOn}
      onClick={onToggle}
      disabled={onToggle === undefined}
      className={cn(
        'inline-flex h-8 items-center gap-2 rounded-pill border px-3 text-ui-sm whitespace-nowrap transition-colors disabled:cursor-default',
        isOn
          ? 'border-border-strong bg-surface-raised font-medium text-foreground'
          : 'border-transparent text-foreground-subtle hover:enabled:text-foreground',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-2 shrink-0 rounded-full border-[1.5px]',
          TONE_CLASS[tone].border,
          isOn && TONE_CLASS[tone].bg,
        )}
      />
      {label}
      <span
        className={cn(
          'font-mono text-caption',
          isOn ? 'text-foreground-muted' : 'text-foreground-subtle',
        )}
      >
        {count}
      </span>
    </button>
  );
}

/**
 * A small line of values, with a soft area under it.
 *
 * @param props - The line.
 * @param props.values - The values, oldest first.
 * @param props.tone - Its colour, a CSS value.
 * @param props.width - Its width in pixels.
 * @param props.height - Its height in pixels.
 * @returns The sparkline.
 */
export function Sparkline(props: {
  readonly values: readonly number[];
  readonly tone: string;
  readonly width?: number;
  readonly height?: number;
}) {
  const { values, tone, width = 120, height = 34 } = props;
  const max = Math.max(...values, 1);
  const step = width / Math.max(1, values.length - 1);
  const points = values
    .map(
      (value, index) =>
        `${(index * step).toFixed(1)},${(height - 2 - (value / max) * (height - 6)).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      aria-hidden="true"
      className="block shrink-0"
    >
      <polygon
        points={`0,${String(height)} ${points} ${String(width)},${String(height)}`}
        fill={tone}
        fillOpacity={0.1}
      />
      <polyline
        points={points}
        fill="none"
        stroke={tone}
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * A country's code, as a small mono chip.
 *
 * @param props - The code.
 * @param props.code - ISO 3166-1 alpha-2.
 * @param props.isSmall - The smaller size, for rows.
 * @returns The chip.
 */
export function CountryCode(props: { readonly code: string; readonly isSmall?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-4.5 min-w-6 shrink-0 items-center justify-center rounded-[5px] border border-border-strong bg-surface-raised px-1 font-mono tracking-[0.04em] text-foreground-muted',
        props.isSmall === true ? 'text-[10px]' : 'text-[11px]',
      )}
    >
      {props.code}
    </span>
  );
}

/**
 * A dot of a traffic colour.
 *
 * @param props - The dot.
 * @param props.tone - Its colour.
 * @param props.size - 6 for the smaller dot, 7 otherwise.
 * @returns The dot.
 */
export function ToneDot(props: { readonly tone: TrafficTone; readonly size?: 6 | 7 }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block shrink-0 rounded-full',
        props.size === 6 ? 'size-1.5' : 'size-1.75',
        TONE_CLASS[props.tone].bg,
      )}
    />
  );
}

/**
 * Spreads a series into a few points for a sparkline, summing each stretch.
 *
 * @param values - The series, oldest first.
 * @param points - How many points.
 * @returns The sums.
 */
export function sparkOf(values: readonly number[], points = 12): number[] {
  if (values.length <= points) return [...values];
  const size = values.length / points;
  return [...Array<number>(points).keys()].map((index) =>
    values
      .slice(Math.floor(index * size), Math.floor((index + 1) * size))
      .reduce((sum, value) => sum + value, 0),
  );
}
