/**
 * A run drawn on the tree (AT12, §E11): which blocks it reached, where it stopped, and the tags
 * they show - Done, Failed where it failed, Stopped here on the condition that did not hold.
 *
 * Each step of a run's trace names its block by path (`then.2.else.0`), the same path the tree has
 * it under, so the block is found where it is now. A block the tree no longer holds is simply not
 * drawn.
 */
import type { AutomationRun } from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { blockIdOf } from '@/lib/block-ids';
import { getBlock, type TreeDraft } from '@/library/block-path';
import type { RunTrace, TraceTag } from '@/routes/library/editor/history/run-trace';

/**
 * Draws a run on the tree as it now is.
 *
 * @param run - The run.
 * @param draft - The tree.
 * @returns The run drawn.
 */
export function traceOf(
  run: Pick<AutomationRun, 'time' | 'result' | 'trace'>,
  draft: TreeDraft,
): RunTrace {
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
