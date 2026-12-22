/**
 * Backups: their state, where they are written, the runs, the key, and restoring one.
 *
 * Seeing them needs `settings:read` and changing them `settings:write`, as for every other system
 * setting. Two things need more: downloading the backup key and restoring an archive need
 * `backup:restore` - the owner's alone by default - and the password typed again, and only on a
 * signed-in session, never with a personal access token. The key opens every archive: password
 * hashes, stored credentials, everything; and a restore replaces the users themselves.
 *
 * The work is the `backup` service's; these routes are its gateway (ARCHITECTURE.md 4).
 */
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { z } from 'zod';

import { resolveDataLayout, roomIn } from '@nebulahome/config';
import {
  BACKUP_METHODS,
  ConflictError,
  NotFoundError,
  ValidationError,
  backupArchiveKeepSchema,
  backupArchiveListSchema,
  backupArchiveNameSchema,
  backupArchiveSchema,
  backupBrowseRequestSchema,
  backupBrowseResultSchema,
  backupDownloadTicketSchema,
  backupKeyFileSchema,
  backupKeyRequestSchema,
  backupLocationCreateSchema,
  backupLocationListSchema,
  backupLocationTestResultSchema,
  backupLocationTestSchema,
  backupLocationUpdateSchema,
  backupLocationViewSchema,
  backupRestoreRequestSchema,
  backupRunListSchema,
  backupRunStartedSchema,
  backupStatusViewSchema,
  maintenanceStateSchema,
  type BackupKeyFile,
  type BackupStatusView,
} from '@nebulahome/contracts';
import { openSecret, sealSecret } from '@nebulahome/db';

import { requirePermission } from '../auth/permissions.js';
import { confirmPassword } from '../auth/reauth.js';
import { loginRateLimit } from '../config.js';
import type { ApiContext } from '../context.js';
import { requireSession } from '../http/guard.js';
import { definePublicRoute, defineRoute, type RouteEnvironment } from '../http/route.js';
import { auditOrigin } from '../services/audit.js';
import { BackupDownloads } from '../services/backup-downloads.js';
import {
  askBackup,
  BACKUP_REPLIES,
  backupLocationExists,
  createBackupLocation,
  deleteBackupLocation,
  DOWNLOAD_TIMEOUT_MS,
  keyDownloadedAt,
  listBackupLocations,
  listBackupRuns,
  SCAN_TIMEOUT_MS,
  SLOW_TIMEOUT_MS,
  updateBackupLocation,
  uploadTimeoutMs,
} from '../services/backup.js';

/** Which location a request is about. */
const locationParamsSchema = z.object({ locationId: z.uuid() });

/** How to read a location again: with the owner's word that an empty folder is empty, or not. */
const scanQuerySchema = z.object({ emptied: z.stringbool().default(false) });

/** Which run a request is about. */
const runParamsSchema = z.object({ runId: z.uuid() });

/** How many runs to list. */
const runsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

/** Which archive, in which location, a request is about. */
const archiveParamsSchema = z.object({
  locationId: z.uuid(),
  archiveName: backupArchiveNameSchema,
});

/** A download's ticket: 32 random bytes, base64url. */
const ticketParamsSchema = z.object({ ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/u) });

/** An upload's file name, as it was on the owner's computer. */
const uploadQuerySchema = z.object({ name: z.string().min(1).max(255) });

/**
 * A refusal with an HTTP status of its own, which the error handler keeps (`http/errors.ts`).
 *
 * @param statusCode - The status: 411, 413.
 * @param message - Why.
 * @returns The error to throw.
 */
function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

/**
 * Passes an upload's bytes on, and fails it the moment more arrive than it declared: the stream
 * parser has no body limit of its own.
 *
 * @param declared - The `Content-Length`.
 * @returns The stream.
 */
function countingUpTo(declared: number): Transform {
  let received = 0;

  return new Transform({
    /**
     * Counts a piece and passes it on.
     *
     * @param chunk - The piece.
     * @param encoding - Unused: bytes.
     * @param callback - Passes it on, or fails the upload.
     */
    transform(chunk: Buffer, encoding, callback): void {
      received += chunk.length;
      callback(
        received > declared ? httpError(400, 'More bytes arrived than the upload declared') : null,
        chunk,
      );
    },

    /**
     * Fails an upload that stopped short of what it declared.
     *
     * @param callback - Ends the stream, or fails it.
     */
    flush(callback): void {
      callback(
        received < declared
          ? httpError(400, 'The upload stopped before the end of the file')
          : null,
      );
    },
  });
}

/**
 * Registers the backup routes.
 *
 * @param environment - Where routes are defined.
 * @param context - The service's collaborators.
 */
export function registerBackupRoutes(environment: RouteEnvironment, context: ApiContext): void {
  const layout = resolveDataLayout(context.config);
  const dataDir = layout.root;

  /**
   * Lets the backup service remove a staged download: sent, or its ticket expired.
   *
   * @param token - The staging folder.
   */
  const release = (token: string): void => {
    void askBackup(
      { bus: context.bus, traceId: randomUUID() },
      BACKUP_METHODS.releaseDownload,
      { token },
      BACKUP_REPLIES.acknowledgement,
    ).catch((error: unknown) => {
      // The backup service also removes what is older than half an hour.
      context.logger.warn({ err: error }, 'A sent download could not be released');
    });
  };
  const downloads = new BackupDownloads(release);

  /**
   * Whether an upload is being received: the backup service takes one at a time, and two side by
   * side would each be let in by a disk with room for one.
   */
  let isReceiving = false;

  /**
   * How large a backup may be uploaded now: what the configuration allows, and what this machine's
   * disk has room for - it is received here whole before it goes to its location.
   *
   * @returns The bytes.
   */
  const maxUploadBytes = async (): Promise<number> =>
    Math.min(
      context.config.BACKUP_UPLOAD_MAX_BYTES,
      (await roomIn(dataDir)) ?? Number.POSITIVE_INFINITY,
    );

  downloads.start();
  environment.server.addHook('onReady', async () => {
    // Uploads an earlier start was receiving: whoever sent them was told they stopped.
    for (const left of await readdir(layout.transfersIn).catch(() => [])) {
      // eslint-disable-next-line no-await-in-loop -- a handful of files, mostly none.
      await rm(path.join(layout.transfersIn, left), { force: true });
    }
  });
  environment.server.addHook('onClose', async () => {
    downloads.stop();

    return Promise.resolve();
  });

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/backup',
      summary: 'Read the state of backups: schedule, estimates, the run in progress, the key',
      tag: 'Backup',
      permission: 'settings:read',
      response: backupStatusViewSchema,
    },

    /**
     * Asks the backup service how things stand, and adds when its key was downloaded and how large
     * a backup may be uploaded.
     *
     * @param route - Who is asking.
     * @returns The state.
     */
    async (route): Promise<BackupStatusView> => {
      requirePermission(route.identity, 'settings:read');

      const status = await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.status,
        {},
        BACKUP_REPLIES.status,
      );

      return {
        ...status,
        key: { ...status.key, downloadedAt: await keyDownloadedAt(context.db, status.key.keyId) },
        maxUploadBytes: await maxUploadBytes(),
      };
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/backup/locations',
      summary: 'List where backups are written',
      tag: 'Backup',
      permission: 'settings:read',
      response: backupLocationListSchema,
    },

    /**
     * Lists the locations.
     *
     * @param route - Who is asking.
     * @returns The locations, the system one first, passwords never included.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:read');

      return { items: await listBackupLocations(context.db) };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/locations',
      summary: 'Add a place backups are written to',
      tag: 'Backup',
      permission: 'settings:write',
      body: backupLocationCreateSchema,
      response: backupLocationViewSchema,
    },

    /**
     * Adds a location, its password sealed.
     *
     * @param route - The location and who adds it.
     * @returns The location.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:write');

      const location = await createBackupLocation(context.db, route.body, {
        secretsKey: context.secretsKey,
        dataDir,
        userId: route.identity.userId,
      });

      await context.audit.record({
        action: 'backup_location.create',
        resourceType: 'backup_location',
        resourceId: location.id,
        result: 'success',
        ...auditOrigin(route),
        details: { name: location.name, kind: location.target.kind },
      });

      return location;
    },
  );

  defineRoute(
    environment,
    {
      method: 'PATCH',
      url: '/backup/locations/:locationId',
      summary: 'Change a place backups are written to',
      tag: 'Backup',
      permission: 'settings:write',
      params: locationParamsSchema,
      body: backupLocationUpdateSchema,
      response: backupLocationViewSchema,
    },

    /**
     * Changes a location; a password left out stays as it was.
     *
     * @param route - The change and who makes it.
     * @returns The location.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:write');

      const location = await updateBackupLocation(context.db, route.params.locationId, route.body, {
        secretsKey: context.secretsKey,
        dataDir,
      });

      await context.audit.record({
        action: 'backup_location.update',
        resourceType: 'backup_location',
        resourceId: location.id,
        result: 'success',
        ...auditOrigin(route),
        details: { fields: Object.keys(route.body) },
      });

      return location;
    },
  );

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/backup/locations/:locationId',
      summary: 'Stop writing backups to a place; the archives there stay',
      tag: 'Backup',
      permission: 'settings:write',
      params: locationParamsSchema,
      successStatus: 204,
    },

    /**
     * Removes a location.
     *
     * @param route - Which, and who removes it.
     */
    async (route): Promise<void> => {
      requirePermission(route.identity, 'settings:write');

      const name = await deleteBackupLocation(context.db, route.params.locationId);

      await context.audit.record({
        action: 'backup_location.delete',
        resourceType: 'backup_location',
        resourceId: route.params.locationId,
        result: 'success',
        ...auditOrigin(route),
        details: { name },
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/locations/test',
      summary: 'Try a place backups would be written to: connect, write, remove',
      tag: 'Backup',
      permission: 'settings:write',
      body: backupLocationTestSchema,
      response: backupLocationTestResultSchema,
      successStatus: 200,
    },

    /**
     * Asks the backup service to try a location.
     *
     * @param route - The location as typed, and who asks.
     * @returns What was found.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:write');

      if (
        route.body.locationId !== undefined &&
        !(await backupLocationExists(context.db, route.body.locationId))
      ) {
        throw new ValidationError('No such backup location');
      }

      return askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.testLocation,
        route.body,
        BACKUP_REPLIES.test,
        SLOW_TIMEOUT_MS,
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/browse',
      summary: 'List the folders of a folder on the machine, to pick where backups go',
      tag: 'Backup',
      permission: 'settings:write',
      body: backupBrowseRequestSchema,
      response: backupBrowseResultSchema,
      successStatus: 200,
    },

    /**
     * Asks the backup service - which writes there - for a folder's folders.
     *
     * @param route - The folder, and who asks.
     * @returns Its folders.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:write');

      return askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.browse,
        route.body,
        BACKUP_REPLIES.browse,
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/backup/locations/:locationId/archives',
      summary:
        "List a location's backups, from the catalog; the first time, read from the location",
      tag: 'Backup',
      permission: 'settings:read',
      params: locationParamsSchema,
      response: backupArchiveListSchema,
    },

    /**
     * Asks the backup service for a location's archives.
     *
     * @param route - Which location, and who asks.
     * @returns The archives, newest first.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:read');

      return askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.locationArchives,
        { locationId: route.params.locationId },
        BACKUP_REPLIES.archiveList,
        SCAN_TIMEOUT_MS,
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/locations/:locationId/scan',
      summary: "Read a location's backups again from the location itself",
      tag: 'Backup',
      permission: 'settings:read',
      params: locationParamsSchema,
      query: scanQuerySchema,
      response: backupArchiveListSchema,
      successStatus: 200,
    },

    /**
     * Asks the backup service to list a location again. Saying that its empty folder is empty,
     * not unplugged, forgets its archives and which are kept: as much as deleting them.
     *
     * @param route - Which location, how, and who asks.
     * @returns The archives, newest first.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:read');

      if (route.query.emptied) {
        requirePermission(route.identity, 'backup:restore');
      }

      return askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.scanLocation,
        { locationId: route.params.locationId, isEmptied: route.query.emptied },
        BACKUP_REPLIES.archiveList,
        SCAN_TIMEOUT_MS,
      );
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/locations/:locationId/archives/:archiveName/download',
      summary: 'Prepare a backup for downloading, and get the one-use ticket that fetches it',
      tag: 'Backup',
      permission: 'backup:restore',
      params: archiveParamsSchema,
      response: backupDownloadTicketSchema,
      successStatus: 200,
    },

    /**
     * Has the backup service stage the archive, and issues a ticket for it.
     *
     * @param route - Which archive, and who asks.
     * @returns The ticket and the archive's size.
     */
    async (route) => {
      requirePermission(route.identity, 'backup:restore');
      requireSession(route.identity);

      const prepared = await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.prepareDownload,
        { locationId: route.params.locationId, archiveName: route.params.archiveName },
        BACKUP_REPLIES.preparedDownload,
        DOWNLOAD_TIMEOUT_MS,
      );

      await context.audit.record({
        action: 'backup.archive_download',
        resourceType: 'backup_location',
        resourceId: route.params.locationId,
        result: 'success',
        ...auditOrigin(route),
        details: { archive: prepared.fileName, bytes: prepared.bytes },
      });

      return { ticket: downloads.issue(prepared), bytes: prepared.bytes };
    },
  );

  definePublicRoute(
    environment,
    {
      method: 'GET',
      url: '/backup/downloads/:ticket',
      summary: 'Fetch a prepared backup with its ticket: good once, for ten minutes',
      tag: 'Backup',
      params: ticketParamsSchema,
    },

    /**
     * Streams the staged archive, and lets the backup service remove it once sent.
     *
     * @param route - The ticket.
     * @returns The reply, carrying the file.
     * @throws {NotFoundError} When the ticket is unknown, used or expired: one answer for the
     * three, so a ticket is never confirmed.
     */
    async (route) => {
      // A HEAD (which comes with GET) looks without using the ticket up.
      const isHead = route.request.method === 'HEAD';
      const download = isHead
        ? downloads.peek(route.params.ticket)
        : downloads.take(route.params.ticket);

      if (download === null) {
        throw new NotFoundError('No download has this ticket');
      }

      // The name comes from the backup service's own listing; a path in it would leave the folder.
      if (path.basename(download.fileName) !== download.fileName) {
        throw new NotFoundError('No download has this ticket');
      }

      void route.reply
        .header('content-type', 'application/octet-stream')
        .header('content-length', String(download.bytes))
        .header('content-disposition', `attachment; filename="${download.fileName}"`)
        .header('cache-control', 'no-store');

      if (isHead) {
        return route.reply.send();
      }

      route.reply.raw.once('close', () => {
        release(download.token);
      });

      return route.reply.send(
        createReadStream(path.join(layout.transfersOut, download.token, download.fileName)),
      );
    },
  );

  // The upload's body is the archive itself, streamed: a scope of its own takes it as it comes,
  // where the rest of the API parses JSON within the body limit.
  void environment.server.register((scope, options, done) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('application/octet-stream', (request, payload, done) => {
      done(null, payload);
    });

    defineRoute(
      { ...environment, server: scope },
      {
        method: 'PUT',
        url: '/backup/locations/:locationId/archives',
        summary: 'Upload a backup file to a location, as application/octet-stream',
        tag: 'Backup',
        permission: 'backup:restore',
        params: locationParamsSchema,
        query: uploadQuerySchema,
        response: backupArchiveSchema,
      },

      /**
       * Writes the body to a file in the transfers folder, has the backup service check it and
       * write it to the location, and removes the file whatever happened.
       *
       * @param route - The location, the file's name, the bytes, and who uploads.
       * @returns The archive, as the catalog now knows it.
       */
      async (route) => {
        requirePermission(route.identity, 'backup:restore');
        requireSession(route.identity);

        const declared = Number(route.request.headers['content-length']);

        if (!Number.isSafeInteger(declared) || declared <= 0) {
          throw httpError(411, 'An upload needs a Content-Length');
        }

        if (declared > context.config.BACKUP_UPLOAD_MAX_BYTES) {
          throw httpError(413, 'The file is larger than a backup upload may be');
        }

        if (declared > (await maxUploadBytes())) {
          throw new ConflictError('This machine has not enough room to receive that file', {
            details: { reason: 'no-room-here' },
          });
        }

        if (isReceiving) {
          throw new ConflictError('Another backup is being uploaded', {
            details: { reason: 'busy' },
          });
        }

        isReceiving = true;

        const id = randomUUID();
        const partial = path.join(layout.transfersIn, `${id}.part`);
        const whole = path.join(layout.transfersIn, `${id}.nhbk`);

        try {
          await mkdir(layout.transfersIn, { recursive: true });
          await pipeline(
            route.request.body as Readable,
            countingUpTo(declared),
            createWriteStream(partial, { flags: 'wx' }),
          );
          await rename(partial, whole);

          const archive = await askBackup(
            { bus: context.bus, traceId: route.request.traceId },
            BACKUP_METHODS.ingestUpload,
            {
              locationId: route.params.locationId,
              fileName: route.query.name,
              tempName: `${id}.nhbk`,
              requestedBy: { id: route.identity.userId, username: route.identity.username },
            },
            BACKUP_REPLIES.archive,
            uploadTimeoutMs(declared),
          );

          await context.audit.record({
            action: 'backup.archive_upload',
            resourceType: 'backup_location',
            resourceId: route.params.locationId,
            result: 'success',
            ...auditOrigin(route),
            details: { archive: archive.name, bytes: archive.bytes },
          });

          return archive;
        } finally {
          isReceiving = false;
          await rm(partial, { force: true });
          await rm(whole, { force: true });
        }
      },
    );

    done();
  });

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/backup/locations/:locationId/archives/:archiveName',
      summary: 'Delete a backup from a location, for good',
      tag: 'Backup',
      permission: 'backup:restore',
      params: archiveParamsSchema,
      successStatus: 204,
    },

    /**
     * Has the backup service remove the archive.
     *
     * @param route - Which archive, and who asks.
     */
    async (route): Promise<void> => {
      requirePermission(route.identity, 'backup:restore');

      const deleted = await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.deleteArchive,
        {
          locationId: route.params.locationId,
          archiveName: route.params.archiveName,
          requestedBy: { id: route.identity.userId, username: route.identity.username },
        },
        BACKUP_REPLIES.deletedArchive,
        SLOW_TIMEOUT_MS,
      );

      await context.audit.record({
        action: 'backup.archive_delete',
        resourceType: 'backup_location',
        resourceId: route.params.locationId,
        result: 'success',
        ...auditOrigin(route),
        details: { archive: route.params.archiveName, freedBytes: deleted.freedBytes },
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'PUT',
      url: '/backup/locations/:locationId/archives/:archiveName/keep',
      summary: 'Keep a backup from the clean-up, or let the clean-up have it again',
      tag: 'Backup',
      permission: 'backup:restore',
      params: archiveParamsSchema,
      body: backupArchiveKeepSchema,
      response: backupArchiveSchema,
    },

    /**
     * Has the backup service mark the archive kept, or not.
     *
     * @param route - Which archive, whether to keep it, and who asks.
     * @returns The archive.
     */
    async (route) => {
      requirePermission(route.identity, 'backup:restore');

      const archive = await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.keepArchive,
        {
          locationId: route.params.locationId,
          archiveName: route.params.archiveName,
          isKept: route.body.isKept,
        },
        BACKUP_REPLIES.archive,
      );

      await context.audit.record({
        action: 'backup.archive_keep',
        resourceType: 'backup_location',
        resourceId: route.params.locationId,
        result: 'success',
        ...auditOrigin(route),
        details: { archive: archive.name, isKept: archive.isKept },
      });

      return archive;
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/backup/runs',
      summary: 'List the latest backups and restores',
      tag: 'Backup',
      permission: 'settings:read',
      query: runsQuerySchema,
      response: backupRunListSchema,
    },

    /**
     * Lists the latest runs.
     *
     * @param route - How many, and who asks.
     * @returns The runs, newest first.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:read');

      return { items: await listBackupRuns(context.db, route.query.limit) };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/runs',
      summary: 'Take a backup now',
      tag: 'Backup',
      permission: 'settings:write',
      response: backupRunStartedSchema,
      successStatus: 202,
    },

    /**
     * Starts a backup; it goes on after the answer.
     *
     * @param route - Who asks.
     * @returns The run's id.
     */
    async (route) => {
      requirePermission(route.identity, 'settings:write');

      const started = await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.run,
        { requestedBy: { id: route.identity.userId, username: route.identity.username } },
        BACKUP_REPLIES.started,
      );

      await context.audit.record({
        action: 'backup.run',
        resourceType: 'backup_run',
        resourceId: started.runId,
        result: 'success',
        ...auditOrigin(route),
      });

      return started;
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/runs/:runId/cancel',
      summary: 'Stop the backup in progress',
      tag: 'Backup',
      permission: 'settings:write',
      params: runParamsSchema,
      successStatus: 204,
    },

    /**
     * Cancels the run in progress.
     *
     * @param route - Which, and who asks.
     */
    async (route): Promise<void> => {
      requirePermission(route.identity, 'settings:write');

      await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.cancel,
        { runId: route.params.runId },
        BACKUP_REPLIES.acknowledgement,
      );
      await context.audit.record({
        action: 'backup.cancel',
        resourceType: 'backup_run',
        resourceId: route.params.runId,
        result: 'success',
        ...auditOrigin(route),
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/key',
      summary: 'Download the backup key, with the password typed again',
      tag: 'Backup',
      permission: 'backup:restore',
      body: backupKeyRequestSchema,
      response: backupKeyFileSchema,
      successStatus: 200,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Hands over the key file, once the password is confirmed.
     *
     * @param route - The password, and who asks.
     * @returns The key file.
     */
    async (route): Promise<BackupKeyFile> => {
      requirePermission(route.identity, 'backup:restore');
      await confirmPassword(
        context,
        route.identity,
        route.body.password,
        {
          action: 'backup.key_download',
          resourceType: 'backup_key',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: false },
      );

      const reply = await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.key,
        {},
        BACKUP_REPLIES.key,
      );
      const file = backupKeyFileSchema.parse(
        JSON.parse(openSecret({ $sealed: reply.sealed }, context.secretsKey)),
      );

      await context.audit.record({
        action: 'backup.key_download',
        resourceType: 'backup_key',
        resourceId: file.keyId,
        result: 'success',
        ...auditOrigin(route),
        details: { keyId: file.keyId },
      });

      void route.reply
        .header('cache-control', 'no-store')
        .header(
          'content-disposition',
          `attachment; filename="nebulahome-backup-key-${file.keyId.slice(0, 8)}.json"`,
        );

      return file;
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/restores',
      summary: 'Restore the installation from an archive, with the password typed again',
      tag: 'Backup',
      permission: 'backup:restore',
      body: backupRestoreRequestSchema,
      response: backupRunStartedSchema,
      successStatus: 202,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Starts a restore; it goes on after the answer, and the installation answers 503 while it
     * swaps the data.
     *
     * @param route - The archive, the password, the key file if needed, and who asks.
     * @returns The run's id.
     */
    async (route) => {
      requirePermission(route.identity, 'backup:restore');
      await confirmPassword(
        context,
        route.identity,
        route.body.password,
        {
          action: 'backup.restore',
          resourceType: 'backup_run',
          ipAddress: route.request.ip,
          traceId: route.request.traceId,
        },
        { allowGrace: false },
      );

      let sealedKeyFile: string | undefined;

      if (route.body.keyFile !== undefined) {
        let parsed: unknown;

        try {
          parsed = JSON.parse(route.body.keyFile);
        } catch {
          parsed = null;
        }

        const file = backupKeyFileSchema.safeParse(parsed);

        if (!file.success) {
          throw new ValidationError('That is not a NebulaHome backup key file', {
            details: { issues: [{ path: 'keyFile', message: 'Not a backup key file' }] },
          });
        }

        // Sealed before it crosses the bus, as the key leaves it.
        sealedKeyFile = sealSecret(JSON.stringify(file.data), context.secretsKey).$sealed;
      }

      const started = await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.restore,
        {
          locationId: route.body.locationId,
          archiveName: route.body.archiveName,
          ...(sealedKeyFile === undefined ? {} : { sealedKeyFile }),
          takeSafetyBackup: route.body.takeSafetyBackup,
          requestedBy: { id: route.identity.userId, username: route.identity.username },
        },
        BACKUP_REPLIES.started,
      );

      await context.audit.record({
        action: 'backup.restore',
        resourceType: 'backup_run',
        resourceId: started.runId,
        result: 'success',
        ...auditOrigin(route),
        details: { archive: route.body.archiveName, safetyBackup: route.body.takeSafetyBackup },
      });

      return started;
    },
  );

  definePublicRoute(
    environment,
    {
      method: 'GET',
      url: '/system/maintenance',
      summary: 'Whether the installation is being restored, for the screen that waits on it',
      tag: 'System',
      response: maintenanceStateSchema,
    },

    /**
     * Says the maintenance state. Public: during a restore nobody is signed in to anything.
     *
     * @returns The state.
     */
    async () => Promise.resolve(context.maintenance.state),
  );
}
