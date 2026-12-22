/**
 * Moving a pinned page in its list: dragged by its grip, with a mouse or a finger, or stepped with
 * the arrow keys on it.
 *
 * The order changes as the row passes the others, so the sidebar beside the page follows the hand;
 * Escape puts the row back where it was. The rows are all as tall as each other, so a place is a
 * number of steps down the list.
 */
import { useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';

import { playMotion } from '@nebulahome/ui';

import { GLIDE } from '@/lib/use-glide';
import { usePreferences } from '@/settings/preferences';

/**
 * Puts a pinned page at a place among those shown. The pins not shown now - of a package that is
 * stopped - keep theirs.
 *
 * @param pinned - The pinned pages, in order.
 * @param shown - Those the list shows, in order.
 * @param to - The page moved.
 * @param at - Its place among those shown.
 * @returns The pinned pages, in their new order.
 */
export function movePin(
  pinned: readonly string[],
  shown: readonly string[],
  to: string,
  at: number,
): string[] {
  const order = shown.filter((other) => other !== to);

  order.splice(at, 0, to);

  let next = 0;

  return pinned.map((other) => (shown.includes(other) ? (order[next++] ?? other) : other));
}

/** The row a pointer holds: which, and how far from its place it is drawn. */
export type HeldPin = { readonly to: string; readonly offset: number };

/** What the list needs to have its rows moved. */
export type PinDrag = {
  /** The row held now, if any. */
  readonly held: HeldPin | null;

  /** Starts a drag from a row's grip. */
  readonly onGripDown: (event: PointerEvent<HTMLElement>, to: string) => void;

  /** Steps a row up or down from its grip. */
  readonly onGripKey: (event: KeyboardEvent<HTMLElement>, to: string) => void;
};

/**
 * Lets the rows of the list of pinned pages be moved.
 *
 * @param list - The list, its rows its children.
 * @param shown - The pages it shows, in order.
 * @param onMoved - Told of a step made with the keys, to say it aloud.
 * @returns See {@link PinDrag}.
 */
export function usePinDrag(
  list: RefObject<HTMLElement | null>,
  shown: readonly string[],
  onMoved: (to: string, at: number) => void,
): PinDrag {
  const change = usePreferences((state) => state.set);
  const [held, setHeld] = useState<HeldPin | null>(null);

  /**
   * Puts a page at a place among those shown.
   *
   * @param to - The page.
   * @param at - The place.
   */
  const place = (to: string, at: number): void => {
    // Read now: a drag places many times within the render it began in.
    const { pinnedPages } = usePreferences.getState();
    const order = pinnedPages.filter((other) => shown.includes(other));

    change({ pinnedPages: movePin(pinnedPages, order, to, at) });
  };

  /**
   * Follows the pointer until it lets go.
   *
   * @param event - The press on the grip.
   * @param to - The page of the row.
   */
  const onGripDown = (event: PointerEvent<HTMLElement>, to: string): void => {
    const grip = event.currentTarget;
    const box = list.current;
    const row = grip.closest('li');

    if (event.button !== 0 || box === null || row === null) {
      return;
    }

    const before = usePreferences.getState().pinnedPages;
    const grab = event.clientY - row.getBoundingClientRect().top;
    const last = shown.length - 1;
    const neighbour = row.nextElementSibling ?? row.previousElementSibling;
    const step =
      neighbour instanceof HTMLElement
        ? Math.abs(neighbour.offsetTop - row.offsetTop)
        : row.offsetHeight;
    let at = shown.indexOf(to);
    let offset = 0;

    /**
     * Draws the row under the pointer, and places it when it passes another.
     *
     * @param moved - The pointer.
     */
    const onMove = (moved: globalThis.PointerEvent): void => {
      const wanted = moved.clientY - grab - box.getBoundingClientRect().top;
      const top = Math.max(-step / 3, Math.min(wanted, last * step + step / 3));
      const over = Math.max(0, Math.min(last, Math.round(top / step)));

      if (over !== at) {
        at = over;
        place(to, at);
      }

      offset = top - at * step;
      setHeld({ to, offset });
    };

    /**
     * Ends the drag.
     *
     * @param isKept - Whether the row stays where it is, or goes back.
     */
    const finish = (isKept: boolean): void => {
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', onUp);
      grip.removeEventListener('pointercancel', onCancel);
      globalThis.removeEventListener('keydown', onKey, true);
      setHeld(null);

      if (isKept) {
        playMotion(
          row,
          [{ transform: `translateY(${String(offset)}px)` }, { transform: 'none' }],
          GLIDE,
        );
      } else {
        change({ pinnedPages: before });
      }
    };

    /** Lets the row go where it is. */
    const onUp = (): void => {
      finish(true);
    };

    /** The browser took the pointer away: the row goes back. */
    const onCancel = (): void => {
      finish(false);
    };

    /**
     * Puts the row back on Escape. A row taken off the page under the pointer - its package
     * stopped, another page opened - never hears the pointer let go: the drag ends here.
     *
     * @param pressed - The key.
     */
    const onKey = (pressed: globalThis.KeyboardEvent): void => {
      if (!grip.isConnected) {
        finish(true);
      } else if (pressed.key === 'Escape') {
        pressed.preventDefault();
        pressed.stopPropagation();
        finish(false);
      }
    };

    grip.setPointerCapture(event.pointerId);
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onUp);
    grip.addEventListener('pointercancel', onCancel);
    globalThis.addEventListener('keydown', onKey, true);
  };

  /**
   * Steps a row with the arrow keys.
   *
   * @param event - The key on the grip.
   * @param to - The page of the row.
   */
  const onGripKey = (event: KeyboardEvent<HTMLElement>, to: string): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
      return;
    }

    event.preventDefault();

    const at = shown.indexOf(to) + (event.key === 'ArrowUp' ? -1 : 1);

    if (at < 0 || at >= shown.length) {
      return;
    }

    const grip = event.currentTarget;

    place(to, at);
    onMoved(to, at);

    // Moved in the page, the row lets the focus go: given back once it is drawn there.
    globalThis.requestAnimationFrame(() => {
      grip.focus();
    });
  };

  return { held, onGripDown, onGripKey };
}
