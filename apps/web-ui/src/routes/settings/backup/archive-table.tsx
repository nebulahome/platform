/**
 * A location's backups, in its card: one row each - when, with its badges, and where it came
 * from; what it holds; the version that made it; its size; Download and the ⋮ menu - newest first,
 * the first three until asked for all.
 *
 * The list is the catalog's, at once; a location never listed is read the first time ("Reading
 * the backups…"), and "Look again" reads it again from the location itself.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BackupArchive, BackupLocationView, BackupStatusView } from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  cn,
  ConfirmDialog,
  DataTable,
  EmptyNote,
  IconButton,
  ModalMark,
  OverflowMenu,
  ProgressBar,
  toast,
} from '@nebulahome/ui';

import {
  BACKUP_QUERY_KEYS,
  archivesOf,
  fetchLocationArchives,
  prepareArchiveDownload,
  scanLocation,
  setArchiveKept,
} from '@/backup/api';
import { archiveLine, contentsText } from '@/backup/archive-text';
import { apiPath } from '@/lib/api-client';
import { toMessage, toastFailure } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { absoluteTime, relativeTime } from '@/lib/format-time';
import { startDownload } from '@/lib/save-text-file';
import { archiveMenuItems } from '@/routes/settings/backup/archive-menu';
import { SettingsNote } from '@/routes/settings/settings-ui';

/** How many rows show before "Show all". */
const FIRST_ROWS = 3;

/** What the table needs. */
export type ArchiveTableProps = {
  readonly location: BackupLocationView;
  readonly status: BackupStatusView;

  /** Whether the person may download, restore, keep and delete backups. */
  readonly canAct: boolean;

  /** The backup to light up for a few seconds: one just uploaded. */
  readonly highlighted?: string | null;
  readonly onRestore: (archive: BackupArchive) => void;
  readonly onDelete: (archive: BackupArchive) => void;

  /** Opens the key's dialog, from the download's toast while the key was never downloaded. */
  readonly onDownloadKey: () => void;
};

/**
 * One backup's badges: kept, and why it cannot be restored when it cannot.
 *
 * @param props - The backup.
 * @param props.archive - The backup.
 * @returns The badges.
 */
function ArchiveBadges(props: { readonly archive: BackupArchive }) {
  const { t } = useTranslation();
  const { archive } = props;

  return (
    <>
      {archive.isKept ? (
        <Badge size="small" tone="accent">
          {t('backup.archives.kept', 'Kept')}
        </Badge>
      ) : null}
      {archive.restorable === 'needs-key' ? (
        <Badge size="small" tone="warning">
          {t('backup.anotherKey', 'Another key')}
        </Badge>
      ) : archive.restorable === 'schema-mismatch' ? (
        <Badge size="small" tone="neutral">
          {t('backup.anotherVersion', 'Another version')}
        </Badge>
      ) : archive.restorable === 'timescale-mismatch' ? (
        <Badge size="small" tone="neutral">
          {t('backup.archives.otherDatabase', 'Other database')}
        </Badge>
      ) : archive.restorable === 'unreadable' ? (
        <Badge size="small" tone="danger">
          {t('backup.unreadable', 'Unreadable')}
        </Badge>
      ) : null}
    </>
  );
}

/**
 * Renders a location's backups.
 *
 * @param props - See {@link ArchiveTableProps}.
 * @returns The table, its foot, or the line that stands for them.
 */
export function ArchiveTable(props: ArchiveTableProps) {
  const { t } = useTranslation();
  const { location, status, canAct, highlighted, onRestore, onDelete, onDownloadKey } = props;
  const queryClient = useQueryClient();
  const [isAllShown, setAllShown] = useState(false);
  const [isForgetting, setForgetting] = useState(false);
  const archives = useQuery({
    queryKey: archivesOf(location.id),

    /**
     * Reads the location's backups.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The backups.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      fetchLocationArchives(location.id, signal),
  });
  const isRunActive = status.active !== null;
  const readAt = archives.data?.scannedAt?.getTime() ?? null;
  const knownAt = location.scannedAt?.getTime() ?? null;

  // Reading a location the first time notes its room and its backups: its card shows them too.
  useEffect(() => {
    if (readAt !== null && readAt !== knownAt) {
      void queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
    }
    // Once for each reading, whatever the card still says after.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [readAt, queryClient]);

  /** Reads the backups and the room again, after a change. */
  const refresh = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.archives });
    await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
  };

  const scan = useMutation({
    /**
     * Reads the location again.
     *
     * @param isEmptied - The owner's word that its empty folder was emptied, not unplugged.
     * @returns Its backups.
     */
    mutationFn: async (isEmptied: boolean) => scanLocation(location.id, isEmptied),
    /**
     * Shows what was found.
     *
     * @param list - The backups.
     * @returns Once the room is read again too.
     */
    onSuccess: async (list) => {
      queryClient.setQueryData(archivesOf(location.id), list);
      // What is here is a copy to the others, or no longer is.
      void queryClient.invalidateQueries({
        queryKey: BACKUP_QUERY_KEYS.archives,
        /**
         * The other locations' lists: this one's was just read.
         *
         * @param query - A cached list.
         * @returns Whether to read it again.
         */
        predicate: (query) => query.queryKey[2] !== location.id,
      });
      await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
    },
    onError: toastFailure(
      t('backup.locationUnreadable', '{{name}} could not be read: {{message}}', {
        name: location.name,
        message: '',
      }),
    ),
  });
  const keep = useMutation({
    /**
     * Keeps a backup, or stops keeping it.
     *
     * @param archive - The backup.
     * @returns It, as now kept or not.
     */
    mutationFn: async (archive: BackupArchive) =>
      setArchiveKept(location.id, archive.name, !archive.isKept),
    onSuccess: refresh,
    onError: toastFailure(t('backup.menu.keepFailed', 'Couldn’t change it')),
  });
  const download = useMutation({
    /**
     * Has the backup prepared, and hands it to the browser's own download.
     *
     * @param archive - The backup.
     * @returns The ticket and the size.
     */
    mutationFn: async (archive: BackupArchive) => prepareArchiveDownload(location.id, archive.name),
    /**
     * Starts the download, and says so.
     *
     * @param prepared - The ticket and the size.
     */
    onSuccess: (prepared) => {
      startDownload(apiPath(`/backup/downloads/${prepared.ticket}`));

      const size = formatBytes(prepared.bytes);

      toast.info(
        status.key.downloadedAt === null
          ? {
              title: t('backup.archives.downloadStarted', 'Download started'),
              message: t(
                'backup.archives.downloadKeyLine',
                '{{size}}, encrypted. To open it on another machine you also need the backup key.',
                { size },
              ),
              action: { label: t('backup.key.download', 'Download key'), onSelect: onDownloadKey },
            }
          : {
              title: t('backup.archives.downloadStarted', 'Download started'),
              message: t(
                'backup.archives.downloadLine',
                '{{size}}, encrypted. Your browser shows its progress.',
                { size },
              ),
            },
      );
    },
    onError: toastFailure(t('backup.archives.downloadFailed', 'Couldn’t start the download')),
  });

  if (archives.isPending) {
    return (
      <p
        role="status"
        className="flex items-center gap-2 border-t border-border py-3.5 text-ui-sm text-foreground-subtle"
      >
        <AppIcon id="loader-circle" size={14} className="animate-spin motion-reduce:animate-none" />
        {t('backup.reading', 'Reading the backups…')}
      </p>
    );
  }

  const lookAgain = (
    <Button
      variant="bare"
      size="compact"
      isBusy={scan.isPending}
      onClick={() => {
        scan.mutate(false);
      }}
    >
      {t('backup.lookAgain', 'Look again')}
    </Button>
  );

  // Backups read before stay on the page when only the last read failed.
  if (archives.data === undefined) {
    return (
      <SettingsNote tone="danger" action={lookAgain}>
        {toMessage(archives.error)}
      </SettingsNote>
    );
  }

  const { items, scannedAt, problem, isDisconnected } = archives.data;
  const isSystem = location.target.kind === 'system';
  const shown = isSystem || isAllShown ? items : items.slice(0, FIRST_ROWS);
  // One just uploaded may be older than the first few: it is shown, not only lit.
  if (
    !isAllShown &&
    highlighted != null &&
    items.slice(FIRST_ROWS).some((archive) => archive.name === highlighted)
  ) {
    setAllShown(true);
  }

  const writing = status.active?.kind === 'backup' && location.isEnabled ? status.active : null;
  const nextRun = status.schedule.nextRunAt;

  return (
    <>
      {items.length === 0 && writing === null && scannedAt === null ? null : items.length === 0 &&
        writing === null ? (
        <div className="border-t border-border py-3.5">
          <EmptyNote>
            {location.isEnabled && nextRun !== null
              ? t(
                  'backup.archives.empty',
                  'No backups here yet. The next one is written here {{when}}.',
                  { when: relativeTime(nextRun) },
                )
              : t('backup.archives.emptyOff', 'No backups here.')}
          </EmptyNote>
        </div>
      ) : (
        <div className="border-t border-border">
          <DataTable
            isBare
            minWidth={160}
            headings={[
              t('backup.archives.backup', 'Backup'),
              t('backup.archives.contents', 'Contents'),
              t('backup.archives.version', 'Version'),
              t('backup.archives.size', 'Size'),
              { label: t('backup.archives.actions', 'Actions'), isHidden: true },
            ]}
          >
            {writing === null ? null : (
              <tr className="border-t border-border first:border-t-0">
                <td colSpan={5} className="py-3">
                  <div className="flex flex-col gap-2">
                    <span className="flex flex-wrap items-baseline gap-x-2 text-ui">
                      <span className="font-medium text-foreground">
                        {t('backup.archives.writing', 'Writing now')}
                      </span>
                      <span className="text-ui-sm text-foreground-subtle">
                        {t('backup.started', 'started {{when}}', {
                          when: relativeTime(writing.startedAt),
                        })}
                      </span>
                    </span>
                    <ProgressBar
                      label={t('backup.archives.writing', 'Writing now')}
                      percent={
                        writing.bytesTotal === null || writing.bytesTotal === 0
                          ? null
                          : Math.min(100, (writing.bytesDone / writing.bytesTotal) * 100)
                      }
                    />
                  </div>
                </td>
              </tr>
            )}
            {shown.map((archive) => (
              <tr
                key={archive.name}
                className={cn(
                  'border-t border-border transition-colors duration-700 first:border-t-0',
                  highlighted === archive.name && 'bg-primary/8',
                )}
              >
                <td className="py-3 pr-4">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 text-ui text-foreground">
                      {absoluteTime(archive.madeAt)}
                      <ArchiveBadges archive={archive} />
                    </span>
                    <span className="text-ui-sm text-foreground-subtle">
                      {archiveLine(archive)}
                    </span>
                  </div>
                </td>
                <td className="py-3 pr-4 text-ui-sm text-foreground-muted">
                  {archive.restorable === 'unreadable' ? '—' : contentsText(archive.sections)}
                </td>
                <td className="py-3 pr-4 font-mono text-mono-caption text-foreground-muted">
                  {archive.platformVersion ?? '—'}
                </td>
                <td className="py-3 pr-4 text-right text-ui-sm text-foreground-muted tabular">
                  {formatBytes(archive.bytes)}
                </td>
                <td className="py-3">
                  {canAct ? (
                    <span className="flex items-center justify-end gap-2">
                      {archive.restorable === 'unreadable' ? null : (
                        <IconButton
                          variant="raised"
                          size="large"
                          label={t('backup.archives.download', 'Download this backup')}
                          disabled={download.isPending}
                          onClick={() => {
                            download.mutate(archive);
                          }}
                        >
                          {download.isPending && download.variables.name === archive.name ? (
                            <AppIcon
                              id="loader-circle"
                              size={16}
                              className="animate-spin motion-reduce:animate-none"
                            />
                          ) : (
                            <AppIcon id="download" size={16} />
                          )}
                        </IconButton>
                      )}
                      <OverflowMenu
                        label={t('backup.menu.more', 'More for this backup')}
                        items={archiveMenuItems({
                          archive,
                          locationName: location.name,
                          isRunActive,
                          canRestoreHere: status.canRestore,
                          /** Opens the restore dialog. */
                          onRestore: () => {
                            onRestore(archive);
                          },
                          /** Keeps it, or stops keeping it. */
                          onToggleKeep: () => {
                            keep.mutate(archive);
                          },
                          /** Asks before deleting it. */
                          onDelete: () => {
                            onDelete(archive);
                          },
                        })}
                      />
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </DataTable>
          {isSystem || items.length <= FIRST_ROWS ? null : (
            <Button
              variant="bare"
              size="compact"
              className="mb-2"
              aria-expanded={isAllShown}
              onClick={() => {
                setAllShown((all) => !all);
              }}
            >
              <AppIcon
                id="chevron-down"
                size={14}
                className={cn(
                  'transition-transform duration-200 motion-reduce:transition-none',
                  isAllShown && 'rotate-180',
                )}
              />
              {isAllShown
                ? t('backup.archives.showFewer', 'Show fewer')
                : t('backup.archives.showAll', {
                    count: items.length,
                    defaultValue_one: 'Show all {{count}} backup',
                    defaultValue_other: 'Show all {{count}} backups',
                  })}
            </Button>
          )}
        </div>
      )}
      {isDisconnected ? (
        <SettingsNote
          tone="warning"
          action={
            canAct ? (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setForgetting(true);
                }}
              >
                {t('backup.archives.emptied', 'I emptied it')}
              </Button>
            ) : undefined
          }
        >
          {t('backup.archives.disconnected', {
            count: items.length,
            defaultValue_one:
              'The folder is empty, but there was {{count}} backup in it. Connect the disk and look again: nothing is written here until then.',
            defaultValue_other:
              'The folder is empty, but there were {{count}} backups in it. Connect the disk and look again: nothing is written here until then.',
          })}
        </SettingsNote>
      ) : problem === null ? null : (
        <SettingsNote tone="danger">
          {t('backup.locationUnreadable', '{{name}} could not be read: {{message}}', {
            name: location.name,
            message: problem,
          })}
        </SettingsNote>
      )}
      <SettingsNote action={lookAgain}>
        {scannedAt === null
          ? null
          : t('backup.archives.listed', 'Listed {{when}}', { when: relativeTime(scannedAt) })}
      </SettingsNote>
      <ConfirmDialog
        isOpen={isForgetting}
        layout="card"
        tone="danger"
        size="small"
        lead={
          <ModalMark tone="danger">
            <AppIcon id="trash-2" size={20} />
          </ModalMark>
        }
        title={t('backup.archives.emptiedTitle', 'Forget the backups of {{name}}?', {
          name: location.name,
        })}
        confirmLabel={t('backup.archives.emptiedConfirm', 'Forget them')}
        onConfirm={() => {
          setForgetting(false);
          scan.mutate(true);
        }}
        onClose={() => {
          setForgetting(false);
        }}
      >
        <p className="text-ui text-foreground-muted">
          {t(
            'backup.archives.emptiedNote',
            'Only if you deleted them yourself. If the disk is just unplugged, connect it instead: forgotten backups are no longer kept from the clean-up when it comes back.',
          )}
        </p>
      </ConfirmDialog>
    </>
  );
}
