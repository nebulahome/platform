/**
 * An automation's runs as History and the dock read them (`RunSource`): what each came to, what
 * woke it, and the blocks it opens into.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { AutomationRun } from '@nebulahome/contracts';

import { isWaiting } from '@/lib/is-waiting';
import { runOutcome } from '@/lib/run-outcome';
import { triggerLine } from '@/routes/library/automation/last-runs';
import { RunDetail } from '@/routes/library/automation-tree/panel/run-detail';
import { useAutomationRuns } from '@/routes/library/automation-tree/trace/use-run-trace';
import type { RunSource } from '@/routes/library/editor/history/run-source';

/**
 * Reads the automation's runs.
 *
 * @param automationId - The automation; none while it is new.
 * @returns Its runs.
 */
export function useAutomationRunSource(automationId: string | undefined): RunSource<AutomationRun> {
  const { t } = useTranslation();
  const query = useAutomationRuns(automationId);
  const runs = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);

  return {
    runs,
    isPending: isWaiting(query),
    error: query.data === undefined ? query.error : null,
    isFetching: query.isFetching,
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
    /** Reads the next page. */
    loadMore: () => {
      void query.fetchNextPage();
    },
    filters: [
      {
        value: 'done',
        label: t('automationTree.history.done', 'Done'),
        inCount: t('automationTree.history.doneLower', 'done'),
        /**
         * Keeps a run that did what it does.
         *
         * @param run - The run.
         * @returns True for one.
         */
        test: (run) => run.result === 'success',
      },
      {
        value: 'skipped',
        label: t('automationTree.history.skipped', 'Skipped'),
        inCount: t('automationTree.history.skippedLower', 'skipped'),
        /**
         * Keeps a run its conditions stopped.
         *
         * @param run - The run.
         * @returns True for one.
         */
        test: (run) => run.result === 'condition_not_met',
      },
      {
        value: 'failed',
        label: t('automationTree.history.failed', 'Failed'),
        inCount: t('automationTree.history.failedLower', 'failed'),
        /**
         * Keeps a run that failed or ran out of time.
         *
         * @param run - The run.
         * @returns True for one.
         */
        test: (run) => run.result === 'failed' || run.result === 'timeout',
      },
    ],
    /**
     * How a run went.
     *
     * @param run - The run.
     * @returns Its outcome.
     */
    outcomeOf: (run) => runOutcome(run.result),
    /**
     * A run's bar.
     *
     * @param run - The run.
     * @returns Its result.
     */
    barOf: (run) => run.result,
    lineOf: triggerLine,
    /**
     * Why a run failed.
     *
     * @param run - The run.
     * @returns The error, or null.
     */
    errorOf: (run) => run.error,
    /**
     * What a run opens into.
     *
     * @param run - The run.
     * @returns The blocks it ran.
     */
    detailOf: (run) => <RunDetail run={run} />,
    notSaved:
      automationId === undefined
        ? t('automationTree.history.notSaved', 'Not run yet: save the automation first.')
        : undefined,
  };
}
