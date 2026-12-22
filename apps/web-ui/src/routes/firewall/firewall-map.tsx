/**
 * "Where connections come from" (boards FW-Page, FW-Country, FW-Local): the world in Equal Earth, each country
 * tinted by what came from it, arcs towards the house - let in, stopped short of its halo, going out - and the
 * house itself. Over it, the countries in a glass panel, the country under the pointer, and the zoom. The wheel,
 * the buttons and two fingers zoom, a drag moves it; a country picked is flown to and its addresses listed.
 *
 * The countries come from the location data on the server: nothing is looked up outside.
 */
import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type {
  FirewallAddresses,
  FirewallOverview,
  FirewallPeriod,
  FirewallSummary,
} from '@nebulahome/contracts';
import { AppIcon, Card, cn, SearchField } from '@nebulahome/ui';

import { Loaded } from '@/components/loaded';
import { fetchFirewallAddresses, FIREWALL_QUERY_KEYS } from '@/firewall/api';
import { shortAddress } from '@/firewall/firewall-text';
import {
  arcBetween,
  boxOf,
  centreOf,
  fitView,
  graticulePath,
  MAP_COUNTRIES,
  MAP_WIDTH,
  MAP_WORLD,
  MIN_VIEW_WIDTH,
  project,
  spherePath,
  viewAround,
  zoomAt,
  type MapBox,
} from '@/firewall/world-map';
import { shortCount } from '@/lib/format-count';
import { regionName } from '@/lib/region-names';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { useLiveTopic } from '@/live/use-live-topic';

import { useAddressParam } from './address-dialog';
import { CountryCode, TONE_CLASS, ToneDot, TRAFFIC_TONE, type TrafficTone } from './firewall-ui';

/** One country as the map draws it. */
type CountryTraffic = FirewallSummary['countries'][number];

/** Which kinds of traffic are drawn. */
export type MapShow = { readonly in: boolean; readonly stop: boolean; readonly out: boolean };

/** The halo around the house, where stopped arcs end, in the map's units. */
const HALO = 15;

const SPHERE = spherePath();
const GRATICULE = graticulePath();

/**
 * A country's fill: the countries admitted strong, the others by what they sent.
 *
 * @param country - Its traffic, if any.
 * @param isAdmitted - Whether the country rule admits it.
 * @param maxStopped - The most any country had stopped, to scale the orange.
 * @returns A CSS colour.
 */
function fillOf(
  country: CountryTraffic | undefined,
  isAdmitted: boolean,
  maxStopped: number,
): string {
  const land = 'var(--fw-land)';
  if (isAdmitted) return `color-mix(in srgb, ${TRAFFIC_TONE.in} 40%, ${land})`;
  if (!country) return land;
  if (country.letIn > 0) return `color-mix(in srgb, ${TRAFFIC_TONE.in} 26%, ${land})`;
  if (country.stopped > 0) {
    const share = 7 + 20 * Math.sqrt(country.stopped / Math.max(1, maxStopped));
    return `color-mix(in srgb, ${TRAFFIC_TONE.stop} ${share.toFixed(0)}%, ${land})`;
  }
  if (country.out > 0) return `color-mix(in srgb, ${TRAFFIC_TONE.out} 16%, ${land})`;
  return land;
}

/** Each code's outline. */
const PATH_OF = new Map(MAP_COUNTRIES.map((country) => [country.code, country.d]));

/**
 * A country's outline, for the outlines drawn over the borders.
 *
 * @param code - ISO 3166-1 alpha-2.
 * @returns The path, empty for a country drawn as a dot.
 */
function pathOf(code: string): string {
  return PATH_OF.get(code) ?? '';
}

/** A route on the map. */
type Route = {
  readonly key: string;
  readonly kind: TrafficTone;
  readonly code: string;
  readonly d: string;
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly width: number;
};

/** How long the map takes to fly to a country, or back. */
const FLY_MS = 480;

/** How far a pointer moves before a press is a drag, in pixels. */
const DRAG_PX = 4;

/** How much one press of a zoom button, or of + and -, zooms. */
const ZOOM_STEP = 1.6;

/** How quickly the wheel's zoom catches up with the notches, in milliseconds (a time constant). */
const GLIDE_MS = 90;

/** How much of the world the view around the house shows across: about Europe for a European house. */
const HOME_VIEW_WIDTH = 300;

/**
 * The map's view: the wheel (gliding, never scrolling the page), the buttons, + and - and two fingers zoom; a drag
 * and the arrow keys move it; a country picked is flown to. With reduced motion it jumps.
 *
 * @param selected - The country picked.
 * @param start - Where it starts and 0 comes back to: around the house, or the world.
 * @returns The view, the drawing's handlers and what the buttons do.
 */
function useMapView(selected: string | null, start: MapBox) {
  const isReduced = useReducedMotion();
  const [view, setView] = useState<MapBox>(start);
  const [isDragging, setDragging] = useState(false);
  const current = useRef<MapBox>(start);
  const flight = useRef(0);
  const goal = useRef<MapBox | null>(null);
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const wasDragged = useRef(false);
  const lastSelected = useRef<string | null>(null);

  /**
   * Shows a view.
   *
   * @param next - The view.
   */
  const apply = useCallback((next: MapBox): void => {
    current.current = next;
    setView(next);
  }, []);

  /** Stops a flight or a glide under way: the hand takes over. */
  const land = useCallback((): void => {
    cancelAnimationFrame(flight.current);
    flight.current = 0;
    goal.current = null;
  }, []);

  /**
   * Glides towards a view, closing most of the gap each few frames: the wheel's notches read as one smooth zoom,
   * and a notch during the glide moves the goal on.
   *
   * @param next - The goal.
   */
  const glide = useCallback(
    (next: MapBox): void => {
      const isGliding = goal.current !== null;
      goal.current = next;
      if (isReduced) {
        land();
        apply(next);
        return;
      }
      if (isGliding) return;
      let last = performance.now();
      /**
       * One frame of the glide.
       *
       * @param now - The frame's time.
       */
      const step = (now: number): void => {
        const target = goal.current;
        if (target === null) return;
        const from = current.current;
        // A frame's time can be a little before the glide began.
        const k = 1 - Math.exp(-Math.max(0, now - last) / GLIDE_MS);
        last = now;
        if (from.every((value, index) => Math.abs(value - (target[index] ?? value)) < 0.02)) {
          goal.current = null;
          flight.current = 0;
          apply(target);
          return;
        }
        /**
         * One side of the view, on its way.
         *
         * @param index - Which.
         * @returns Its value now.
         */
        const at = (index: 0 | 1 | 2 | 3): number =>
          from[index] + (target[index] - from[index]) * k;
        apply([at(0), at(1), at(2), at(3)]);
        flight.current = requestAnimationFrame(step);
      };
      cancelAnimationFrame(flight.current);
      flight.current = requestAnimationFrame(step);
    },
    [apply, isReduced, land],
  );

  /**
   * Flies to a view.
   *
   * @param target - Where to.
   */
  const fly = useCallback(
    (target: MapBox): void => {
      land();
      const from = current.current;
      if (isReduced || from.every((value, index) => value === target[index])) {
        apply(target);
        return;
      }
      const start = performance.now();
      /**
       * One frame of the flight, easing out.
       *
       * @param now - The frame's time.
       */
      const step = (now: number): void => {
        const t = Math.min(1, Math.max(0, now - start) / FLY_MS);
        const e = 1 - (1 - t) ** 3;
        /**
         * One side of the view, on its way.
         *
         * @param index - Which.
         * @returns Its value now.
         */
        const at = (index: 0 | 1 | 2 | 3): number =>
          from[index] + (target[index] - from[index]) * e;
        apply([at(0), at(1), at(2), at(3)]);
        flight.current = t < 1 ? requestAnimationFrame(step) : 0;
      };
      flight.current = requestAnimationFrame(step);
    },
    [apply, isReduced, land],
  );

  useEffect(() => {
    if (selected === lastSelected.current) return;
    lastSelected.current = selected;
    // Letting a country go flies where the hand that let it go says (back: the house; the globe: the world).
    if (selected === null) return;
    const box = boxOf(selected);
    const centre = centreOf(selected);
    if (box !== null) fly(fitView(box));
    else if (centre !== null) fly(viewAround(centre[0], centre[1], MIN_VIEW_WIDTH * 2));
  }, [selected, fly]);

  useEffect(() => land, [land]);

  // The wheel over the map is the map's, at its limits too: it glides about the pointer and never scrolls the page.
  useEffect(() => {
    if (svg === null) return undefined;
    /**
     * Zooms with the wheel.
     *
     * @param event - The wheel.
     */
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0) return;
      if (goal.current === null) land();
      // From where the glide is going, so quick notches add up.
      const base = goal.current ?? current.current;
      const factor = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.06 : 0.002));
      glide(
        zoomAt(
          base,
          factor,
          base[0] + ((event.clientX - rect.left) / rect.width) * base[2],
          base[1] + ((event.clientY - rect.top) / rect.height) * base[3],
        ),
      );
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      svg.removeEventListener('wheel', onWheel);
    };
  }, [glide, land, svg]);

  /**
   * A press: the start of a drag, or of a pinch with a second finger.
   *
   * @param event - The press.
   */
  const onPointerDown = (event: PointerEvent<SVGSVGElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    land();
    if (pointers.current.size === 0) wasDragged.current = false;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };

  /**
   * A move: past a few pixels one pointer drags the map, two pinch it.
   *
   * @param event - The move.
   */
  const onPointerMove = (event: PointerEvent<SVGSVGElement>): void => {
    const before = pointers.current.get(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    if (before === undefined || rect.width === 0) return;
    const now = current.current;
    const unit = now[2] / rect.width;
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    if (other === undefined) {
      const dx = event.clientX - before.x;
      const dy = event.clientY - before.y;
      // Until the pointer has really moved, the press is still a click on a country.
      if (!wasDragged.current && Math.hypot(dx, dy) < DRAG_PX) return;
      if (!wasDragged.current) {
        wasDragged.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }
      apply(viewAround(now[0] + now[2] / 2 - dx * unit, now[1] + now[3] / 2 - dy * unit, now[2]));
    } else {
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      wasDragged.current = true;
      if (was > 0) {
        const midX = (event.clientX + other.x) / 2 - rect.left;
        const midY = (event.clientY + other.y) / 2 - rect.top;
        apply(zoomAt(now, is / was, now[0] + midX * unit, now[1] + midY * unit));
      }
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };

  /**
   * A pointer lifted, or taken away.
   *
   * @param event - The end.
   */
  const onPointerEnd = (event: PointerEvent<SVGSVGElement>): void => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size === 0) setDragging(false);
  };

  /**
   * The keys: the arrows move the map, + and - zoom, 0 comes back to the house.
   *
   * @param event - The key.
   */
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>): void => {
    const now = current.current;
    const cx = now[0] + now[2] / 2;
    const cy = now[1] + now[3] / 2;
    const step = now[2] * 0.12;
    const next =
      event.key === 'ArrowLeft'
        ? viewAround(cx - step, cy, now[2])
        : event.key === 'ArrowRight'
          ? viewAround(cx + step, cy, now[2])
          : event.key === 'ArrowUp'
            ? viewAround(cx, cy - step, now[2])
            : event.key === 'ArrowDown'
              ? viewAround(cx, cy + step, now[2])
              : event.key === '+' || event.key === '='
                ? zoomAt(now, ZOOM_STEP, cx, cy)
                : event.key === '-'
                  ? zoomAt(now, 1 / ZOOM_STEP, cx, cy)
                  : event.key === '0'
                    ? start
                    : null;
    if (next === null) return;
    event.preventDefault();
    land();
    apply(next);
  };

  /**
   * Zooms about the middle of the view, flying.
   *
   * @param factor - Above 1 closer.
   */
  const zoomBy = (factor: number): void => {
    const now = current.current;
    fly(zoomAt(now, factor, now[0] + now[2] / 2, now[1] + now[3] / 2));
  };

  return {
    view,
    attach: setSvg,
    isDragging,
    /**
     * Whether the last press was a drag, not a pick.
     *
     * @returns True after a drag.
     */
    didDrag: (): boolean => wasDragged.current,
    fly,
    zoomBy,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onKeyDown,
    },
  };
}

/**
 * Renders the map card.
 *
 * @param props - What to draw.
 * @param props.summary - The period's countries and totals, narrowed by the page's filters.
 * @param props.overview - Where the house is and who may connect.
 * @param props.picked - The countries the page is filtered on.
 * @param props.onPick - Changes them: a click on a country adds or removes it.
 * @returns The card.
 */
export function FirewallMap(props: {
  readonly summary: FirewallSummary;
  readonly overview: FirewallOverview;
  readonly picked: readonly string[];
  readonly onPick: (codes: string[]) => void;
}) {
  const { t } = useTranslation();
  const { summary, overview, picked } = props;
  const [hovered, setHovered] = useState<string | null>(null);
  // One country filtered on is the one the map flies to, outlines, and tells about in its panel.
  const selected = picked.length === 1 ? (picked[0] ?? null) : null;
  const [isPanelOpen, setPanelOpen] = useState(true);
  const [isAll, setAll] = useState(false);
  const [query, setQuery] = useState('');
  // The map starts around the house, and comes back there.
  const start = useMemo<MapBox>(() => {
    if (overview.home === null) return MAP_WORLD;
    const [x, y] = project(overview.home.longitude, overview.home.latitude);
    return viewAround(x, y, HOME_VIEW_WIDTH);
  }, [overview.home]);
  const { view, attach, isDragging, didDrag, fly, zoomBy, handlers } = useMapView(selected, start);

  const fromInternet = summary.totals.letIn + summary.totals.stopped;
  const isQuiet = fromInternet === 0;
  // The kinds are narrowed on the server; with nothing from the internet, only what the server opened is drawn.
  const effectiveShow: MapShow = { in: !isQuiet, stop: !isQuiet, out: true };
  const byCode = useMemo(
    () => new Map(summary.countries.map((each) => [each.country, each])),
    [summary.countries],
  );
  const admitted = new Set(overview.internet === 'countries' ? overview.countries : []);
  const maxStopped = Math.max(1, ...summary.countries.map((each) => each.stopped));
  const home =
    overview.home === null ? null : project(overview.home.longitude, overview.home.latitude);
  const box = view;
  const scale = box[2] / MAP_WIDTH;
  // The marks (arcs, dots, the house) grow a little as the map comes closer, much less than the land.
  const mark = scale ** 0.8;

  const routes = useMemo<Route[]>(() => {
    if (home === null) return [];
    const max = Math.max(
      1,
      ...summary.countries.map((each) => Math.max(each.letIn, each.stopped, each.out)),
    );
    /**
     * An arc's width, from its count.
     *
     * @param n - The count.
     * @returns The width, in the map's units.
     */
    const width = (n: number): number => 0.7 + 1.5 * Math.sqrt(n / max);
    const list: Route[] = [];
    for (const each of summary.countries) {
      const centre = centreOf(each.country);
      // Too close to draw an arc: the house glows instead.
      if (
        centre === null ||
        Math.hypot(centre[0] - home[0], centre[1] - home[1]) < HALO * 1.6 * mark
      )
        continue;
      if (each.stopped > 0) {
        const arc = arcBetween(centre, home, { stopAt: HALO * mark });
        list.push({
          key: `${each.country}-stop`,
          kind: 'stop',
          code: each.country,
          d: arc.d,
          from: centre,
          to: arc.end,
          width: width(each.stopped),
        });
      }
      if (each.letIn > 0) {
        const arc = arcBetween(centre, home, { bow: 0.34 });
        list.push({
          key: `${each.country}-in`,
          kind: 'in',
          code: each.country,
          d: arc.d,
          from: centre,
          to: arc.end,
          width: width(each.letIn),
        });
      }
      if (each.out > 0) {
        const arc = arcBetween(home, centre, { bow: 0.2 });
        list.push({
          key: `${each.country}-out`,
          kind: 'out',
          code: each.country,
          d: arc.d,
          from: home,
          to: arc.end,
          width: width(each.out),
        });
      }
    }
    return list;
  }, [home, summary.countries, mark]);

  const visible = routes.filter(
    (route) =>
      (route.kind === 'in'
        ? effectiveShow.in
        : route.kind === 'stop'
          ? effectiveShow.stop
          : effectiveShow.out) &&
      (picked.length === 0 || picked.includes(route.code)),
  );
  const ordered = [...summary.countries].sort(
    (a, b) => b.letIn + b.stopped + b.out - (a.letIn + a.stopped + a.out),
  );
  const panelList = isQuiet ? ordered.filter((each) => each.out > 0) : ordered;
  const needle = query.trim().toLowerCase();
  // "All N countries" grows the panel in place: every country, a search on top (PLAN_FIREWALL_PAGE.md §2.2 = C).
  const panelShown = isAll
    ? panelList.filter(
        (each) =>
          needle === '' ||
          regionName(each.country).toLowerCase().includes(needle) ||
          each.country.toLowerCase() === needle,
      )
    : panelList.slice(0, PANEL_ROWS);
  const panelMax = Math.max(
    1,
    ...panelList.map((c) => (isQuiet ? c.out : c.letIn + c.stopped + c.out)),
  );

  /**
   * Filters the page on a country; clicking it again changes nothing (Esc or a click outside lets it go).
   *
   * @param code - The country.
   */
  const pick = (code: string): void => {
    if (picked.length === 1 && picked[0] === code) return;
    props.onPick([code]);
  };

  /** Lets the countries go, and the map comes back home. */
  const clearPick = (): void => {
    if (picked.length === 0) return;
    props.onPick([]);
    fly(start);
  };
  const hoveredTraffic = hovered === null ? undefined : byCode.get(hovered);
  const selectedTraffic = selected === null ? undefined : byCode.get(selected);

  /**
   * Where a point of the map lands in its box, as CSS percentages.
   *
   * @param point - The point.
   * @returns The left and top.
   */
  const place = (point: readonly [number, number]): { left: string; top: string } => ({
    left: `${(((point[0] - box[0]) / box[2]) * 100).toFixed(2)}%`,
    top: `${(((point[1] - box[1]) / box[3]) * 100).toFixed(2)}%`,
  });

  return (
    <Card
      as="section"
      edge="lit"
      aria-label={t('firewall.map.region', 'Where connections come from')}
      className="overflow-hidden"
    >
      <div
        className="relative aspect-[1000/434.8] overflow-hidden bg-(--fw-sea) [--fw-land:color-mix(in_srgb,var(--color-foreground)_9%,var(--color-well))] [--fw-sea:var(--color-well)]"
        onMouseLeave={() => {
          setHovered(null);
        }}
      >
        <svg
          ref={attach}
          viewBox={box.join(' ')}
          className={cn(
            'absolute inset-0 block size-full touch-none outline-none select-none focus-visible:ring-3 focus-visible:ring-primary/40 focus-visible:ring-inset',
            isDragging ? 'cursor-grabbing' : 'cursor-grab',
          )}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          tabIndex={0}
          aria-label={t(
            'firewall.map.label',
            'World map of the connections: the arrow keys move it, + and - zoom, 0 comes back to the house',
          )}
          {...handlers}
          onKeyDown={(event) => {
            // Esc lets the country go (clicking one gives the map the focus); the other keys move the map.
            if (event.key === 'Escape' && picked.length > 0) {
              event.preventDefault();
              clearPick();
              return;
            }
            handlers.onKeyDown(event);
          }}
          onClick={() => {
            // A click on the sea or on a country with nothing in the period lets the country go; the end of a
            // drag is not a click.
            if (didDrag()) return;
            clearPick();
          }}
        >
          <path
            d={SPHERE}
            fill="var(--fw-sea)"
            stroke="var(--color-border)"
            strokeWidth={0.8}
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={GRATICULE}
            fill="none"
            stroke="var(--color-border)"
            strokeOpacity={0.5}
            strokeWidth={0.5}
            vectorEffect="non-scaling-stroke"
          />
          <g>
            {MAP_COUNTRIES.map((country, index) => {
              const traffic = byCode.get(country.code);
              const isDimmed = picked.length > 0 && !picked.includes(country.code);
              return (
                <path
                  key={`${country.code}-${String(index)}`}
                  d={country.d}
                  fillRule="evenodd"
                  fill={fillOf(
                    isQuiet && traffic ? { ...traffic, letIn: 0, stopped: 0 } : traffic,
                    admitted.has(country.code),
                    maxStopped,
                  )}
                  stroke="var(--fw-sea)"
                  strokeWidth={0.7}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                  opacity={isDimmed ? 0.45 : 1}
                  className={cn(traffic && !isDragging && 'cursor-pointer')}
                  onMouseEnter={() => {
                    setHovered(traffic ? country.code : null);
                  }}
                  onClick={(event) => {
                    // The end of a drag is not a pick; a country with nothing in the period is outside.
                    if (didDrag() || traffic === undefined) return;
                    event.stopPropagation();
                    pick(country.code);
                  }}
                />
              );
            })}
          </g>
          {/* The outlines over every border, so a neighbour drawn later never covers half of one. */}
          <g className="pointer-events-none">
            {hovered === null || hovered === selected ? null : (
              <path
                d={pathOf(hovered)}
                fill="none"
                stroke="var(--color-foreground)"
                strokeOpacity={0.7}
                strokeWidth={1.1}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {selected === null ? null : (
              <g key={selected}>
                <path
                  d={pathOf(selected)}
                  fill="var(--color-foreground)"
                  fillRule="evenodd"
                  className="fw-pick-fill"
                />
                <path
                  d={pathOf(selected)}
                  fill="none"
                  stroke="var(--color-foreground)"
                  strokeWidth={1.5 * scale}
                  strokeLinejoin="round"
                  pathLength={1}
                  className="fw-pick-line"
                />
              </g>
            )}
          </g>
          <defs>
            {visible.map((route) => (
              <linearGradient
                key={route.key}
                id={`fw-arc-${route.key}`}
                gradientUnits="userSpaceOnUse"
                x1={route.from[0]}
                y1={route.from[1]}
                x2={route.to[0]}
                y2={route.to[1]}
              >
                <stop
                  offset="0"
                  stopColor={TRAFFIC_TONE[route.kind]}
                  stopOpacity={route.kind === 'out' ? 0.85 : 0}
                />
                <stop
                  offset="1"
                  stopColor={TRAFFIC_TONE[route.kind]}
                  stopOpacity={route.kind === 'out' ? 0.1 : 0.9}
                />
              </linearGradient>
            ))}
            <radialGradient id="fw-home-glow">
              <stop offset="0" stopColor="var(--color-primary)" stopOpacity={0.55} />
              <stop offset="0.45" stopColor="var(--color-primary)" stopOpacity={0.14} />
              <stop offset="1" stopColor="var(--color-primary)" stopOpacity={0} />
            </radialGradient>
          </defs>
          <g className="pointer-events-none">
            {visible.map((route) => (
              <path
                key={route.key}
                d={route.d}
                fill="none"
                stroke={`url(#fw-arc-${route.key})`}
                strokeWidth={route.width * mark}
                strokeLinecap="round"
                strokeDasharray={
                  route.kind === 'stop' ? `${String(2 * mark)} ${String(2.5 * mark)}` : undefined
                }
              />
            ))}
            {home === null ? null : <MapShots routes={visible} mark={mark} home={home} />}
            {summary.countries.map((each) => {
              const centre = centreOf(each.country);
              if (centre === null || (picked.length > 0 && !picked.includes(each.country)))
                return null;
              const tone: TrafficTone | null =
                effectiveShow.stop && each.stopped > 0
                  ? 'stop'
                  : effectiveShow.in && each.letIn > 0
                    ? 'in'
                    : effectiveShow.out && each.out > 0
                      ? 'out'
                      : null;
              if (tone === null) return null;
              const value = tone === 'stop' ? each.stopped : tone === 'in' ? each.letIn : each.out;
              const radius =
                (1.4 +
                  2.6 *
                    Math.sqrt(
                      value /
                        Math.max(
                          1,
                          summary.totals.letIn + summary.totals.stopped + summary.totals.out,
                        ),
                    )) *
                mark;
              return (
                <g key={each.country}>
                  <circle
                    cx={centre[0]}
                    cy={centre[1]}
                    r={radius + 3 * mark}
                    fill="none"
                    stroke={TRAFFIC_TONE[tone]}
                    strokeOpacity={0.35}
                    strokeWidth={0.6 * mark}
                  />
                  <circle cx={centre[0]} cy={centre[1]} r={radius} fill={TRAFFIC_TONE[tone]} />
                </g>
              );
            })}
            {home === null ? null : (
              <g>
                <circle
                  cx={home[0]}
                  cy={home[1]}
                  r={34 * mark}
                  fill="url(#fw-home-glow)"
                  className="fw-glow"
                />
                <circle
                  cx={home[0]}
                  cy={home[1]}
                  r={HALO * mark}
                  fill="none"
                  stroke="var(--color-primary)"
                  strokeOpacity={0.55}
                  strokeWidth={0.8 * mark}
                  strokeDasharray={`${String(1.2 * mark)} ${String(1.6 * mark)}`}
                />
                <circle
                  cx={home[0]}
                  cy={home[1]}
                  r={5.2 * mark}
                  fill="var(--fw-sea)"
                  stroke="var(--color-primary)"
                  strokeWidth={1.2 * mark}
                />
                <circle cx={home[0]} cy={home[1]} r={2.4 * mark} fill="var(--color-foreground)" />
              </g>
            )}
          </g>
        </svg>

        {home === null || overview.home === null ? null : (
          <span
            className="pointer-events-none absolute z-2 flex -translate-x-3 translate-y-4 flex-col gap-px rounded-field border border-border-strong bg-surface/90 px-2.5 py-1.5 whitespace-nowrap shadow-popover"
            /* eslint-disable-next-line react/forbid-dom-props -- the label sits under the house on the map. */
            style={place(home)}
          >
            <span className="text-caption font-medium text-foreground">{overview.home.label}</span>
            {/* A filter that leaves your network out leaves nothing to count under the house. */}
            {summary.totals.lan === 0 ? null : (
              <span className={cn('font-mono text-micro', TONE_CLASS.lan.text)}>
                {t('firewall.map.inside', '{{n}} inside your network', {
                  n: shortCount(summary.totals.lan),
                })}
              </span>
            )}
          </span>
        )}

        {isDragging ||
        hoveredTraffic === undefined ||
        hovered === null ||
        centreOf(hovered) === null ? null : (
          <CountryTip
            country={hoveredTraffic}
            style={place(centreOf(hovered) ?? [0, 0])}
            isBelow={((centreOf(hovered)?.[1] ?? 0) - box[1]) / box[3] < 0.45}
            isAdmitted={admitted.has(hovered)}
          />
        )}

        <div className="absolute top-3.5 right-3.5 z-4 flex max-h-[max(160px,calc(100%-180px))] w-74 max-w-[calc(100%-28px)] flex-col overflow-y-auto rounded-card border border-border-strong bg-surface/85 shadow-popover backdrop-blur-md">
          {selectedTraffic !== undefined && selected !== null ? (
            <CountryPanel
              country={selectedTraffic}
              period={summary.period}
              isAdmitted={admitted.has(selected)}
              onBack={() => {
                props.onPick([]);
                fly(start);
              }}
            />
          ) : (
            <>
              <div className="flex items-center gap-2 py-2.5 pr-2 pl-4">
                <span className="flex grow items-baseline gap-2">
                  <span className="text-ui-sm font-medium text-foreground">
                    {isQuiet
                      ? t('firewall.map.reached', 'Reached by the server')
                      : t('firewall.map.countries', 'Countries')}
                  </span>
                  <span className="font-mono text-caption text-foreground-subtle">
                    {panelList.length}
                  </span>
                </span>
                <button
                  type="button"
                  aria-expanded={isPanelOpen}
                  aria-label={
                    isPanelOpen
                      ? t('firewall.map.fold', 'Fold the list')
                      : t('firewall.map.unfold', 'Show the list')
                  }
                  className="inline-flex size-7 items-center justify-center rounded-chip text-foreground-subtle hover:text-foreground"
                  onClick={() => {
                    setPanelOpen(!isPanelOpen);
                  }}
                >
                  <AppIcon
                    id="chevron-up"
                    className={cn('size-3.75 transition-transform', !isPanelOpen && 'rotate-180')}
                  />
                </button>
              </div>
              {isPanelOpen ? (
                <>
                  {isAll ? (
                    <div className="px-3 pb-1.5">
                      <SearchField
                        label={t('firewall.map.findCountry', 'Find a country')}
                        placeholder={t('firewall.map.findCountry', 'Find a country')}
                        value={query}
                        onChange={setQuery}
                        className="w-full lg:w-full"
                      />
                    </div>
                  ) : null}
                  <div className="flex flex-col gap-px px-1.5 pb-1">
                    {panelShown.length === 0 ? (
                      <span className="px-2.5 py-2 text-caption text-foreground-subtle">
                        {isAll && needle !== ''
                          ? t('firewall.map.noMatch', 'No country matches.')
                          : t('firewall.map.noCountries', 'No country yet in this period.')}
                      </span>
                    ) : (
                      panelShown.map((each) => (
                        <CountryLine
                          key={each.country}
                          country={each}
                          isQuiet={isQuiet}
                          isOn={each.country === hovered || picked.includes(each.country)}
                          max={panelMax}
                          onPick={() => {
                            pick(each.country);
                          }}
                        />
                      ))
                    )}
                  </div>
                  {panelList.length <= PANEL_ROWS ? null : (
                    <button
                      type="button"
                      aria-expanded={isAll}
                      onClick={() => {
                        setAll(!isAll);
                        setQuery('');
                      }}
                      className="mx-1.5 mt-0.5 mb-1.5 flex items-center gap-2 rounded-field bg-foreground/4 px-2.5 py-2 text-left text-caption text-foreground-muted hover:text-foreground"
                    >
                      <span className="grow">
                        {isAll
                          ? t('firewall.map.fewer', 'Fewer')
                          : t('firewall.map.allCountries', 'All {{n}} countries', {
                              n: panelList.length,
                            })}
                      </span>
                      <AppIcon
                        id={isAll ? 'chevron-up' : 'chevron-down'}
                        className="size-3.5 text-foreground-subtle"
                      />
                    </button>
                  )}
                </>
              ) : null}
            </>
          )}
        </div>

        <span className="pointer-events-none absolute bottom-3.5 left-3.5 z-2 inline-flex h-7.5 items-center gap-2 rounded-pill border border-border-strong bg-surface/85 px-3 text-caption text-foreground-muted backdrop-blur-md">
          <AppIcon id="mouse-pointer-click" size={14} className="text-foreground-subtle" />
          {t('firewall.map.hint', 'Click a country to filter the page')}
        </span>

        {/* Two groups: how close (+ −), and where to look (the house, the whole world). */}
        <div className="absolute right-3.5 bottom-3.5 z-2 flex flex-col gap-2">
          <div className="flex flex-col overflow-hidden rounded-tile border border-border-strong bg-surface/90">
            <MapButton
              icon="plus"
              label={t('firewall.map.zoomIn', 'Zoom in')}
              isDisabled={box[2] <= MIN_VIEW_WIDTH}
              onClick={() => {
                zoomBy(ZOOM_STEP);
              }}
            />
            <span className="h-px bg-border" />
            <MapButton
              icon="minus"
              label={t('firewall.map.zoomOut', 'Zoom out')}
              isDisabled={box[2] >= MAP_WIDTH}
              onClick={() => {
                zoomBy(1 / ZOOM_STEP);
              }}
            />
          </div>
          <div className="flex flex-col overflow-hidden rounded-tile border border-border-strong bg-surface/90">
            {home === null ? null : (
              <>
                <MapButton
                  icon="house"
                  label={t('firewall.map.home', 'Back to the house')}
                  isDisabled={false}
                  onClick={() => {
                    fly(start);
                  }}
                />
                <span className="h-px bg-border" />
              </>
            )}
            <MapButton
              icon="globe"
              label={t('firewall.map.world', 'The whole world')}
              isDisabled={false}
              onClick={() => {
                fly(MAP_WORLD);
              }}
            />
          </div>
        </div>
      </div>
    </Card>
  );
}

/**
 * A round button of the map's zoom.
 *
 * @param props - The button.
 * @param props.icon - Its icon.
 * @param props.label - What it does.
 * @param props.isDisabled - Whether the map cannot go further that way.
 * @param props.onClick - Does it.
 * @returns The button.
 */
function MapButton(props: {
  readonly icon: 'plus' | 'minus' | 'house' | 'globe';
  readonly label: string;
  readonly isDisabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      disabled={props.isDisabled}
      onClick={props.onClick}
      className="inline-flex size-8.5 items-center justify-center text-foreground-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
    >
      <AppIcon id={props.icon} className="size-4" />
    </button>
  );
}

/**
 * The tooltip of a country under the pointer.
 *
 * @param props - The country.
 * @param props.country - Its traffic.
 * @param props.style - Where it goes.
 * @param props.style.left - Its left, as a percentage.
 * @param props.style.top - Its top, as a percentage.
 * @param props.isAdmitted - Whether the country rule admits it.
 * @param props.isBelow - Under its country rather than over it, for a country near the top of the map.
 * @returns The tooltip.
 */
function CountryTip(props: {
  readonly country: CountryTraffic;
  readonly style: { left: string; top: string };
  readonly isAdmitted: boolean;
  readonly isBelow: boolean;
}) {
  const { t } = useTranslation();
  const { country } = props;
  return (
    <div
      role="tooltip"
      className={cn(
        'pointer-events-none absolute z-5 flex w-61 -translate-x-1/2 flex-col gap-2.5 rounded-inner border border-border-strong bg-surface-raised px-4 py-3.5 shadow-popover',
        props.isBelow ? 'translate-y-3.5' : '-translate-y-[calc(100%+14px)]',
      )}
      /* eslint-disable-next-line react/forbid-dom-props -- the tooltip sits over its country. */
      style={props.style}
    >
      <span className="flex items-center gap-2">
        <CountryCode code={country.country} />
        <span className="text-ui font-medium text-foreground">{regionName(country.country)}</span>
      </span>
      <span className="grid grid-cols-[7px_minmax(0,1fr)_auto] items-center gap-x-2.25 gap-y-1.75">
        {country.letIn > 0 ? (
          <TipRow tone="in" label={t('firewall.legend.letIn', 'Let in')} value={country.letIn} />
        ) : null}
        {country.stopped > 0 ? (
          <TipRow
            tone="stop"
            label={t('firewall.legend.stopped', 'Stopped')}
            value={country.stopped}
          />
        ) : null}
        {country.out > 0 ? (
          <TipRow tone="out" label={t('firewall.legend.out', 'Going out')} value={country.out} />
        ) : null}
      </span>
      <span className="flex flex-col gap-1 border-t border-border pt-2.5 text-caption text-foreground-subtle">
        {country.addresses > 0 ? (
          <span>
            {country.letIn === 0 && country.stopped > 0
              ? t('firewall.map.triedAddresses', '{{n}} addresses tried', { n: country.addresses })
              : t('firewall.map.addresses', '{{n}} addresses', { n: country.addresses })}
          </span>
        ) : null}
        {props.isAdmitted ? (
          <span>{t('firewall.map.admitted', 'Allowed by your country rule')}</span>
        ) : null}
      </span>
      <span className="text-caption text-primary">
        {t('firewall.map.clickToFilter', 'Click to filter the page on it')}
      </span>
    </div>
  );
}

/**
 * One line of the tooltip.
 *
 * @param props - The line.
 * @param props.tone - Its colour.
 * @param props.label - What it counts.
 * @param props.value - The count.
 * @returns The line, as three cells of the grid.
 */
function TipRow(props: {
  readonly tone: TrafficTone;
  readonly label: string;
  readonly value: number;
}) {
  return (
    <>
      <ToneDot tone={props.tone} />
      <span className="text-caption text-foreground-muted">{props.label}</span>
      <span className="text-right font-mono text-ui-sm text-foreground">
        {props.value.toLocaleString()}
      </span>
    </>
  );
}

/**
 * One country in the panel: its code, its name over a thin bar, its main number.
 *
 * @param props - The line.
 * @param props.country - Its traffic.
 * @param props.isQuiet - Whether only what goes out is shown.
 * @param props.isOn - Whether the pointer is on it on the map.
 * @param props.max - The biggest country, to scale the bar.
 * @param props.onPick - Picks it.
 * @returns The line.
 */
function CountryLine(props: {
  readonly country: CountryTraffic;
  readonly isQuiet: boolean;
  readonly isOn: boolean;
  readonly max: number;
  readonly onPick: () => void;
}) {
  const { t } = useTranslation();
  const { country, isQuiet, max } = props;
  const main: [number, TrafficTone, string] = isQuiet
    ? [country.out, 'out', t('firewall.map.out', 'out')]
    : country.letIn >= country.stopped && country.letIn > 0
      ? [country.letIn, 'in', t('firewall.map.letIn', 'let in')]
      : country.stopped > 0
        ? [country.stopped, 'stop', t('firewall.map.stopped', 'stopped')]
        : [country.out, 'out', t('firewall.map.out', 'out')];
  /**
   * One stretch of the bar.
   *
   * @param value - Its count.
   * @param tone - Its colour.
   * @returns The stretch, or nothing for none.
   */
  const segment = (value: number, tone: TrafficTone) =>
    value > 0 ? (
      <span
        className={cn('min-w-0.5', TONE_CLASS[tone].bg)}
        /* eslint-disable-next-line react/forbid-dom-props -- a stretch's length is its count. */
        style={{ width: `${((value / max) * 100).toFixed(1)}%` }}
      />
    ) : null;
  return (
    <button
      type="button"
      onClick={props.onPick}
      className={cn(
        'grid grid-cols-[26px_minmax(0,1fr)_62px] items-center gap-2.5 rounded-field px-2.5 py-2 text-left hover:bg-foreground/4',
        props.isOn && 'bg-primary/12',
      )}
    >
      <CountryCode code={country.country} isSmall />
      <span className="flex min-w-0 flex-col gap-1.5">
        <span className="truncate text-ui-sm text-foreground">{regionName(country.country)}</span>
        <span className="flex h-0.75 gap-px overflow-hidden rounded-check bg-foreground/5">
          {isQuiet ? (
            segment(country.out, 'out')
          ) : (
            <>
              {segment(country.letIn, 'in')}
              {segment(country.stopped, 'stop')}
              {segment(country.out, 'out')}
            </>
          )}
        </span>
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <span className={cn('font-mono text-ui-sm', TONE_CLASS[main[1]].text)}>
          {main[0].toLocaleString()}
        </span>
        <span className="text-micro text-foreground-subtle">{main[2]}</span>
      </span>
    </button>
  );
}

/**
 * A picked country in the panel: back to the list, its numbers, its busiest addresses and the way to all of them.
 *
 * @param props - The country.
 * @param props.country - Its traffic.
 * @param props.period - The period shown.
 * @param props.isAdmitted - Whether the country rule admits it.
 * @param props.onBack - Back to the list.
 * @returns The panel.
 */
function CountryPanel(props: {
  readonly country: CountryTraffic;
  readonly period: FirewallPeriod;
  readonly isAdmitted: boolean;
  readonly onBack: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { country } = props;
  const stats: [string, number, TrafficTone | null][] = [
    ...(country.letIn > 0
      ? [
          [t('firewall.legend.letIn', 'Let in'), country.letIn, 'in'] as [
            string,
            number,
            TrafficTone,
          ],
        ]
      : []),
    ...(country.stopped > 0
      ? [
          [t('firewall.legend.stopped', 'Stopped'), country.stopped, 'stop'] as [
            string,
            number,
            TrafficTone,
          ],
        ]
      : []),
    ...(country.out > 0
      ? [
          [t('firewall.legend.out', 'Going out'), country.out, 'out'] as [
            string,
            number,
            TrafficTone,
          ],
        ]
      : []),
    [t('firewall.map.addressesStat', 'Addresses'), country.addresses, null],
  ];
  return (
    <div role="region" aria-label={regionName(country.country)} className="flex flex-col pb-3">
      <div className="flex items-center gap-1.5 pt-2.5 pr-2.5 pb-0.5 pl-2">
        <button
          type="button"
          aria-label={t('firewall.map.back', 'Back to the countries')}
          onClick={props.onBack}
          className="inline-flex size-7 items-center justify-center rounded-chip text-foreground-subtle hover:text-foreground"
        >
          <AppIcon id="chevron-left" className="size-3.75" />
        </button>
        <CountryCode code={country.country} />
        <span className="grow text-title font-medium text-foreground">
          {regionName(country.country)}
        </span>
      </div>
      <span className="px-4 text-caption text-foreground-subtle">
        {props.isAdmitted
          ? t('firewall.map.admitted', 'Allowed by your country rule')
          : t('firewall.map.periodOnly', 'In the period on the right of the title')}
      </span>
      <div
        className={cn(
          'mx-3 mt-3 grid gap-2.5 rounded-tile bg-foreground/3 px-3 py-2.5',
          stats.length === 2 ? 'grid-cols-2' : stats.length === 3 ? 'grid-cols-3' : 'grid-cols-4',
        )}
      >
        {stats.map(([label, value, tone]) => (
          <span key={label} className="flex min-w-0 flex-col gap-1">
            <span className="flex items-center gap-1.5 text-micro text-foreground-subtle">
              {tone === null ? null : <ToneDot tone={tone} size={6} />}
              {label}
            </span>
            <span className="font-mono text-title text-foreground">{value.toLocaleString()}</span>
          </span>
        ))}
      </div>
      {country.addresses > 0 ? (
        <CountryAddresses country={country.country} period={props.period} />
      ) : null}
      {country.addresses > 0 ? (
        <button
          type="button"
          onClick={() => {
            void navigate(`/firewall/addresses?country=${country.country}`);
          }}
          className="mx-3 mt-2.5 flex items-center justify-between rounded-tile px-2 py-1.5 text-ui-sm text-primary hover:bg-foreground/4"
        >
          {t('firewall.map.allAddresses', 'All {{n}} addresses', { n: country.addresses })}
          <AppIcon id="chevron-right" className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

/** How many countries the panel lists before "All N countries". */
const PANEL_ROWS = 5;

/** How many of a country's addresses its panel lists. */
const COUNTRY_ADDRESSES = 5;

/**
 * A country's busiest addresses in the period, each opening its dialog.
 *
 * @param props - The country.
 * @param props.country - ISO 3166-1 alpha-2.
 * @param props.period - The period shown.
 * @returns The rows, or the wait for them.
 */
function CountryAddresses(props: { readonly country: string; readonly period: FirewallPeriod }) {
  const { open } = useAddressParam();
  const query = useQuery<FirewallAddresses>({
    queryKey: [...FIREWALL_QUERY_KEYS.addresses, 'country', props.period, props.country],
    /**
     * Reads them.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns What it read.
     */
    queryFn: async ({ signal }) =>
      fetchFirewallAddresses(
        { period: props.period, country: props.country, limit: COUNTRY_ADDRESSES },
        signal,
      ),
    refetchInterval: 30_000,
  });
  return (
    <div className="mx-1.5 mt-2 flex flex-col gap-px">
      <Loaded query={query} size="line" className="px-2.5 py-1.75">
        {({ items }) =>
          items.map((row) => (
            <button
              key={row.remote}
              type="button"
              onClick={() => {
                open(row.remote);
              }}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 rounded-field px-2.5 py-1.75 text-left hover:bg-foreground/4"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-mono text-ui-sm text-foreground" title={row.remote}>
                  {shortAddress(row.remote)}
                </span>
                <span className="truncate text-micro text-foreground-subtle">
                  {row.person ?? row.org ?? ''}
                </span>
              </span>
              <span className="font-mono text-caption text-foreground-muted">
                {row.connections.toLocaleString()}
              </span>
            </button>
          ))
        }
      </Loaded>
    </div>
  );
}

/** The most shots in flight at once. */
const MAX_SHOTS = 12;

/** The least time between two shots, so a burst of traffic stays readable. */
const SHOT_GAP_MS = 250;

/** How long a shot takes to reach the house, or the halo. */
const SHOT_MS = 1000;

/** How long a stopped shot's burst at the halo lasts (globals.css `.fw-burst`). */
const BURST_MS = 650;

/** The arc a live row travels along, by its outcome. */
const KIND_OF_OUTCOME: Readonly<Record<string, Route['kind']>> = {
  let_in: 'in',
  stopped: 'stop',
  out: 'out',
};

/**
 * The map's life (board FW-Motion): each address that comes, is stopped or is reached in the live list sends a
 * shot along its country's arc; a stopped one bursts at the halo and the halo flashes. Nothing moves with reduced
 * motion.
 *
 * @param props - The arcs drawn, the size of the marks and the house.
 * @param props.routes - The arcs drawn now.
 * @param props.mark - The size of the map's marks at its zoom, for the widths.
 * @param props.home - Where the house is.
 * @returns The shots.
 */
function MapShots(props: {
  readonly routes: readonly Route[];
  readonly mark: number;
  readonly home: readonly [number, number];
}) {
  const isReduced = useReducedMotion();
  const [shots, setShots] = useState<readonly { readonly id: number; readonly route: Route }[]>([]);
  const [flash, setFlash] = useState(0);
  const lastShot = useRef(0);
  const nextId = useRef(0);
  const byKey = useMemo(
    () => new Map(props.routes.map((route) => [route.key, route])),
    [props.routes],
  );
  const width = props.mark;

  useLiveTopic('firewall', (message) => {
    if (isReduced || message.type !== 'firewall_live' || message.live.isFull) return;
    // A message carries a second of rows: each with an arc sends a shot, spaced out over that second.
    let at = Math.max(Date.now(), lastShot.current + SHOT_GAP_MS);
    for (const row of message.live.rows) {
      const kind = KIND_OF_OUTCOME[row.outcome];
      const route =
        row.country === null || kind === undefined
          ? undefined
          : byKey.get(`${row.country}-${kind}`);
      if (route === undefined) continue;
      if (at - Date.now() >= 1000) break;
      lastShot.current = at;
      nextId.current += 1;
      const id = nextId.current;
      const delay = at - Date.now();
      const isStopped = route.kind === 'stop';
      window.setTimeout(() => {
        setShots((list) => [...list.slice(1 - MAX_SHOTS), { id, route }]);
      }, delay);
      if (isStopped) {
        window.setTimeout(() => {
          setFlash((count) => count + 1);
        }, delay + SHOT_MS);
      }
      // A stopped shot stays for its burst at the halo, which outlives the shot.
      window.setTimeout(
        () => {
          setShots((list) => list.filter((shot) => shot.id !== id));
        },
        delay + (isStopped ? SHOT_MS + BURST_MS : SHOT_MS),
      );
      at += SHOT_GAP_MS;
    }
  });

  return (
    <g aria-hidden="true">
      {shots.map((shot) => (
        <path
          key={shot.id}
          d={shot.route.d}
          pathLength={1}
          className="fw-shot"
          stroke={TRAFFIC_TONE[shot.route.kind]}
          strokeWidth={2.4 * width}
        />
      ))}
      {shots
        .filter((shot) => shot.route.kind === 'stop')
        .map((shot) => (
          <circle
            key={`burst-${String(shot.id)}`}
            cx={shot.route.to[0]}
            cy={shot.route.to[1]}
            r={3 * width}
            className="fw-burst"
            stroke={TRAFFIC_TONE.stop}
            strokeWidth={1.2 * width}
          />
        ))}
      {flash === 0 ? null : (
        <circle
          key={`halo-${String(flash)}`}
          cx={props.home[0]}
          cy={props.home[1]}
          r={HALO * props.mark}
          className="fw-halo-flash"
          fill="none"
          stroke={TRAFFIC_TONE.stop}
          strokeWidth={1.6 * props.mark}
        />
      )}
    </g>
  );
}
