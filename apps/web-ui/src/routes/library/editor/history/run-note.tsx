/**
 * The note a run drawn over the document leaves in a block's panel: it ran, it failed
 * here, the run stopped here, or the run never reached it.
 */
import { useTranslation } from 'react-i18next';

import { Note } from '@nebulahome/ui';

import { runDayTime } from '@/lib/format-time';
import { useRunTrace } from '@/routes/library/editor/history/run-trace';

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
  const when = runDayTime(trace.time);
  const reason = tag?.reason ?? '—';

  return (
    <div className="mx-4 mb-3.5 animate-rise">
      {tag === undefined ? (
        <Note tone="neutral">
          {t('editor.trace.notReached', 'Not reached on {{when}}.', { when })}
        </Note>
      ) : tag.outcome === 'failed' ? (
        <Note tone="danger">
          {t('editor.trace.failedHere', 'Failed here on {{when}}: {{reason}}.', {
            when,
            reason,
          })}
        </Note>
      ) : tag.outcome === 'stopped' ? (
        <Note tone="warning">
          {t('editor.trace.stoppedHere', 'Stopped here on {{when}}: {{reason}}.', {
            when,
            reason,
          })}
        </Note>
      ) : (
        <Note tone="success">{t('editor.trace.ran', 'Ran on {{when}}.', { when })}</Note>
      )}
    </div>
  );
}
