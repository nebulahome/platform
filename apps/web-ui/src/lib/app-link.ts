/**
 * The links that lead somewhere in the app, in this tab.
 */

/**
 * Where a link leads, when the app follows it itself.
 *
 * @param target - What was pressed, or pointed at.
 * @returns The place in the app, or null: no link, another site's, or one for another tab.
 */
export function appLinkAt(target: EventTarget | null): string | null {
  const anchor = target instanceof Element ? target.closest('a[href]') : null;

  if (
    !(anchor instanceof HTMLAnchorElement) ||
    (anchor.target !== '' && anchor.target !== '_self')
  ) {
    return null;
  }

  const url = new URL(anchor.href, window.location.href);

  return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : null;
}
