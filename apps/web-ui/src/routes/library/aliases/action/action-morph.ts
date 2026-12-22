/**
 * An action's block becoming the start card of its tree, and that card going back into the block:
 * one thing that grows and shrinks, with the rest of the tree popping in round it.
 *
 * The flow stays drawn under the tree, hidden, so it is there to go back into exactly as it was
 * left. Nothing moves with reduced motion, nor when there is no block to grow from: an address
 * opened, the browser's own Back.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';

import { playMotion } from '@nebulahome/ui';

/** The motion's easing. */
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** How long the block takes to become the card, or the card the block. */
const MORPH_MS = 480;

/** How long a block of the tree takes to pop in, how far apart, and how many wait their turn. */
const POP_MS = 420;
const POP_GAP_MS = 40;
const POP_MOST = 8;

/** The start card in the tree, and what it stands in. */
const START = '.react-flow__node-start > div';
const OTHERS =
  '.react-flow__node:not(.react-flow__node-start, .react-flow__node-lines) > *, .react-flow__node-lines';

/** What moves between the two. */
export type ActionMorph = {
  /** Remembers the block an action opens from. */
  readonly leaveFlow: (part: string, action: string) => void;

  /** Grows the start card out of that block, once the tree stands. */
  readonly enterTree: () => void;

  /** Remembers the start card, as its tree is left. */
  readonly leaveTree: () => void;
};

/**
 * The block of an action in the flow; the place of one just added is that of the Add it replaced.
 *
 * @param flow - The flow.
 * @param part - The value it is of.
 * @param action - Its id.
 * @returns The block, or undefined.
 */
function blockOf(flow: HTMLElement | null, part: string, action: string): Element | undefined {
  return (
    flow?.querySelector(`[data-action="${CSS.escape(part)}/${CSS.escape(action)}"]`) ?? undefined
  );
}

/**
 * Moves an element from where another was to where it stands.
 *
 * @param element - The element.
 * @param from - The other's box.
 */
function growFrom(element: HTMLElement, from: DOMRect): void {
  const box = element.getBoundingClientRect();

  if (box.width === 0 || from.width === 0) {
    return;
  }

  // What it is drawn at, inside a tree that is zoomed: its own pixels are not the screen's.
  const zoom = box.width / Math.max(1, element.offsetWidth);

  playMotion(
    element,
    [
      {
        transformOrigin: '0 0',
        transform: `translate(${String((from.left - box.left) / zoom)}px, ${String((from.top - box.top) / zoom)}px) scale(${String(from.width / box.width)}, ${String(from.height / box.height)})`,
        opacity: 0.2,
      },
      { opacity: 1, offset: 0.4 },
      { transformOrigin: '0 0', transform: 'none', opacity: 1 },
    ],
    { duration: MORPH_MS, easing: EASE },
  );
}

/**
 * Moves between the flow and an action's tree.
 *
 * @param flow - The flow's element.
 * @param tree - The tree's.
 * @param open - The action open, as its address names it; null over the flow.
 * @returns What the page calls on the way.
 */
export function useActionMorph(
  flow: RefObject<HTMLElement | null>,
  tree: RefObject<HTMLElement | null>,
  open: { readonly part: string; readonly action: string } | null,
): ActionMorph {
  const from = useRef<DOMRect | null>(null);
  const last = useRef(open);
  const isOpen = open !== null;

  // Back on the flow, before it is painted: the card it left goes into the block it came from.
  useLayoutEffect(() => {
    const before = last.current;

    last.current = open;

    if (isOpen || before === null) {
      return;
    }

    const box = from.current;
    const block = blockOf(flow.current, before.part, before.action);

    from.current = null;

    if (flow.current !== null) {
      playMotion(flow.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease' });
    }

    if (box !== null && block instanceof HTMLElement) {
      growFrom(block, box);
    }
    // Only as the tree is left: what is written meanwhile moves nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const leaveFlow = useCallback(
    (part: string, action: string): void => {
      from.current =
        blockOf(flow.current, part, action)?.getBoundingClientRect() ??
        document.activeElement?.getBoundingClientRect() ??
        null;
    },
    [flow],
  );
  const enterTree = useCallback((): void => {
    const box = from.current;

    from.current = null;

    // The tree is in view from the next frame on.
    requestAnimationFrame(() => {
      const stage = tree.current;
      const card = stage?.querySelector<HTMLElement>(START);

      if (stage === null || box === null || card === null || card === undefined) {
        return;
      }

      growFrom(card, box);

      [...stage.querySelectorAll<HTMLElement>(OTHERS)].forEach((element, index) => {
        playMotion(
          element,
          [
            { opacity: 0, translate: '0 10px' },
            { opacity: 1, translate: '0 0' },
          ],
          {
            duration: POP_MS,
            delay: MORPH_MS / 3 + Math.min(index, POP_MOST) * POP_GAP_MS,
            easing: EASE,
            fill: 'backwards',
          },
        );
      });
    });
  }, [tree]);
  const leaveTree = useCallback((): void => {
    from.current = tree.current?.querySelector(START)?.getBoundingClientRect() ?? null;
  }, [tree]);

  return useMemo(() => ({ leaveFlow, enterTree, leaveTree }), [leaveFlow, enterTree, leaveTree]);
}
