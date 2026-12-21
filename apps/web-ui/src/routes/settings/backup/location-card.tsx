/**
 * One backup location, as its own card: what and where it is, what it keeps, its room, why it
 * does not work when it does not, and its backups. A backup file dropped on it is uploaded there.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  BackupArchive,
  BackupFrequency,
  BackupLocationView,
  BackupStatusView,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  cn,
  IconButton,
  IconWell,
  Note,
  Switch,
  toast,
  Tooltip,
  type UiIconId,
} from '@nebulahome/ui';

import { BACKUP_QUERY_KEYS, testBackupLocation, updateBackupLocation } from '@/backup/api';
import { formOf, targetOf } from '@/backup/location-form';
import { toMessage, toastFailure } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { relativeTime } from '@/lib/format-time';
import { ArchiveTable } from '@/routes/settings/backup/archive-table';
import { LocationSpace } from '@/routes/settings/backup/location-space';
import { isUploading, useUpload } from '@/routes/settings/backup/upload-store';
import { kindName, targetText } from '@/routes/settings/backup-text';
import { RowIcon, SettingsCard, SettingsNote, SettingsRow } from '@/routes/settings/settings-ui';

/**
 * The icon of a location's kind: a USB stick for a disk mounted under `/mnt` or `/media`.
 *
 * @param location - The location.
 * @returns The icon.
 */
export function locationIcon(location: BackupLocationView): UiIconId {
  const { target } = location;

  switch (target.kind) {
    case 'system':
      return 'folder';
    case 'local':
      return /^\/(?:mnt|media)\//u.test(target.path) ? 'usb' : 'folder';
    case 'smb':
      return 'server';
    case 'nfs':
      return 'network';
    case 'ftp':
      return 'globe';
  }
}

/** What the card needs. */
export type LocationCardProps = {
  readonly location: BackupLocationView;
  readonly status: BackupStatusView;
  readonly frequency: BackupFrequency;

  /** The size a backup is expected to have; null before anything is known. */
  readonly each: number | null;

  /** Whether the person may change the locations. */
  readonly canWrite: boolean;

  /** Whether the person may upload, download, restore, keep and delete backups. */
  readonly canAct: boolean;

  /** A backup to light up in the table: one just uploaded. */
  readonly highlighted: string | null;
  readonly onEdit: () => void;

  /** Opens the upload wizard, with a file when one was dropped. */
  readonly onUpload: (file: File | null) => void;
  readonly onRestore: (archive: BackupArchive) => void;
  readonly onDelete: (archive: BackupArchive) => void;
  readonly onDownloadKey: () => void;
};

/**
 * Renders a location's card.
 *
 * @param props - See {@link LocationCardProps}.
 * @returns The card.
 */
export function LocationCard(props: LocationCardProps) {
  const { t } = useTranslation();
  const { location, status, frequency, each, canWrite, canAct, highlighted } = props;
  const queryClient = useQueryClient();
  const [isDropOver, setDropOver] = useState(false);
  const isRunActive = status.active !== null;
  const isFailing = location.lastResult === 'failure';
  const isRemote =
    location.target.kind === 'smb' ||
    location.target.kind === 'nfs' ||
    location.target.kind === 'ftp';
  const uploading = useUpload((state) => (isUploading(state.job) ? state.job : null));
  // This card's own upload is opened again from here, whatever it is doing.
  const uploadRefusal =
    uploading !== null
      ? uploading.locationId === location.id
        ? null
        : t('backup.card.uploading', 'Waits for the upload to {{name}}', {
            name: uploading.locationName,
          })
      : isRunActive
        ? t('backup.card.busy', 'Waits for the backup that is running')
        : isFailing && isRemote
          ? t('backup.location.lastFailed', 'The last backup here failed')
          : null;
  const canDrop = canAct && uploadRefusal === null && uploading === null;

  const toggle = useMutation({
    /**
     * Turns the location on or off.
     *
     * @param isEnabled - On or off.
     * @returns The location.
     */
    mutationFn: async (isEnabled: boolean) => updateBackupLocation(location.id, { isEnabled }),
    /**
     * Reads the locations again.
     *
     * @returns Once read.
     */
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
    },
    onError: toastFailure(t('backup.menu.keepFailed', 'Couldn’t change it')),
  });
  const tryAgain = useMutation({
    /**
     * Tries the location again, with its saved password.
     *
     * @returns What was found.
     */
    mutationFn: async () =>
      testBackupLocation({ target: targetOf(formOf(location)), locationId: location.id }),
    /**
     * Says how it went, and reads the locations again.
     *
     * @param result - What was found.
     * @returns Once read.
     */
    onSuccess: async (result) => {
      if (result.isReachable) {
        toast.success({
          title: t('backup.card.reachableAgain', '{{name}} answers again', { name: location.name }),
          message: t('backup.card.reachableAgainLine', 'The next backup is written there.'),
        });
      } else {
        toast.error({
          title: t('backup.card.stillUnreachable', '{{name}} is still not reachable', {
            name: location.name,
          }),
          ...(result.message === null ? {} : { message: result.message }),
        });
      }

      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
    },
    /**
     * Says it is still not reachable, and why.
     *
     * @param error - The failure.
     */
    onError: (error) => {
      toast.error({
        title: t('backup.card.stillUnreachable', '{{name}} is still not reachable', {
          name: location.name,
        }),
        message: toMessage(error),
      });
    },
  });

  /**
   * Takes a file dropped on the card to the upload wizard.
   *
   * @param event - The drop.
   */
  const drop = (event: DragEvent<HTMLDivElement>): void => {
    setDropOver(false);

    const [file] = event.dataTransfer.files;

    if (!canDrop || file === undefined) {
      return;
    }

    event.preventDefault();
    props.onUpload(file);
  };

  const retention =
    location.retention.mode === 'count'
      ? t('backup.keepsLast', 'keeps the last {{count}}', { count: location.retention.value })
      : t('backup.keepsDays', 'keeps {{count}} days', { count: location.retention.value });
  const upload = (
    <IconButton
      variant="raised"
      label={t('backup.card.upload', 'Upload a backup to {{name}}', { name: location.name })}
      disabled={uploadRefusal !== null}
      onClick={() => {
        props.onUpload(null);
      }}
    >
      <AppIcon id="upload" size={15} />
    </IconButton>
  );

  return (
    <div
      id={`backup-location-${location.id}`}
      className="relative scroll-mt-24"
      onDragOver={(event) => {
        if (canDrop && event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          setDropOver(true);
        }
      }}
      onDragLeave={(event) => {
        // Leaving for a child is not leaving.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDropOver(false);
        }
      }}
      onDrop={drop}
    >
      <SettingsCard className={cn(isDropOver && 'ring-1 ring-primary')}>
        <SettingsRow
          leading={
            <RowIcon>
              <AppIcon id={locationIcon(location)} size={16} />
            </RowIcon>
          }
          title={
            <span className="flex items-center gap-2">
              {location.name}
              <Badge size="small" tone="neutral">
                {kindName(location.target.kind)}
              </Badge>
            </span>
          }
          note={
            location.isEnabled ? (
              <>
                <span className="break-all">{targetText(location)}</span>
                {` · ${retention}`}
                {location.lastSuccessAt === null
                  ? ''
                  : ` · ${t('backup.lastBackupWhen', 'last backup {{when}}', {
                      when: relativeTime(location.lastSuccessAt),
                    })}`}
              </>
            ) : (
              <>
                <span className="break-all">{targetText(location)}</span>
                {` · ${t('backup.card.turnedOff', 'turned off')}`}
              </>
            )
          }
          control={
            <>
              {canAct ? (
                uploadRefusal === null ? (
                  upload
                ) : (
                  <Tooltip text={uploadRefusal}>{upload}</Tooltip>
                )
              ) : null}
              {canWrite ? (
                <IconButton
                  variant="raised"
                  label={t('backup.card.edit', 'Edit {{name}}', { name: location.name })}
                  onClick={props.onEdit}
                >
                  <AppIcon id="pencil" size={15} />
                </IconButton>
              ) : null}
              <Switch
                label={t('backup.writeTo', 'Write backups to {{name}}', { name: location.name })}
                isOn={location.isEnabled}
                disabled={!canWrite}
                isBusy={toggle.isPending}
                onChange={(isOn) => {
                  toggle.mutate(isOn);
                }}
              />
            </>
          }
        />

        {isFailing ? (
          <div className="pb-3.5">
            <Note
              tone="danger"
              action={
                // This machine's own folder has no connection to try: the next backup does.
                canWrite && location.target.kind !== 'system' ? (
                  <Button
                    variant="ghost"
                    size="compact"
                    isBusy={tryAgain.isPending}
                    onClick={() => {
                      tryAgain.mutate();
                    }}
                  >
                    {t('backup.card.tryAgain', 'Try again')}
                  </Button>
                ) : undefined
              }
            >
              <span className="flex flex-col gap-0.5">
                <span className="font-medium text-foreground">
                  {t('backup.location.lastFailed', 'The last backup here failed')}
                </span>
                <span className="break-words whitespace-pre-wrap">
                  {location.lastError}
                  {location.lastSuccessAt === null
                    ? ''
                    : ` ${t('backup.card.lastWorked', 'Last worked {{when}}.', {
                        when: relativeTime(location.lastSuccessAt),
                      })}`}
                </span>
              </span>
            </Note>
          </div>
        ) : null}

        <LocationSpace location={location} each={each} frequency={frequency} canFix={canWrite} />

        {location.isEnabled ? null : (
          <SettingsNote>
            {t(
              'backup.card.offNote',
              'New backups are not written here while it is off. The ones already here stay, and can be downloaded and restored.',
            )}
          </SettingsNote>
        )}

        <ArchiveTable
          location={location}
          status={status}
          canAct={canAct}
          highlighted={highlighted}
          onRestore={props.onRestore}
          onDelete={props.onDelete}
          onDownloadKey={props.onDownloadKey}
        />

        {canAct ? null : (
          <SettingsNote icon={<AppIcon id="lock" size={14} />}>
            {t(
              'backup.card.readOnly',
              'Your role cannot upload, download, restore or delete backups.',
            )}
          </SettingsNote>
        )}
      </SettingsCard>

      {isDropOver ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-1.5 flex flex-col items-center justify-center gap-2.5 rounded-tile border border-dashed border-primary bg-surface/90 text-center"
        >
          <IconWell size={40} tone="primary">
            <AppIcon id="upload" size={20} />
          </IconWell>
          <span className="text-title font-medium text-foreground">
            {t('backup.upload.dropTo', 'Drop to upload to {{name}}', { name: location.name })}
          </span>
          {location.freeBytes === null ? null : (
            <span className="text-ui-sm text-foreground-subtle">
              {t('system.free', '{{size}} free', { size: formatBytes(location.freeBytes) })}
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}
