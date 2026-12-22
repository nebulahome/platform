/**
 * Opening a page from outside the page: a toast outlives the component that raised it, and is
 * drawn outside the router.
 */

/**
 * What opens a page; the browser itself until the router is there.
 *
 * @param path - Its address.
 */
let open = (path: string): void => {
  globalThis.location.assign(path);
};

/** Whether the page there holds what would be lost by leaving it. */
let hold: ((path: string) => boolean) | null = null;

/**
 * Hands over the router's way to open a page.
 *
 * @param opener - The way.
 */
export function setPathOpener(opener: (path: string) => void): void {
  open = opener;
}

/**
 * Opens a page.
 *
 * @param path - Its address.
 */
export function openPath(path: string): void {
  if (hold?.(path) !== true) {
    open(path);
  }
}

/**
 * Has a page asked before it is left.
 *
 * @param holder - Told where to; true when it takes over asking.
 * @returns What stops asking it.
 */
export function holdPaths(holder: (path: string) => boolean): () => void {
  hold = holder;

  return () => {
    if (hold === holder) {
      hold = null;
    }
  };
}
