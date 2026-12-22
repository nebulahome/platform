/**
 * Rows that change place glide there: the pinned pages, on the sidebar and in their list.
 *
 * A row says which it is with `data-glide`. After the order changes each one plays from where it was
 * seen last to where it is now, mid-way moves included, and a new one fades in. Anything else that
 * moves the rows - a list read, a fold opening - only has them measured again, so nothing slides
 * about as a page loads.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

import { playMotion } from '@nebulahome/ui';

/** How a row moves: the length and the curve of the sidebar's own motion. */
export const GLIDE: KeyframeAnimationOptions = {
  duration: 220,
  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
};

/**
 * Glides the rows of a box to their new places when their order changes.
 *
 * @param box - What holds the rows, positioned: their places are measured from it.
 * @param order - The order: the rows glide when it is another one than at the last render.
 * @param held - The row a pointer holds, which follows it instead.
 */
export function useGlide(
  box: RefObject<HTMLElement | null>,
  order: readonly string[],
  held?: string,
): void {
  const last = useRef<{ order: readonly string[]; places: Map<string, number> } | null>(null);

  useLayoutEffect(() => {
    const before = last.current;
    const places = new Map<string, number>();

    for (const row of box.current?.querySelectorAll<HTMLElement>('[data-glide]') ?? []) {
      const id = row.dataset['glide'] ?? '';
      const now = row.offsetTop;
      const was = before?.places.get(id);

      places.set(id, now);

      if (before === null || before.order === order || id === held) {
        continue;
      }

      if (was === undefined) {
        playMotion(
          row,
          [
            { opacity: 0, transform: 'translateY(-6px)' },
            { opacity: 1, transform: 'none' },
          ],
          GLIDE,
        );
      } else if (was !== now) {
        // Still moving, it goes on from where it is seen.
        const seen = new DOMMatrixReadOnly(getComputedStyle(row).transform).m42;

        for (const animation of row.getAnimations()) {
          animation.cancel();
        }

        playMotion(
          row,
          [{ transform: `translateY(${String(was + seen - now)}px)` }, { transform: 'none' }],
          GLIDE,
        );
      }
    }

    last.current = { order, places };
  });
}
