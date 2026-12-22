/**
 * An automation's runs, a page at a time: what History lists and what is drawn on the tree.
 */
import { useInfiniteQuery } from '@tanstack/react-query';

import { fetchAutomationRuns, LIBRARY_QUERY_KEYS } from '@/library/api';

/** How many runs a page brings. */
const PAGE = 50;

/**
 * The automation's runs, newest first, a page at a time: History's list and the run drawn.
 *
 * @param automationId - The automation; none while it is new.
 * @returns The query.
 */
export function useAutomationRuns(automationId: string | undefined) {
  return useInfiniteQuery({
    queryKey: [...LIBRARY_QUERY_KEYS.automationRuns, automationId ?? 'new', 'history'],
    enabled: automationId !== undefined,
    initialPageParam: undefined as string | undefined,

    /**
     * Reads one page.
     *
     * @param context - What TanStack Query provides.
     * @param context.pageParam - Where the page starts.
     * @param context.signal - Cancels the request.
     * @returns The page.
     */
    queryFn: async ({
      pageParam,
      signal,
    }: {
      pageParam: string | undefined;
      signal: AbortSignal;
    }) => fetchAutomationRuns(automationId ?? '', PAGE, signal, pageParam),

    /**
     * Where the next page starts.
     *
     * @param page - The last page.
     * @returns Its cursor, or undefined at the end.
     */
    getNextPageParam: (page) => page.nextCursor,
  });
}
