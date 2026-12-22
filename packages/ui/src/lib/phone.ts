/**
 * Whether the window is a phone's: narrower than the `sm` breakpoint. For what is laid out
 * differently there, not only smaller - a panel that becomes a sheet - where a class is not enough.
 */
import { useSyncExternalStore } from 'react';

/** Below Tailwind's `sm`. */
export const PHONE_QUERY = '(max-width: 639.98px)';

/**
 * Asks the window.
 *
 * @returns The query, or null where there is no window to ask.
 */
function query(): MediaQueryList | null {
  return typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(PHONE_QUERY) : null;
}

/**
 * Follows the window crossing the width.
 *
 * @param onChange - Called when it does.
 * @returns Stops following.
 */
function subscribe(onChange: () => void): () => void {
  const list = query();

  list?.addEventListener('change', onChange);

  return () => {
    list?.removeEventListener('change', onChange);
  };
}

/**
 * Whether the window is a phone's now.
 *
 * @returns True while it is.
 */
export function isPhone(): boolean {
  return query()?.matches ?? false;
}

/**
 * Whether the window is a phone's, drawn again when that changes.
 *
 * @returns True while it is.
 */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, isPhone, () => false);
}
