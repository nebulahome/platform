/**
 * Reading the whole page again for the build the server has now.
 *
 * A page left open across an update asks for a piece the new build no longer has; reading the page
 * again gets the new one. At most once a minute, so a server that is away cannot loop it.
 */

/** Where the last time is kept, in the tab. */
const RELOADED_AT_KEY = 'nebula.chunk-reload-at';

/** How long the page is not read again, in milliseconds. */
const QUIET_MS = 60_000;

/**
 * Reads the page again, unless it was a moment ago.
 *
 * @returns Whether the page is going.
 */
export function reloadForBuild(): boolean {
  try {
    const reloadedAt = Number(sessionStorage.getItem(RELOADED_AT_KEY) ?? 0);

    if (Date.now() - reloadedAt < QUIET_MS) {
      return false;
    }

    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  } catch {
    return false;
  }

  window.location.reload();

  return true;
}
