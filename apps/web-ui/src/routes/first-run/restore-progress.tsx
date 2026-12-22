/**
 * The restore under way: one bar and four lines, from the file leaving this browser to the house
 * started again. Closing the page once the file is there does not matter: opened again, it finds
 * the restore (`findRestore`). Before that the file is still leaving, so the browser asks first.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import type { BackupPhase } from '@nebulahome/contracts';
import { Button, CheckList, Note, ProgressBar, type CheckListItem } from '@nebulahome/ui';

import { readRestoreProgress, RESTORE_POLL_MS } from '@/backup/maintenance-progress';
import { StepFoot } from '@/routes/first-run/step-foot';
import { startRestore, useFirstRun } from '@/routes/first-run/store';

/** How much of the bar the upload takes: the rest is the machine's own work. */
const UPLOAD_SHARE = 40;

/** How far the machine is, by its own reckoning, while it starts again and answers nobody. */
const RESTARTING_PERCENT = 90;

/** Which of the lines each phase belongs to; the first is the upload. */
const LINE_OF: Readonly<Partial<Record<BackupPhase, number>>> = {
  downloading: 1,
  verifying: 1,
  restoring_database: 2,
  reconciling: 2,
  switching: 2,
  starting_services: 3,
  finishing: 3,
};

/**
 * Renders the screen.
 *
 * @returns The progress, or why it stopped.
 */
export function RestoreProgressStep() {
  const { t } = useTranslation();
  const { sent, archiveName, runId, reached, stopped } = useFirstRun();
  const isUploading = runId === null && stopped === null;
  const progress = useQuery({
    queryKey: ['first-run', 'restore', runId],
    enabled: runId !== null && stopped === null,
    /**
     * Asks how the restore goes.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The progress.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => readRestoreProgress(runId, signal),
    /**
     * How soon to ask again: not once the restore has ended.
     *
     * @param query - The query, with what it last read.
     * @returns Milliseconds, or false to stop.
     */
    refetchInterval: (query) => (query.state.data?.kind === 'ended' ? false : RESTORE_POLL_MS),
  });
  const { data } = progress;

  // How it ended is the first run's to keep: it changes the screen, or its title.
  useEffect(() => {
    if (data?.kind === 'running') {
      useFirstRun.setState({ reached: { phase: data.phase, percent: data.percent } });
    }

    if (data?.kind !== 'ended') {
      return;
    }

    const { outcome, message } = data.state;

    if (outcome === 'restored') {
      useFirstRun.setState({ screen: 'restored', warning: message });
    } else {
      useFirstRun.setState({
        stopped: {
          message: message ?? t('maintenance.failed', 'The restore failed.'),
          // Put back by hand, or the files are not here: this page was opened after they were sent.
          canRetry: outcome !== 'manual' && useFirstRun.getState().backup !== null,
          isUndone: outcome !== 'manual',
        },
      });
    }
  }, [data, t]);

  useEffect(() => {
    if (!isUploading) {
      return undefined;
    }

    /**
     * Has the browser ask before the page goes, and the upload with it.
     *
     * @param event - The page about to go.
     */
    const ask = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };

    globalThis.addEventListener('beforeunload', ask);

    return () => {
      globalThis.removeEventListener('beforeunload', ask);
    };
  }, [isUploading]);

  const at = data?.kind === 'running' ? data : reached;
  const percent =
    runId === null
      ? sent * UPLOAD_SHARE
      : UPLOAD_SHARE +
        ((at?.percent ?? (at?.phase === 'starting_services' ? RESTARTING_PERCENT : 0)) *
          (100 - UPLOAD_SHARE)) /
          100;
  const line =
    archiveName === null && runId === null ? 0 : (LINE_OF[at?.phase ?? 'downloading'] ?? 1);
  const items: CheckListItem[] = [
    t('firstRun.restoring.uploaded', 'Uploaded'),
    t('firstRun.restoring.opened', 'Opened with its key'),
    t('firstRun.restoring.inPlace', 'Settings and history in place'),
    t('firstRun.restoring.restarted', 'House restarted'),
  ].map((label, index) => ({
    id: String(index),
    label,
    status:
      index < line ? 'ok' : index > line ? 'pending' : stopped === null ? 'running' : 'failed',
  }));

  return (
    <div className="flex flex-col gap-5">
      <ProgressBar label={t('maintenance.progress', 'How far the restore is')} percent={percent} />
      <CheckList
        title={
          stopped === null
            ? t('firstRun.restoring.doing', 'What it is doing')
            : t('firstRun.restoring.stoppedHere', 'It stopped here')
        }
        tone={stopped === null ? 'neutral' : 'danger'}
        items={items}
      />
      {stopped === null ? null : (
        <>
          <Note tone="danger">{stopped.message}</Note>
          <StepFoot back="files">
            {stopped.canRetry ? (
              <Button
                onClick={() => {
                  void startRestore();
                }}
              >
                {t('firstRun.restoring.retry', 'Try again')}
              </Button>
            ) : null}
          </StepFoot>
        </>
      )}
    </div>
  );
}
