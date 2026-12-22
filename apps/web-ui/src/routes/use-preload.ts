/**
 * Reading a page's code before the page is asked for, so that it opens at once: when somebody shows
 * they mean to open it, and when nothing else is going on.
 *
 * Code only. The lists are read already, for the rail's counts, and what a page is about is read
 * when it opens: an editor or a form begun from an older copy would write it back.
 */
import { useEffect } from 'react';

import { NAV_PAGES } from '@/components/sidebar';
import { appLinkAt } from '@/lib/app-link';
import { preloadPlace } from '@/routes/pages';

/** How long one stays on a link before it counts, in milliseconds: crossing the menu does not. */
const REST_MS = 80;

/** How long the first page is left alone before the others are read, in milliseconds. */
const SETTLE_MS = 2000;

/**
 * What is read at rest: the rail's pages but the firewall's, which weighs as much as a third of the
 * others together, and what is opened most from them. The editors are heavy too: a link does.
 */
const AT_REST: readonly string[] = [
  ...NAV_PAGES.map((page) => page.to).filter((to) => to !== '/firewall'),
  '/devices/any?entity=any',
  '/integrations/any',
];

/**
 * Where something leads: a link of the app, or whatever says so in `data-opens`.
 *
 * @param target - What is pointed at, focused or pressed.
 * @returns The address, or null.
 */
function placeAt(target: EventTarget | null): string | null {
  const opener =
    target instanceof Element ? target.closest<HTMLElement>('a[href], [data-opens]') : null;

  return opener?.dataset['opens'] ?? appLinkAt(target);
}

/**
 * Listens for somebody meaning to open a page: resting on what leads there, or pressing it.
 *
 * On the document, not in the shell: menus and popovers are drawn in the body, toasts outside the
 * router.
 *
 * @returns Stops listening.
 */
function listen(): () => void {
  let resting: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Begins to count on a new place, and forgets the last one.
   *
   * @param place - The address, or null for none.
   */
  const rest = (place: string | null): void => {
    if (place === resting) {
      return;
    }

    clearTimeout(timer);
    resting = place;

    if (place !== null) {
      timer = setTimeout(() => {
        void preloadPlace(place);
      }, REST_MS);
    }
  };

  /**
   * A finger does not rest before it presses: only a mouse is followed.
   *
   * @param event - The pointer, over something.
   */
  const onPoint = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') {
      rest(placeAt(event.target));
    }
  };

  /**
   * The keyboard on something.
   *
   * @param event - The focus.
   */
  const onFocus = (event: FocusEvent): void => {
    rest(placeAt(event.target));
  };

  /**
   * Pressed: the click comes when it is let go.
   *
   * @param event - The press.
   */
  const onPress = (event: PointerEvent): void => {
    const place = placeAt(event.target);

    if (place !== null) {
      void preloadPlace(place);
    }
  };

  document.addEventListener('pointerover', onPoint, { passive: true });
  document.addEventListener('focusin', onFocus);
  document.addEventListener('pointerdown', onPress, { passive: true });

  return () => {
    clearTimeout(timer);
    document.removeEventListener('pointerover', onPoint);
    document.removeEventListener('focusin', onFocus);
    document.removeEventListener('pointerdown', onPress);
  };
}

/**
 * Runs something when the browser has nothing to do; soon, where it cannot tell.
 *
 * @param run - What to run.
 */
function whenIdle(run: () => void): void {
  if (typeof globalThis.requestIdleCallback === 'function') {
    globalThis.requestIdleCallback(run);
  } else {
    setTimeout(run, 200);
  }
}

/**
 * Reads places one after the other, each when the browser is idle: a tablet on the wall has no
 * pointer to rest on a link.
 *
 * @param places - The addresses left.
 */
function readInTurn(places: readonly string[]): void {
  const [next, ...others] = places;

  if (next !== undefined) {
    whenIdle(() => {
      void preloadPlace(next).then(() => {
        readInTurn(others);
      });
    });
  }
}

/**
 * Whether the browser was asked to spare data.
 *
 * @returns True when nothing should be read that was not asked for.
 */
function isDataSpared(): boolean {
  const { connection } = globalThis.navigator as { connection?: { readonly saveData?: boolean } };

  return connection?.saveData === true;
}

/**
 * Reads pages ahead of their being opened, for as long as somebody is signed in.
 */
export function usePreload(): void {
  useEffect(() => listen(), []);

  useEffect(() => {
    // In development every file is a request of its own, and a page is hundreds of them.
    if (!import.meta.env.PROD || isDataSpared()) {
      return undefined;
    }

    const timer = setTimeout(() => {
      readInTurn(AT_REST);
    }, SETTLE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, []);
}

/**
 * Reads the place a list's active row opens, once it has stayed active: in a search the focus never
 * leaves the field, so nothing rests on the row.
 *
 * @param place - Where the active row leads, or undefined.
 */
export function usePreloadActive(place: string | undefined): void {
  useEffect(() => {
    if (place === undefined) {
      return undefined;
    }

    const timer = setTimeout(() => {
      void preloadPlace(place);
    }, REST_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [place]);
}
