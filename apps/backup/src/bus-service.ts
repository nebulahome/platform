/**
 * What `backup` answers on the bus: `nebula.v1.svc.backup.<method>`, asked by `api`.
 *
 * Run and restore answer at once with the run's id - the work goes on after - so no request
 * waits longer than trying a location, scanning one or staging a download takes. An upload is
 * the exception: its request is answered when the archive is in the location.
 */
import type { BusClient, BusSubscription } from '@nebulahome/bus';
import {
  BACKUP_METHODS,
  BACKUP_SERVICE,
  backupArchiveRequestSchema,
  backupBrowseRequestSchema,
  backupCancelRequestSchema,
  backupDeleteArchiveRequestSchema,
  backupEmptyRequestSchema,
  backupIngestUploadRequestSchema,
  backupInspectRequestSchema,
  backupKeepArchiveRequestSchema,
  backupLocationRequestSchema,
  backupReleaseDownloadRequestSchema,
  backupRestoreBusRequestSchema,
  backupRunRequestSchema,
  backupScanRequestSchema,
  backupTestRequestSchema,
  busSubjects,
} from '@nebulahome/contracts';

import type { BackupService } from './service.js';

/**
 * For what waits on a location: each asks another disk or server, and one that does not answer
 * would hold up the lists, the tries and the downloads of every other for half a minute at a time.
 */
const SIDE_BY_SIDE = { concurrency: 8 } as const;

/**
 * The subject of one method.
 *
 * @param method - The method.
 * @returns Its subject.
 */
function subject(method: (typeof BACKUP_METHODS)[keyof typeof BACKUP_METHODS]): string {
  return busSubjects.service(BACKUP_SERVICE, method);
}

/**
 * Serves every method.
 *
 * @param client - The bus.
 * @param service - The service that answers.
 * @returns The subscriptions, to end on shutdown.
 */
export function serveBackup(client: BusClient, service: BackupService): BusSubscription[] {
  return [
    client.serve(subject(BACKUP_METHODS.status), backupEmptyRequestSchema, async () =>
      service.status(),
    ),
    client.serve(subject(BACKUP_METHODS.reload), backupEmptyRequestSchema, async () => {
      await service.reload();

      return { ok: true as const };
    }),
    client.serve(subject(BACKUP_METHODS.run), backupRunRequestSchema, async (request) => ({
      runId: await service.run(request.requestedBy),
    })),
    client.serve(subject(BACKUP_METHODS.cancel), backupCancelRequestSchema, async (request) => {
      service.cancel(request.runId);

      return Promise.resolve({ ok: true as const });
    }),
    client.serve(
      subject(BACKUP_METHODS.testLocation),
      backupTestRequestSchema,
      async (request) => service.testLocation(request),
      SIDE_BY_SIDE,
    ),
    client.serve(subject(BACKUP_METHODS.browse), backupBrowseRequestSchema, async (request) =>
      service.browse(request.path),
    ),
    client.serve(
      subject(BACKUP_METHODS.locationArchives),
      backupLocationRequestSchema,
      async (request) => service.locationArchives(request.locationId),
      SIDE_BY_SIDE,
    ),
    client.serve(
      subject(BACKUP_METHODS.scanLocation),
      backupScanRequestSchema,
      async (request) => service.scanLocation(request.locationId, request),
      SIDE_BY_SIDE,
    ),
    client.serve(
      subject(BACKUP_METHODS.prepareDownload),
      backupArchiveRequestSchema,
      async (request) => service.prepareDownload(request),
      SIDE_BY_SIDE,
    ),
    client.serve(
      subject(BACKUP_METHODS.releaseDownload),
      backupReleaseDownloadRequestSchema,
      async (request) => {
        await service.releaseDownload(request.token);

        return { ok: true as const };
      },
    ),
    client.serve(
      subject(BACKUP_METHODS.ingestUpload),
      backupIngestUploadRequestSchema,
      async (request) => service.ingestUpload(request),
      SIDE_BY_SIDE,
    ),
    client.serve(
      subject(BACKUP_METHODS.deleteArchive),
      backupDeleteArchiveRequestSchema,
      async (request) => service.deleteArchive(request),
    ),
    client.serve(
      subject(BACKUP_METHODS.keepArchive),
      backupKeepArchiveRequestSchema,
      async (request) => service.keepArchive(request),
    ),
    client.serve(
      subject(BACKUP_METHODS.inspect),
      backupInspectRequestSchema,
      async (request) => service.inspect(request.head),
      SIDE_BY_SIDE,
    ),
    client.serve(
      subject(BACKUP_METHODS.restore),
      backupRestoreBusRequestSchema,
      async (request) => ({
        runId: await service.restore(request),
      }),
    ),
    client.serve(subject(BACKUP_METHODS.key), backupEmptyRequestSchema, async () =>
      Promise.resolve({ sealed: service.sealedKeyFile() }),
    ),
  ];
}
