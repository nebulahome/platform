/**
 * The map of where a tracked thing is, as the canvas draws it (`N-Entity-Geo-Variants`): a few
 * streets and blocks, home in its zone, and the dot with its accuracy round it. Its colours are
 * the drawing's own (`art-*`), the same in both themes.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon } from '@nebulahome/ui';

/** What the map needs. */
export type LocationMapProps = {
  /** Whether the dot is home. */
  readonly isHome: boolean;

  /** How far the dot is, as the map draws it: a fraction of the way to the corner. */
  readonly offset: readonly [number, number];

  /** The accuracy, in metres, for the circle round the dot. */
  readonly accuracy: number | null;

  /** The place's name, beside the dot. */
  readonly label: string | null;

  /** Whether the dot is an event's mark rather than a tracked thing. */
  readonly isEvent: boolean;
};

/**
 * The map: a few streets and blocks, home in its zone, and the dot.
 *
 * @param props - See {@link LocationMapProps}.
 * @returns The map.
 */
export function LocationMap(props: LocationMapProps) {
  const { t } = useTranslation();
  const { isHome, offset, accuracy, label, isEvent } = props;
  const home = { x: 176, y: 100 };
  const dot = isHome
    ? { x: 206, y: 128 }
    : { x: home.x + offset[0] * 130, y: home.y + offset[1] * 70 };
  const ring = accuracy === null ? 0 : Math.max(8, Math.min(60, accuracy / 4));

  return (
    <div
      role="img"
      aria-label={t('entity.sheet.location.map', 'Map')}
      className="relative h-50 overflow-hidden rounded-card border border-border-strong bg-art-street-ground"
    >
      <svg
        width="100%"
        height="200"
        viewBox="0 0 352 200"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        className="absolute inset-0"
      >
        <path d="M -10 60 L 360 92" className="stroke-art-street" strokeWidth={9} />
        <path d="M 120 -10 L 150 210" className="stroke-art-street" strokeWidth={9} />
        <path
          d="M -10 160 C 90 140, 200 175, 360 150"
          className="stroke-art-slate"
          strokeWidth={6}
          fill="none"
        />
        <path d="M 250 -10 L 236 210" className="stroke-art-slate" strokeWidth={6} />
        <path
          d="M 30 -10 C 60 80, 20 140, 70 210"
          className="stroke-art-river"
          strokeWidth={12}
          fill="none"
          opacity={0.9}
        />
        {[
          [160, 8, 70, 50],
          [160, 100, 66, 46],
          [260, 8, 84, 64],
          [262, 104, 82, 38],
          [84, 170, 40, 24],
          [160, 168, 60, 28],
          [262, 162, 82, 32],
          [80, 76, 30, 60],
        ].map(([x, y, width, height]) => (
          <rect
            key={`${String(x)}-${String(y)}`}
            x={x}
            y={y}
            width={width}
            height={height}
            rx={5}
            className="fill-art-block"
          />
        ))}
        <circle
          cx={home.x}
          cy={home.y}
          r={62}
          strokeWidth={1.5}
          strokeDasharray="4 4"
          className="fill-primary/10 stroke-primary/55"
        />
        {ring > 0 && !isEvent ? (
          <circle
            cx={dot.x}
            cy={dot.y}
            r={ring}
            strokeWidth={1.2}
            className="fill-cyan/12 stroke-cyan/45"
          />
        ) : null}
      </svg>
      <span
        className="absolute flex size-6.5 items-center justify-center rounded-chip border border-primary/60 bg-surface-high text-primary"
        // eslint-disable-next-line react/forbid-dom-props -- home on the map
        style={{ left: home.x - 13, top: home.y - 13 }}
      >
        <AppIcon id="house" size={14} />
      </span>
      <span
        className="absolute h-4.5 rounded-check bg-canvas/70 px-1.5 text-micro leading-4.5 text-foreground-muted"
        // eslint-disable-next-line react/forbid-dom-props -- beside home
        style={{ left: home.x + 18, top: home.y - 9 }}
      >
        {t('entity.sheet.location.home', 'Home')}
      </span>
      {isEvent ? (
        <span
          className="absolute flex size-7 items-center justify-center rounded-full border-[1.5px] border-lamp bg-lamp/18 text-lamp"
          // eslint-disable-next-line react/forbid-dom-props -- the event on the map
          style={{ left: dot.x - 14, top: dot.y - 14 }}
        >
          <AppIcon id="activity" size={14} />
        </span>
      ) : (
        <span
          className="entity-track absolute size-4.5"
          // eslint-disable-next-line react/forbid-dom-props -- where the thing is
          style={{ left: dot.x - 9, top: dot.y - 9 }}
        >
          {/* A ring going out from it, now and again: this is where it is now. */}
          <span className="entity-ping absolute -inset-1.5 rounded-full border border-cyan" />
          <span className="absolute inset-0 rounded-full border-3 border-surface bg-cyan shadow-[0_0_0_1px_var(--color-cyan),0_0_0_7px_color-mix(in_oklab,var(--color-cyan)_18%,transparent)]" />
        </span>
      )}
      {label === null || isHome ? null : (
        <span
          className="absolute h-4.5 rounded-check bg-canvas/75 px-1.5 text-micro leading-4.5 text-foreground"
          // eslint-disable-next-line react/forbid-dom-props -- beside the dot
          style={{ left: dot.x + 14, top: dot.y - 9 }}
        >
          {label}
        </span>
      )}
    </div>
  );
}
