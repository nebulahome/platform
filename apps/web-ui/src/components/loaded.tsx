/**
 * Something read from the server, drawn once it is here (RULES.md 15.8): the mark while it is read
 * for the first time, why when it could not be, and otherwise what it holds - also while it is read
 * again, or after a later read failed.
 *
 * What it holds is drawn from data that is there, so nothing can be said before it is known: no
 * empty state, no 0, no default.
 */
import type { ReactNode } from 'react';

import { FormMessage, Loading, type LoadingProps } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { isWaiting, type Waitable } from '@/lib/is-waiting';

/** What it needs, besides how its wait looks. */
export type LoadedProps<TData> = LoadingProps & {
  /**
   * What is read. One that is switched off is never read and draws nothing: say why in its place
   * instead of giving it here.
   */
  readonly query: Omit<Waitable, 'data'> & { readonly data: TData | undefined };

  /** Draws what was read. */
  readonly children: (data: TData) => ReactNode;
};

/**
 * Renders what was read, or the wait for it.
 *
 * @param props - See {@link LoadedProps}.
 * @returns What a query holds, its wait, or its failure.
 */
export function Loaded<TData>(props: LoadedProps<TData>) {
  const { query, children, ...wait } = props;

  if (query.data !== undefined) {
    return children(query.data);
  }

  if (query.error !== null) {
    return <FormMessage>{toMessage(query.error)}</FormMessage>;
  }

  return isWaiting(query) ? <Loading {...wait} /> : null;
}
