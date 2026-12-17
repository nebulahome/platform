/**
 * The Areas page's tiles and floors moving into their new places when the page is drawn again - a
 * search narrowing it, a room added, moved or dragged - rather than jumping there: each element
 * marked `data-flip` that moved more than a pixel slides from where it was (FLIP), and each new
 * one fades up 10 px. The first time anything appears, the new ones come one after another.
 *
 * Measured in a layout effect after every render, relative to the container so a scroll between
 * two renders moves nothing; played with the Web Animations API, and not at all under reduced
 * motion (`playMotion`).
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

import { playMotion } from '@nebulahome/ui';

/** The curve every move of the page follows. */
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** How long a new element takes to arrive. */
const ARRIVE_MS = 380;

/** How long apart the first ones arrive, and after how many they stop waiting longer. */
const STAGGER_MS = 30;
const STAGGER_MAX = 16;

/** Where an element was, relative to the container. */
type Place = { readonly left: number; readonly top: number };

/**
 * Slides what moved and fades in what is new, after each render.
 *
 * @param container - What holds the `data-flip` elements.
 * @param moveMs - How long a move takes: 360 ms, 220 ms while a room is dragged.
 */
export function useFlip(container: RefObject<HTMLElement | null>, moveMs: number): void {
  const places = useRef<Map<string, Place> | null>(null);

  useLayoutEffect(() => {
    const root = container.current;

    if (root === null) {
      return;
    }

    const origin = root.getBoundingClientRect();
    const before = places.current;
    const after = new Map<string, Place>();
    let arrivals = 0;

    for (const element of root.querySelectorAll<HTMLElement>('[data-flip]')) {
      const key = element.dataset['flip'] ?? '';
      const box = element.getBoundingClientRect();
      const place = { left: box.left - origin.left, top: box.top - origin.top };
      const was = before?.get(key);

      after.set(key, place);

      if (was === undefined) {
        // The first time anything shows, the new ones come one after another.
        const wait = before === null || before.size === 0 ? Math.min(arrivals, STAGGER_MAX) : 0;

        arrivals += 1;
        playMotion(
          element,
          [
            { opacity: 0, transform: 'translateY(10px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: ARRIVE_MS, easing: EASE, delay: wait * STAGGER_MS, fill: 'backwards' },
        );
      } else {
        const dx = was.left - place.left;
        const dy = was.top - place.top;

        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          playMotion(
            element,
            [{ transform: `translate(${String(dx)}px, ${String(dy)}px)` }, { transform: 'none' }],
            { duration: moveMs, easing: EASE },
          );
        }
      }
    }

    // shortcut: places measured at the last render; a window resized between two renders
    // slides the tiles once from their old places - measure on resize if that ever shows.
    places.current = after;
  });
}
