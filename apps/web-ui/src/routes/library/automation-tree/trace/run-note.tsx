/**
 * The note a run drawn on the tree leaves in a block's panel (Appendix C §8): it ran, it failed
 * here, the run stopped here, or the run never reached it.
 */
import { useTranslation } from 'react-i18next';

import { Note } from '@nebulahome/ui';

import { runDayTime } from '@/lib/format-time';
import { useRunTrace } from '@/routes/library/automation-tree/trace/use-run-trace';

/**
 * Renders the run's note for a block.
 *
 * @param props - The block.
 * @param props.id - Its id.
 * @returns The note, or nothing while no run is drawn.
 */
export function RunNote(props: { readonly id: string }) {
  const { t } = useTranslation();
  const trace = useRunTrace();

  if (trace === null) {
    return null;
  }

  const tag = trace.tags.get(props.id);
  const when = runDayTime(new Date(trace.run.time));
  const reason = tag?.reason ?? '—';

  return (
    <div className="mx-4 mb-3.5 animate-rise">
      {tag === undefined ? (
        <Note tone="neutral">
          {t('automationTree.trace.notReached', 'Not reached in the run of {{when}}.', { when })}
        </Note>
      ) : tag.outcome === 'failed' ? (
        <Note tone="danger">
          {t('automationTree.trace.failedHere', 'Failed here in the run of {{when}}: {{reason}}.', {
            when,
            reason,
          })}
        </Note>
      ) : tag.outcome === 'stopped' ? (
        <Note tone="warning">
          {t(
            'automationTree.trace.stoppedHere',
            'The run stopped here in the run of {{when}}: {{reason}}.',
            { when, reason },
          )}
        </Note>
      ) : (
        <Note tone="success">
          {t('automationTree.trace.ran', 'Ran in the run of {{when}}.', { when })}
        </Note>
      )}
    </div>
  );
}
