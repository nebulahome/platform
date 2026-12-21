/**
 * The ⋮ menu of a backup's row: Restore…, Keep it (or Stop keeping it), Delete…. An item that
 * cannot be chosen says why as its second line.
 */
import type { BackupArchive } from '@nebulahome/contracts';
import type { MenuItem } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';

/** What the menu needs. */
export type ArchiveMenuContext = {
  readonly archive: BackupArchive;

  /** The location it is in. */
  readonly locationName: string;

  /** Whether a backup, a restore or an upload is running: restoring and deleting wait. */
  readonly isRunActive: boolean;

  /** Whether restoring is possible on this machine at all: only in the NebulaHome container. */
  readonly canRestoreHere: boolean;
  readonly onRestore: () => void;
  readonly onToggleKeep: () => void;
  readonly onDelete: () => void;
};

/**
 * Why a backup cannot be restored now, if it cannot.
 *
 * @param context - See {@link ArchiveMenuContext}.
 * @returns The reason, or null when it can.
 */
function restoreRefusal(context: ArchiveMenuContext): string | null {
  switch (context.archive.restorable) {
    case 'schema-mismatch':
      return translate(
        'backup.menu.restoreVersion',
        'Made by another version: this Nebula cannot restore it',
      );
    case 'timescale-mismatch':
      return translate(
        'backup.menu.restoreDatabase',
        'Needs a TimescaleDB this server cannot install',
      );
    case 'unreadable':
      return translate('backup.menu.restoreUnreadable', 'It cannot be read');
    case 'ok':
    case 'needs-key':
      break;
  }

  if (!context.canRestoreHere) {
    return translate('backup.menu.restoreContainer', 'Needs the NebulaHome container');
  }

  return context.isRunActive
    ? translate('backup.card.busy', 'Waits for the backup that is running')
    : null;
}

/**
 * The menu's items.
 *
 * @param context - See {@link ArchiveMenuContext}.
 * @returns The items.
 */
export function archiveMenuItems(context: ArchiveMenuContext): MenuItem[] {
  const { archive, locationName, isRunActive } = context;
  const refusal = restoreRefusal(context);
  const others = archive.copies.map((copy) => copy.locationName);

  return [
    {
      id: 'restore',
      label: translate('backup.restoreEllipsis', 'Restore…'),
      icon: 'rotate-ccw',
      description:
        refusal ??
        (archive.restorable === 'needs-key'
          ? translate('backup.menu.restoreKeyNote', 'Asks for the key file it was made with')
          : translate('backup.menu.restoreNote', 'Put everything back as it was then')),
      disabled: refusal !== null,
      onSelect: context.onRestore,
    },
    archive.isKept
      ? {
          id: 'keep',
          label: translate('backup.menu.unkeep', 'Stop keeping it'),
          icon: 'bookmark',
          description: translate('backup.menu.unkeepNote', 'The clean-up may remove it again'),
          onSelect: context.onToggleKeep,
        }
      : {
          id: 'keep',
          label: translate('backup.menu.keep', 'Keep it'),
          icon: 'bookmark',
          description: translate(
            'backup.menu.keepNote',
            'Never removed by the clean-up, only by hand',
          ),
          onSelect: context.onToggleKeep,
        },
    {
      id: 'delete',
      label: translate('backup.menu.delete', 'Delete…'),
      icon: 'trash-2',
      tone: 'danger',
      description: isRunActive
        ? translate('backup.card.busy', 'Waits for the backup that is running')
        : others.length > 0
          ? translate('backup.menu.deleteNoteCopies', {
              count: others.length,
              name: locationName,
              others: others.join(', '),
              defaultValue_one: 'From {{name}} only; {{others}} keeps a copy',
              defaultValue_other: 'From {{name}} only; {{others}} keep a copy',
            })
          : archive.isKept
            ? translate('backup.menu.deleteNoteKeptLast', 'It is kept, and the only copy of it')
            : translate('backup.menu.deleteNoteLast', 'The only copy of it'),
      disabled: isRunActive,
      onSelect: context.onDelete,
    },
  ];
}
