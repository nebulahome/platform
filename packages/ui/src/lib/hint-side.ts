/**
 * Which side a bubble opens on: above what it hangs off, unless whatever clips it leaves too little
 * room there. Shared by the hint and the tooltip.
 */
/** Which side the bubble opens towards. */
export type HintSide = 'top' | 'bottom';

/** How much room the bubble needs above the button before it gives up and opens downward. */
const ROOM_NEEDED = 150;

/**
 * Finds the top edge of whatever would clip the bubble.
 *
 * @param element - The button the bubble hangs off.
 * @returns The distance from the top of the window to the first ancestor that clips its
 * overflow, or zero when nothing does and the window is the only limit.
 */
function clippingTop(element: HTMLElement): number {
  for (let node = element.parentElement; node !== null; node = node.parentElement) {
    if (globalThis.getComputedStyle(node).overflowY !== 'visible') {
      return node.getBoundingClientRect().top;
    }
  }

  return 0;
}

/**
 * Says which side of an element a bubble has room on.
 *
 * @param element - What the bubble hangs off.
 * @returns `top`, unless what clips it leaves no room above.
 */
export function hintSide(element: HTMLElement | null): HintSide {
  const room =
    element === null
      ? Number.POSITIVE_INFINITY
      : element.getBoundingClientRect().top - clippingTop(element);

  return room < ROOM_NEEDED ? 'bottom' : 'top';
}
