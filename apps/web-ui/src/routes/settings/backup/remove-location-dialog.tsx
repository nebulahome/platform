/**
 * Removing a backup location: backups stop going there and it leaves the page; the backups
 * already there stay where they are.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { BackupLocationView } from '@nebulahome/contracts';
import { AppIcon, ConfirmDialog, FormMessage, IconWell, ModalMark, toast } from '@nebulahome/ui';

import { BACKUP_QUERY_KEYS, deleteBackupLocation } from '@/backup/api';
import { toMessage } from '@/lib/error-message';

/** What the dialog needs. */
export type RemoveLocationDialogProps = {
  /** The location; nothing asked when null. */
  readonly location: BackupLocationView | null;
  readonly onClose: () => void;

  /** Called once it is gone: the dialog that asked closes too. */
  readonly onRemoved: () => void;
};

/**
 * Renders the question.
 *
 * @param props - See {@link RemoveLocationDialogProps}.
 * @returns The dialog.
 */
export function RemoveLocationDialog(props: RemoveLocationDialogProps) {
  const { t } = useTranslation();
  const { location, onClose, onRemoved } = props;
  const queryClient = useQueryClient();
  const remove = useMutation({
    /**
     * Removes the location.
     *
     * @param chosen - Which.
     * @returns Once it is gone.
     */
    mutationFn: async (chosen: BackupLocationView) => deleteBackupLocation(chosen.id),
    /**
     * Says so, closes, and reads the locations again.
     *
     * @param nothing - Nothing.
     * @param chosen - The location removed.
     * @returns Once read.
     */
    onSuccess: async (nothing, chosen) => {
      toast.success({
        title: t('backup.edit.removed', '{{name}} removed', { name: chosen.name }),
      });
      onClose();
      onRemoved();
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.archives });
    },
  });

  if (location === null) {
    return null;
  }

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
      title={t('backup.edit.removeConfirm', 'Remove {{name}}?', { name: location.name })}
      confirmLabel={t('common.remove', 'Remove')}
      isBusy={remove.isPending}
      onConfirm={() => {
        remove.mutate(location);
      }}
      onClose={onClose}
    >
      <div className="flex flex-col gap-3.5">
        <p className="text-ui text-foreground-muted">
          {t('backup.edit.removeBody', 'Backups stop going there, and it leaves this page.')}
        </p>
        {location.archiveCount === 0 ? null : (
          <p className="flex items-center gap-2.5 text-ui-sm text-foreground-muted">
            <IconWell size={28} tone="success">
              <AppIcon id="check" size={14} />
            </IconWell>
            {t('backup.edit.removeStays', {
              count: location.archiveCount,
              defaultValue_one:
                'The {{count}} backup there stays where it is. Add it again to see it here.',
              defaultValue_other:
                'The {{count}} backups there stay where they are. Add it again to see them here.',
            })}
          </p>
        )}
        {remove.isError ? <FormMessage>{toMessage(remove.error)}</FormMessage> : null}
      </div>
    </ConfirmDialog>
  );
}
