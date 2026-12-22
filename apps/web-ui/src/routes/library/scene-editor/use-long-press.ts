/**
 * Holding a block down with a finger, to start choosing several: 450 ms in one place. Moving more
 * than 10 px is a scroll, not a hold; and the end of a hold is not a press, nor the browser's own
 * menu.
 */
import { useEffect, useRef, type RefObject } from 'react';

/** How long a block is held, and how far the finger may wander meanwhile. */
const HOLD_MS = 450;
const SLOP = 10;

/**
 * Listens for a block held down.
 *
 * @param container - What holds the blocks, each in a `data-cell` element.
 * @param onHold - Called with the block.
 */
export function useLongPress(
  container: RefObject<HTMLElement | null>,
  onHold: (id: string) => void,
): void {
  const latest = useRef(onHold);

  useEffect(() => {
    latest.current = onHold;
  });

  useEffect(() => {
    const root = container.current;

    if (root === null) {
      return undefined;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let from = { x: 0, y: 0 };
    let isTouch = false;
    let isHeld = false;

    /** Lets go before it was held long enough. */
    const cancel = (): void => {
      clearTimeout(timer);
    };

    /**
     * Starts counting.
     *
     * @param event - The finger down.
     */
    const onDown = (event: PointerEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      const id = target?.closest('.block-node')?.closest<HTMLElement>('[data-cell]')?.dataset[
        'cell'
      ];

      cancel();
      isTouch = event.pointerType !== 'mouse';
      isHeld = false;

      if (id !== undefined && isTouch && event.isPrimary) {
        from = { x: event.clientX, y: event.clientY };
        timer = setTimeout(() => {
          isHeld = true;
          latest.current(id);
        }, HOLD_MS);
      }
    };

    /**
     * Gives up once the finger moves away.
     *
     * @param event - The finger.
     */
    const onMove = (event: PointerEvent): void => {
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLOP) {
        cancel();
      }
    };

    /**
     * Keeps the end of a hold from being a press.
     *
     * @param event - The press.
     */
    const onClick = (event: MouseEvent): void => {
      if (isHeld) {
        isHeld = false;
        event.preventDefault();
        event.stopPropagation();
      }
    };

    /**
     * Keeps the browser's menu, and ours, for the mouse.
     *
     * @param event - The menu asked for.
     */
    const onMenu = (event: MouseEvent): void => {
      if (isTouch) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', cancel);
    root.addEventListener('pointercancel', cancel);
    root.addEventListener('click', onClick, { capture: true });
    root.addEventListener('contextmenu', onMenu, { capture: true });

    return () => {
      cancel();
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', cancel);
      root.removeEventListener('pointercancel', cancel);
      root.removeEventListener('click', onClick, { capture: true });
      root.removeEventListener('contextmenu', onMenu, { capture: true });
    };
  }, [container]);
}
