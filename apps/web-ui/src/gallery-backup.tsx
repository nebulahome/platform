/**
 * The Backup page's new parts over samples, state by state as the backup-redesign boards draw
 * them: the page (as the owner, while a backup runs, with a role that may only look, with a disk
 * unplugged), the upload wizard at each step and failure, deleting, adding and changing a location,
 * the kept dialogs, how a backup ended, and the kit's new pieces.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import type { BackupArchive, BackupLocationView } from '@nebulahome/contracts';
import { Button, CheckList, Disclosure, FileDrop, Segmented, WizardSteps } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { archivesOf, BACKUP_QUERY_KEYS } from '@/backup/api';
import { ApiError } from '@/lib/api-error';
import { DeleteArchiveDialog } from '@/routes/settings/backup/delete-archive-dialog';
import { LocationEditDialog } from '@/routes/settings/backup/location-edit-dialog';
import { LocationWizard } from '@/routes/settings/backup/location-wizard';
import { RemoveLocationDialog } from '@/routes/settings/backup/remove-location-dialog';
import { useUpload, type UploadJob } from '@/routes/settings/backup/upload-store';
import { UploadWizard } from '@/routes/settings/backup/upload-wizard';
import { BackupProgressCard } from '@/routes/settings/backup-progress-card';
import { BackupSettings } from '@/routes/settings/backup-settings';
import { FolderBrowserDialog } from '@/routes/settings/folder-browser-dialog';
import { RestoreDialog } from '@/routes/settings/restore-dialog';
import {
  backupSampleCache,
  SAMPLE_ARCHIVES,
  SAMPLE_LOCATIONS,
  SAMPLE_OWNER,
  SAMPLE_STATUS,
  SAMPLE_STATUS_RUNNING,
} from '@/testing/backup-samples';

/** The sample locations, by name. */
const [SYSTEM, SYNOLOGY, USB, FTP] = SAMPLE_LOCATIONS as [
  BackupLocationView,
  BackupLocationView,
  BackupLocationView,
  BackupLocationView,
];

/**
 * A backup of the samples.
 *
 * @param location - Its location.
 * @param index - Its row.
 * @returns The backup.
 * @throws {Error} When the samples have no such backup.
 */
function archiveOf(location: BackupLocationView, index: number): BackupArchive {
  const found = SAMPLE_ARCHIVES[location.id]?.[index];

  if (found === undefined) {
    throw new Error(`The samples have no backup ${String(index)} in ${location.name}`);
  }

  return found;
}

/** A file as if dropped: its first bytes are a backup's. */
const FILE = new File(['NHBACKUP…'], 'nebulahome-20261220T031500Z-cafe0000.nhbk');

/**
 * An upload in the store, at a phase.
 *
 * @param change - What differs from one a third sent.
 * @returns The upload.
 */
function jobOf(change: Partial<UploadJob>): UploadJob {
  return {
    locationId: SYNOLOGY.id,
    locationName: SYNOLOGY.name,
    file: FILE,
    loaded: 430_000_000,
    total: 1_290_000_000,
    startedAt: Date.now() - 60_000,
    phase: 'sending',
    archive: null,
    error: null,
    ...change,
  };
}

/** Each upload state the boards draw, with the upload it needs in the store. */
const UPLOADS: Readonly<Record<string, UploadJob | null>> = {
  File: null,
  Sending: jobOf({}),
  Checking: jobOf({ phase: 'checking', loaded: 1_290_000_000 }),
  Stopped: jobOf({
    phase: 'failed',
    error: new ApiError({ code: 'NETWORK', status: 0, message: 'unreachable' }),
  }),
  Damaged: jobOf({
    phase: 'failed',
    loaded: 1_290_000_000,
    error: new ApiError({
      code: 'VALIDATION',
      status: 400,
      message: 'damaged',
      details: { reason: 'unreadable' },
    }),
  }),
  Unplugged: jobOf({
    phase: 'failed',
    error: new ApiError({
      code: 'CONFLICT',
      status: 409,
      message: 'The folder is empty, but there were backups in it: is the disk connected?',
      details: { reason: 'disconnected' },
    }),
  }),
  Ready: jobOf({ phase: 'done', loaded: 1_290_000_000, archive: archiveOf(SYNOLOGY, 1) }),
  'Another key': jobOf({ phase: 'done', archive: archiveOf(SYNOLOGY, 2) }),
  'Another version': jobOf({ phase: 'done', archive: archiveOf(SYNOLOGY, 3) }),
};

/** When the ended backups of the specimens began. */
const STARTED = new Date(Date.now() - 240_000);

/** What the page is seen as. */
type Seen = 'owner' | 'running' | 'reader' | 'unplugged';

/**
 * A row of buttons that open specimens.
 *
 * @param props - The buttons.
 * @param props.children - Them.
 * @returns The row.
 */
function Row(props: { readonly children: ReactNode }) {
  return <div className="flex w-full flex-wrap gap-2">{props.children}</div>;
}

/**
 * The samples.
 *
 * @returns The gallery's backup specimens.
 */
export function BackupGallery() {
  const [page, setPage] = useState<Seen>('owner');
  const [cache] = useState(backupSampleCache);
  const [dialog, setDialog] = useState<string | null>(null);

  /**
   * Shows the page as somebody, at a moment.
   *
   * @param next - Which.
   */
  const showPage = (next: Seen): void => {
    setPage(next);
    cache.setQueryData(archivesOf(USB.id), {
      items: SAMPLE_ARCHIVES[USB.id],
      scannedAt: USB.scannedAt,
      problem: next === 'unplugged' ? 'The folder is empty' : null,
      isDisconnected: next === 'unplugged',
    });
    cache.setQueryData(
      BACKUP_QUERY_KEYS.status,
      next === 'running' ? SAMPLE_STATUS_RUNNING : SAMPLE_STATUS,
    );
    useSession.setState({
      user:
        next === 'reader'
          ? {
              ...SAMPLE_OWNER,
              permissions: SAMPLE_OWNER.permissions.filter(
                (permission) =>
                  permission.key !== 'backup:restore' && permission.key !== 'settings:write',
              ),
            }
          : SAMPLE_OWNER,
    });
  };

  /**
   * Opens a dialog's specimen.
   *
   * @param name - Which.
   * @param job - The upload it needs in the store, for the upload wizard.
   */
  const open = (name: string, job?: UploadJob | null): void => {
    if (job !== undefined) {
      useUpload.setState({ job });
    }

    setDialog(name);
  };
  /** Closes the specimen open. */
  const close = (): void => {
    setDialog(null);
  };

  return (
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={['/settings/system/backup']}>
        <div className="flex w-full flex-col gap-6">
          <Segmented
            label="Seen"
            value={page}
            options={[
              { value: 'owner', label: 'By the owner' },
              { value: 'running', label: 'While a backup runs' },
              { value: 'reader', label: 'By a role that may only look' },
              { value: 'unplugged', label: 'With the USB stick unplugged' },
            ]}
            onChange={showPage}
          />
          <div className="flex w-full flex-col gap-4">
            <BackupSettings />
          </div>

          <Row>
            {Object.entries(UPLOADS).map(([name, job]) => (
              <Button
                key={name}
                variant="ghost"
                onClick={() => {
                  open(`upload:${name}`, job);
                }}
              >
                Upload · {name}
              </Button>
            ))}
          </Row>
          <Row>
            <Button
              variant="ghost"
              onClick={() => {
                open('delete:copies');
              }}
            >
              Delete · with copies
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('delete:last');
              }}
            >
              Delete · the only copy
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('add');
              }}
            >
              Add location
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('edit:smb');
              }}
            >
              Edit · SMB
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('edit:ftp');
              }}
            >
              Edit · failing FTP
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('edit:usb');
              }}
            >
              Edit · little room
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('edit:system');
              }}
            >
              Edit · This machine
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('remove');
              }}
            >
              Remove
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('add:cannot-mount');
              }}
            >
              Add location · no shares here
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('restore');
              }}
            >
              Restore · another key
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                open('browse');
              }}
            >
              Choose a folder
            </Button>
          </Row>

          <div className="flex w-full flex-col gap-4">
            {([['success'], ['failure', 'pg_dump failed (exit 1)']] as const).map(
              ([status, error]) => (
                <BackupProgressCard
                  key={status}
                  run={{
                    runId: `00000000-0000-4000-8000-00000000aa1${status === 'success' ? '1' : '2'}`,
                    phase: status === 'success' ? 'uploading' : 'dumping',
                    startedAt: STARTED,
                    bytesDone: 1,
                    bytesTotal: 2,
                    ending: { status, error: error ?? null },
                    isLeaving: false,
                  }}
                  hasHistory
                  hasPackages={false}
                  hasContainers
                  locationCount={3}
                  onDismiss={() => undefined}
                />
              ),
            )}
          </div>

          <div className="grid w-full gap-4 md:grid-cols-2">
            <CheckList
              title="Checking…"
              items={[
                { id: 'reach', label: 'Reached 192.168.1.20', status: 'ok', detail: '4 ms' },
                { id: 'authenticate', label: 'Sign in as nebula', status: 'running' },
                { id: 'write', label: 'Write a small file and remove it', status: 'pending' },
              ]}
            />
            <CheckList
              title="The check did not pass"
              tone="danger"
              action={
                <Button variant="ghost" size="compact">
                  Check again
                </Button>
              }
              items={[
                { id: 'reach', label: 'Reached 192.168.1.20', status: 'ok', detail: '4 ms' },
                {
                  id: 'authenticate',
                  label: 'Sign in as nebula',
                  status: 'failed',
                  detail: 'The server turned down the user, password or domain.',
                },
                {
                  id: 'write',
                  label: 'Write a small file and remove it',
                  status: 'pending',
                  detail: 'not tried',
                },
              ]}
            />
            <CheckList
              title="Connection checked"
              items={[
                { id: 'reach', label: 'Reached 192.168.1.20', status: 'ok', detail: '4 ms' },
                { id: 'authenticate', label: 'Signed in as nebula', status: 'ok' },
                {
                  id: 'write',
                  label: 'Wrote a small file and removed it',
                  status: 'ok',
                  detail: 'nebulahome',
                },
              ]}
              footer="1.21 TB free of 4.00 TB · 5 backups there already"
            />
            <div className="flex flex-col gap-3">
              <WizardSteps
                steps={['File', 'Upload', 'Ready']}
                current={1}
                failedIndex={1}
                layout="stacked"
              />
              <Disclosure label="Error details">
                <p className="text-ui text-danger">Offsite FTP: 530 Login authentication failed</p>
              </Disclosure>
              <Disclosure label="As the device reported it" isDefaultOpen>
                <pre className="font-mono text-caption text-foreground-muted">
                  {'{ "on": true }'}
                </pre>
              </Disclosure>
              <FileDrop
                size="zone"
                accept=".nhbk"
                hint="Drop a backup file here"
                note="1.21 TB free on Synology. It is kept there until you delete it."
                onFile={() => undefined}
              />
            </div>
          </div>

          <UploadWizard
            key={dialog ?? 'closed'}
            location={dialog?.startsWith('upload:') === true ? SYNOLOGY : null}
            initialFile={dialog === 'upload:File' ? FILE : null}
            status={SAMPLE_STATUS}
            onClose={close}
            onRestore={() => undefined}
          />
          <DeleteArchiveDialog
            target={
              dialog === 'delete:copies'
                ? { archive: archiveOf(SYSTEM, 0), locationName: SYSTEM.name }
                : dialog === 'delete:last'
                  ? { archive: archiveOf(SYNOLOGY, 1), locationName: SYNOLOGY.name }
                  : null
            }
            onClose={close}
          />
          <LocationWizard
            isOpen={dialog?.startsWith('add') === true}
            status={
              dialog === 'add:cannot-mount'
                ? {
                    ...SAMPLE_STATUS,
                    capabilities: {
                      canMount: false,
                      mountProblem: 'Mounting a share needs the backup service to run as root',
                      nfsProblem: 'Mounting a share needs the backup service to run as root',
                    },
                  }
                : SAMPLE_STATUS
            }
            frequency={{ mode: 'daily' }}
            each={1_290_000_000}
            onClose={close}
          />
          <LocationEditDialog
            location={
              dialog === 'edit:smb'
                ? SYNOLOGY
                : dialog === 'edit:ftp'
                  ? FTP
                  : dialog === 'edit:usb'
                    ? USB
                    : dialog === 'edit:system'
                      ? SYSTEM
                      : null
            }
            status={SAMPLE_STATUS}
            frequency={{ mode: 'daily' }}
            each={1_290_000_000}
            onClose={close}
          />
          <RemoveLocationDialog
            location={dialog === 'remove' ? SYNOLOGY : null}
            onClose={close}
            onRemoved={close}
          />
          <RestoreDialog
            archive={dialog === 'restore' ? archiveOf(SYNOLOGY, 2) : null}
            onClose={close}
          />
          <FolderBrowserDialog
            isOpen={dialog === 'browse'}
            start="/mnt"
            onClose={close}
            onChoose={close}
          />
        </div>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
