/**
 * A card that grows or shrinks to what it shows next, instead of jumping.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

import { playMotion } from '@nebulahome/ui';

/** How long the card takes to reach its next height, in milliseconds. */
const GROW_MS = 520;

/** A change smaller than this, in pixels, is nothing to see. */
const SLIGHT_PX = 4;

/**
 * Moves an element from the height it had to the one it has, each time what it shows changes.
 *
 * @param view - What it shows now; nothing moves while it is undefined.
 * @returns The ref to put on the card.
 */
export function useCardHeight(view: string | undefined): RefObject<HTMLDivElement | null> {
  const card = useRef<HTMLDivElement>(null);
  const height = useRef<number | null>(null);

  useLayoutEffect(() => {
    const element = card.current;

    if (view === undefined || element === null) {
      height.current = null;

      return undefined;
    }

    const from = height.current;
    const to = element.offsetHeight;

    if (from !== null && Math.abs(from - to) > SLIGHT_PX) {
      playMotion(
        element,
        [
          { height: `${String(from)}px`, overflow: 'hidden' },
          { height: `${String(to)}px`, overflow: 'hidden' },
        ],
        { duration: GROW_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }

    height.current = to;

    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    // What it shows may grow by itself - a fold opened, an error: the next move starts from there.
    const watch = new ResizeObserver(() => {
      if (element.getAnimations().length === 0) {
        height.current = element.offsetHeight;
      }
    });

    watch.observe(element);

    return () => {
      watch.disconnect();
    };
  }, [view]);

  return card;
}
