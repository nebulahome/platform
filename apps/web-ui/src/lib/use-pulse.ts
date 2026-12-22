/**
 * Which tile of a page rings: the one just made, saved or started. The ring plays once and is
 * cleared after it, so the next change to the same one plays it again.
 */
import { useEffect, useState } from 'react';

/** How long the kit's ring plays, and a little more. */
const RING_MS = 950;

/**
 * Keeps which tile rings.
 *
 * @param ms - How long its ring plays, for a page that slows it down.
 * @returns The id of the one ringing, null for none, and what makes one ring.
 */
export function usePulse(
  ms = RING_MS,
): readonly [pulsed: string | null, pulse: (id: string | null) => void] {
  const [pulsed, setPulsed] = useState<string | null>(null);

  useEffect(() => {
    if (pulsed === null) {
      return undefined;
    }

    const timer = globalThis.setTimeout(() => {
      setPulsed(null);
    }, ms);

    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [pulsed, ms]);

  return [pulsed, setPulsed];
}
