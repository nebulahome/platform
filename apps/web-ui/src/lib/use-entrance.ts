/**
 * A page's entrance as one number: 0 while it waits, easing out to 1 (HANDOFF_FIREWALL.md §11, board FW-Motion:
 * the numbers count up from zero, 1.1 s after a short wait). With reduced motion it is 1 from the start.
 */
import { useEffect, useState } from 'react';

import { useReducedMotion } from '@/lib/use-reduced-motion';

/**
 * The entrance's progress.
 *
 * @param delayMs - The wait before it starts.
 * @param durationMs - How long it lasts.
 * @returns From 0 to 1, eased out.
 */
export function useEntrance(delayMs = 350, durationMs = 1100): number {
  const isReduced = useReducedMotion();
  const [progress, setProgress] = useState(isReduced ? 1 : 0);

  useEffect(() => {
    if (isReduced) return undefined;
    const start = performance.now() + delayMs;
    let frame = 0;
    /**
     * Moves the entrance on by one frame.
     *
     * @param now - The frame's time.
     */
    const tick = (now: number): void => {
      const share = Math.min(1, Math.max(0, (now - start) / durationMs));
      setProgress(1 - (1 - share) ** 3);
      if (share < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [isReduced, delayMs, durationMs]);

  return isReduced ? 1 : progress;
}
