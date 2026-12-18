/**
 * A run drawn on the tree (AT12, §E11): which blocks it reached, where it stopped, and the tags
 * they show - Done, Failed where it failed, Stopped here on the condition that did not hold.
 *
 * The run is one of the automation's runs, by its place in them (0 the newest); each step of its
 * trace names its block by path (`then.2.else.0`), the same path the document has it under, so the
 * block is found where it is now. A block the document no longer holds is simply not drawn.
 */
import { useInfiniteQuery } from '@tanstack/react-query';
import { createContext, useContext } from 'react';

import type { AutomationRun } from '@nebulahome/contracts';
import type { BlockStatusTone } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { fetchAutomationRuns, LIBRARY_QUERY_KEYS } from '@/library/api';
import type { AutomationDraft } from '@/library/automation-draft';
import { getBlock } from '@/library/block-path';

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

/** A block's tag in the run drawn. */
export type TraceTag = {
  readonly tone: BlockStatusTone;
  readonly label: string;

  /** How it went there, for the block's note. */
  readonly outcome: 'ran' | 'failed' | 'stopped';

  /** Why, when it failed or stopped. */
  readonly reason?: string;
};

/** The run drawn on the tree. */
export type RunTrace = {
  readonly run: AutomationRun;

  /** Its place in the runs, 0 the newest. */
  readonly index: number;

  /** The blocks it reached, by id, with their tags. */
  readonly tags: ReadonlyMap<string, TraceTag>;

  /** Whether it was skipped: its conditions did not hold. */
  readonly isSkipped: boolean;
};

/**
 * Draws a run on the document as it now is.
 *
 * @param run - The run.
 * @param index - Its place in the runs.
 * @param draft - The document.
 * @returns The run drawn.
 */
export function traceOf(run: AutomationRun, index: number, draft: AutomationDraft): RunTrace {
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

  return { run, index, tags, isSkipped };
}

/** The run drawn, for the blocks and lines of the tree; null while none is. */
export const RunTraceContext = createContext<RunTrace | null>(null);

/**
 * The run drawn on the tree.
 *
 * @returns It, or null.
 */
export function useRunTrace(): RunTrace | null {
  return useContext(RunTraceContext);
}
