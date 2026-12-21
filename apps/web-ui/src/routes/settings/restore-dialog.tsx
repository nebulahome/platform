/**
 * Restoring the installation from one archive.
 *
 * Says what is replaced before anything is: the users, devices, automations and settings; the
 * history, or its absence when the archive has none; the integrations. A backup of what is here
 * now is taken first unless the owner turns it off - the way back. An archive made with another
 * installation's key asks for that key's file. The password is typed again, and then the screen
 * waits for the restore (maintenance-overlay.tsx).
 */
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { BackupArchive } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  FileDrop,
  FormMessage,
  Modal,
  ModalActions,
  ModalMark,
  Switch,
} from '@nebulahome/ui';

import { useMaintenance } from '@/auth/maintenance-store';
import { startRestore } from '@/backup/api';
import { PasswordField } from '@/components/password-field';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { absoluteTime } from '@/lib/format-time';
import { sectionName } from '@/routes/settings/backup-text';

/** What the dialog needs. */
export type RestoreDialogProps = {
  /** The archive, or null when closed. */
  readonly archive: BackupArchive | null;
  readonly onClose: () => void;
};

/**
 * Renders the dialog.
 *
 * @param props - See {@link RestoreDialogProps}.
 * @returns The dialog.
 */
export function RestoreDialog(props: RestoreDialogProps) {
  const { t } = useTranslation();
  const { archive, onClose } = props;
  const enter = useMaintenance((state) => state.enter);
  const [password, setPassword] = useState('');
  const [keyFile, setKeyFile] = useState<{ name: string; text: string; size: number } | null>(null);
  const [takeSafetyBackup, setSafetyBackup] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const isKeyNeeded = archive?.restorable === 'needs-key';

  const restore = useMutation({
    /**
     * Starts the restore.
     *
     * @returns The run's id.
     */
    mutationFn: async () => {
      if (archive === null) {
        throw new Error(t('backup.restoreDialog.noArchive', 'No archive is chosen'));
      }

      return startRestore({
        locationId: archive.locationId,
        archiveName: archive.name,
        password,
        takeSafetyBackup,
        // Only for the archive that asks for it: a key sent along would become this machine's.
        ...(isKeyNeeded && keyFile !== null ? { keyFile: keyFile.text } : {}),
      });
    },
    /**
     * Closes, and waits for the restore on the maintenance screen.
     *
     * @param runId - The restore.
     */
    onSuccess: (runId) => {
      onClose();
      enter(runId);
    },
    /**
     * Says what went wrong.
     *
     * @param error - The failure.
     */
    onError: (error) => {
      setProblem(toMessage(error));
    },
  });

  if (archive === null) {
    return null;
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      layout="card"
      size="small"
      isSheetOnPhone
      closesOnBackdrop={false}
      lead={
        <ModalMark tone="warning">
          <AppIcon id="rotate-ccw" size={20} />
        </ModalMark>
      }
      title={t('backup.restoreDialog.title', 'Restore this backup')}
      description={`${absoluteTime(archive.madeAt)} · ${formatBytes(archive.bytes)}`}
      footer={
        <ModalActions
          start={
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
          }
        >
          <Button
            variant="danger"
            isBusy={restore.isPending}
            disabled={password === '' || (isKeyNeeded && keyFile === null)}
            onClick={() => {
              setProblem(null);
              restore.mutate();
            }}
          >
            {t('backup.restore', 'Restore')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5 text-ui text-foreground-muted">
          <p>
            {t(
              'backup.restoreDialog.replaced',
              'What is here now is replaced by what the backup holds:',
            )}
          </p>
          <ul className="list-disc pl-5">
            <li>
              {t(
                'backup.restoreDialog.configuration',
                'the users and their roles, the devices, the automations and the settings;',
              )}
            </li>
            <li>
              {archive.sections.includes('history')
                ? t('backup.restoreDialog.history', 'the history;')
                : t(
                    'backup.restoreDialog.noHistory',
                    'the history is emptied: this backup was taken without it;',
                  )}
            </li>
            <li>
              {archive.sections.includes('packages')
                ? t(
                    'backup.restoreDialog.integrationsAndPackages',
                    'the installed integrations and the packages;',
                  )
                : t('backup.restoreDialog.integrations', 'the installed integrations;')}
            </li>
            <li>
              {archive.sections.includes('containers')
                ? t('backup.restoreDialog.containers', 'the folders and volumes of the containers.')
                : t(
                    'backup.restoreDialog.noContainers',
                    'the containers keep what they have now: this backup was taken without them.',
                  )}
            </li>
          </ul>
          <p>
            {t(
              'backup.restoreDialog.locationsStay',
              'The backup locations and their settings stay as they are here. Everybody signs in again afterwards.',
            )}
          </p>
          <p className="text-caption text-foreground-subtle">
            {t('backup.restoreDialog.holds', 'Holds: {{sections}}', {
              sections: archive.sections.map((section) => sectionName(section)).join(', '),
            })}
          </p>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <span className="text-ui text-foreground">
              {t('backup.restoreDialog.safety', 'Back up what is here first')}
            </span>
            <span className="text-caption text-foreground-subtle">
              {t(
                'backup.restoreDialog.safetyNote',
                'The way back, if this is not what you wanted.',
              )}
            </span>
          </div>
          <Switch
            label={t('backup.restoreDialog.safety', 'Back up what is here first')}
            isOn={takeSafetyBackup}
            onChange={setSafetyBackup}
          />
        </div>

        {isKeyNeeded ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-ui font-medium text-foreground">
              {t('backup.key.title', 'Backup key')}
            </span>
            <FileDrop
              accept=".json,application/json"
              hint={t(
                'backup.restoreDialog.otherKey',
                'This backup was made with another installation’s key: choose the key file downloaded from it.',
              )}
              chosen={
                keyFile === null ? null : { name: keyFile.name, detail: formatBytes(keyFile.size) }
              }
              onFile={(file) => {
                void file.text().then((text) => {
                  setKeyFile({ name: file.name, text, size: file.size });
                });
              }}
            />
          </div>
        ) : null}

        <PasswordField
          label={t('backup.key.password', 'Your password')}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          hasRules={false}
          size="medium"
        />

        {problem === null ? null : <FormMessage className="break-words">{problem}</FormMessage>}
      </div>
    </Modal>
  );
}
