/**
 * A run drawn on the tree (AT12, §E11): which blocks it reached, where it stopped, and the tags
 * they show - Done, Failed where it failed, Stopped here on the condition that did not hold.
 *
 * The run is one of the automation's runs, by its place in them (0 the newest); each step of its
 * trace names its block by path (`then.2.else.0`), the same path the document has it under, so the
 * block is found where it is now. A block the document no longer holds is simply not drawn.
 */
import { useInfiniteQuery } from '@tanstack/react-query';

import type { AutomationRun } from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { fetchAutomationRuns, LIBRARY_QUERY_KEYS } from '@/library/api';
import type { AutomationDraft } from '@/library/automation-draft';
import { getBlock } from '@/library/block-path';
import type { RunTrace, TraceTag } from '@/routes/library/editor/history/run-trace';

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

/**
 * Draws a run on the document as it now is.
 *
 * @param run - The run.
 * @param draft - The document.
 * @returns The run drawn.
 */
export function traceOf(run: AutomationRun, draft: AutomationDraft): RunTrace {
  const tags = new Map<string, TraceTag>();
  const isSkipped = run.result === 'condition_not_met';

  for (const step of run.trace) {
    const block = getBlock(draft, step.path);

    if (block === undefined) {
      continue;
    }

    const isFailed = step.result === 'failed' || step.result === 'timeout';
    const isStopped = isSkipped && step.kind === 'condition' && step.result === 'false';
    const reason = step.error ?? step.detail;

    tags.set(
      blockIdOf(block),
      isFailed
        ? {
            tone: 'danger',
            label: translate('automationTree.trace.failed', 'Failed'),
            outcome: 'failed',
            ...(reason === undefined ? {} : { reason }),
          }
        : isStopped
          ? {
              tone: 'warning',
              label: translate('automationTree.trace.stopped', 'Stopped here'),
              outcome: 'stopped',
              ...(reason === undefined ? {} : { reason }),
            }
          : {
              tone: 'success',
              label: translate('automationTree.trace.done', 'Done'),
              outcome: 'ran',
            },
    );
  }

  return { time: run.time, tags, isSkipped };
}
