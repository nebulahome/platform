/**
 * The screen a restore is waited out on.
 *
 * It covers everything while the installation is restored: the page underneath reads data that is
 * about to be replaced. It follows the restore on the public maintenance endpoint, through the
 * moments `api` itself restarts, and when it ends, it signs out on success (the users are the
 * archive's now) or says what went wrong, in full, and lets the person go back.
 *
 * The first run follows its own restore, on its own screen: this one stays away from it.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { BackupPhase } from '@nebulahome/contracts';
import { Button, Card, ProgressBar } from '@nebulahome/ui';

import { useMaintenance } from '@/auth/maintenance-store';
import { useSession } from '@/auth/session-store';
import {
  readRestoreProgress,
  RESTORE_POLL_MS,
  type RestoreProgress,
} from '@/backup/maintenance-progress';
import { defineMessage, text, translate, type Message } from '@/i18n/messages';

/** What each step is called on the screen. */
const PHASE_WORDS: Readonly<Partial<Record<BackupPhase, Message>>> = {
  downloading: defineMessage('maintenance.phases.downloading', 'Fetching the archive'),
  verifying: defineMessage('maintenance.phases.verifying', 'Opening and checking the archive'),
  safety_backup: defineMessage(
    'maintenance.phases.safetyBackup',
    'Backing up what is here now, first',
  ),
  restoring_database: defineMessage(
    'maintenance.phases.restoringDatabase',
    'Restoring the database',
  ),
  reconciling: defineMessage(
    'maintenance.phases.reconciling',
    'Keeping this machine’s backup settings',
  ),
  switching: defineMessage('maintenance.phases.switching', 'Switching to the restored data'),
  starting_services: defineMessage(
    'maintenance.phases.startingServices',
    'Starting the services again',
  ),
  finishing: defineMessage('maintenance.phases.finishing', 'Finishing'),
};

/**
 * What the restore is doing, in words.
 *
 * @param progress - What was last read, if anything.
 * @returns The step's words, or a general one.
 */
function phaseWords(progress: RestoreProgress | undefined): string {
  const words =
    progress?.kind === 'running' && progress.phase !== null
      ? PHASE_WORDS[progress.phase]
      : undefined;

  return words === undefined ? translate('maintenance.working', 'Working') : text(words);
}

/**
 * Renders the screen, while there is a restore to wait on.
 *
 * @returns The screen, or nothing.
 */
export function MaintenanceOverlay() {
  const { t } = useTranslation();
  const isFirstRun = useSession((state) => state.status === 'setup-required');
  const isActive = useMaintenance((state) => state.isActive) && !isFirstRun;
  const runId = useMaintenance((state) => state.runId);
  const leave = useMaintenance((state) => state.leave);
  const signOut = useSession((state) => state.signOut);
  const progress = useQuery({
    queryKey: ['maintenance', runId],
    enabled: isActive,
    /**
     * How soon to ask again: not once the restore has ended.
     *
     * @param query - The query, with what it last read.
     * @returns Milliseconds, or false to stop.
     */
    refetchInterval: (query) => (query.state.data?.kind === 'ended' ? false : RESTORE_POLL_MS),

    /**
     * Asks how the restore goes.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The progress.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => readRestoreProgress(runId, signal),
  });

  if (!isActive) {
    return null;
  }

  const data = progress.data;
  const ended = data?.kind === 'ended' ? data.state : null;
  const isRestored = ended?.outcome === 'restored';
  const percent = data?.kind === 'running' ? data.percent : isRestored ? 100 : null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="maintenance-title"
      className="fixed inset-0 z-[100] grid place-items-center bg-canvas/92 px-4 backdrop-blur-sm"
    >
      <Card radius="panel" className="flex w-full max-w-md flex-col gap-4 p-6">
        <h2 id="maintenance-title" className="text-subhead font-medium text-foreground">
          {ended === null
            ? t('maintenance.title.restoring', 'Restoring from a backup')
            : isRestored
              ? t('maintenance.title.restored', 'Restored')
              : t('maintenance.title.failed', 'The restore did not complete')}
        </h2>

        {ended === null ? (
          <>
            <p className="text-ui text-foreground-muted">
              {t('maintenance.phase', '{{phase}}…', { phase: phaseWords(data) })}
            </p>
            {/* While nothing says how far it is the bar moves without a number, rather than
                telling a screen reader a percentage nobody measured. */}
            <ProgressBar
              percent={percent === null ? null : Math.min(100, percent)}
              label={t('maintenance.progress', 'How far the restore is')}
            />
            <p className="text-caption text-foreground-subtle">
              {t(
                'maintenance.runningNote',
                'The house keeps running until the switch, which takes a few seconds. Everybody signs in again afterwards: the accounts are the backup’s.',
              )}
            </p>
          </>
        ) : isRestored ? (
          <>
            <p className="text-ui text-foreground-muted">
              {t(
                'maintenance.restoredNote',
                'The installation is back as it was when the backup was made. Sign in again with an account from then.',
              )}
            </p>
            {ended.message === null ? null : (
              <p role="alert" className="text-ui text-warning">
                {ended.message}
              </p>
            )}
            <Button
              onClick={() => {
                // The store has already cleared the session when the API cannot be reached.
                void signOut()
                  .catch(() => undefined)
                  .finally(() => {
                    leave();
                    window.location.assign('/');
                  });
              }}
            >
              {t('maintenance.signIn', 'Sign in')}
            </Button>
          </>
        ) : (
          <>
            <p className="text-ui text-foreground-muted">
              {ended.outcome === 'rolled_back'
                ? t(
                    'maintenance.rolledBack',
                    'Everything was put back as it was before the restore.',
                  )
                : ended.outcome === 'manual'
                  ? t(
                      'maintenance.manual',
                      'Putting things back did not complete either: the installation needs looking at.',
                    )
                  : t('maintenance.unchanged', 'Nothing was changed.')}
            </p>
            <div className="max-h-48 overflow-auto rounded-field border border-border bg-surface-raised p-3">
              <p role="alert" className="text-ui break-words whitespace-pre-wrap text-danger">
                {ended.message ?? t('maintenance.failed', 'The restore failed.')}
              </p>
            </div>
            <Button
              variant="ghost"
              onClick={() => {
                leave();
                window.location.reload();
              }}
            >
              {t('maintenance.back', 'Back')}
            </Button>
          </>
        )}
      </Card>
    </div>
  );
}
