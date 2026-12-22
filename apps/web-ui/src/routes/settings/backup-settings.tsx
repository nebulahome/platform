/**
 * Backups: when they run and what they take, the key they are encrypted with, and where they go -
 * each location its own card, with its room and its backups to download, restore, keep or delete,
 * and a backup file to upload to it.
 *
 * The schedule and the parts are settings, edited into a draft and saved together like the other
 * server settings; saving them tells the backup service at once, and the next run on this page is
 * its answer. The locations are saved as they are changed, one dialog each. Every size here is an
 * estimate - what is on disk now, or the last backup's measured parts grown in proportion - and
 * says so: an archive is compressed and encrypted, and its true size is known once it is made.
 *
 * Seeing all of it needs `settings:read`; changing it `settings:write`; the key and restoring
 * `backup:restore`, the owner's alone by default.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  backupFrequencySchema,
  backupScheduleSchema,
  backupSectionsSchema,
  type BackupArchive,
  type BackupFrequency,
  type BackupLocationView,
  type BackupRunView,
  type BackupSchedule,
  type BackupSections,
  type BackupStatusView,
  type DayOfWeek,
  type JsonValue,
  type SettingsResponse,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  Disclosure,
  FormMessage,
  Loading,
  Modal,
  ModalActions,
  ModalMark,
  SaveBar,
  Segmented,
  Switch,
  TextField,
  WeekdayPicker,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import {
  BACKUP_QUERY_KEYS,
  cancelBackup,
  downloadBackupKey,
  fetchBackupLocations,
  fetchBackupRuns,
  fetchBackupStatus,
  startBackup,
} from '@/backup/api';
import { expectedArchiveBytes } from '@/backup/estimates';
import { useBackupProgress } from '@/backup/use-backup-progress';
import { Loaded } from '@/components/loaded';
import { PasswordField } from '@/components/password-field';
import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { absoluteTime, durationText, relativeTime } from '@/lib/format-time';
import { isWaiting } from '@/lib/is-waiting';
import { saveTextFile } from '@/lib/save-text-file';
import { signalled } from '@/lib/signalled';
import { DeleteArchiveDialog } from '@/routes/settings/backup/delete-archive-dialog';
import { LocationCard } from '@/routes/settings/backup/location-card';
import { LocationEditDialog } from '@/routes/settings/backup/location-edit-dialog';
import { LocationWizard } from '@/routes/settings/backup/location-wizard';
import { useUpload } from '@/routes/settings/backup/upload-store';
import { UploadWizard } from '@/routes/settings/backup/upload-wizard';
import { BackupProgressCard } from '@/routes/settings/backup-progress-card';
import {
  browserTimeZone,
  isSameJson,
  phaseName,
  runOutcome,
  sectionName,
  triggerName,
} from '@/routes/settings/backup-text';
import { QuietProfile } from '@/routes/settings/quiet-profile';
import { RestoreDialog } from '@/routes/settings/restore-dialog';
import {
  HeroCard,
  HeroIcon,
  SettingsCard,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  UnreadSection,
} from '@/routes/settings/settings-ui';
import { SETTINGS_QUERY_KEYS, fetchServerSettings, updateServerSettings } from '@/settings/api';

/** The settings this page edits. */
const KEYS = {
  enabled: 'backup.enabled',
  sections: 'backup.sections',
  schedule: 'backup.schedule',
  frequency: 'backup.frequency',
} as const;

/** What a schedule that cannot be understood is taken for. */
const DEFAULT_SCHEDULE: BackupSchedule = { mode: 'quietest', time: '03:00', timezone: 'UTC' };

/** The optional parts, with a line saying what each is. */
const OPTIONAL_SECTIONS: readonly {
  readonly key: keyof BackupSections;
  readonly note: Message;
}[] = [
  {
    key: 'history',
    note: defineMessage(
      'backup.sectionNotes.history',
      'Readings, state changes, automation traces and logs',
    ),
  },
  {
    key: 'packages',
    note: defineMessage(
      'backup.sectionNotes.packages',
      'The installed feature packages and what they keep',
    ),
  },
  {
    key: 'containers',
    note: defineMessage(
      'backup.sectionNotes.containers',
      'The folders and volumes of the containers Nebula runs',
    ),
  },
];

/** What the key dialog needs. */
type KeyDialogProps = {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onDownloaded: () => void;
};

/**
 * Downloading the backup key, with the password typed again.
 *
 * @param props - See {@link KeyDialogProps}.
 * @returns The dialog.
 */
function KeyDialog(props: KeyDialogProps) {
  const { t } = useTranslation();
  const { isOpen, onClose, onDownloaded } = props;
  const [password, setPassword] = useState('');
  const download = useMutation({
    /**
     * Fetches the key file.
     *
     * @returns The file.
     */
    mutationFn: async () => downloadBackupKey(password),
    /**
     * Saves the file and closes.
     *
     * @param file - The key file.
     */
    onSuccess: (file) => {
      saveTextFile(
        `nebulahome-backup-key-${file.keyId.slice(0, 8)}.json`,
        `${JSON.stringify(file, null, 2)}\n`,
        'application/json',
      );
      setPassword('');
      onDownloaded();
      onClose();
    },
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      layout="card"
      size="small"
      isSheetOnPhone
      closesOnBackdrop={false}
      lead={
        <ModalMark tone="primary">
          <AppIcon id="key" size={20} />
        </ModalMark>
      }
      title={t('backup.key.downloadTitle', 'Download the backup key')}
      footer={
        <ModalActions
          start={
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
          }
        >
          <Button
            isBusy={download.isPending}
            disabled={password === ''}
            onClick={() => {
              download.mutate();
            }}
          >
            {t('common.download', 'Download')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-ui text-foreground-muted">
          {t(
            'backup.key.downloadNote',
            'Keep it somewhere other than this machine: a password manager, a USB stick in a drawer. Without it, a backup opens nowhere else; with it, anybody can open every backup.',
          )}
        </p>
        <PasswordField
          label={t('backup.key.password', 'Your password')}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          hasRules={false}
        />
        {download.isError ? <FormMessage>{toMessage(download.error)}</FormMessage> : null}
      </div>
    </Modal>
  );
}

/**
 * The line under the switch: the next backup, and the last.
 *
 * @param status - The backups' state.
 * @param isEnabled - Whether they are on, as the page shows it.
 * @returns The line.
 */
function scheduleNote(status: BackupStatusView | undefined, isEnabled: boolean): ReactNode {
  const last = status?.lastBackup;
  const lastText =
    last?.finishedAt == null
      ? translate('backup.status.none', 'No backup yet')
      : last.archiveBytes === null
        ? translate('backup.status.last', 'Last {{when}}', { when: relativeTime(last.finishedAt) })
        : translate('backup.status.lastSized', 'Last {{when}}, {{size}}', {
            when: relativeTime(last.finishedAt),
            size: formatBytes(last.archiveBytes),
          });

  if (!isEnabled) {
    return translate('backup.status.offNote', 'Off: backups are taken only by hand. {{last}}.', {
      last: lastText,
    });
  }

  const next = status?.schedule.nextRunAt;

  return next == null
    ? translate('backup.status.atOnceNote', 'Saved changes take effect at once. {{last}}.', {
        last: lastText,
      })
    : translate('backup.status.nextNote', 'Next {{when}}. {{last}}.', {
        when: absoluteTime(next),
        last: lastText,
      });
}

/**
 * The line at the top of the page, as the board draws it: how the last backup went, whether more
 * will come on their own, and how big each is likely to be.
 *
 * @param status - The service's state.
 * @param isEnabled - Whether automatic backups are on, draft included; null when the settings
 *   could not be read.
 * @param archiveBytes - The expected size of an archive, or null before anything is known.
 * @returns The headline and the line under it.
 */
function statusLine(
  status: BackupStatusView,
  isEnabled: boolean | null,
  archiveBytes: number | null,
): { readonly title: string; readonly note: string } {
  const last = status.lastBackup;
  const next = status.schedule.nextRunAt;
  const title =
    last?.finishedAt == null
      ? translate('backup.status.none', 'No backup yet')
      : last.status === 'success'
        ? translate('backup.status.lastBackup', 'Last backup {{when}}', {
            when: relativeTime(last.finishedAt),
          })
        : translate('backup.status.lastFailed', 'The last backup did not finish');
  const parts = [
    isEnabled === null
      ? null
      : isEnabled
        ? next === null
          ? translate('backup.status.on', 'Automatic backups are on')
          : translate('backup.status.next', 'Next {{when}}', { when: absoluteTime(next) })
        : translate('backup.status.off', 'Automatic backups are off'),
    archiveBytes === null
      ? null
      : translate('backup.status.each', '≈ {{size}} each, encrypted', {
          size: formatBytes(archiveBytes),
        }),
  ].filter((part) => part !== null);

  return { title, note: parts.join(' · ') };
}

/**
 * Renders the Backup page.
 *
 * @returns The page.
 */
export function BackupSettings() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const canWrite = can('settings:write');
  const canRestore = can('backup:restore');
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Readonly<Record<string, JsonValue>>>({});
  const [saveError, setSaveError] = useState<string | undefined>(undefined);
  const [isSaving, setSaving] = useState(false);
  const [editing, setEditing] = useState<BackupLocationView | null>(null);
  const [isAdding, setAdding] = useState(false);
  const [uploading, setUploading] = useState<{
    readonly location: BackupLocationView;
    readonly file: File | null;
  } | null>(null);
  const [deleting, setDeleting] = useState<{
    readonly archive: BackupArchive;
    readonly locationName: string;
  } | null>(null);
  const [isKeyOpen, setKeyOpen] = useState(false);
  const [restoring, setRestoring] = useState<BackupArchive | null>(null);
  const highlight = useUpload((state) => state.highlight);

  const status = useQuery({
    queryKey: BACKUP_QUERY_KEYS.status,
    /**
     * How soon to ask again: often while a backup runs, rarely otherwise.
     *
     * @param query - The query, with what it last read.
     * @returns Milliseconds.
     */
    refetchInterval: (query) => (query.state.data?.active == null ? 60_000 : 2000),

    /**
     * Reads the backups' state.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The state.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => fetchBackupStatus(signal),
  });
  const isRunning = status.data?.active != null;
  const settings = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.server,
    queryFn: signalled(fetchServerSettings),
  });
  const locations = useQuery({
    queryKey: BACKUP_QUERY_KEYS.locations,
    refetchInterval: isRunning ? 5000 : false,
    queryFn: signalled(fetchBackupLocations),
  });
  const runs = useQuery({
    queryKey: BACKUP_QUERY_KEYS.runs,
    refetchInterval: isRunning ? 3000 : 60_000,
    queryFn: signalled(fetchBackupRuns),
  });
  const progress = useBackupProgress(status.data?.active, runs.data);

  const stored = new Map((settings.data?.items ?? []).map((item) => [item.key, item.value]));
  /**
   * A setting as the page shows it: the draft's value, or the stored one.
   *
   * @param key - The setting.
   * @returns Its value.
   */
  const shown = (key: string): JsonValue | undefined =>
    key in draft ? draft[key] : stored.get(key);
  const isEnabled = shown(KEYS.enabled) === true;
  const sectionsParsed = backupSectionsSchema.safeParse(shown(KEYS.sections));
  const sections: BackupSections = sectionsParsed.success
    ? sectionsParsed.data
    : { history: true, packages: true, containers: true };
  const scheduleParsed = backupScheduleSchema.safeParse(shown(KEYS.schedule));
  const schedule = scheduleParsed.success ? scheduleParsed.data : DEFAULT_SCHEDULE;
  const frequencyParsed = backupFrequencySchema.safeParse(shown(KEYS.frequency));
  const frequency: BackupFrequency = frequencyParsed.success
    ? frequencyParsed.data
    : { mode: 'daily' };
  // Which parts are taken is a setting: without it, the size is not known either.
  const archiveBytes =
    settings.data === undefined ? null : expectedArchiveBytes(status.data, sections);
  const isDirty = Object.keys(draft).length > 0;

  /**
   * Records an edit, or forgets it when it matches what the server holds.
   *
   * @param key - The setting.
   * @param value - Its new value.
   */
  const edit = (key: string, value: JsonValue): void => {
    setSaveError(undefined);

    const next = { ...draft };

    if (isSameJson(stored.get(key), value)) {
      /* eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the keys are this page's
         four settings, not input. */
      delete next[key];
    } else {
      next[key] = value;
    }

    setDraft(next);
  };

  /**
   * Changes the schedule, meaning its time in this browser's time zone.
   *
   * @param change - What changes.
   */
  const editSchedule = (change: Partial<BackupSchedule>): void => {
    edit(KEYS.schedule, { ...schedule, ...change, timezone: browserTimeZone() });
  };

  /** Sends the draft. */
  const save = (): void => {
    setSaveError(undefined);
    setSaving(true);

    void (async (): Promise<void> => {
      try {
        const answer = await updateServerSettings(draft);

        queryClient.setQueryData<SettingsResponse>(SETTINGS_QUERY_KEYS.server, answer);
        setDraft({});
        await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.status });
      } catch (cause: unknown) {
        setSaveError(toMessage(cause));
      } finally {
        setSaving(false);
      }
    })();
  };

  const backUpNow = useMutation({
    /**
     * Starts a backup.
     *
     * @returns The run's id.
     */
    mutationFn: startBackup,
    /**
     * Shows what changed.
     *
     * @returns Once the page has read it again.
     */
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.status });
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.runs });
    },
  });
  if (status.isError) {
    return (
      <SettingsPage path="/settings/system/backup">
        <FormMessage>
          {t('backup.unreachable', 'The backup service could not be reached: {{message}}', {
            message: toMessage(status.error),
          })}
        </FormMessage>
      </SettingsPage>
    );
  }

  if (status.isPending || isWaiting(settings, locations, runs)) {
    return (
      <SettingsPage path="/settings/system/backup">
        <Loading size="page" />
      </SettingsPage>
    );
  }

  const data = status.data;
  const quiet = data.quietTime;
  const estimates = data.estimates;
  const active = data.active;
  const keyInfo = data.key;
  const headline = statusLine(data, settings.data === undefined ? null : isEnabled, archiveBytes);

  return (
    <SettingsPage path="/settings/system/backup">
      {progress.shown === null ? null : (
        <BackupProgressCard
          run={progress.shown}
          hasHistory={sections.history}
          hasPackages={sections.packages}
          hasContainers={sections.containers}
          locationCount={(locations.data ?? []).filter((location) => location.isEnabled).length}
          onDismiss={progress.dismiss}
        />
      )}

      <HeroCard
        leading={<HeroIcon icon="hard-drive" />}
        title={headline.title}
        subtitle={headline.note}
        actions={
          canWrite ? (
            isRunning && active?.kind === 'backup' ? (
              <Button
                variant="ghost"
                onClick={() => {
                  void cancelBackup(active.runId);
                }}
              >
                {t('backup.stop', 'Stop')}
              </Button>
            ) : (
              <Button
                isBusy={backUpNow.isPending}
                disabled={isRunning}
                onClick={() => {
                  backUpNow.mutate();
                }}
              >
                <AppIcon id="download" size={16} />
                {t('backup.now', 'Back up now')}
              </Button>
            )
          ) : undefined
        }
      />

      {active?.kind !== 'restore' && !backUpNow.isError ? null : (
        <SettingsCard>
          {active?.kind !== 'restore' ? null : (
            <SettingsRow
              title={t('backup.restoring', 'Restoring…')}
              note={`${phaseName(active.phase)}${
                active.bytesTotal === null || active.bytesTotal === 0
                  ? ''
                  : ` · ${String(Math.round(active.bytesDone))}%`
              } · ${t('backup.started', 'started {{when}}', { when: relativeTime(active.startedAt) })}`}
            />
          )}
          {backUpNow.isError ? (
            <SettingsRow
              title={t('backup.didNotStart', 'The backup did not start')}
              note={<span className="text-danger">{toMessage(backUpNow.error)}</span>}
            />
          ) : null}
        </SettingsCard>
      )}

      {settings.data === undefined ? (
        <UnreadSection label={t('backup.schedule', 'Schedule')} query={settings} />
      ) : (
        <>
          <SettingsSection label={t('backup.schedule', 'Schedule')}>
            <SettingsRow
              searchId="backup.automatic"
              title={t('backup.automatic', 'Automatic backups')}
              note={scheduleNote(data, isEnabled)}
              control={
                <Switch
                  label={t('backup.automatic', 'Automatic backups')}
                  isOn={isEnabled}
                  disabled={!canWrite}
                  onChange={(isOn) => {
                    edit(KEYS.enabled, isOn);
                  }}
                />
              }
            />

            <SettingsRow
              searchId="backup.frequency"
              title={t('backup.frequency', 'How often')}
              note={
                frequency.mode === 'daily'
                  ? t('backup.frequencyNotes.daily', 'Every day.')
                  : frequency.mode === 'weekly'
                    ? t('backup.frequencyNotes.weekly', 'Once a week, on the day chosen.')
                    : t('backup.frequencyNotes.custom', 'On the days chosen.')
              }
              control={
                <Segmented
                  label={t('backup.frequency', 'How often')}
                  disabled={!canWrite}
                  value={frequency.mode}
                  options={[
                    { value: 'daily', label: t('backup.frequencies.daily', 'Daily') },
                    { value: 'weekly', label: t('backup.frequencies.weekly', 'Weekly') },
                    { value: 'custom', label: t('backup.frequencies.custom', 'Custom') },
                  ]}
                  onChange={(mode) => {
                    const days: DayOfWeek[] =
                      frequency.mode === 'custom'
                        ? frequency.days
                        : frequency.mode === 'weekly'
                          ? [frequency.day]
                          : ['sunday'];

                    edit(
                      KEYS.frequency,
                      mode === 'daily'
                        ? { mode }
                        : mode === 'weekly'
                          ? { mode, day: days[0] ?? 'sunday' }
                          : { mode, days },
                    );
                  }}
                />
              }
            >
              {frequency.mode === 'daily' ? undefined : (
                <WeekdayPicker
                  label={
                    frequency.mode === 'weekly'
                      ? t('backup.theDay', 'The day')
                      : t('backup.theDays', 'The days')
                  }
                  isSingle={frequency.mode === 'weekly'}
                  disabled={!canWrite}
                  value={frequency.mode === 'weekly' ? [frequency.day] : frequency.days}
                  onChange={(days) => {
                    if (frequency.mode === 'weekly') {
                      edit(KEYS.frequency, { mode: 'weekly', day: days[0] ?? frequency.day });
                    } else if (days.length > 0) {
                      edit(KEYS.frequency, { mode: 'custom', days });
                    }
                  }}
                />
              )}
            </SettingsRow>

            <SettingsRow
              searchId="backup.when"
              title={t('backup.when', 'When')}
              note={
                schedule.mode === 'fixed' ? (
                  t('backup.whenFixed', 'At {{time}}, {{zone}} time.', {
                    time: schedule.time,
                    zone: schedule.timezone,
                  })
                ) : quiet.state === 'ready' ? (
                  <>
                    {t('backup.quietest', 'When the house is quietest:')}{' '}
                    <strong className="font-medium text-foreground">{quiet.time}</strong>
                    {quiet.quietFrom === null || quiet.quietTo === null
                      ? ''
                      : t('backup.quietStretch', ', quiet from {{from}} to {{to}}', {
                          from: quiet.quietFrom,
                          to: quiet.quietTo,
                        })}
                    {t(
                      'backup.learned',
                      ' - learned from {{days}} days of activity, {{zone}} time.',
                      {
                        days: quiet.daysOfData,
                        zone: quiet.timezone ?? schedule.timezone,
                      },
                    )}
                  </>
                ) : quiet.state === 'learning' ? (
                  t(
                    'backup.learning',
                    "Learning the house's activity ({{days}} of {{needed}} days): at {{time}} until then.",
                    { days: quiet.daysOfData, needed: quiet.daysNeeded, time: schedule.time },
                  )
                ) : (
                  t('backup.cannotLearn', '{{reason}}: at {{time}} instead.', {
                    reason:
                      quiet.reason ?? t('backup.loadUnlearnable', 'The activity cannot be learned'),
                    time: schedule.time,
                  })
                )
              }
              control={
                <div className="flex items-center gap-2">
                  {schedule.mode === 'fixed' ? (
                    <TextField
                      label={t('backup.time', 'Time')}
                      isLabelHidden
                      type="time"
                      disabled={!canWrite}
                      value={schedule.time}
                      className="w-28"
                      onChange={(event) => {
                        if (/^\d{2}:\d{2}$/u.test(event.target.value)) {
                          editSchedule({ time: event.target.value });
                        }
                      }}
                    />
                  ) : null}
                  <Segmented
                    label={t('backup.when', 'When')}
                    disabled={!canWrite}
                    value={schedule.mode}
                    options={[
                      { value: 'fixed', label: t('backup.modes.fixed', 'At a time') },
                      { value: 'quietest', label: t('backup.modes.quietest', 'Quietest') },
                    ]}
                    onChange={(mode) => {
                      editSchedule({ mode });
                    }}
                  />
                </div>
              }
            >
              {schedule.mode === 'quietest' && quiet.profile.length > 0 ? (
                <QuietProfile profile={quiet.profile} time={quiet.time} />
              ) : undefined}
            </SettingsRow>

            {data.problems.length === 0 ? null : (
              <SettingsNote tone="warning">
                {data.problems.map((problem) => problem.message).join(' · ')}
              </SettingsNote>
            )}
          </SettingsSection>

          <SettingsSection label={t('backup.contents', 'Contents')}>
            <SettingsRow
              title={sectionName('configuration')}
              note={
                <>
                  {t(
                    'backup.sectionNotes.configuration',
                    'Users, devices, automations, settings, the installed integrations and the certificate. Always taken.',
                  )}
                  {estimates === null ? '' : ` ≈ ${formatBytes(estimates.configuration)}`}
                </>
              }
              control={
                <span
                  className="text-foreground-subtle"
                  title={t('backup.alwaysIncluded', 'Always included')}
                >
                  <AppIcon id="lock" size={16} />
                </span>
              }
            />
            {OPTIONAL_SECTIONS.map(({ key, note }) => (
              <SettingsRow
                key={key}
                title={sectionName(key)}
                note={`${text(note)}.${estimates === null ? '' : ` ≈ ${formatBytes(estimates[key])}`}`}
                control={
                  <Switch
                    label={sectionName(key)}
                    isOn={sections[key]}
                    disabled={!canWrite}
                    onChange={(isOn) => {
                      edit(KEYS.sections, { ...sections, [key]: isOn });
                    }}
                  />
                }
              />
            ))}
            <SettingsNote>
              {estimates?.basis === 'last-backup'
                ? t(
                    'backup.estimateLast',
                    'Sizes are estimated from what is stored now and from the last backup, so an archive may come out larger or smaller.',
                  )
                : t(
                    'backup.estimate',
                    'Sizes are estimated from what is stored now, so an archive may come out larger or smaller.',
                  )}
              {archiveBytes === null
                ? ''
                : ` ${t(
                    'backup.estimateEach',
                    'With these choices, each backup comes to about {{size}}.',
                    {
                      size: formatBytes(archiveBytes),
                    },
                  )}`}
              {` ${t('backup.estimateFull', 'Every backup is a full copy, encrypted with the backup key.')}`}
            </SettingsNote>
          </SettingsSection>
        </>
      )}

      <SettingsSection label={t('backup.key.section', 'Encryption key')}>
        <SettingsRow
          searchId="backup.key"
          title={
            <span className="flex items-center gap-2">
              {t('backup.key.title', 'Backup key')}
              {keyInfo.downloadedAt === null ? (
                <Badge tone="warning" size="small">
                  {t('backup.key.notDownloaded', 'Not downloaded yet')}
                </Badge>
              ) : null}
            </span>
          }
          note={
            <>
              <span className="font-mono">{keyInfo.keyId.slice(0, 8)}</span>
              {keyInfo.source === 'environment'
                ? ` · ${t('backup.key.fromEnvironment', 'from the environment')}`
                : ''}
              {keyInfo.downloadedAt === null
                ? ` · ${t('backup.key.onlyHere', 'without it, a backup can be restored only on this machine')}`
                : ` · ${t('backup.key.downloaded', 'downloaded {{when}}', {
                    when: relativeTime(keyInfo.downloadedAt),
                  })}`}
            </>
          }
          control={
            canRestore ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setKeyOpen(true);
                }}
              >
                <AppIcon id="download" size={16} />
                {t('common.download', 'Download')}
              </Button>
            ) : undefined
          }
        />
      </SettingsSection>

      <SettingsSection
        label={t('backup.locations', 'Locations')}
        isBare
        action={
          canWrite ? (
            <Button
              variant="ghost"
              onClick={() => {
                setAdding(true);
              }}
            >
              <AppIcon id="plus" size={16} />
              {t('backup.addLocation', 'Add location')}
            </Button>
          ) : undefined
        }
      >
        <Loaded query={locations}>
          {(all) => (
            <div className="flex flex-col gap-3">
              {[...all]
                .sort((a, b) =>
                  a.target.kind === 'system'
                    ? -1
                    : b.target.kind === 'system'
                      ? 1
                      : a.name.localeCompare(b.name),
                )
                .map((location) => (
                  <LocationCard
                    key={location.id}
                    location={location}
                    status={data}
                    frequency={frequency}
                    each={archiveBytes}
                    canWrite={canWrite}
                    canAct={canRestore}
                    highlighted={highlight?.locationId === location.id ? highlight.name : null}
                    onEdit={() => {
                      setEditing(location);
                    }}
                    onUpload={(file) => {
                      setUploading({ location, file });
                    }}
                    onRestore={setRestoring}
                    onDelete={(archive) => {
                      setDeleting({ archive, locationName: location.name });
                    }}
                    onDownloadKey={() => {
                      setKeyOpen(true);
                    }}
                  />
                ))}
            </div>
          )}
        </Loaded>
      </SettingsSection>

      <SettingsSection label={t('backup.recentRuns', 'Recent runs')} isBare={runs.isLoadingError}>
        <Loaded query={runs}>
          {(all) => {
            // A run the card shows, or one still running, is not in the list yet: it moves there
            // once the card is gone.
            const pastRuns = all.filter(
              (run) => run.status !== 'running' && run.id !== progress.shown?.runId,
            );

            return pastRuns.length === 0 ? (
              <p className="py-4 text-ui text-foreground-subtle">
                {t('backup.noRuns', 'Nothing has run yet.')}
              </p>
            ) : (
              pastRuns.map((run) => {
                const outcome = runOutcome(run);
                const took =
                  run.finishedAt === null
                    ? null
                    : run.finishedAt.getTime() - run.startedAt.getTime();
                const taken = run.destinations.filter((each) => each.status === 'success').length;

                return (
                  <SettingsRow
                    key={run.id}
                    title={
                      <span className="flex items-center gap-2">
                        {run.kind === 'restore'
                          ? t('backup.restore', 'Restore')
                          : run.kind === 'upload'
                            ? t('backup.uploadRun', 'Upload')
                            : t('backup.backupRun', 'Backup')}
                        <Badge size="small" tone={outcome.tone}>
                          {outcome.words}
                        </Badge>
                      </span>
                    }
                    note={
                      <>
                        <span title={absoluteTime(run.startedAt)}>
                          {relativeTime(run.startedAt)}
                        </span>
                        {run.kind === 'upload' ? '' : ` · ${triggerName(run.trigger)}`}
                        {run.requestedBy === null
                          ? ''
                          : ` ${t('backup.by', 'by {{name}}', { name: run.requestedBy.username })}`}
                        {run.archiveBytes === null ? '' : ` · ${formatBytes(run.archiveBytes)}`}
                        {took === null ? '' : ` · ${durationText(took)}`}
                        {run.kind === 'upload'
                          ? run.destinations.map(
                              (each) =>
                                ` · ${t('backup.uploadTo', 'to {{name}}', { name: each.name })}`,
                            )
                          : null}
                        {run.kind === 'upload' || run.destinations.length === 0
                          ? ''
                          : ` · ${t('backup.locationsTaken', '{{taken}} of {{count}} locations', {
                              taken,
                              count: run.destinations.length,
                            })}`}
                      </>
                    }
                  >
                    {run.error === null &&
                    run.destinations.every((each) => each.error === null) ? undefined : (
                      <RunWhy run={run} />
                    )}
                  </SettingsRow>
                );
              })
            );
          }}
        </Loaded>
      </SettingsSection>

      {canWrite && isDirty ? (
        <SaveBar
          count={Object.keys(draft).length}
          error={saveError}
          onDiscard={() => {
            setDraft({});
            setSaveError(undefined);
          }}
          onSave={save}
          isBusy={isSaving}
        />
      ) : null}

      <LocationWizard
        isOpen={isAdding}
        status={data}
        frequency={frequency}
        each={archiveBytes}
        onClose={() => {
          setAdding(false);
        }}
      />
      <LocationEditDialog
        location={editing}
        status={data}
        frequency={frequency}
        each={archiveBytes}
        onClose={() => {
          setEditing(null);
        }}
      />
      <UploadWizard
        // Afresh for each opening, so the file dropped on a card is its first.
        key={
          uploading === null ? 'closed' : `${uploading.location.id}/${uploading.file?.name ?? ''}`
        }
        location={uploading?.location ?? null}
        initialFile={uploading?.file ?? null}
        status={data}
        onClose={() => {
          setUploading(null);
        }}
        onRestore={setRestoring}
      />
      <DeleteArchiveDialog
        target={deleting}
        onClose={() => {
          setDeleting(null);
        }}
      />
      <KeyDialog
        // Afresh for each opening, as the next one: a password typed and cancelled is forgotten.
        key={isKeyOpen ? 'key-open' : 'key-closed'}
        isOpen={isKeyOpen}
        onClose={() => {
          setKeyOpen(false);
        }}
        onDownloaded={() => {
          void queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.status });
        }}
      />
      <RestoreDialog
        key={restoring === null ? 'closed' : `${restoring.locationId}/${restoring.name}`}
        archive={restoring}
        onClose={() => {
          setRestoring(null);
        }}
      />
    </SettingsPage>
  );
}

/**
 * Why a run failed, folded away until asked for.
 *
 * @param props - The run.
 * @param props.run - The run.
 * @returns The fold.
 */
function RunWhy(props: { readonly run: BackupRunView }) {
  const { t } = useTranslation();
  const { run } = props;

  return (
    <Disclosure label={t('backup.errorDetails', 'Error details')} className="mt-3">
      <div className="flex flex-col gap-1 text-ui break-words whitespace-pre-wrap text-danger">
        {run.error === null ? null : <p>{run.error}</p>}
        {run.destinations
          .filter((each) => each.error !== null)
          .map((each) => (
            <p key={each.locationId}>
              {each.name}: {each.error}
            </p>
          ))}
      </div>
    </Disclosure>
  );
}
