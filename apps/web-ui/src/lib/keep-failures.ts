/**
 * Why something could not be read, kept until it is.
 *
 * Asked again - every so often, or because something changed - a query that never had an answer
 * forgets its failure and is `pending` once more, exactly as if nobody had asked before. A page
 * with one read the person's role refuses would then wait again at every turn (RULES.md 15.8: a
 * failure is not a wait). Leaving the page forgets it: opened again, it is a first read.
 */
import type { Query, QueryClient } from '@tanstack/react-query';

/**
 * Has a client's queries keep why they failed while they are asked again.
 *
 * @param client - The client.
 */
export function keepFailures(client: QueryClient): void {
  const failures = new WeakMap<Query, Error>();

  client.getQueryCache().subscribe((event) => {
    const query = event.query as Query;

    if (event.type === 'observerRemoved' && query.getObserversCount() === 0) {
      failures.delete(query);
    }

    if (event.type !== 'updated' || query.state.data !== undefined) {
      return;
    }

    // One that comes after the page was left is nobody's: opened again, it is a first read.
    if (event.action.type === 'error' && query.getObserversCount() > 0) {
      failures.set(query, event.action.error as Error);
    }

    const failure = failures.get(query);

    // Said in the same turn as the asking: nobody sees it without its failure in between.
    if (event.action.type === 'fetch' && failure !== undefined) {
      query.setState({ error: failure, status: 'error' });
    }
  });
}
