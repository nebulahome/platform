/**
 * One movement for an island that changes what it holds: it resizes from its right edge, what
 * stays slides to its new place, what leaves fades out from a copy, what arrives comes in one
 * after another (round 11, the actions island).
 *
 * React has already changed the island by the time anything can be measured, so the island is
 * measured after every change and the next change is played from that record. Places are kept as
 * distances from the island's right edge, which is where it is pinned: layout values, so neither
 * the island's own width animation nor the slides upset the record.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

import { isMotionReduced, playMotion } from '@nebulahome/ui';

/** How long the island and what stays take. */
const MOVE_MS = 380;

/** The easing of the island and of what stays or arrives. */
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** One item as last measured. */
type Place = {
  /** From the island's right padding edge to the item's right edge. */
  readonly right: number;
  readonly top: number;

  /** A copy, to fade out if it leaves. */
  readonly copy: HTMLElement;
};

/** The island as last measured. */
type Record = { readonly width: number; readonly places: Map<HTMLElement, Place> };

/**
 * The island's items: its children, and the children of a group marked `data-island-group`.
 *
 * @param island - The island.
 * @returns The items shown.
 */
export function islandItems(island: HTMLElement): HTMLElement[] {
  return [...island.children]
    .flatMap((child) =>
      child instanceof HTMLElement && child.dataset['islandGroup'] !== undefined
        ? [...child.children]
        : [child],
    )
    .filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement &&
        child.dataset['islandGhost'] === undefined &&
        child.offsetWidth > 0,
    );
}

/**
 * The width the island settles at, read from its items' layout rather than its own box, which may
 * be in the middle of an animation.
 *
 * @param island - The island.
 * @returns The width, borders included.
 */
export function settledWidth(island: HTMLElement): number {
  const items = islandItems(island);
  const style = getComputedStyle(island);
  const edges =
    Number.parseFloat(style.paddingLeft) +
    Number.parseFloat(style.paddingRight) +
    Number.parseFloat(style.borderLeftWidth) +
    Number.parseFloat(style.borderRightWidth);
  const first = items[0];
  const last = items.at(-1);

  return first === undefined || last === undefined
    ? island.offsetWidth
    : last.offsetLeft + last.offsetWidth - first.offsetLeft + edges;
}

/**
 * Measures the island.
 *
 * @param island - The island.
 * @returns The record.
 */
function measure(island: HTMLElement): Record {
  const places = new Map<HTMLElement, Place>();
  const inner = island.clientWidth;

  for (const item of islandItems(island)) {
    const copy = item.cloneNode(true) as HTMLElement;

    copy.removeAttribute('id');
    places.set(item, {
      right: inner - (item.offsetLeft + item.offsetWidth),
      top: item.offsetTop,
      copy,
    });
  }

  return { width: settledWidth(island), places };
}

/**
 * Plays the island's change from what it was to what it is.
 *
 * @param island - The island.
 * @param before - What it was.
 * @returns The animations started.
 */
function play(island: HTMLElement, before: Record): Animation[] {
  const started: Animation[] = [];
  const inner = island.clientWidth;
  const now = islandItems(island);
  let entering = 0;

  /**
   * Keeps an animation, when one started.
   *
   * @param animation - The animation, or null under reduced motion.
   */
  const keep = (animation: Animation | null): void => {
    if (animation !== null) {
      started.push(animation);
    }
  };

  for (const item of now) {
    const was = before.places.get(item);

    if (was === undefined) {
      keep(
        playMotion(
          item,
          [
            { opacity: 0, transform: 'translateX(-6px) scale(0.9)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 300, delay: 110 + entering * 40, easing: EASE_OUT, fill: 'backwards' },
        ),
      );
      entering += 1;
      continue;
    }

    const dx = inner - (item.offsetLeft + item.offsetWidth) - was.right;

    if (Math.abs(dx) > 0.5) {
      keep(
        playMotion(item, [{ transform: `translateX(${String(dx)}px)` }, { transform: 'none' }], {
          duration: MOVE_MS,
          easing: EASE_OUT,
        }),
      );
    }
  }

  for (const [item, was] of before.places) {
    if (now.includes(item)) {
      continue;
    }

    const ghost = was.copy;

    ghost.dataset['islandGhost'] = '';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.style.position = 'absolute';
    ghost.style.margin = '0';
    ghost.style.pointerEvents = 'none';
    ghost.style.right = `${String(was.right)}px`;
    ghost.style.top = `${String(was.top)}px`;
    island.append(ghost);

    const fade = playMotion(
      ghost,
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateX(8px) scale(0.92)' },
      ],
      { duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
    );

    if (fade === null) {
      ghost.remove();
    } else {
      /** Takes the copy away once it has faded. */
      fade.onfinish = fade.oncancel = () => {
        ghost.remove();
      };
      started.push(fade);
    }
  }

  const width = settledWidth(island);

  if (Math.abs(width - before.width) > 0.5) {
    island.style.overflow = 'hidden';

    const grow = playMotion(
      island,
      [{ width: `${String(before.width)}px` }, { width: `${String(width)}px` }],
      { duration: MOVE_MS, easing: EASE_OUT },
    );

    if (grow === null) {
      island.style.overflow = '';
    } else {
      /** Lets the island show what overflows again. */
      grow.onfinish = grow.oncancel = () => {
        island.style.overflow = '';
      };
      started.push(grow);
    }
  }

  return started;
}

/**
 * Animates an island each time `state` changes; any other change of what it holds (a label
 * folding to an icon when there is no room) is not animated.
 *
 * @param island - The island.
 * @param state - What its contents follow; a new value plays the change.
 */
export function useIslandFlip(island: RefObject<HTMLElement | null>, state: string): void {
  const record = useRef<Record | null>(null);
  const shown = useRef(state);
  const running = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    const element = island.current;

    if (element === null) {
      return;
    }

    if (shown.current !== state && record.current !== null && !isMotionReduced()) {
      for (const animation of running.current) {
        animation.cancel();
      }

      running.current = play(element, record.current);
    }

    shown.current = state;
    record.current = measure(element);
  });
}
