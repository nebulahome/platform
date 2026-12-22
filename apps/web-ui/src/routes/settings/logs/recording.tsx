/**
 * Recording every step of one source: what starts it, and what says it runs.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { LogRecording, LogRecordingRequest } from '@nebulahome/contracts';
import { Button, Note } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { translate } from '@/i18n/messages';
import { toastFailure } from '@/lib/error-message';
import { clockText } from '@/lib/format-time';
import { LOG_QUERY_KEYS, startLogRecording, stopLogRecording } from '@/logs/api';
import { useSourceNames } from '@/logs/log-text';
import { SettingsRow } from '@/routes/settings/settings-ui';

/**
 * Starts and stops a recording.
 *
 * @returns Both, and whether one is under way.
 */
export function useRecording() {
  const queryClient = useQueryClient();

  /**
   * Reads the log again: it says what is being recorded.
   *
   * @returns Once read.
   */
  const onSettled = async (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: LOG_QUERY_KEYS.summary });

  const start = useMutation({
    mutationFn: startLogRecording,
    onError: toastFailure(translate('logs.recording.notStarted', 'The recording did not start')),
    onSettled,
  });
  const stop = useMutation({
    mutationFn: stopLogRecording,
    onError: toastFailure(translate('logs.recording.notStopped', 'The recording did not stop')),
    onSettled,
  });

  return { start, stop };
}

/**
 * Says what is being recorded and until when.
 *
 * @param props - The recording.
 * @param props.recording - The recording.
 * @returns The banner.
 */
export function RecordingNote(props: { readonly recording: LogRecording }) {
  const { t } = useTranslation();
  const { recording } = props;
  const canStop = useSession((state) => state.can('settings:write'));
  const nameOf = useSourceNames();
  const { stop } = useRecording();

  return (
    <Note
      tone="accent"
      size="compact"
      action={
        canStop ? (
          <Button
            variant="ghost"
            size="compact"
            isBusy={stop.isPending}
            onClick={() => {
              stop.mutate();
            }}
          >
            {t('logs.recording.stop', 'Stop')}
          </Button>
        ) : undefined
      }
    >
      {t('logs.recording.running', 'Recording every step of {{name}} until {{time}}', {
        name: nameOf(recording),
        time: clockText(recording.until),
      })}
    </Note>
  );
}

/**
 * Offers to record every step of a source, or says it is being recorded.
 *
 * @param props - The source and the recording that runs.
 * @param props.source - The source.
 * @param props.recording - The recording that runs, of this source or another.
 * @returns The row.
 */
export function RecordingRow(props: {
  readonly source: LogRecordingRequest;
  readonly recording: LogRecording | null;
}) {
  const { t } = useTranslation();
  const { source, recording } = props;
  const nameOf = useSourceNames();
  const { start } = useRecording();

  if (recording?.kind === source.kind && recording.id === source.id) {
    return <RecordingNote recording={recording} />;
  }

  return (
    <SettingsRow
      title={t('logs.recording.offer', 'Record every step of {{name}}', { name: nameOf(source) })}
      note={t(
        'logs.recording.why',
        'For 30 minutes, to see what it does right before the problem. Then it stops by itself.',
      )}
      control={
        <Button
          variant="ghost"
          size="compact"
          isBusy={start.isPending}
          onClick={() => {
            start.mutate(source);
          }}
        >
          {t('logs.recording.start', 'Start')}
        </Button>
      }
    />
  );
}
