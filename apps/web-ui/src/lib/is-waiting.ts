/**
 * Whether something on screen is still to come (RULES.md 15.8).
 */
import type { FetchStatus } from '@tanstack/react-query';

/** What is asked of a query. */
export type Waitable = {
  readonly data: unknown;
  readonly error: unknown;
  readonly fetchStatus: FetchStatus;
};

/**
 * Whether any of these queries is having its first answer read.
 *
 * Not `isPending`, and not the missing data: a query switched off - by a permission, a tab not
 * open, a thing not set up - is pending for ever, and one the person's role refuses never has data.
 *
 * @param queries - What a view reads.
 * @returns True while one of them has an answer to come.
 */
export function isWaiting(...queries: readonly Waitable[]): boolean {
  return queries.some(
    (query) => query.data === undefined && query.error === null && query.fetchStatus !== 'idle',
  );
}
