/**
 * Telling the platform what went wrong in this browser, so it is in the log beside the rest.
 *
 * A report that fails is dropped: the page is broken already, and a page that fails without end
 * must not ask without end. So the same thing is said once a minute.
 */
import { z } from 'zod';

import type { BrowserCrash } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { apiRequest } from '@/lib/api-client';
import { isApiError } from '@/lib/api-error';

/** How long the same thing is not said again, in milliseconds. */
const QUIET_MS = 60_000;

/** What the browsers say of a part of the interface that an update took away. */
const CHUNK_GONE = /dynamically imported module|module script failed|Unable to preload/iu;

/** When each thing was last said. */
const saidAt = new Map<string, number>();

/**
 * Whether a failure is the interface's own.
 *
 * @param error - What was thrown.
 * @returns False for what the API refused, which it wrote down itself; for what was given up on
 * purpose; for a part of an older build, which the page reloads for (`main.tsx`); and for an
 * extension's code, which runs in the page and is not ours.
 */
function isOurs(error: Error): boolean {
  return (
    !isApiError(error) &&
    !CHUNK_GONE.test(error.message) &&
    error.name !== 'AbortError' &&
    !/(?:chrome|moz|safari-web)-extension:/u.test(error.stack ?? '')
  );
}

/**
 * Says what went wrong, when somebody is signed in to say it for.
 *
 * @param error - What was thrown.
 */
export function reportCrash(error: unknown): void {
  // The browser's own notices - a resize that did not settle - come without an error.
  if (!(error instanceof Error) || !isOurs(error) || useSession.getState().status !== 'signed-in') {
    return;
  }

  const now = Date.now();
  const message = `${error.name}: ${error.message}`.slice(0, 2000);

  if (now - (saidAt.get(message) ?? Number.NEGATIVE_INFINITY) < QUIET_MS) {
    return;
  }

  saidAt.set(message, now);

  const body: BrowserCrash = {
    message,
    path: globalThis.location.pathname.slice(0, 500),
    ...(error.stack === undefined ? {} : { stack: error.stack.slice(0, 8000) }),
  };

  apiRequest('/logs/browser', z.unknown(), { method: 'POST', body }).catch(() => {
    // Dropped: there is nobody else to tell.
  });
}
