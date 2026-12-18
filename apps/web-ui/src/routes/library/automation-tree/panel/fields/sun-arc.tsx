/**
 * The sun's day where the house stands, as an arc (Appendix C §9.12): the sun's path over the
 * horizon from sunrise to sunset, its night under it, the moments a block is about marked on it
 * with their times, the stretches a condition holds shaded, and an elevation as a dashed line.
 *
 * An illustration drawn from the house's own sun times; the hours are on the house's clock.
 */
import { useId } from 'react';

import { cn } from '@nebulahome/ui';

/** The drawing's width and height. */
const WIDTH = 324;
const HEIGHT = 104;

/** The horizon's height, and how high and low the arcs reach. */
const HORIZON = 66;
const DAY_RISE = 44;
const NIGHT_DROP = 18;

/** Where 00:00 and 24:00 sit. */
const LEFT = 14;
const SPAN = 296;

/** How close to the edges a time label may sit. */
const LABEL_MARGIN = 30;

/** What the arc needs. */
export type SunArcProps = {
  /** What it pictures, for a screen reader. */
  readonly label: string;

  /** Sunrise and sunset today, in hours on the house's clock. */
  readonly rise: number;
  readonly set: number;

  /** The sun's highest elevation today, in degrees: the arc's top. */
  readonly peak: number;

  /** The moments to mark, in hours. */
  readonly marks?: readonly number[];

  /** The stretches to shade, in hours. */
  readonly bands?: readonly (readonly [number, number])[];

  /** An elevation to draw as a line, in degrees. */
  readonly elevation?: number | null;

  /** Inside a Now card: no frame of its own. */
  readonly isBare?: boolean;
};

/**
 * Where an hour sits across.
 *
 * @param hour - The hour.
 * @returns The x.
 */
function xOf(hour: number): number {
  return LEFT + (hour / 24) * SPAN;
}

/**
 * An hour as `HH:MM`.
 *
 * @param hour - The hour.
 * @returns The time.
 */
export function clockWords(hour: number): string {
  const minutes = Math.round((((hour % 24) + 24) % 24) * 60);

  return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Renders the arc.
 *
 * @param props - See {@link SunArcProps}.
 * @returns The drawing.
 */
export function SunArc(props: SunArcProps) {
  const {
    label,
    rise,
    set,
    peak,
    marks = [],
    bands = [],
    elevation = null,
    isBare = false,
  } = props;
  const gradient = useId();
  const dayLength = Math.max(0.1, set - rise);

  /**
   * The arc's height at an hour.
   *
   * @param hour - The hour.
   * @returns The y.
   */
  const yOf = (hour: number): number => {
    if (hour >= rise && hour <= set) {
      return HORIZON - Math.sin(((hour - rise) / dayLength) * Math.PI) * DAY_RISE;
    }

    const night = 24 - dayLength;
    const since = hour > set ? hour - set : hour + 24 - set;

    return HORIZON + Math.sin((since / night) * Math.PI) * NIGHT_DROP;
  };

  /**
   * A path along the arc between two hours.
   *
   * @param from - Where it starts.
   * @param to - Where it ends.
   * @returns The path.
   */
  const along = (from: number, to: number): string => {
    const points: string[] = [];

    for (let step = 0; step <= 48; step += 1) {
      const hour = from + ((to - from) * step) / 48;

      points.push(`${step === 0 ? 'M' : 'L'}${xOf(hour).toFixed(1)} ${yOf(hour).toFixed(1)}`);
    }

    return points.join(' ');
  };
  const elevationY =
    elevation === null ? null : HORIZON - (elevation / Math.max(1, peak)) * DAY_RISE;

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
      className={cn(
        'block w-full',
        isBare
          ? '-mx-2 -mb-2 w-[calc(100%+16px)]'
          : 'rounded-tile border border-border bg-[linear-gradient(180deg,color-mix(in_srgb,var(--color-primary)_6%,transparent),transparent_70%),var(--color-canvas)]',
      )}
    >
      <defs>
        <linearGradient id={gradient} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="[stop-color:var(--color-warning)]" />
          <stop offset="0.5" className="[stop-color:var(--color-lamp)]" />
          <stop offset="1" className="[stop-color:var(--color-warning)]" />
        </linearGradient>
      </defs>
      {bands.map(([from, to]) => (
        <rect
          key={`${String(from)}-${String(to)}`}
          x={xOf(from)}
          y={4}
          width={Math.max(0, xOf(to) - xOf(from))}
          height={82}
          rx={4}
          className="fill-[color-mix(in_srgb,var(--now-mark,var(--lane))_18%,transparent)]"
        />
      ))}
      <line
        x1={LEFT}
        x2={LEFT + SPAN}
        y1={HORIZON}
        y2={HORIZON}
        strokeWidth={1}
        className="stroke-border-strong"
      />
      <path
        d={along(0, rise)}
        fill="none"
        strokeWidth={1.5}
        strokeDasharray="2 4"
        className="stroke-border-strong"
      />
      <path
        d={along(set, 24)}
        fill="none"
        strokeWidth={1.5}
        strokeDasharray="2 4"
        className="stroke-border-strong"
      />
      <path d={along(rise, set)} fill="none" strokeWidth={2} stroke={`url(#${gradient})`} />
      {elevationY === null ? null : (
        <>
          <line
            x1={LEFT}
            x2={LEFT + SPAN}
            y1={elevationY}
            y2={elevationY}
            strokeWidth={1}
            strokeDasharray="4 3"
            className="stroke-[var(--lane)]"
          />
          <text
            x={LEFT + SPAN}
            y={elevationY - 4}
            textAnchor="end"
            className="fill-foreground-subtle font-mono text-[10.5px]"
          >
            {`${String(elevation)}°`}
          </text>
        </>
      )}
      {marks.map((hour) => {
        const x = xOf(hour);
        const y = yOf(hour);
        const labelX = Math.min(WIDTH - LABEL_MARGIN, Math.max(LABEL_MARGIN, x));

        return (
          <g key={hour}>
            <line
              x1={x}
              x2={x}
              y1={y}
              y2={86}
              strokeWidth={1}
              strokeDasharray="2 3"
              className="stroke-[var(--now-mark,var(--lane))] opacity-45"
            />
            <circle
              cx={x}
              cy={y}
              r={6}
              strokeWidth={3}
              className="fill-[var(--now-mark,var(--lane))] stroke-[var(--now-ground,var(--color-canvas))]"
            />
            <text
              x={labelX}
              y={Math.max(11, y - 11)}
              textAnchor="middle"
              className="fill-foreground font-mono text-[10.5px] font-medium"
            >
              {clockWords(hour)}
            </text>
          </g>
        );
      })}
      {[0, 6, 12, 18, 24].map((hour) => (
        <text
          key={hour}
          x={xOf(hour)}
          y={100}
          textAnchor="middle"
          className="fill-foreground-subtle font-mono text-[10.5px]"
        >
          {String(hour).padStart(2, '0')}
        </text>
      ))}
    </svg>
  );
}
