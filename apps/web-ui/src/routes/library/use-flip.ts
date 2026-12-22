/**
 * A library page's tiles moving into their new places when the page is drawn again - a search
 * narrowing it, a tile added, moved or dragged - rather than jumping there: each element marked
 * `data-flip` that moved more than a pixel slides from where it was (FLIP), and each new one fades
 * up 10 px. The first time anything appears, the new ones come one after another. Shared by the
 * Areas page (its floors and rooms) and the Tags page (its tiles).
 *
 * Measured in a layout effect after every render, as layout offsets within the container: no
 * transform counts, so a tile lifted under the pointer, or one still sliding or arriving, is
 * measured where it stands. A slide still running when the page is drawn again is taken up from
 * where it has got to, not restarted from a stale place (adding a room re-renders the page several
 * times as the house, the devices and the entities are read again). A tile inside a floor that
 * slid moves only by its own share, as on the board, and the slides add to the tile's own lift.
 * Played with the Web Animations API, and not at all under reduced motion (`playMotion`).
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

import { playMotion } from '@nebulahome/ui';

/** The curve every move of the page follows. */
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** How long a new element takes to arrive. */
const ARRIVE_MS = 380;

/** How long apart the first ones arrive, and after how many they stop waiting longer. */
const STAGGER_MS = 30;
const STAGGER_MAX = 16;

/** Where an element is laid out, relative to the container. */
type Place = { readonly left: number; readonly top: number };

/** What happened to an element this render: new, or how far it slid (x, y). */
type Shift = 'new' | readonly [number, number];

/**
 * Where an element is laid out in the document, transforms left out: the offsets up its chain
 * of positioned ancestors, which neither scrolling nor transforms change.
 *
 * @param element - The element.
 * @returns Its place.
 */
function documentPlace(element: HTMLElement): Place {
  let left = 0;
  let top = 0;
  let at: Element | null = element;

  while (at instanceof HTMLElement) {
    left += at.offsetLeft;
    top += at.offsetTop;
    at = at.offsetParent;
  }

  return { left, top };
}

/**
 * How far an element should slide from: where it was, plus where a slide still running had got
 * it, less where it is now and less the share its floor slides already.
 *
 * @param was - Where it was laid out at the last render.
 * @param now - Where it is laid out now.
 * @param running - How far a slide still running had it from its place.
 * @param parent - How far the element it sits in slides.
 * @returns The offset to slide from.
 */
export function slideFrom(
  was: Place,
  now: Place,
  running: readonly [number, number],
  parent: readonly [number, number],
): readonly [number, number] {
  return [was.left - now.left + running[0] - parent[0], was.top - now.top + running[1] - parent[1]];
}

/**
 * Where every marked element stands in a container.
 *
 * @param root - The container.
 * @returns The places, by mark.
 */
function placesIn(root: HTMLElement): Map<string, Place> {
  const origin = documentPlace(root);

  return new Map(
    [...root.querySelectorAll<HTMLElement>('[data-flip]')].map((element) => {
      const own = documentPlace(element);

      return [
        element.dataset['flip'] ?? '',
        { left: own.left - origin.left, top: own.top - origin.top },
      ];
    }),
  );
}

/**
 * Slides what moved and fades in what is new, after each render.
 *
 * @param container - What holds the `data-flip` elements.
 * @param moveMs - How long a move takes (the Areas page: 360 ms, 220 ms while a room is dragged).
 */
export function useFlip(container: RefObject<HTMLElement | null>, moveMs: number): void {
  const places = useRef<Map<string, Place> | null>(null);
  const slides = useRef(new WeakMap<Element, Animation>());

  useLayoutEffect(() => {
    const root = container.current;

    if (root === null) {
      return;
    }

    const before = places.current;
    const origin = documentPlace(root);
    const after = new Map<string, Place>();
    const shifts = new Map<Element, Shift>();
    const isFirst = before === null || before.size === 0;
    let arrivals = 0;

    for (const element of root.querySelectorAll<HTMLElement>('[data-flip]')) {
      const key = element.dataset['flip'] ?? '';
      const own = documentPlace(element);
      const now = { left: own.left - origin.left, top: own.top - origin.top };
      const was = before?.get(key);
      const parent = element.parentElement?.closest('[data-flip]');
      const parentShift = parent === null || parent === undefined ? undefined : shifts.get(parent);

      after.set(key, now);

      if (was === undefined) {
        shifts.set(element, 'new');

        // Inside a floor that is itself arriving, the floor's arrival carries it.
        if ((parentShift === 'new' && !isFirst) || element.offsetWidth === 0) {
          continue;
        }

        const wait = isFirst ? Math.min(arrivals, STAGGER_MAX) : 0;

        arrivals += 1;
        playMotion(
          element,
          [
            { opacity: 0, transform: 'translateY(10px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: ARRIVE_MS, easing: EASE, delay: wait * STAGGER_MS, fill: 'backwards' },
        );
        continue;
      }

      // A slide still running: where it has the element now, then it stops for the new one.
      const slide = slides.current.get(element);
      let running: readonly [number, number] = [0, 0];

      if (slide?.playState === 'running') {
        const moving = element.getBoundingClientRect();

        slide.cancel();

        const still = element.getBoundingClientRect();

        running = [moving.left - still.left, moving.top - still.top];
      }

      const [dx, dy] = slideFrom(
        was,
        now,
        running,
        parentShift === undefined || parentShift === 'new' ? [0, 0] : parentShift,
      );

      // The floor's whole slide, for the tiles inside it.
      shifts.set(element, [was.left - now.left + running[0], was.top - now.top + running[1]]);

      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        const played = playMotion(
          element,
          [{ transform: `translate(${String(dx)}px, ${String(dy)}px)` }, { transform: 'none' }],
          // Added to the element's own transform, so a tile lifted under the pointer stays lifted.
          { duration: moveMs, easing: EASE, composite: 'add' },
        );

        if (played !== null) {
          slides.current.set(element, played);
        }
      }
    }

    // shortcut: places measured at the last render; a window resized between two renders
    // slides the tiles once from their old places - measure on resize if that ever shows.
    places.current = after;
  });

  // A row that folds or opens (`Collapse`) moves what is under it by itself, between two renders:
  // the places are taken anew as it ends, or the next render would slide from where they were.
  useEffect(() => {
    const root = container.current;

    if (root === null) {
      return undefined;
    }

    /**
     * Takes the places anew, moving nothing.
     *
     * @param event - A transition that ended somewhere inside.
     */
    const onEnd = (event: TransitionEvent): void => {
      if (event.propertyName === 'grid-template-rows') {
        places.current = placesIn(root);
      }
    };

    root.addEventListener('transitionend', onEnd);

    return () => {
      root.removeEventListener('transitionend', onEnd);
    };
  }, [container]);
}
