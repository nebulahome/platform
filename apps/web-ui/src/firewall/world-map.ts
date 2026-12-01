/**
 * The firewall's world map (HANDOFF_FIREWALL.md §10.1): Natural Earth's countries at 1:50m (public domain), fine
 * enough to zoom into one, in the Equal Earth projection. Made once by ROOT `design/firewall/geo50.py`, with each
 * country's ISO code, its label point, the box of its main land and a point for the states too small to draw.
 */
import WORLD from '@/assets/firewall/world-50m.json';

/** A box of the map: left, top, width, height, in its units. */
export type MapBox = readonly [x: number, y: number, width: number, height: number];

/** One country's outline, in the map's units, where its dot goes and the box of its main land. */
export type MapCountry = {
  readonly code: string;
  readonly d: string;
  readonly cx: number;
  readonly cy: number;
  readonly box: readonly number[];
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

/**
 * The box of a country's main land (Sicily with Italy, not French Guiana with France).
 *
 * @param code - ISO 3166-1 alpha-2.
 * @returns The box, or null for a country drawn as a dot or not at all.
 */
export function boxOf(code: string): MapBox | null {
  const box = BY_CODE.get(code)?.box;
  return box?.length === 4 ? [box[0] ?? 0, box[1] ?? 0, box[2] ?? 0, box[3] ?? 0] : null;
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

/** The whole world. */
export const MAP_WORLD: MapBox = [0, 0, MAP_WIDTH, MAP_HEIGHT];

/** The closest the map comes: a twelfth of the world across. */
export const MIN_VIEW_WIDTH = MAP_WIDTH / 12;

/**
 * A number held between two others.
 *
 * @param value - The number.
 * @param low - The least.
 * @param high - The most.
 * @returns It, held.
 */
function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/**
 * The view around a point: the world's shape, no closer than {@link MIN_VIEW_WIDTH}, never past the world's edges.
 *
 * @param cx - Its centre, across.
 * @param cy - Its centre, down.
 * @param width - How much of the world it shows across.
 * @returns The view.
 */
export function viewAround(cx: number, cy: number, width: number): MapBox {
  const w = clamp(width, MIN_VIEW_WIDTH, MAP_WIDTH);
  const h = (w * MAP_HEIGHT) / MAP_WIDTH;
  return [clamp(cx - w / 2, 0, MAP_WIDTH - w), clamp(cy - h / 2, 0, MAP_HEIGHT - h), w, h];
}

/**
 * Zooms a view about a point of the map, which stays where it is on the screen.
 *
 * @param view - The view.
 * @param factor - Above 1 closer, below 1 farther.
 * @param px - The point, across, in the map's units.
 * @param py - The point, down.
 * @returns The new view.
 */
export function zoomAt(view: MapBox, factor: number, px: number, py: number): MapBox {
  const w = clamp(view[2] / factor, MIN_VIEW_WIDTH, MAP_WIDTH);
  const k = w / view[2];
  const x = px - (px - view[0]) * k;
  const y = py - (py - view[1]) * k;
  return viewAround(x + w / 2, y + (w * MAP_HEIGHT) / MAP_WIDTH / 2, w);
}

/**
 * The view that frames a box with room around it.
 *
 * @param box - The box, a country's main land.
 * @returns The view.
 */
export function fitView(box: MapBox): MapBox {
  const width = Math.max(box[2], (box[3] * MAP_WIDTH) / MAP_HEIGHT) * 1.5;
  return viewAround(box[0] + box[2] / 2, box[1] + box[3] / 2, width);
}
