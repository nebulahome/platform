/**
 * The chart at the foot of a stat tile: one point per bucket of the period, a smooth line from
 * edge to edge and a soft area under it, and the value of the bucket under the pointer.
 *
 * The line is a monotone cubic (Fritsch–Carlson), so it never dips below zero nor rises over a
 * peak; zero sits 6px above the bottom so a quiet period still shows a line. Each bucket owns a
 * column: over it (or with the arrow keys, or a tap) a guide, a dot and a bubble with the bucket's
 * time and value appear beside the point, never over the tile's number. With nothing measured it
 * is a dashed line on the floor and nothing to point at.
 */
import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../lib/cn.js';
import { useClickOutside } from '../lib/hooks.js';

import { AppIcon } from './app-icon.js';
import { Card } from './card.js';

/** The drawing's width in its own units; it stretches to the tile. */
const W = 480;

/** Its height in pixels, which it keeps. */
export const SPARK_HEIGHT = 64;

/** Room over the highest point. */
const TOP = 14;

/** How far above the bottom zero sits. */
const FLOOR = 6;

/** The bubble's height: its two lines, the gap and the padding; it is as wide as its words. */
const TIP_H = 58;

/** A point of the line. */
export type SparkPoint = { readonly x: number; readonly y: number };

/**
 * Where each value is drawn: at the middle of its column, from zero to the period's highest.
 *
 * @param values - The values, oldest first.
 * @returns One point each, in the drawing's units.
 */
export function sparkPoints(values: readonly number[]): SparkPoint[] {
  const max = Math.max(0, ...values);
  const base = SPARK_HEIGHT - FLOOR;

  return values.map((value, index) => ({
    x: ((index + 0.5) / values.length) * W,
    y: max > 0 ? base - (value / max) * (base - TOP) : base,
  }));
}

/**
 * A number for a path, to a tenth.
 *
 * @param value - The number.
 * @returns It, short.
 */
function tenth(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/**
 * The line through the points, from the left edge to the right one, smooth between them.
 *
 * @param points - The points.
 * @returns An SVG path.
 */
export function sparkLine(points: readonly SparkPoint[]): string {
  const first = points[0];
  const last = points.at(-1);

  if (first === undefined || last === undefined) {
    return '';
  }

  const slopes = points.slice(0, -1).map((point, index) => {
    const next = points[index + 1] ?? point;

    return (next.y - point.y) / (next.x - point.x);
  });
  const tangents = [...points.keys()].map((index) => {
    const before = slopes[index - 1];
    const after = slopes[index];

    if (before === undefined) {
      return after ?? 0;
    }

    if (after === undefined) {
      return before;
    }

    return before * after <= 0 ? 0 : (before + after) / 2;
  });

  slopes.forEach((slope, index) => {
    if (slope === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;

      return;
    }

    const a = (tangents[index] ?? 0) / slope;
    const b = (tangents[index + 1] ?? 0) / slope;
    const square = a * a + b * b;

    if (square > 9) {
      const scale = 3 / Math.sqrt(square);

      tangents[index] = scale * a * slope;
      tangents[index + 1] = scale * b * slope;
    }
  });

  const curves = points.slice(0, -1).map((point, index) => {
    const next = points[index + 1] ?? point;
    const third = (next.x - point.x) / 3;
    const m0 = tangents[index] ?? 0;
    const m1 = tangents[index + 1] ?? 0;

    return ` C${tenth(point.x + third)},${tenth(point.y + m0 * third)} ${tenth(next.x - third)},${tenth(next.y - m1 * third)} ${tenth(next.x)},${tenth(next.y)}`;
  });

  return `M0,${tenth(first.y)} L${tenth(first.x)},${tenth(first.y)}${curves.join('')} L${String(W)},${tenth(last.y)}`;
}

/**
 * Where a bucket's bubble goes: beside the point, on the side with room (right for the first half
 * of the columns), centred on it and kept inside the chart.
 *
 * @param index - The bucket.
 * @param count - How many there are.
 * @param y - The point's height.
 * @returns The side and the top, in pixels.
 */
export function tipPlace(
  index: number,
  count: number,
  y: number,
): { side: 'left' | 'right'; top: number } {
  return {
    side: index < count / 2 ? 'right' : 'left',
    top: Math.min(Math.max(y - TIP_H / 2, -10), SPARK_HEIGHT - TIP_H - 4),
  };
}

/** What a sparkline needs. */
export type SparklineProps = {
  /** One value per bucket, oldest first. */
  readonly values: readonly number[];

  /** Its colour, a CSS value: `var(--color-primary)`. */
  readonly tone: string;

  /** What it shows, for a screen reader: "Connections every 30 minutes, last 24 hours". */
  readonly label: string;

  /** A bucket's time, written: "20:30 – 21:00". */
  readonly formatSpan: (index: number) => string;

  /** A value and its unit, written: ["1,104", "connections"]. */
  readonly formatValue: (value: number) => readonly [value: string, unit: string];

  /** Something that names each bucket, so a bubble stays on its hour when new data arrives. */
  readonly keys?: readonly (string | number)[];

  /** Whether the values were measured at all. */
  readonly isMeasured?: boolean;
};

/**
 * Renders the chart.
 *
 * @param props - See {@link SparklineProps}.
 * @returns The chart.
 */
export function Sparkline(props: SparklineProps) {
  const { values, tone, label, formatSpan, formatValue, keys, isMeasured = true } = props;
  const gradient = useId();
  const box = useRef<HTMLDivElement>(null);
  const [activeKey, setActiveKey] = useState<string | number | null>(null);
  const count = values.length;
  /**
   * What names a bucket: its key, or its place when there are no keys.
   *
   * @param index - The bucket.
   * @returns Its name.
   */
  const keyOf = (index: number): string | number => keys?.[index] ?? index;
  const active =
    activeKey === null
      ? null
      : ([...values.keys()].find((index) => keyOf(index) === activeKey) ?? null);
  const chartStyle: CSSProperties & Record<`--${string}`, string> = { '--spark': tone };

  useClickOutside(
    box,
    () => {
      setActiveKey(null);
    },
    active !== null,
  );

  if (!isMeasured || count === 0) {
    return (
      <svg
        viewBox={`0 0 ${String(W)} ${String(SPARK_HEIGHT)}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="block h-16 w-full"
      >
        <line
          x1="0"
          x2={W}
          y1={SPARK_HEIGHT - FLOOR}
          y2={SPARK_HEIGHT - FLOOR}
          className="stroke-border-strong"
          strokeWidth="1.5"
          strokeDasharray="3 4"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }

  const points = sparkPoints(values);
  const line = sparkLine(points);
  const isFlat = Math.max(...values) === 0;

  /**
   * Walks the bubble with the keys: the arrows one bucket, Home and End to the ends, Escape away.
   *
   * @param event - The key.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = count - 1;
    const at = active ?? last + 1;
    const next =
      event.key === 'ArrowLeft'
        ? Math.max(0, at - 1)
        : event.key === 'ArrowRight'
          ? Math.min(last, active === null ? last : at + 1)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : undefined;

    if (event.key === 'Escape' && active !== null) {
      event.preventDefault();
      setActiveKey(null);
    } else if (next !== undefined) {
      event.preventDefault();
      setActiveKey(keyOf(next));
    }
  };

  const shown = active === null ? null : (values[active] ?? null);
  const spoken =
    active === null || shown === null
      ? ''
      : `${formatSpan(active)}, ${formatValue(shown).join(' ')}`;

  return (
    <div
      ref={box}
      role="slider"
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={(active ?? count - 1) + 1}
      aria-valuetext={spoken === '' ? label : spoken}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onBlur={() => {
        setActiveKey(null);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') {
          setActiveKey(null);
        }
      }}
      // eslint-disable-next-line react/forbid-dom-props -- the chart's colour is the tile's, a value
      style={chartStyle}
      className="relative block h-16 w-full rounded-chip"
    >
      <svg
        viewBox={`0 0 ${String(W)} ${String(SPARK_HEIGHT)}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="block h-16 w-full"
      >
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--spark)" stopOpacity="0.3" />
            <stop offset="1" stopColor="var(--spark)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {isFlat ? null : (
          <path
            d={`${line} L${String(W)},${String(SPARK_HEIGHT)} L0,${String(SPARK_HEIGHT)} Z`}
            fill={`url(#${gradient})`}
            className="spark-fill"
          />
        )}
        <path
          d={line}
          fill="none"
          stroke="var(--spark)"
          strokeOpacity={isFlat ? 0.45 : 1}
          strokeWidth="1.75"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          pathLength={1}
          className="spark-line"
        />
      </svg>
      <div aria-hidden="true" className="absolute inset-0 flex">
        {points.map((point, index) => (
          <Column
            key={keyOf(index)}
            point={point}
            index={index}
            count={count}
            isActive={active === index}
            span={formatSpan(index)}
            value={formatValue(values[index] ?? 0)}
            onEnter={() => {
              setActiveKey(keyOf(index));
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** What a bucket's column needs. */
type ColumnProps = {
  readonly point: SparkPoint;
  readonly index: number;
  readonly count: number;
  readonly isActive: boolean;
  readonly span: string;
  readonly value: readonly [value: string, unit: string];
  readonly onEnter: () => void;
};

/**
 * One bucket's column: invisible until it is pointed at, then its guide, its dot and its bubble.
 *
 * @param props - See {@link ColumnProps}.
 * @returns The column.
 */
function Column(props: ColumnProps) {
  const { point, index, count, isActive, span, value, onEnter } = props;
  const { side, top } = tipPlace(index, count, point.y);
  // No fade: with one per column, a fade crossed between neighbours and the bubble flickered.
  const shown = isActive ? 'opacity-100' : 'opacity-0';

  return (
    <div
      onPointerEnter={onEnter}
      onPointerDown={onEnter}
      className="relative h-full min-w-0 flex-1 cursor-crosshair"
    >
      <span
        className={cn(
          'pointer-events-none absolute bottom-0 left-1/2 -ml-px w-px bg-linear-to-b from-(--spark) to-transparent',
          shown,
        )}
        // eslint-disable-next-line react/forbid-dom-props -- the guide starts at the point
        style={{ top: point.y }}
      />
      <span
        className={cn(
          'pointer-events-none absolute left-1/2 size-2.25 -translate-1/2 rounded-full bg-(--spark) shadow-[0_0_0_2.5px_var(--color-surface),0_0_14px_var(--spark)]',
          shown,
        )}
        // eslint-disable-next-line react/forbid-dom-props -- the dot sits on the point
        style={{ top: point.y }}
      />
      <div
        className={cn(
          'pointer-events-none absolute z-2 flex w-max flex-col gap-0.75 rounded-field border border-border-strong bg-surface-raised px-2.5 py-1.75 shadow-float',
          shown,
        )}
        // eslint-disable-next-line react/forbid-dom-props -- the bubble sits beside its point
        style={{
          minHeight: TIP_H,
          top,
          ...(side === 'right' ? { left: 'calc(50% + 12px)' } : { right: 'calc(50% + 12px)' }),
        }}
      >
        <span className="font-mono text-mono-caption whitespace-nowrap text-foreground-subtle">
          {span}
        </span>
        <span className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="font-mono text-ui text-foreground">{value[0]}</span>
          <span className="text-caption text-foreground-subtle">{value[1]}</span>
        </span>
      </div>
    </div>
  );
}

/** What a stat tile needs. */
export type StatTileProps = {
  /** Its glyph. */
  readonly icon: ReactNode;

  /** Its colour, a CSS value: the glyph, the comparison, the chart. */
  readonly tone: string;

  /** What it counts. */
  readonly label: string;

  /** The number, written. */
  readonly value: string;

  /** The unit after it. */
  readonly unit?: string | undefined;

  /** The one line under the number. */
  readonly line: ReactNode;

  /** The chart at its foot: a `Sparkline`. */
  readonly chart: ReactNode;

  /**
   * Makes the tile a filter: its top (glyph, label, number, line) is a button. The chart at its foot keeps its
   * own pointer, so a value can still be read there.
   */
  readonly onSelect?: (() => void) | undefined;

  /** The tile is the filter in force: outlined in its colour, with "Only this ×". */
  readonly isSelected?: boolean;

  /** Another tile is the filter in force: this one fades. */
  readonly isDimmed?: boolean;
};

/**
 * One tile: glyph and label, the big number, one line, and the chart sunk into its foot from edge
 * to edge. Tiles in a row are as tall as the tallest; the chart stays on the bottom.
 *
 * @param props - See {@link StatTileProps}.
 * @returns The tile.
 */
export function StatTile(props: StatTileProps) {
  const { t } = useTranslation();
  const {
    icon,
    tone,
    label,
    value,
    unit,
    line,
    chart,
    onSelect,
    isSelected = false,
    isDimmed = false,
  } = props;
  const tileStyle: CSSProperties & Record<`--${string}`, string> = { '--tile': tone };

  const top = (
    <>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-chip bg-(--tile)/12 text-(--tile)">
          {icon}
        </span>
        <span className="truncate text-ui-sm text-foreground-muted">{label}</span>
        {isSelected ? (
          <span className="ml-auto inline-flex h-6 shrink-0 items-center gap-1 rounded-pill bg-(--tile)/14 pr-1.5 pl-2.5 text-caption font-medium text-(--tile)">
            {t('ui.statTile.only', 'Only this')}
            <AppIcon id="x" size={12} />
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <span className="inline-flex min-w-0 items-baseline gap-1.5">
          <span className="font-mono text-stat text-foreground tabular-nums">{value}</span>
          {unit === undefined ? null : (
            <span className="font-mono text-ui text-foreground-subtle">{unit}</span>
          )}
        </span>
        <span className="truncate text-caption text-foreground-subtle">{line}</span>
      </div>
    </>
  );

  return (
    <div
      // eslint-disable-next-line react/forbid-dom-props -- the tile's colour is a value
      style={tileStyle}
      className="contents"
    >
      <Card
        edge="lit"
        className={cn(
          'flex min-w-0 flex-col overflow-hidden px-4.5 pt-4.5 transition-[opacity,box-shadow,border-color]',
          isSelected &&
            'border-(--tile)/70 shadow-[0_0_0_3px_color-mix(in_srgb,var(--tile)_14%,transparent)]',
          isDimmed && 'opacity-50 hover:opacity-80',
        )}
      >
        {onSelect === undefined ? (
          <div className="flex flex-col gap-3.5">{top}</div>
        ) : (
          <button
            type="button"
            aria-pressed={isSelected}
            onClick={onSelect}
            className="flex flex-col gap-3.5 rounded-chip text-left"
          >
            {top}
          </button>
        )}
        <div className="-mx-4.5 mt-auto pt-3">{chart}</div>
      </Card>
    </div>
  );
}
