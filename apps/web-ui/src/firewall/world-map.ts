/**
 * The firewall's world map (HANDOFF_FIREWALL.md §10.1): Natural Earth's countries at 1:110m (public domain), in the
 * Equal Earth projection, made once from the design generator's `map.json` (ROOT `design/firewall/geo.py`) with
 * each country's ISO code and a point for the states too small to draw at that scale.
 */
import WORLD from '@/assets/firewall/world-110m.json';

/** One country's outline, in the map's units, and where its dot goes. */
export type MapCountry = {
  readonly code: string;
  readonly d: string;
  readonly cx: number;
  readonly cy: number;
};

/** The map's size, in its own units. */
export const MAP_WIDTH = WORLD.width;
export const MAP_HEIGHT = WORLD.height;

/** Every country drawn. */
export const MAP_COUNTRIES: readonly MapCountry[] = WORLD.countries;

/** Where the dots of the small states, and of the countries whose centre reads badly, go. */
const POINTS: Readonly<Record<string, readonly number[]>> = WORLD.points;

const A1 = 1.340264;
const A2 = -0.081106;
const A3 = 0.000893;
const A4 = 0.003796;
const M = Math.sqrt(3) / 2;

/**
 * Places a longitude and a latitude on the map (Equal Earth, Savric, Patterson and Jenny, 2018).
 *
 * @param lon - Degrees east.
 * @param lat - Degrees north.
 * @returns The point, in the map's units.
 */
export function project(lon: number, lat: number): readonly [number, number] {
  const lam = (lon * Math.PI) / 180;
  const t = Math.asin(M * Math.sin((lat * Math.PI) / 180));
  const t2 = t * t;
  const t6 = t2 * t2 * t2;
  const x =
    (2 * Math.sqrt(3) * lam * Math.cos(t)) /
    (3 * (9 * A4 * t6 * t2 + 7 * A3 * t6 + 3 * A2 * t2 + A1));
  const y = t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
  return [(x + WORLD.XMAX) * WORLD.S, (WORLD.TOP - y) * WORLD.S];
}

const BY_CODE = new Map(
  MAP_COUNTRIES.filter((each) => each.code !== '').map((each) => [each.code, each]),
);

/**
 * Where a country's dot goes.
 *
 * @param code - ISO 3166-1 alpha-2.
 * @returns The point, or null for a country the map has no place for.
 */
export function centreOf(code: string): readonly [number, number] | null {
  const point = POINTS[code];
  if (point?.length === 2) return [point[0] ?? 0, point[1] ?? 0];
  const country = BY_CODE.get(code);
  return country ? [country.cx, country.cy] : null;
}

/** A path along a bow, and where it ends. */
export type Arc = { readonly d: string; readonly end: readonly [number, number] };

/**
 * A curved path between two points, bowed upwards like a flight route.
 *
 * @param from - Its start.
 * @param to - Its end.
 * @param options - How much it bows, and how far short of the end it stops.
 * @param options.bow - The bow, as a share of the distance.
 * @param options.stopAt - How far short of the end it stops, in the map's units.
 * @returns The path.
 */
export function arcBetween(
  from: readonly [number, number],
  to: readonly [number, number],
  options: { readonly bow?: number; readonly stopAt?: number } = {},
): Arc {
  const { bow = 0.26, stopAt = 0 } = options;
  const [x1, y1] = from;
  let [x2, y2] = to;
  const length = Math.hypot(x2 - x1, y2 - y1) || 1;
  let nx = -(y2 - y1) / length;
  let ny = (x2 - x1) / length;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const cx = (x1 + x2) / 2 + nx * length * bow;
  const cy = (y1 + y2) / 2 + ny * length * bow;
  if (stopAt > 0) {
    const ux = cx - x2;
    const uy = cy - y2;
    const ul = Math.hypot(ux, uy) || 1;
    x2 += (ux / ul) * stopAt;
    y2 += (uy / ul) * stopAt;
  }
  /**
   * A coordinate, short.
   *
   * @param n - The coordinate.
   * @returns It with one decimal.
   */
  const f = (n: number): string => n.toFixed(1);
  return { d: `M${f(x1)},${f(y1)} Q${f(cx)},${f(cy)} ${f(x2)},${f(y2)}`, end: [x2, y2] };
}

/**
 * The outline of the projected globe between 57°S and 84°N.
 *
 * @returns The path.
 */
export function spherePath(): string {
  const points: (readonly [number, number])[] = [];
  for (let lat = -57; lat <= 84; lat += 3) points.push(project(-180, lat));
  for (let lon = -180; lon <= 180; lon += 6) points.push(project(lon, 84));
  for (let lat = 84; lat >= -57; lat -= 3) points.push(project(180, lat));
  for (let lon = 180; lon >= -180; lon -= 6) points.push(project(lon, -57));
  return `M${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`;
}

/**
 * A quiet graticule: meridians every 30°, parallels every 30°.
 *
 * @returns The path.
 */
export function graticulePath(): string {
  const lines: string[] = [];
  /**
   * A path through points.
   *
   * @param points - The points.
   * @returns The path.
   */
  const line = (points: (readonly [number, number])[]): string =>
    `M${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}`;
  for (let lon = -150; lon <= 150; lon += 30) {
    const points: (readonly [number, number])[] = [];
    for (let lat = -57; lat <= 84; lat += 3) points.push(project(lon, lat));
    lines.push(line(points));
  }
  for (let lat = -30; lat <= 60; lat += 30) {
    const points: (readonly [number, number])[] = [];
    for (let lon = -180; lon <= 180; lon += 6) points.push(project(lon, lat));
    lines.push(line(points));
  }
  return lines.join('');
}

/** The two views: the whole world, and Europe, where most of a European house's traffic is. */
export const MAP_VIEWS = {
  world: [0, 0, MAP_WIDTH, MAP_HEIGHT],
  europe: [400, 20, 300, 130],
} as const;
