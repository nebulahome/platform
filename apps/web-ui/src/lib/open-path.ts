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
  open(path);
}
