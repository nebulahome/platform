/**
 * Choosing a folder of the machine the platform runs on, for a local backup location.
 *
 * The folders are the backup service's to list - it is what writes there, and in the container
 * its file system is not the browser's - so each step asks it. A folder that cannot hold backups
 * - inside the data directory, a system folder, one it may not write - can be opened but not
 * chosen, and says why.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  Button,
  Card,
  FormMessage,
  ListRow,
  Modal,
  ModalActions,
  ModalMark,
} from '@nebulahome/ui';

import { browseFolders } from '@/backup/api';
import { Loaded } from '@/components/loaded';
import { toMessage } from '@/lib/error-message';

/** What the dialog needs. */
export type FolderBrowserDialogProps = {
  readonly isOpen: boolean;

  /** Where it opens: the folder already chosen, or the usual place disks are mounted. */
  readonly start: string;
  readonly onClose: () => void;

  /** Called with the folder chosen. */
  readonly onChoose: (path: string) => void;
};

/**
 * Renders the dialog.
 *
 * @param props - See {@link FolderBrowserDialogProps}.
 * @returns The dialog.
 */
export function FolderBrowserDialog(props: FolderBrowserDialogProps) {
  const { t } = useTranslation();
  const { isOpen, start, onClose, onChoose } = props;
  const [path, setPath] = useState(start);
  const folder = useQuery({
    queryKey: ['backup', 'browse', path],
    enabled: isOpen,
    retry: false,

    /**
     * Lists the folder.
     *
     * @returns Its folders.
     */
    queryFn: async () => browseFolders(path),
  });
  const segments = path.split('/').filter(Boolean);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      layout="card"
      size="small"
      isSheetOnPhone
      lead={
        <ModalMark>
          <AppIcon id="folder" size={20} />
        </ModalMark>
      }
      title={t('backup.folders.title', 'Choose a folder')}
      footer={
        <ModalActions
          start={
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
          }
        >
          <Button
            disabled={folder.data?.isWritable !== true}
            onClick={() => {
              onChoose(path);
            }}
          >
            {t('backup.folders.use', 'Use this folder')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-ui text-foreground-muted">
          {t(
            'backup.folders.note',
            'On the machine NebulaHome runs on. In the container, a disk of the host appears once it is mounted into it.',
          )}
        </p>
        <nav
          aria-label={t('backup.folders.where', 'Where')}
          className="flex flex-wrap items-center gap-1 text-ui"
        >
          {segments.length === 0 ? (
            <span className="text-ui text-foreground">/</span>
          ) : (
            <Button
              variant="bare"
              size="compact"
              onClick={() => {
                setPath('/');
              }}
            >
              /
            </Button>
          )}
          {segments.map((segment, index) => {
            const isCurrent = index === segments.length - 1;

            return (
              <span
                key={segments.slice(0, index + 1).join('/')}
                className="flex items-center gap-1"
              >
                {index === 0 ? null : <span className="text-foreground-subtle">/</span>}
                {isCurrent ? (
                  <span aria-current="location" className="text-ui text-foreground">
                    {segment}
                  </span>
                ) : (
                  <Button
                    variant="bare"
                    size="compact"
                    onClick={() => {
                      setPath(`/${segments.slice(0, index + 1).join('/')}`);
                    }}
                  >
                    {segment}
                  </Button>
                )}
              </span>
            );
          })}
        </nav>

        <Card radius="inner" padding="row" className="max-h-72 overflow-auto">
          {folder.isError ? (
            <FormMessage className="py-3">{toMessage(folder.error)}</FormMessage>
          ) : (
            <Loaded query={folder}>
              {({ directories }) =>
                directories.length === 0 ? (
                  <FormMessage tone="muted" className="py-3">
                    {t('backup.folders.empty', 'No folders in here.')}
                  </FormMessage>
                ) : (
                  directories.map((name) => (
                    <ListRow
                      key={name}
                      icon={<AppIcon id="folder" size={16} />}
                      title={name}
                      hasChevron
                      wrap={(className, parts) => (
                        <button
                          type="button"
                          className={`${className} w-full text-left`}
                          onClick={() => {
                            setPath(`${path === '/' ? '' : path}/${name}`);
                          }}
                        >
                          {parts}
                        </button>
                      )}
                    />
                  ))
                )
              }
            </Loaded>
          )}
        </Card>

        {folder.data === undefined || folder.data.isWritable ? null : (
          <FormMessage tone="warning">
            {t(
              'backup.folders.notWritable',
              'Backups cannot be written here: choose a folder on a disk of your own, outside the data directory and the system’s folders.',
            )}
          </FormMessage>
        )}
        {folder.data?.isTruncated === true ? (
          <FormMessage tone="muted">
            {t('backup.folders.truncated', 'Only the first {{count}} folders are listed.', {
              count: 500,
            })}
          </FormMessage>
        ) : null}
      </div>
    </Modal>
  );
}
