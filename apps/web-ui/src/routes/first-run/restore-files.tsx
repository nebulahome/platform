/**
 * The two files a house is brought back from: the backup, judged by its first bytes before the rest
 * is sent, and the key it was made with, read here. Nothing is on the machine until the restore
 * starts, so leaving before that leaves nothing behind.
 */
import { useTranslation } from 'react-i18next';

import type { BackupFirstRunCheck } from '@nebulahome/contracts';
import { AppIcon, Button, FileDrop } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { formatBytes } from '@/lib/format-bytes';
import { absoluteTime } from '@/lib/format-time';
import { StepFoot } from '@/routes/first-run/step-foot';
import {
  canRestore,
  chooseBackup,
  chooseKey,
  startRestore,
  useFirstRun,
  type ChosenBackup,
} from '@/routes/first-run/store';

/** How much of a key's id tells it from the others. */
const KEY_START = 4;

/**
 * Why this machine cannot take a backup it can read.
 *
 * @param facts - What the server said of it.
 * @param size - The file's size.
 * @returns The words, or null when it can.
 */
function refusalOf(facts: BackupFirstRunCheck, size: number): string | null {
  if (facts.restorable === 'schema-mismatch' || facts.restorable === 'timescale-mismatch') {
    // The database decides, and the version is how one says which to install; two builds of one
    // version may differ as well.
    return facts.platformVersion === null || facts.platformVersion === facts.machineVersion
      ? translate(
          'firstRun.restore.otherBuild',
          'Made by another build: this machine cannot open it',
        )
      : translate(
          'firstRun.restore.otherVersion',
          'It is from {{theirs}} and this machine runs {{ours}}: install the first, restore, then update',
          { theirs: facts.platformVersion, ours: facts.machineVersion },
        );
  }

  return size > facts.maxUploadBytes
    ? translate(
        'firstRun.restore.tooBig',
        'It is {{size}} and this machine has room for {{free}}',
        { size: formatBytes(size), free: formatBytes(facts.maxUploadBytes) },
      )
    : null;
}

/**
 * What is wrong with the backup chosen.
 *
 * @param backup - The backup, if one was.
 * @returns The words, or null when nothing is.
 */
function backupProblem(backup: ChosenBackup | null): string | null {
  switch (backup?.check.kind) {
    case 'not-a-backup':
      return translate('firstRun.restore.notBackup', 'This is not a Nebula backup');
    case 'unreadable':
      return translate('firstRun.restore.damaged', 'It is damaged or not whole');
    case 'failed':
      return backup.check.message;
    case 'found':
      return refusalOf(backup.check.facts, backup.file.size);
    case 'checking':
    case undefined:
      return null;
  }
}

/**
 * Renders the screen.
 *
 * @returns The two files and the button that starts.
 */
export function RestoreFiles() {
  const { t } = useTranslation();
  const backup = useFirstRun((state) => state.backup);
  const key = useFirstRun((state) => state.key);
  const isReady = canRestore({ backup, key });
  const facts = backup?.check.kind === 'found' ? backup.check.facts : null;
  const isKeyRight = facts !== null && key?.keyId === facts.keyId;
  const isKeyHere = facts?.restorable === 'ok';
  const keyStart = key?.keyId?.slice(0, 8);
  const keyProblem =
    key === null || isKeyHere
      ? null
      : key.keyId === null
        ? t('firstRun.restore.notKey', 'This is not the key of a backup')
        : facts === null || isKeyRight
          ? null
          : t(
              'firstRun.restore.otherKey',
              'It belongs to other backups: the one starting with {{start}} is needed',
              { start: facts.keyId.slice(0, KEY_START) },
            );

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FileDrop
          size="tile"
          icon="hard-drive"
          accept=".nhbk"
          title={t('firstRun.restore.backup', 'Backup')}
          hint={t('firstRun.restore.backupHint', 'The .nhbk file')}
          isBusy={backup?.check.kind === 'checking'}
          found={
            facts === null
              ? null
              : [absoluteTime(facts.madeAt), formatBytes(backup?.file.size ?? 0)]
          }
          problem={backupProblem(backup)}
          onFile={(file) => {
            void chooseBackup(file);
          }}
        />
        <FileDrop
          size="tile"
          icon="key-round"
          accept=".json,application/json"
          title={t('firstRun.restore.key', 'Key')}
          hint={t('firstRun.restore.keyHint', 'The .json file')}
          found={
            isKeyRight || isKeyHere
              ? [t('firstRun.restore.keyFits', 'Opens this backup'), facts.keyId.slice(0, 8)]
              : keyStart === undefined
                ? null
                : [keyStart]
          }
          problem={keyProblem}
          onFile={(file) => {
            void chooseKey(file);
          }}
        />
      </div>
      <StepFoot back="welcome">
        <Button
          disabled={!isReady}
          onClick={() => {
            void startRestore();
          }}
        >
          {t('firstRun.welcome.restore', 'Restore')}
          <AppIcon id="arrow-right" size={15} />
        </Button>
      </StepFoot>
    </div>
  );
}
