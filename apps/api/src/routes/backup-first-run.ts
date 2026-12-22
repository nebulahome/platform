/**
 * Bringing a house back from a backup on a machine that has no account yet.
 *
 * Open to whoever asks, and only while there is no account (`services/setup-open.ts`). The file's
 * first bytes are judged before it is sent; the file goes to this machine's own location; the
 * restore starts with the archive's key file, and what happens after is read from
 * `GET /system/maintenance`.
 */
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  BACKUP_METHODS,
  backupFirstRunArchiveSchema,
  backupFirstRunCheckSchema,
  backupFirstRunRestoreSchema,
  backupInspectRequestSchema,
  backupRunStartedSchema,
  type BackupFirstRunCheck,
} from '@nebulahome/contracts';

import { loginRateLimit } from '../config.js';
import type { ApiContext } from '../context.js';
import { definePublicRoute, type RouteEnvironment } from '../http/route.js';
import { registerUploadScope, type UploadReceiver } from '../services/backup-upload.js';
import { askBackup, BACKUP_REPLIES, sealedKeyFile, systemLocationId } from '../services/backup.js';
import { requireSetupOpen, SETUP_LOCK_KEY } from '../services/setup-open.js';

/** How often one address may have a file's first bytes judged. */
const CHECK_RATE_LIMIT = { max: 30, timeWindow: 60_000 };

/** The file's name, as it was on the owner's computer. */
const uploadQuerySchema = z.object({ name: z.string().min(1).max(255) });

/**
 * Registers the first run's restore.
 *
 * @param environment - Where routes are defined.
 * @param context - The service's collaborators.
 * @param uploads - What receives files, shared with the signed-in upload: one at a time.
 */
export function registerFirstRunBackupRoutes(
  environment: RouteEnvironment,
  context: ApiContext,
  uploads: UploadReceiver,
): void {
  definePublicRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/first-run/check',
      summary: 'What a backup file is, from its first bytes, and whether this machine can take it',
      tag: 'Setup',
      body: backupInspectRequestSchema,
      response: backupFirstRunCheckSchema,
      rateLimit: CHECK_RATE_LIMIT,
    },

    /**
     * Has the backup service read the header.
     *
     * @param route - The first bytes.
     * @returns What it is, and what this machine runs and has room for.
     */
    async (route): Promise<BackupFirstRunCheck> => {
      await requireSetupOpen(context.db);

      const inspection = await askBackup(
        { bus: context.bus, traceId: route.request.traceId },
        BACKUP_METHODS.inspect,
        route.body,
        BACKUP_REPLIES.inspection,
      );

      return {
        ...inspection,
        machineVersion: context.config.NEBULA_VERSION,
        maxUploadBytes: await uploads.maxBytes(),
      };
    },
  );

  registerUploadScope(environment.server, (scope) => {
    definePublicRoute(
      { ...environment, server: scope },
      {
        method: 'PUT',
        url: '/backup/first-run/archive',
        summary: 'Send the backup file to this machine, as application/octet-stream',
        tag: 'Setup',
        query: uploadQuerySchema,
        response: backupFirstRunArchiveSchema,
      },

      /**
       * Receives the file into this machine's own location, in place of one of its name: the same
       * backup from an earlier try, which may have come damaged.
       *
       * @param route - The file's name, and its bytes.
       * @returns The name it has there.
       */
      async (route) => {
        await requireSetupOpen(context.db);

        const { name } = await uploads.receive({
          request: route.request,
          locationId: await systemLocationId(context.db),
          fileName: route.query.name,
          requestedBy: null,
          isReplacing: true,

          /**
           * Refuses it once somebody made an account while it was arriving.
           *
           * @returns Once it may go on.
           */
          recheck: async () => requireSetupOpen(context.db),
        });

        return { name };
      },
    );
  });

  definePublicRoute(
    environment,
    {
      method: 'POST',
      url: '/backup/first-run/restore',
      summary: 'Restore the house from the backup just sent',
      tag: 'Setup',
      body: backupFirstRunRestoreSchema,
      response: backupRunStartedSchema,
      successStatus: 202,
      rateLimit: loginRateLimit(context.config),
    },

    /**
     * Starts the restore, while nobody can make an account: under the setup's own lock.
     *
     * @param route - The archive and its key file.
     * @returns The run's id.
     */
    async (route) => {
      const key = sealedKeyFile(route.body.keyFile, context.secretsKey);
      const started = await context.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${SETUP_LOCK_KEY})`);
        await requireSetupOpen(tx);

        return askBackup(
          { bus: context.bus, traceId: route.request.traceId },
          BACKUP_METHODS.restore,
          {
            locationId: await systemLocationId(tx),
            archiveName: route.body.archiveName,
            ...key,
            // There is nothing here to go back to.
            takeSafetyBackup: false,
            isFirstRun: true,
            requestedBy: null,
          },
          BACKUP_REPLIES.started,
        );
      });

      await context.audit.record({
        action: 'backup.restore',
        resourceType: 'backup_run',
        resourceId: started.runId,
        result: 'success',
        actorLabel: 'first run',
        ipAddress: route.request.ip,
        traceId: route.request.traceId,
        details: { archive: route.body.archiveName, safetyBackup: false },
      });

      return started;
    },
  );
}
