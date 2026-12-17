/**
 * Zooming a Leaflet map with the wheel as one smooth movement.
 *
 * Leaflet's own wheel zoom gathers the wheel for a moment and then jumps a step, each step an
 * animation of its own, so a turn of the wheel reads as a few jerks. Here the zoom eases towards
 * where the wheel has asked so far, a little each frame, about the point under the pointer. It
 * moves the map the way Leaflet's pinch zoom does - `_move` frames between `_moveStart` and
 * `_moveEnd`, marked as a pinch so the tiles and the ring are only scaled - which are private
 * to Leaflet: 1.9 has them, and they are named here in one type. Where the zoom crosses a whole
 * level the movement is ended and begun again: the tiles of that level are asked for, so the
 * edges fill in while the map zooms out, and the ring is drawn again, so its line stays thin.
 */
import L from 'leaflet';

/* eslint-disable @typescript-eslint/naming-convention -- Leaflet's own private names */
/** The map's private moves its pinch zoom uses (Leaflet 1.9). */
type MapMoves = {
  _stop: () => void;
  _moveStart: (isZoomChanged: boolean, isMoveStartQuiet: boolean) => void;
  _move: (centre: L.LatLng, zoom: number, data?: { readonly pinch: boolean }) => void;
  _moveEnd: (isZoomChanged: boolean) => void;
};
/* eslint-enable @typescript-eslint/naming-convention */

/** How many pixels of wheel make one zoom level: a notch of a mouse wheel is half a level. */
const WHEEL_PIXELS_PER_LEVEL = 200;

/** How far each frame goes of what is left to the zoom asked for. */
const EASE_SHARE = 0.2;

/** How close to the zoom asked for is there. */
const SETTLED = 0.002;

/** Pixels in a line, for a wheel that counts in lines. */
const LINE_PIXELS = 16;

/**
 * Turns a wheel event into pixels, up being positive (zooming in).
 *
 * @param event - The wheel.
 * @returns The pixels.
 */
function wheelPixels(event: WheelEvent): number {
  const scale =
    event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? LINE_PIXELS
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? window.innerHeight
        : 1;

  return -event.deltaY * scale;
}

/**
 * The zoom a wheel event asks for, from the zoom asked for so far.
 *
 * @param goal - The zoom asked for so far.
 * @param pixels - The wheel, in pixels, up positive.
 * @param range - The map's lowest and highest zoom.
 * @returns The zoom, in the range.
 */
export function wheelGoal(goal: number, pixels: number, range: readonly [number, number]): number {
  return Math.min(range[1], Math.max(range[0], goal + pixels / WHEEL_PIXELS_PER_LEVEL));
}

/**
 * Zooms the map smoothly with the wheel. Leaflet's own wheel zoom must be off.
 *
 * @param map - The map.
 * @returns A function that stops it.
 */
export function smoothWheelZoom(map: L.Map): () => void {
  const moves = map as unknown as MapMoves;
  const container = map.getContainer();
  let goal = 0;
  let pointer = L.point(0, 0);
  let frame = 0;

  /** Moves one frame of the way, about the pointer, and ends the movement once there. */
  const step = (): void => {
    const zoom = map.getZoom();
    const isThere = Math.abs(goal - zoom) < SETTLED;
    const next = isThere ? goal : zoom + (goal - zoom) * EASE_SHARE;
    // The place under the pointer stays under it, as in Leaflet's zoom about a point.
    const half = map.getSize().divideBy(2);
    const shift = pointer.subtract(half).multiplyBy(1 - 1 / map.getZoomScale(next, zoom));
    const centre = map.containerPointToLatLng(half.add(shift));

    if (isThere) {
      frame = 0;
      // A plain move at the end: the tiles of the new zoom are fetched and the old ones go.
      moves._move(centre, next);
      moves._moveEnd(true);
    } else if (Math.round(next) === Math.round(zoom)) {
      moves._move(centre, next, { pinch: true });
      frame = requestAnimationFrame(step);
    } else {
      moves._move(centre, next);
      moves._moveEnd(true);
      moves._moveStart(true, false);
      frame = requestAnimationFrame(step);
    }
  };

  /**
   * Asks for a zoom further on.
   *
   * @param event - The wheel.
   */
  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();

    if (frame === 0) {
      goal = map.getZoom();
      moves._stop();
      moves._moveStart(true, false);
      frame = requestAnimationFrame(step);
    }

    pointer = map.mouseEventToContainerPoint(event);
    goal = wheelGoal(goal, wheelPixels(event), [map.getMinZoom(), map.getMaxZoom()]);
  };

  container.addEventListener('wheel', onWheel, { passive: false });

  return () => {
    container.removeEventListener('wheel', onWheel);
    cancelAnimationFrame(frame);
  };
}
