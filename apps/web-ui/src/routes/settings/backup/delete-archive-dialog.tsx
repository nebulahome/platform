/**
 * Deleting a backup from a location, for good: the question, what it was, and whether another
 * location keeps a copy - or that this is the only one, which cannot be restored once gone.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';

import type { BackupArchive } from '@nebulahome/contracts';
import {
  AppIcon,
  ConfirmDialog,
  FormMessage,
  IconWell,
  ModalMark,
  Note,
  toast,
} from '@nebulahome/ui';

import { BACKUP_QUERY_KEYS, deleteArchive } from '@/backup/api';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { absoluteTime } from '@/lib/format-time';

/** What the dialog needs. */
export type DeleteArchiveDialogProps = {
  /** The backup, and the location it is in; nothing asked when null. */
  readonly target: {
    readonly archive: BackupArchive;
    readonly locationName: string;
  } | null;
  readonly onClose: () => void;
};

/**
 * Renders the question.
 *
 * @param props - See {@link DeleteArchiveDialogProps}.
 * @returns The dialog.
 */
export function DeleteArchiveDialog(props: DeleteArchiveDialogProps) {
  const { t } = useTranslation();
  const { target, onClose } = props;
  const queryClient = useQueryClient();
  const remove = useMutation({
    /**
     * Deletes the backup.
     *
     * @param chosen - Which.
     * @param chosen.archive - The backup.
     * @param chosen.locationName - Its location's name.
     * @returns Once it is gone.
     */
    mutationFn: async (chosen: { archive: BackupArchive; locationName: string }) =>
      deleteArchive(chosen.archive.locationId, chosen.archive.name),
    /**
     * Says so, and reads the backups and the room again.
     *
     * @param nothing - Nothing.
     * @param chosen - What was deleted.
     * @param chosen.archive - The backup.
     * @param chosen.locationName - Its location's name.
     * @returns Once read again.
     */
    onSuccess: async (nothing, chosen) => {
      toast.success({
        title: t('backup.delete.done', 'Backup deleted'),
        message: t('backup.delete.doneLine', '{{size}} freed on {{name}}.', {
          size: formatBytes(chosen.archive.bytes),
          name: chosen.locationName,
        }),
      });
      onClose();
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.archives });
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
    },
    /** Reads the backups again: one that was gone already is not listed any more. */
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.archives });
    },
  });

  if (target === null) {
    return null;
  }

  const { archive, locationName } = target;
  const others = archive.copies.map((copy) => copy.locationName);

  return (
    <ConfirmDialog
      isOpen
      layout="card"
      tone="danger"
      size="small"
      lead={
        <ModalMark tone="danger">
          <AppIcon id="trash-2" size={20} />
        </ModalMark>
      }
      title={t('backup.delete.title', 'Delete this backup?')}
      description={`${absoluteTime(archive.madeAt)} · ${formatBytes(archive.bytes)}`}
      confirmLabel={t('backup.delete.confirm', 'Delete')}
      isBusy={remove.isPending}
      onConfirm={() => {
        remove.mutate({ archive, locationName });
      }}
      onClose={() => {
        remove.reset();
        onClose();
      }}
    >
      <div className="flex flex-col gap-3.5">
        <p className="text-ui text-foreground-muted">
          <Trans
            i18nKey="backup.delete.body"
            defaults="It is removed from <0>{{name}}</0> for good."
            values={{ name: locationName }}
            components={[<span key="name" className="font-medium text-foreground" />]}
          />
        </p>
        {others.length > 0 ? (
          <p className="flex items-center gap-2.5 text-ui-sm text-foreground-muted">
            <IconWell size={28} tone="success">
              <AppIcon id="check" size={14} />
            </IconWell>
            {t('backup.delete.copies', {
              count: others.length,
              names: others.join(', '),
              defaultValue_one: '{{names}} keeps a copy of it, so it can still be restored.',
              defaultValue_other: '{{names}} keep a copy of it, so it can still be restored.',
            })}
          </p>
        ) : (
          <Note tone="warning">
            {t(
              'backup.delete.last',
              'It is the only copy of this backup. Once deleted, it cannot be restored.',
            )}
          </Note>
        )}
        {remove.isError ? (
          <FormMessage>
            {isApiError(remove.error) && remove.error.details['reason'] === 'busy'
              ? t('backup.card.busy', 'Waits for the backup that is running')
              : toMessage(remove.error)}
          </FormMessage>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}
