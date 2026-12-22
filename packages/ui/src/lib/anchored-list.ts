/**
 * Where a list that hangs off a control should sit, and where it should be mounted.
 *
 * Shared by the dropdown, the tag field and the menu, which all open a list under a control they
 * own.
 * The list is `position: fixed`, measured against the control and rendered through a portal,
 * so no ancestor has to make room for it; it opens upward when there is no room below; and it
 * is re-measured while open, because these sit in panels that scroll.
 *
 * The portal goes into the enclosing `<dialog>` when there is one, and only otherwise into the
 * body: a modal dialog makes the rest of the document inert, and a list portalled to the body
 * while one is open would render in the right place and refuse every click.
 */
import { useCallback, useEffect, useState, type RefObject } from 'react';

/** The gap between the control and the list. */
const GAP = 4;

/** The tallest the list is allowed to get before it scrolls on its own, unless asked for more. */
const MAX_LIST_HEIGHT = 240;

/** How little room below the control still counts as room, rather than opening upward. */
const ROOM_NEEDED = 140;

/** Where the list sits, in viewport coordinates. */
export type Placement = {
  /** The left edge, matching the control's. */
  readonly left: number;

  /** The width, matching the control's. */
  readonly width: number;

  /** How tall it may grow before it scrolls. */
  readonly maxHeight: number;

  /** Distance from the top of the viewport, when the list hangs below the control. */
  readonly top?: number;

  /** Distance from the bottom of the viewport, when it opens upward instead. */
  readonly bottom?: number;
};

/**
 * Where a control is, without the scale of its own `transform`.
 *
 * A control opened by a press is still shrinking back from `press-scale` when it is measured: its
 * box as drawn is a few pixels smaller than the one it settles in, and a list placed against that
 * jumps when it is measured again. Scaled about its centre, the centre stays where it is.
 *
 * @param element - The control.
 * @returns Its box at full size, in viewport coordinates.
 */
function settledRect(element: HTMLElement): {
  left: number;
  top: number;
  bottom: number;
  width: number;
} {
  const rect = element.getBoundingClientRect();
  const transform = globalThis.getComputedStyle(element).transform;
  const matrix =
    transform === '' || transform === 'none' ? undefined : new DOMMatrixReadOnly(transform);
  const width = rect.width / (matrix?.a ?? 1);
  const height = rect.height / (matrix?.d ?? 1);
  const centreX = rect.left + rect.width / 2;
  const centreY = rect.top + rect.height / 2;

  return {
    left: centreX - width / 2,
    top: centreY - height / 2,
    bottom: centreY + height / 2,
    width,
  };
}

/**
 * Works out where a list should sit, given where its control is.
 *
 * @param element - The control the list belongs to.
 * @param maxListHeight - The tallest the list may get; a popover is taller than a dropdown.
 * @param roomAbove - Set, the list opens upward whenever it has this much room there, whatever room
 * there is below: a control with something under it that must stay in sight.
 * @returns The placement, in viewport coordinates.
 */
export function placeUnder(
  element: HTMLElement,
  maxListHeight: number = MAX_LIST_HEIGHT,
  roomAbove?: number,
): Placement {
  const rect = settledRect(element);
  const below = globalThis.innerHeight - rect.bottom - GAP;
  const above = rect.top - GAP;
  const opensUpward =
    roomAbove === undefined
      ? below < ROOM_NEEDED && above > below
      : above >= roomAbove || above > below;

  const room = opensUpward ? above : below;

  return {
    left: rect.left,
    width: rect.width,
    maxHeight: Math.max(0, Math.min(maxListHeight, room)),
    ...(opensUpward
      ? { bottom: globalThis.innerHeight - rect.top + GAP }
      : { top: rect.bottom + GAP }),
  };
}

/**
 * Works out where a panel should sit beside its control: to its right, or to its left when the
 * window has no room on the right, its top level with the control's.
 *
 * @param element - The control the panel belongs to.
 * @param width - The panel's width.
 * @param maxHeight - The tallest the panel may get.
 * @returns The placement, in viewport coordinates; the caller keeps it inside the window.
 */
export function placeBeside(element: HTMLElement, width: number, maxHeight: number): Placement {
  const rect = settledRect(element);
  const right = rect.left + rect.width + GAP;
  const fitsRight = right + width <= globalThis.innerWidth;

  return {
    left: fitsRight ? right : rect.left - GAP - width,
    width,
    maxHeight: Math.min(maxHeight, globalThis.innerHeight),
    top: rect.top,
  };
}

/**
 * Where a list should be mounted: the dialog the control is in, or the body.
 *
 * @param element - The control the list belongs to.
 * @returns The element to portal into.
 */
export function hostFor(element: HTMLElement): HTMLElement {
  return element.closest('dialog') ?? globalThis.document.body;
}

/** A list's placement, and the two things that change it. */
export type AnchoredList = {
  /** Where the list sits, or null while it is shut. */
  readonly placement: Placement | null;

  /** Measures against the control and opens. */
  readonly open: () => void;

  /** Shuts. */
  readonly close: () => void;
};

/**
 * Keeps a list placed against its control for as long as it is open.
 *
 * Open means placed: the placement is the open state, as it is in the dropdown, so the two can
 * never disagree. Opening measures once; scrolling or resizing anything measures again.
 *
 * @param anchor - The control the list hangs off.
 * @param maxListHeight - The tallest the list may get; a menu of described choices is taller
 *   than a dropdown.
 * @returns The placement, and how to open and shut the list.
 */
export function useAnchoredPlacement(
  anchor: RefObject<HTMLElement | null>,
  maxListHeight: number = MAX_LIST_HEIGHT,
): AnchoredList {
  const [placement, setPlacement] = useState<Placement | null>(null);
  const isOpen = placement !== null;

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    /** Measures the list against the control again. */
    const follow = (): void => {
      const element = anchor.current;

      if (element !== null) {
        setPlacement(placeUnder(element, maxListHeight));
      }
    };

    // `capture` so a scroll in any ancestor is heard, not only one on the window: these sit in
    // a panel that scrolls, and that scroll event never reaches the window in the bubble phase.
    globalThis.addEventListener('scroll', follow, true);
    globalThis.addEventListener('resize', follow);

    return () => {
      globalThis.removeEventListener('scroll', follow, true);
      globalThis.removeEventListener('resize', follow);
    };
  }, [anchor, isOpen, maxListHeight]);

  const open = useCallback((): void => {
    const element = anchor.current;

    if (element !== null) {
      setPlacement(placeUnder(element, maxListHeight));
    }
  }, [anchor, maxListHeight]);

  const close = useCallback((): void => {
    setPlacement(null);
  }, []);

  return { placement, open, close };
}
