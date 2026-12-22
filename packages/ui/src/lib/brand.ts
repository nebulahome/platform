/**
 * A brand's own colour, known only at run time: an integration's, from its bundle.
 */
import type { CSSProperties } from 'react';

/**
 * The colour as the variable `.brand-hue` mixes `--hue` from.
 *
 * @param tint - Any CSS colour.
 * @returns The style that sets it, for an element with the class.
 */
export function brandOf(tint: string): CSSProperties {
  return { ['--brand' as string]: tint };
}
