/**
 * Whether motion is to be left out, as the theme decides it: `data-motion` on the root is a choice
 * made in the interface, and the system's preference counts only when no choice was made. The
 * kit's animations played from script (`element.animate`) ask this first; the ones in CSS are
 * covered by the stylesheet's own reduced-motion rules.
 */

/**
 * Whether motion is reduced.
 *
 * @returns True when the person asked for less motion, here or in their system.
 */
export function isMotionReduced(): boolean {
  const motion = globalThis.document.documentElement.dataset['motion'];

  return (
    motion === 'reduced' ||
    (motion !== 'full' &&
      typeof globalThis.matchMedia === 'function' &&
      globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches)
  );
}

/**
 * Plays an animation from script, unless motion is reduced or the element cannot animate (a
 * test's DOM).
 *
 * @param element - What moves.
 * @param keyframes - From where to where.
 * @param options - How long, how, from when.
 * @returns The animation, or null when nothing played.
 */
export function playMotion(
  element: Element,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
): Animation | null {
  if (isMotionReduced() || typeof element.animate !== 'function') {
    return null;
  }

  return element.animate(keyframes, options);
}
