/**
 * Uploading a backup file from the computer to a location: File · Upload · Ready.
 *
 * The file is looked at first, here: a Nebula backup starts with its magic bytes, one already on
 * the location is not uploaded twice, and one that does not fit there, or on this machine's disk on
 * its way, is not sent. Then it is sent, and the backup service reads it to its end and writes it
 * to the location; the upload goes on if the dialog is closed. Ready says what it is, whether it
 * could be checked - only its own key opens a backup - and whether this machine can restore it.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  BACKUP_ARCHIVE_MAGIC,
  type BackupArchive,
  type BackupLocationView,
  type BackupStatusView,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  CheckList,
  FileDrop,
  FormMessage,
  Modal,
  ModalActions,
  ModalMark,
  Note,
  ProgressBar,
  toast,
} from '@nebulahome/ui';

import { archivesOf, fetchLocationArchives } from '@/backup/api';
import { contentsText } from '@/backup/archive-text';
import { StepHead } from '@/components/wizard-parts';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { absoluteTime, durationText } from '@/lib/format-time';
import { useUpload, type UploadJob } from '@/routes/settings/backup/upload-store';

/** What looking at a file found. */
export type FileCheck =
  | { readonly kind: 'not-a-backup' }
  | { readonly kind: 'already'; readonly archive: BackupArchive }
  | { readonly kind: 'too-big' }
  | { readonly kind: 'too-big-here' }
  | { readonly kind: 'fits' };

/**
 * Looks at a file before it is sent: whether it is a backup at all, whether it is there already,
 * and whether it fits.
 *
 * @param file - The file.
 * @param location - What is known of the location.
 * @param location.archives - Its backups.
 * @param location.freeBytes - Its free room, when known.
 * @param location.maxUploadBytes - The largest file this machine can receive on its way there.
 * @returns What was found.
 */
export async function checkUploadFile(
  file: Blob & { readonly name: string },
  location: {
    readonly archives: readonly BackupArchive[];
    readonly freeBytes: number | null;
    readonly maxUploadBytes: number;
  },
): Promise<FileCheck> {
  const start = await file.slice(0, BACKUP_ARCHIVE_MAGIC.length).text();

  if (start !== BACKUP_ARCHIVE_MAGIC) {
    return { kind: 'not-a-backup' };
  }

  const there = location.archives.find((archive) => archive.name === file.name);

  if (there !== undefined) {
    return { kind: 'already', archive: there };
  }

  return location.freeBytes !== null && file.size > location.freeBytes
    ? { kind: 'too-big' }
    : file.size > location.maxUploadBytes
      ? { kind: 'too-big-here' }
      : { kind: 'fits' };
}

/** Why the backup service refuses an upload it would take once something else changes. */
const REFUSED_FOR_NOW: readonly (string | null)[] = [
  'exists',
  'no-room',
  'no-room-here',
  'busy',
  'disconnected',
];

/** The backups of a location that could not be listed: the server refuses one it has already. */
const NONE_KNOWN: readonly BackupArchive[] = [];

/** What the wizard needs. */
export type UploadWizardProps = {
  /** The location it uploads to; closed when null. */
  readonly location: BackupLocationView | null;

  /** A file dropped on the card, chosen already. */
  readonly initialFile?: File | null;
  readonly status: BackupStatusView;
  readonly onClose: () => void;

  /** Opens the restore dialog for the backup uploaded. */
  readonly onRestore: (archive: BackupArchive) => void;
};

/**
 * The reason an upload stopped, from the backup service: a damaged file, one already there, no
 * room, another run, a disk that is unplugged.
 *
 * @param job - The upload.
 * @returns The reason, or null for another failure.
 */
function refusalOf(job: UploadJob | null): string | null {
  if (job?.phase !== 'failed' || !isApiError(job.error)) {
    return null;
  }

  const reason = job.error.details['reason'];

  return typeof reason === 'string' ? reason : null;
}

/**
 * Renders the wizard.
 *
 * @param props - See {@link UploadWizardProps}.
 * @returns The dialog.
 */
export function UploadWizard(props: UploadWizardProps) {
  const { t } = useTranslation();
  const { location, initialFile = null, status, onClose, onRestore } = props;
  const job = useUpload((state) => state.job);
  const startUpload = useUpload((state) => state.start);
  const clearUpload = useUpload((state) => state.clear);
  const setDialogOpen = useUpload((state) => state.setDialogOpen);
  // The page mounts the wizard afresh for each opening, so a file dropped on the card is here.
  const [chosen, setChosen] = useState<File | null>(initialFile);
  const [checked, setChecked] = useState<{ readonly file: File; readonly found: FileCheck } | null>(
    null,
  );
  const [now, setNow] = useState(() => Date.now());
  const archives = useQuery({
    queryKey: archivesOf(location?.id ?? ''),
    enabled: location !== null,

    /**
     * Reads the location's backups, to know one already there.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The backups.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      fetchLocationArchives(location?.id ?? '', signal),
  });
  const mine = job !== null && job.locationId === location?.id ? job : null;
  const refusal = refusalOf(mine);
  const isDamaged = refusal === 'not-a-backup' || refusal === 'unreadable';
  // Refused for the file or the room, or another run: back to the file, saying why.
  const isRefusedHere = refusal !== null && REFUSED_FOR_NOW.includes(refusal);
  const isStopped = mine?.phase === 'failed' && !isDamaged && !isRefusedHere;
  // The dialog opened again on one that was refused has its file still.
  const file = chosen ?? (isRefusedHere ? (mine?.file ?? null) : null);
  const step = mine === null || isRefusedHere ? 0 : mine.phase === 'done' ? 2 : 1;
  const there =
    refusal === 'exists' && mine !== null
      ? archives.data?.items.find((each) => each.name === mine.file.name)
      : undefined;
  const check: FileCheck | null =
    refusal === 'no-room'
      ? { kind: 'too-big' }
      : there === undefined
        ? checked?.file === file
          ? checked.found
          : null
        : { kind: 'already', archive: there };
  // A run that is on now, whatever this upload was told before.
  const isBusy = status.active !== null;
  const refusedText = isBusy
    ? t('backup.card.busy', 'Waits for the backup that is running')
    : (refusal === 'exists' && there === undefined) ||
        refusal === 'disconnected' ||
        refusal === 'no-room-here'
      ? toMessage(mine?.error)
      : null;
  const archiveList = archives.data?.items ?? (archives.isError ? NONE_KNOWN : undefined);

  /**
   * Keeps a file to look at, forgetting an upload refused before.
   *
   * @param next - The file.
   */
  const choose = (next: File): void => {
    if (mine?.phase === 'failed') {
      clearUpload();
    }

    setChosen(next);
  };

  // A file is looked at once the list of what is there already is in.
  useEffect(() => {
    if (file === null || archiveList === undefined || location === null) {
      return undefined;
    }

    let isCurrent = true;

    void checkUploadFile(file, {
      archives: archiveList,
      freeBytes: location.freeBytes,
      maxUploadBytes: status.maxUploadBytes,
    }).then((found) => {
      if (isCurrent) {
        setChecked({ file, found });
      }
    });

    return () => {
      isCurrent = false;
    };
  }, [file, archiveList, location, status.maxUploadBytes]);

  // The dialog is open while it is shown; a file dropped on the card is looked at at once.
  useEffect(() => {
    if (location === null) {
      return undefined;
    }

    setDialogOpen(true);

    return () => {
      setDialogOpen(false);
    };
  }, [location, setDialogOpen]);

  // The time left is worked out from the rate so far: a tick a second while bytes are sent.
  useEffect(() => {
    if (mine?.phase !== 'sending') {
      return undefined;
    }

    const timer = globalThis.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => {
      globalThis.clearInterval(timer);
    };
  }, [mine?.phase]);

  if (location === null) {
    return null;
  }

  /** Closes, saying the upload goes on when it does. */
  const close = (): void => {
    if (mine !== null && (mine.phase === 'sending' || mine.phase === 'checking')) {
      toast.info({
        title: t('backup.upload.continuing', 'Uploading to {{name}}', { name: location.name }),
        message: t(
          'backup.upload.continuingLine',
          '{{done}} of {{total}}. It carries on while you use the app.',
          { done: formatBytes(mine.loaded), total: formatBytes(mine.total) },
        ),
      });
    } else if (mine !== null) {
      clearUpload();
    }

    setChosen(null);
    onClose();
  };

  /**
   * Sends a file.
   *
   * @param sent - The file: the one chosen, or the one that stopped.
   */
  const upload = (sent: File | null): void => {
    if (sent !== null) {
      startUpload({ id: location.id, name: location.name }, sent);
    }
  };

  /** Goes back to choosing a file. */
  const another = (): void => {
    clearUpload();
    setChosen(null);
  };

  const archive = mine?.archive ?? null;
  const isVersionBlocked =
    archive !== null &&
    (archive.restorable === 'schema-mismatch' || archive.restorable === 'timescale-mismatch');
  const steps = [
    t('backup.upload.stepFile', 'File'),
    t('backup.upload.stepUpload', 'Upload'),
    t('backup.upload.stepReady', 'Ready'),
  ];
  const free = location.freeBytes === null ? null : formatBytes(location.freeBytes);
  const activePhase = status.active?.kind === 'upload' ? status.active.phase : null;
  const elapsed = mine === null ? 0 : Math.max(1, now - mine.startedAt);
  const left =
    mine === null || mine.loaded === 0
      ? null
      : ((mine.total - mine.loaded) / mine.loaded) * elapsed;

  return (
    <Modal
      isOpen
      onClose={close}
      layout="card"
      size="brief"
      isSheetOnPhone
      closesOnBackdrop={step !== 1}
      view={String(step)}
      lead={
        <ModalMark tone="primary">
          <AppIcon id="upload" size={20} />
        </ModalMark>
      }
      title={
        step === 2
          ? t('backup.upload.uploaded', 'Backup uploaded')
          : t('backup.upload.title', 'Upload a backup')
      }
      description={
        step === 2
          ? isVersionBlocked
            ? t('backup.upload.keptNotRestorable', 'Kept, but not restorable here')
            : archive?.restorable === 'needs-key'
              ? t('backup.upload.uncheckable', 'Kept; only its own key can check it whole')
              : t('backup.upload.ready', 'Read and checked, ready to restore')
          : t('backup.upload.to', 'To {{name}}', { name: location.name })
      }
      footer={
        step === 0 ? (
          <ModalActions
            start={
              <Button variant="ghost" onClick={close}>
                {check?.kind === 'already'
                  ? t('common.close', 'Close')
                  : t('common.cancel', 'Cancel')}
              </Button>
            }
          >
            <Button
              disabled={file === null || check?.kind !== 'fits' || isBusy}
              onClick={() => {
                upload(file);
              }}
            >
              <AppIcon id="upload" size={15} />
              {t('backup.upload.upload', 'Upload')}
            </Button>
          </ModalActions>
        ) : step === 1 ? (
          <ModalActions
            start={
              <Button variant="ghost" onClick={close}>
                {t('common.close', 'Close')}
              </Button>
            }
          >
            {isDamaged ? (
              <Button onClick={another}>{t('backup.upload.another', 'Choose another file')}</Button>
            ) : isStopped ? (
              <Button
                disabled={isBusy}
                onClick={() => {
                  upload(mine.file);
                }}
              >
                {t('backup.upload.startAgain', 'Start again')}
              </Button>
            ) : null}
          </ModalActions>
        ) : (
          <ModalActions
            start={
              <Button
                variant="ghost"
                disabled={isVersionBlocked || archive === null || !status.canRestore}
                onClick={() => {
                  if (archive !== null) {
                    onRestore(archive);
                    close();
                  }
                }}
              >
                {t('backup.restoreEllipsis', 'Restore…')}
              </Button>
            }
          >
            <Button onClick={close}>{t('common.done', 'Done')}</Button>
          </ModalActions>
        )
      }
    >
      <div className="flex flex-col gap-5">
        <StepHead
          steps={steps}
          current={step}
          {...(isDamaged || isStopped ? { failedIndex: 1 } : {})}
          title={steps[step] ?? ''}
        />

        {step === 0 ? (
          <div className="flex flex-col gap-3">
            <FileDrop
              size="zone"
              accept=".nhbk"
              hint={t('backup.upload.drop', 'Drop a backup file here')}
              overHint={t('backup.upload.over', 'Drop it to upload')}
              {...(free === null
                ? {}
                : {
                    note: t(
                      'backup.upload.freeHere',
                      '{{free}} free on {{name}}. It is kept there until you delete it.',
                      { free, name: location.name },
                    ),
                  })}
              chosen={file === null ? null : { name: file.name, detail: formatBytes(file.size) }}
              onFile={choose}
            />
            {refusedText !== null ? (
              <FormMessage tone={isBusy ? 'muted' : 'danger'}>{refusedText}</FormMessage>
            ) : check === null ? null : check.kind === 'not-a-backup' ? (
              <FormMessage>
                {t(
                  'backup.upload.notBackup',
                  'This is not a Nebula backup. Backups are .nhbk files, made by Back up now or downloaded from this page.',
                )}
              </FormMessage>
            ) : check.kind === 'already' ? (
              <FormMessage tone="muted">
                {t(
                  'backup.upload.already',
                  'Already on {{name}}: the backup of {{when}}. There is nothing to upload.',
                  { name: location.name, when: absoluteTime(check.archive.madeAt) },
                )}
              </FormMessage>
            ) : check.kind === 'too-big' ? (
              <FormMessage tone="warning">
                {t(
                  'backup.upload.tooBig',
                  'Does not fit: {{free}} free on {{name}}, the file is {{size}}. Delete a backup there first, or upload it to another location.',
                  {
                    free: free ?? '',
                    name: location.name,
                    size: formatBytes(file?.size ?? 0),
                  },
                )}
              </FormMessage>
            ) : check.kind === 'too-big-here' ? (
              <FormMessage tone="warning">
                {t(
                  'backup.upload.tooBigHere',
                  'Nebula cannot receive it: every upload passes through its own disk, which has room for {{free}}, and the file is {{size}}.',
                  {
                    free: formatBytes(status.maxUploadBytes),
                    size: formatBytes(file?.size ?? 0),
                  },
                )}
              </FormMessage>
            ) : free === null ? null : (
              <FormMessage tone="success">
                {t('backup.upload.fits', 'Fits: {{free}} free on {{name}}', {
                  free,
                  name: location.name,
                })}
              </FormMessage>
            )}
          </div>
        ) : null}

        {step === 1 && mine !== null ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <ProgressBar
                label={t('backup.upload.stepUpload', 'Upload')}
                percent={mine.total === 0 ? null : (mine.loaded / mine.total) * 100}
              />
              <span className="flex justify-between gap-3 text-ui-sm text-foreground-subtle tabular">
                <span>
                  {t('backup.upload.progress', '{{done}} of {{total}}', {
                    done: formatBytes(mine.loaded),
                    total: formatBytes(mine.total),
                  })}
                </span>
                {mine.phase === 'sending' && left !== null ? (
                  <span>
                    {t('backup.upload.left', 'about {{time}} left', {
                      time: durationText(left),
                    })}
                  </span>
                ) : null}
              </span>
            </div>
            {mine.phase === 'sending' || isStopped ? null : (
              <CheckList
                title={t('backup.upload.checking', 'Checking the file')}
                tone={isDamaged ? 'danger' : 'neutral'}
                items={[
                  {
                    id: 'arrived',
                    label: t('backup.upload.arrived', 'Arrived whole, {{size}}', {
                      size: formatBytes(mine.total),
                    }),
                    status: 'ok',
                  },
                  {
                    id: 'reading',
                    label: t('backup.upload.reading', 'Read what is inside'),
                    status: isDamaged ? 'failed' : activePhase === 'uploading' ? 'ok' : 'running',
                    ...(isDamaged ? { detail: t('backup.upload.damagedTag', 'damaged') } : {}),
                  },
                  {
                    id: 'writing',
                    label: t('backup.upload.writing', 'Written to {{name}}', {
                      name: location.name,
                    }),
                    status: isDamaged
                      ? 'pending'
                      : activePhase === 'uploading'
                        ? 'running'
                        : 'pending',
                  },
                ]}
              />
            )}
            {isDamaged ? (
              <Note tone="danger">
                {t(
                  'backup.upload.damaged',
                  'The file is damaged, so it was not kept. Download it again from where it came from, then upload that copy.',
                )}
              </Note>
            ) : isStopped ? (
              <Note tone="danger">
                {t(
                  'backup.upload.stopped',
                  'The upload stopped: {{reason}}. Nothing was kept on {{name}}.',
                  {
                    reason:
                      isApiError(mine.error) && mine.error.code === 'NETWORK'
                        ? t('backup.upload.connectionLost', 'the connection to Nebula dropped')
                        : toMessage(mine.error),
                    name: location.name,
                  },
                )}
              </Note>
            ) : null}
          </div>
        ) : null}

        {step === 2 && archive !== null ? (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[6.5rem_1fr] gap-x-4 gap-y-2.5 text-ui-sm">
              <dt className="text-foreground-subtle">{t('backup.upload.made', 'Made')}</dt>
              <dd className="text-foreground">{absoluteTime(archive.madeAt)}</dd>
              <dt className="text-foreground-subtle">
                {t('backup.archives.contents', 'Contents')}
              </dt>
              <dd className="text-foreground">{contentsText(archive.sections)}</dd>
              <dt className="text-foreground-subtle">{t('backup.archives.version', 'Version')}</dt>
              <dd className="font-mono text-mono-caption text-foreground">
                {archive.platformVersion ?? '—'}
              </dd>
              <dt className="text-foreground-subtle">{t('backup.upload.key', 'Key')}</dt>
              <dd className="flex flex-wrap items-baseline gap-x-2">
                {archive.keyId === null ? null : (
                  <span className="font-mono text-mono-caption text-foreground">
                    {archive.keyId.slice(0, 4)}…
                  </span>
                )}
                {archive.restorable === 'needs-key' ? (
                  <span className="text-warning">
                    {t(
                      'backup.upload.otherKey',
                      'another key: the restore dialog asks for its key file',
                    )}
                  </span>
                ) : (
                  <span className="text-success">
                    {t('backup.upload.thisKey', "this machine's key")}
                  </span>
                )}
              </dd>
              <dt className="text-foreground-subtle">{t('backup.upload.keptOn', 'Kept on')}</dt>
              <dd className="text-foreground">
                {t('backup.upload.keptOnValue', '{{name}}, until you delete it', {
                  name: location.name,
                })}
              </dd>
            </dl>
            {isVersionBlocked ? (
              <Note tone="warning">
                {t(
                  'backup.upload.versionBlock',
                  'It is kept on {{name}}. This Nebula cannot restore it: it was made by {{version}}.',
                  { name: location.name, version: archive.platformVersion ?? '?' },
                )}
              </Note>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
