/**
 * The keys of a scene's grid, besides those every editor has: the arrows, Home and End move the
 * focus over the blocks in sight, Space chooses the one in focus together with others, Ctrl or ⌘
 * with A chooses its whole row. The arrows go by where the blocks stand, whatever the columns.
 */
import { useEffect, useRef, type RefObject } from 'react';

/** What the keys do. */
export type GridKeys = {
  /** Adds a block to those chosen, or takes it out. */
  readonly onToggle: (id: string) => void;

  /** Chooses the row of a block; of the open one when the focus is on none. */
  readonly onPickRow: (id: string | null) => void;
};

/** Where a block's button stands. */
type Box = Pick<DOMRect, 'left' | 'top'>;

/**
 * The block a key goes to from another.
 *
 * @param key - The key.
 * @param boxes - Where every block in sight stands, in order.
 * @param from - The one in focus.
 * @returns Its place in the list; null for a key that goes nowhere from there.
 */
export function nextOf(key: string, boxes: readonly Box[], from: number): number | null {
  const start = boxes[from];

  if (start === undefined) {
    return null;
  }

  switch (key) {
    case 'ArrowRight': {
      return from + 1 < boxes.length ? from + 1 : null;
    }
    case 'ArrowLeft': {
      return from > 0 ? from - 1 : null;
    }
    case 'Home': {
      return 0;
    }
    case 'End': {
      return boxes.length - 1;
    }
    case 'ArrowDown':
    case 'ArrowUp': {
      const side = key === 'ArrowDown' ? 1 : -1;
      let best: { readonly index: number; readonly line: number; readonly across: number } | null =
        null;

      // The nearest line that way, and on it the block nearest across.
      boxes.forEach((box, index) => {
        const line = (box.top - start.top) * side;
        const across = Math.abs(box.left - start.left);

        if (
          line > 1 &&
          (best === null || line < best.line - 1 || (line < best.line + 1 && across < best.across))
        ) {
          best = { index, line, across };
        }
      });

      return (best as { readonly index: number } | null)?.index ?? null;
    }
    default: {
      return null;
    }
  }
}

/**
 * Listens for the grid's keys.
 *
 * @param container - What holds the blocks, each in a `data-cell` element.
 * @param keys - What they do.
 */
export function useGridKeys(container: RefObject<HTMLElement | null>, keys: GridKeys): void {
  const latest = useRef(keys);

  useEffect(() => {
    latest.current = keys;
  });

  useEffect(() => {
    const root = container.current;

    if (root === null) {
      return undefined;
    }

    /**
     * The blocks in sight - a folded row's are not - each with its button.
     *
     * @returns The buttons, in order.
     */
    const buttons = (): HTMLButtonElement[] =>
      [...root.querySelectorAll<HTMLButtonElement>('[data-cell] .block-node')].filter(
        (button) => button.closest('[inert]') === null,
      );

    /**
     * Acts on a key pressed on a block.
     *
     * @param event - The key.
     */
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      const button = target?.closest<HTMLButtonElement>('.block-node') ?? null;
      const id = button?.closest<HTMLElement>('[data-cell]')?.dataset['cell'] ?? null;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        const isElsewhere =
          target?.closest('input, textarea, select, [contenteditable="true"], dialog') !== null ||
          document.querySelector('dialog[open], [role="menu"]') !== null ||
          root.closest('[inert]') !== null;

        if (!isElsewhere) {
          event.preventDefault();
          latest.current.onPickRow(id);
        }

        return;
      }

      if (button === null || id === null || !root.contains(button) || event.altKey) {
        return;
      }

      if (event.key === ' ') {
        // The button would open the block as the key comes up.
        event.preventDefault();
        latest.current.onToggle(id);

        return;
      }

      const all = buttons();
      const next = nextOf(
        event.key,
        all.map((each) => each.getBoundingClientRect()),
        all.indexOf(button),
      );

      if (next !== null) {
        event.preventDefault();
        all[next]?.focus();
        all[next]?.closest('[data-cell]')?.scrollIntoView({ block: 'nearest' });
      }
    };

    /**
     * Keeps Space from opening the block as it comes up, as Firefox does.
     *
     * @param event - The key.
     */
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key === ' ' && event.target instanceof Element && root.contains(event.target)) {
        if (event.target.classList.contains('block-node')) {
          event.preventDefault();
        }
      }
    };

    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onKeyUp);

    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('keyup', onKeyUp);
    };
  }, [container]);
}
