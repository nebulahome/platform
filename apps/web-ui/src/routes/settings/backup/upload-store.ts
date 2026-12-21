/**
 * The backup being uploaded, kept outside its dialog: closing the dialog does not stop it, and
 * when it ends with the dialog closed a toast says how it went.
 *
 * One at a time - the backup service takes one upload, like one backup, at a time.
 */
import { create } from 'zustand';

import type { BackupArchive } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import { BACKUP_QUERY_KEYS, uploadArchive } from '@/backup/api';
import { translate } from '@/i18n/messages';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { absoluteTime } from '@/lib/format-time';
import { queryClient } from '@/lib/query-client';

/** An upload, from its first byte to its answer. */
export type UploadJob = {
  readonly locationId: string;
  readonly locationName: string;
  readonly file: File;

  /** The bytes sent so far, and of how many. */
  readonly loaded: number;
  readonly total: number;
  readonly startedAt: number;

  /** Sending the bytes, the backup service checking and writing them, done or stopped. */
  readonly phase: 'sending' | 'checking' | 'done' | 'failed';

  /** The backup, once written. */
  readonly archive: BackupArchive | null;

  /** Why it stopped. */
  readonly error: unknown;
};

/** The backup to light up in its location's table, for a few seconds. */
export type UploadHighlight = { readonly locationId: string; readonly name: string };

/** What the store holds and does. */
type UploadStore = {
  readonly job: UploadJob | null;

  /** Whether the upload's dialog is open: a toast says how it ended only when it is not. */
  readonly isDialogOpen: boolean;
  readonly highlight: UploadHighlight | null;

  /**
   * Starts uploading a file to a location; nothing while another upload goes on.
   *
   * @param location - The location.
   * @param location.id - Its id.
   * @param location.name - Its name.
   * @param file - The file.
   */
  readonly start: (location: { id: string; name: string }, file: File) => void;
  readonly setDialogOpen: (isOpen: boolean) => void;

  /** Forgets an upload that ended. */
  readonly clear: () => void;

  /**
   * Lights a backup up in its location's table.
   *
   * @param highlight - Which, or null to put the light out.
   */
  readonly setHighlight: (highlight: UploadHighlight | null) => void;
};

/**
 * Whether an upload is going on: one at a time, whichever location it goes to.
 *
 * @param job - The upload in the store.
 * @returns True until it is done or stopped.
 */
export function isUploading(job: UploadJob | null): job is UploadJob {
  return job?.phase === 'sending' || job?.phase === 'checking';
}

/**
 * Why an upload stopped, in words.
 *
 * Once the file has arrived whole, an answer that never came says nothing of how it ended: the
 * backup service goes on checking it and writing it.
 *
 * @param job - The upload.
 * @returns The words.
 */
export function stoppedText(
  job: Pick<UploadJob, 'error' | 'loaded' | 'total' | 'locationName'>,
): string {
  const { error } = job;
  const isUnanswered = isApiError(error) && (error.status === 0 || error.status >= 502);

  return isUnanswered && job.loaded >= job.total
    ? translate(
        'backup.upload.unanswered',
        'The file arrived, but Nebula stopped answering while checking it. It may still be kept on {{name}}: look at the list in a few minutes.',
        { name: job.locationName },
      )
    : translate(
        'backup.upload.stopped',
        'The upload stopped: {{reason}}. Nothing was kept on {{name}}.',
        {
          reason:
            isApiError(error) && error.code === 'NETWORK'
              ? translate('backup.upload.connectionLost', 'the connection to Nebula dropped')
              : toMessage(error),
          name: job.locationName,
        },
      );
}

/**
 * Asks before the tab is closed or reloaded: the bytes are sent by this page alone.
 *
 * @param event - The tab's leaving.
 */
function askBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

/** How long a backup just uploaded stays lit. */
const HIGHLIGHT_MS = 4000;

/**
 * A location's card on the Backup page.
 *
 * @param locationId - The location.
 * @returns The card, or null on any other page.
 */
function cardOf(locationId: string): HTMLElement | null {
  return globalThis.document.getElementById(`backup-location-${locationId}`);
}

/**
 * Scrolls to a location's card and lights the backup up.
 *
 * @param highlight - Which.
 */
export function showUploaded(highlight: UploadHighlight): void {
  useUpload.getState().setHighlight(highlight);
  cardOf(highlight.locationId)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  globalThis.setTimeout(() => {
    useUpload.getState().setHighlight(null);
  }, HIGHLIGHT_MS);
}

/** The upload in flight. */
export const useUpload = create<UploadStore>((set, get) => ({
  job: null,
  isDialogOpen: false,
  highlight: null,
  /**
   * Starts uploading a file to a location; nothing while another upload goes on.
   *
   * @param location - The location.
   * @param file - The file.
   */
  start: (location, file) => {
    if (isUploading(get().job)) {
      return;
    }

    const startedAt = Date.now();
    let loaded = 0;

    set({
      job: {
        locationId: location.id,
        locationName: location.name,
        file,
        loaded: 0,
        total: file.size,
        startedAt,
        phase: 'sending',
        archive: null,
        error: null,
      },
    });

    /**
     * Changes the job, if it is still this one.
     *
     * @param change - What changes.
     */
    const update = (change: Partial<UploadJob>): void => {
      const { job } = get();

      if (job?.startedAt === startedAt) {
        set({ job: { ...job, ...change } });
      }
    };

    /** Forgets this upload; not one started since. */
    const leave = (): void => {
      if (get().job?.startedAt === startedAt) {
        get().clear();
      }
    };

    globalThis.addEventListener('beforeunload', askBeforeLeaving);

    void uploadArchive(location.id, file, {
      /**
       * Follows the bytes as they leave.
       *
       * @param sent - Sent so far.
       * @param total - Of how many.
       */
      onProgress: (sent, total) => {
        loaded = sent;
        update({ loaded, total, phase: loaded >= total ? 'checking' : 'sending' });
      },
    })
      .finally(() => {
        globalThis.removeEventListener('beforeunload', askBeforeLeaving);
      })
      .then(
        async (archive) => {
          update({ phase: 'done', archive, loaded: file.size });
          await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.archives });
          await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
          await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.runs });

          if (!get().isDialogOpen) {
            toast.success({
              title: translate('backup.upload.done', 'Uploaded to {{name}}', {
                name: location.name,
              }),
              message: translate(
                'backup.upload.doneLine',
                '{{when}} · {{size}}, kept until you delete it.',
                { when: absoluteTime(archive.madeAt), size: formatBytes(archive.bytes) },
              ),
              // Only where there is something to show it in: the Backup page.
              ...(cardOf(location.id) === null
                ? {}
                : {
                    action: {
                      label: translate('backup.upload.showIt', 'Show it'),
                      /** Scrolls to the backup and lights it up. */
                      onSelect: () => {
                        showUploaded({ locationId: location.id, name: archive.name });
                      },
                    },
                  }),
            });
            leave();
          }
        },
        async (error: unknown) => {
          update({ phase: 'failed', error });

          if (!get().isDialogOpen) {
            toast.error({
              title: translate('backup.upload.failed', 'The upload to {{name}} stopped', {
                name: location.name,
              }),
              message: stoppedText({
                error,
                loaded,
                total: file.size,
                locationName: location.name,
              }),
            });
            leave();
          }

          // It may have been kept all the same.
          await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.archives });
          await queryClient.invalidateQueries({ queryKey: BACKUP_QUERY_KEYS.locations });
        },
      );
  },
  /**
   * Says whether the dialog is open.
   *
   * @param isOpen - Whether it is.
   */
  setDialogOpen: (isOpen) => {
    set({ isDialogOpen: isOpen });
  },
  /** Forgets an upload that ended. */
  clear: () => {
    set({ job: null });
  },
  /**
   * Lights a backup up, or puts the light out.
   *
   * @param highlight - Which, or null.
   */
  setHighlight: (highlight) => {
    set({ highlight });
  },
}));
