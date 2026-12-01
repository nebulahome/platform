/**
 * A press that counts only once it has been held: the logic of every hold-to-act button.
 *
 * Held with the pointer, or with Space or Enter, it fills over `durationMs` and then acts once.
 * Anything that ends the hold early empties it without acting: letting go, the pointer leaving or
 * being taken by a scroll (`pointercancel`), the focus going elsewhere. A key held down does not
 * restart it on every repeat.
 */
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

/** What a held button spreads on itself. */
export type HoldHandlers = {
  readonly onPointerDown: () => void;
  readonly onPointerUp: () => void;
  readonly onPointerLeave: () => void;
  readonly onPointerCancel: () => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
  readonly onKeyUp: (event: KeyboardEvent) => void;
  readonly onBlur: () => void;
};

/** A hold under way. */
export type Hold = {
  /** How far it has got, from 0 (at rest) to 1. */
  readonly progress: number;

  /** The handlers, for the button. */
  readonly handlers: HoldHandlers;
};

/**
 * Whether a key holds a button.
 *
 * @param key - The key.
 * @returns Whether it is Space or Enter.
 */
function isHoldKey(key: string): boolean {
  return key === ' ' || key === 'Enter';
}

/**
 * Follows a hold on a button.
 *
 * @param durationMs - How long it must be held.
 * @param isDisabled - Whether it cannot be held now.
 * @param onConfirm - Called once, when it has been held long enough.
 * @returns How far it has got, and the handlers.
 */
export function useHold(durationMs: number, isDisabled: boolean, onConfirm: () => void): Hold {
  const [progress, setProgress] = useState(0);
  const started = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const confirm = useRef(onConfirm);

  // The latest callback, read when the hold completes rather than when it began.
  useEffect(() => {
    confirm.current = onConfirm;
  }, [onConfirm]);

  /** Stops the hold, without acting. */
  const release = (): void => {
    started.current = null;

    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }

    setProgress(0);
  };

  // A button taken away mid-hold leaves no frame behind.
  useEffect(
    () => () => {
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current);
      }
    },
    [],
  );

  /** Starts the hold, unless one is under way. */
  const press = (): void => {
    if (isDisabled || started.current !== null) {
      return;
    }

    started.current = performance.now();

    /** Moves the fill on, and acts once it is full. */
    const tick = (): void => {
      if (started.current === null) {
        return;
      }

      const done = Math.min(1, (performance.now() - started.current) / durationMs);

      setProgress(done);

      if (done >= 1) {
        release();
        confirm.current();

        return;
      }

      frame.current = requestAnimationFrame(tick);
    };

    frame.current = requestAnimationFrame(tick);
  };

  /**
   * Holds the button with Space or Enter, once per press however long the key repeats.
   *
   * @param event - The key going down.
   */
  const keyDown = (event: KeyboardEvent): void => {
    if (isHoldKey(event.key) && !event.repeat) {
      event.preventDefault();
      press();
    }
  };

  /**
   * Lets go of the button when Space or Enter comes up.
   *
   * @param event - The key coming up.
   */
  const keyUp = (event: KeyboardEvent): void => {
    if (isHoldKey(event.key)) {
      release();
    }
  };

  return {
    progress,
    handlers: {
      onPointerDown: press,
      onPointerUp: release,
      onPointerLeave: release,
      onPointerCancel: release,
      onKeyDown: keyDown,
      onKeyUp: keyUp,
      onBlur: release,
    },
  };
}
