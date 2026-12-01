/**
 * The pointer's light on the borders of the kit's surfaces (RULES.md 15.3; the `reveal` class in
 * packages/ui/src/styles.css). One listener for the whole page: on each frame the pointer moved,
 * every `.reveal` within the radius gets the pointer in its own coordinates and switches its ring
 * on, every other one switches it off.
 *
 * It does nothing without a hovering pointer or under reduced motion, and starts again if either
 * changes. Coordinates are divided by the surface's scale, so a zoomed card or a scaled dialog is
 * lit where the pointer really is.
 */
import { useEffect } from 'react';

import { useMediaQuery } from '@/lib/use-media-query';
import { useReducedMotion } from '@/lib/use-reduced-motion';

/** How far from a surface the pointer lights its border, in pixels (`--reveal-radius`). */
export const REVEAL_RADIUS = 170;

/** A pointer that can hover: a mouse or a pen, not a finger. */
const HOVER_QUERY = '(hover: hover)';

/**
 * Lights or darkens every surface for a pointer at a point.
 *
 * @param root - Where the surfaces are.
 * @param x - The pointer's x in the window, or null when it is gone.
 * @param y - The pointer's y in the window.
 */
export function lightSurfaces(root: ParentNode, x: number | null, y: number): void {
  for (const element of root.querySelectorAll<HTMLElement>('.reveal')) {
    if (x === null) {
      element.style.setProperty('--reveal-on', '0');
      continue;
    }

    const box = element.getBoundingClientRect();
    const dx = Math.max(box.left - x, 0, x - box.right);
    const dy = Math.max(box.top - y, 0, y - box.bottom);
    const isNear = Math.hypot(dx, dy) < REVEAL_RADIUS;

    element.style.setProperty('--reveal-on', isNear ? '1' : '0');

    if (isNear) {
      // The scale of a zoomed or scaled surface: its drawn width over its laid-out width.
      const scale = element.offsetWidth > 0 ? box.width / element.offsetWidth : 1;

      element.style.setProperty('--reveal-x', `${((x - box.left) / scale).toFixed(1)}px`);
      element.style.setProperty('--reveal-y', `${((y - box.top) / scale).toFixed(1)}px`);
    }
  }
}

/** Follows the pointer and lights the borders near it; mounted once per page frame. */
export function useRevealHighlight(): void {
  const isReduced = useReducedMotion();
  const canHover = useMediaQuery(HOVER_QUERY);

  useEffect(() => {
    if (isReduced || !canHover) {
      return undefined;
    }

    let x: number | null = null;
    let y = 0;
    let frame = 0;

    /** Paints the frame the pointer asked for. */
    const paint = (): void => {
      frame = 0;
      lightSurfaces(document, x, y);
    };

    /** Asks for a frame, unless one is already coming. */
    const queue = (): void => {
      if (frame === 0) {
        frame = requestAnimationFrame(paint);
      }
    };

    /**
     * Follows the pointer.
     *
     * @param event - Where it moved.
     */
    const onMove = (event: PointerEvent): void => {
      x = event.clientX;
      y = event.clientY;
      queue();
    };

    /** Darkens everything: the pointer left the page, or the page was hidden. */
    const onGone = (): void => {
      x = null;
      queue();
    };

    /** Darkens everything when the page is hidden. */
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        onGone();
      }
    };

    document.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onGone);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onGone);
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAnimationFrame(frame);
      lightSurfaces(document, null, 0);
    };
  }, [isReduced, canHover]);
}
