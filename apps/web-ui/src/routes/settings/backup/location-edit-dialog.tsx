/**
 * Changing a backup location, on one page: its connection (a summary, with Change… for the
 * fields and their check), its name, what it keeps, whether backups go there, and removing it.
 *
 * A location that does not work opens with its fields shown, why on top, and the check run once.
 * The system location takes only what it keeps and whether it is on.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  BackupArchiveList,
  BackupFrequency,
  BackupLocationView,
  BackupStatusView,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  FormMessage,
  IconWell,
  Modal,
  ModalActions,
  ModalMark,
  Note,
  TextField,
} from '@nebulahome/ui';

import { archivesOf, BACKUP_QUERY_KEYS, updateBackupLocation } from '@/backup/api';
import { formOf, targetOf, type LocationForm } from '@/backup/location-form';
import { removedBy, spaceOf } from '@/backup/space';
import { toMessage } from '@/lib/error-message';
import { relativeTime } from '@/lib/format-time';
import { ConnectionCheck, useConnectionCheck } from '@/routes/settings/backup/connection-check';
import { locationIcon } from '@/routes/settings/backup/location-card';
import { addressOf, KeepFields, LocationFields } from '@/routes/settings/backup/location-fields';
import { RemoveLocationDialog } from '@/routes/settings/backup/remove-location-dialog';
import { kindName } from '@/routes/settings/backup-text';

/** What the dialog needs. */
export type LocationEditDialogProps = {
  /** The location; closed when null. */
  readonly location: BackupLocationView | null;
  readonly status: BackupStatusView;
  readonly frequency: BackupFrequency;

  /** The size a backup is expected to have; null before anything is known. */
  readonly each: number | null;
  readonly onClose: () => void;
};

/**
 * Renders the dialog, for a location.
 *
 * @param props - See {@link LocationEditDialogProps}.
 * @returns The dialog.
 */
export function LocationEditDialog(props: LocationEditDialogProps) {
  return props.location === null ? null : (
    <EditDialog key={props.location.id} {...props} location={props.location} />
  );
}

/**
 * The dialog for one location.
 *
 * @param props - See {@link LocationEditDialogProps}, with the location there.
 * @returns The dialog.
 */
function EditDialog(props: LocationEditDialogProps & { readonly location: BackupLocationView }) {
  const { t } = useTranslation();
  const { location, status, frequency, each, onClose } = props;
  const queryClient = useQueryClient();
  const isSystem = location.target.kind === 'system';
  const isFailing = location.lastResult === 'failure';
  const [form, setForm] = useState<LocationForm>(() => formOf(location));
  const [isChanging, setChanging] = useState(isFailing && !isSystem);
  const [isRemoving, setRemoving] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const check = useConnectionCheck(form, location.id, isChanging);
  const saved = JSON.stringify(targetOf(formOf(location)));
  const isTargetChanged = !isSystem && JSON.stringify(targetOf(form)) !== saved;

  /**
   * Changes some fields.
   *
   * @param change - The fields.
   */
  const update = useCallback((change: Partial<LocationForm>): void => {
    setForm((current) => ({ ...current, ...change }));
  }, []);

  const save = useMutation({
    /**
     * Saves the change.
     *
     * @returns The location.
     */
    mutationFn: async () => {
      const retention = { mode: form.retentionMode, value: form.retentionValue };

      return updateBackupLocation(
        location.id,
        isSystem
          ? { isEnabled: form.isEnabled, retention }
          : {
              name: form.name.trim(),
              ...(isTargetChanged ? { target: targetOf(form) } : {}),
              isEnabled: form.isEnabled,
              retention,
            },
      );
    },
    /**
     * Closes, and reads the locations again, with the backups: those of one that moved are read
     * where it is now, and the others' "also on" with them.
     *
     * @returns Once read.
     */
    onSuccess: async () => {
      onClose();
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.archives });
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.status });
    },
  });

  // A check that passed cleared the failure on the server: the card behind says so too.
  const isRecovered = isFailing && !isTargetChanged && check.isPassed;

  useEffect(() => {
    if (isRecovered) {
      void queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
    }
  }, [isRecovered, queryClient]);

  const space = spaceOf(location, each, frequency);
  const slots =
    space === null || each === null || each <= 0
      ? null
      : Math.floor((space.total - space.other - location.keptBytes) / each);
  // Those the change removes, and only then: with what it keeps now, one goes as each comes.
  const madeAt = (queryClient.getQueryData<BackupArchiveList>(archivesOf(location.id))?.items ?? [])
    .filter((archive) => !archive.isKept)
    .map((archive) => archive.madeAt);
  const removed = removedBy(
    { mode: form.retentionMode, value: form.retentionValue },
    madeAt,
    openedAt,
  );
  const { target } = location;
  const checkedAt = location.spaceCheckedAt ?? location.lastSuccessAt;
  const signedIn =
    checkedAt === null || (target.kind !== 'smb' && target.kind !== 'ftp')
      ? null
      : target.username === ''
        ? t('backup.edit.guestChecked', 'As a guest · checked {{when}}', {
            when: relativeTime(checkedAt),
          })
        : t('backup.edit.signedInChecked', 'Signed in as {{user}} · checked {{when}}', {
            user: target.username,
            when: relativeTime(checkedAt),
          });

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        layout="card"
        size="form"
        isSheetOnPhone
        closesOnBackdrop={false}
        lead={
          <ModalMark tone="primary">
            <AppIcon id={locationIcon(location)} size={20} />
          </ModalMark>
        }
        title={location.name}
        description={
          isFailing
            ? `${kindName(target.kind)} · ${t('backup.location.lastFailed', 'The last backup here failed')}`
            : kindName(target.kind)
        }
        footer={
          <ModalActions
            start={
              <Button variant="ghost" onClick={onClose}>
                {t('common.cancel', 'Cancel')}
              </Button>
            }
          >
            <Button
              isBusy={save.isPending}
              disabled={
                (!isSystem && form.name.trim() === '') || (isTargetChanged && !check.isPassed)
              }
              onClick={() => {
                save.mutate();
              }}
            >
              {t('common.save', 'Save')}
            </Button>
          </ModalActions>
        }
      >
        <div className="flex flex-col gap-5">
          {isSystem ? (
            <FormMessage tone="muted" icon={<AppIcon id="info" size={14} />}>
              {t(
                'backup.edit.systemNote',
                'Always here: it cannot be moved or removed, only turned off. A copy on another disk or machine is what saves you when this one breaks.',
              )}
            </FormMessage>
          ) : isChanging ? (
            <div className="flex flex-col gap-4">
              {isFailing && location.lastError !== null ? (
                <Note tone="danger">
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium text-foreground">
                      {t('backup.location.lastFailed', 'The last backup here failed')}
                    </span>
                    <span className="break-words whitespace-pre-wrap">{location.lastError}</span>
                  </span>
                </Note>
              ) : null}
              <LocationFields
                form={form}
                onChange={update}
                location={location}
                passwordError={check.passwordError}
              />
              <ConnectionCheck form={form} check={check} each={each} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-caption text-foreground-subtle">
                  {t('backup.edit.moveNote', 'Moving it does not move the backups already there.')}
                </span>
                <Button
                  variant="bare"
                  size="compact"
                  // Folded away, a check that did not pass would leave Save off without a word.
                  disabled={isTargetChanged && !check.isPassed}
                  onClick={() => {
                    setChanging(false);
                  }}
                >
                  {t('backup.edit.doneChanging', 'Done changing')}
                </Button>
              </div>
            </div>
          ) : (
            <Card radius="inner" padding="compact" className="flex items-center gap-3">
              <IconWell size={32}>
                <AppIcon id="link" size={16} />
              </IconWell>
              <span className="flex min-w-0 grow flex-col gap-0.5">
                <span className="truncate font-mono text-mono-caption text-foreground">
                  {addressOf(form)}
                </span>
                {signedIn === null ? null : (
                  <span className="text-ui-sm text-foreground-subtle">{signedIn}</span>
                )}
              </span>
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setChanging(true);
                }}
              >
                {t('backup.edit.change', 'Change…')}
              </Button>
            </Card>
          )}

          {isSystem ? null : (
            <TextField
              label={t('backup.location.name', 'Name')}
              size="medium"
              value={form.name}
              onChange={(event) => {
                update({ name: event.target.value });
              }}
            />
          )}

          <KeepFields
            form={form}
            onChange={update}
            frequency={frequency}
            each={each}
            slots={slots}
            nextRunAt={status.schedule.nextRunAt}
            archiveCount={0}
            removed={removed > removedBy(location.retention, madeAt, openedAt) ? removed : 0}
          />

          {isSystem ? null : (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-ui text-foreground">
                  {t('backup.edit.removeTitle', 'Remove {{name}}', { name: location.name })}
                </span>
                <span className="text-caption text-foreground-subtle">
                  {t('backup.edit.removeNote', {
                    count: location.archiveCount,
                    defaultValue_one:
                      'Backups stop going there. The {{count}} already there stays.',
                    defaultValue_other:
                      'Backups stop going there. The {{count}} already there stay.',
                  })}
                </span>
              </span>
              <Button
                variant="danger"
                size="compact"
                onClick={() => {
                  setRemoving(true);
                }}
              >
                <AppIcon id="trash-2" size={14} />
                {t('backup.edit.remove', 'Remove…')}
              </Button>
            </div>
          )}

          {save.isError ? <FormMessage>{toMessage(save.error)}</FormMessage> : null}
        </div>
      </Modal>

      <RemoveLocationDialog
        location={isRemoving ? location : null}
        onClose={() => {
          setRemoving(false);
        }}
        onRemoved={onClose}
      />
    </>
  );
}
