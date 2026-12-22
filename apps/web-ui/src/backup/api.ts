/**
 * The backup endpoints, as the Backup page calls them.
 */
import { z } from 'zod';

import {
  backupArchiveListSchema,
  backupArchiveSchema,
  backupBrowseResultSchema,
  backupDownloadTicketSchema,
  backupFirstRunArchiveSchema,
  backupFirstRunCheckSchema,
  backupKeyFileSchema,
  backupLocationListSchema,
  backupLocationTestResultSchema,
  backupLocationViewSchema,
  backupRunListSchema,
  backupRunStartedSchema,
  backupStatusViewSchema,
  maintenanceStateSchema,
  type BackupArchive,
  type BackupArchiveList,
  type BackupBrowseResult,
  type BackupFirstRunCheck,
  type BackupKeyFile,
  type BackupLocationCreate,
  type BackupLocationTest,
  type BackupLocationTestResult,
  type BackupLocationUpdate,
  type BackupLocationView,
  type BackupRunView,
  type BackupStatusView,
  type MaintenanceState,
} from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { apiRequest, apiUpload, type UploadOptions } from '@/lib/api-client';
import { ApiError } from '@/lib/api-error';

/** The keys the Backup page caches under. */
export const BACKUP_QUERY_KEYS = {
  status: ['backup', 'status'] as const,
  locations: ['backup', 'locations'] as const,
  runs: ['backup', 'runs'] as const,

  /** Every location's backups: the prefix of {@link archivesOf}. */
  archives: ['backup', 'archives'] as const,
} as const;

/**
 * The key a location's backups are cached under.
 *
 * @param locationId - The location.
 * @returns The key.
 */
export function archivesOf(locationId: string): readonly ['backup', 'archives', string] {
  return ['backup', 'archives', locationId];
}

/**
 * The path of a location's backups, or of one of them.
 *
 * @param locationId - The location.
 * @param name - The backup's file name.
 * @returns The path.
 */
function archivePath(locationId: string, name?: string): string {
  return `/backup/locations/${locationId}/archives${
    name === undefined ? '' : `/${encodeURIComponent(name)}`
  }`;
}

/**
 * Reads the backups' state.
 *
 * @param signal - Cancels the request.
 * @returns The schedule, the estimates, the run in progress and the key.
 */
export async function fetchBackupStatus(signal?: AbortSignal): Promise<BackupStatusView> {
  return apiRequest('/backup', backupStatusViewSchema, { signal });
}

/**
 * Lists where backups are written.
 *
 * @param signal - Cancels the request.
 * @returns The locations, the system one first.
 */
export async function fetchBackupLocations(signal?: AbortSignal): Promise<BackupLocationView[]> {
  return (await apiRequest('/backup/locations', backupLocationListSchema, { signal })).items;
}

/**
 * Adds a location.
 *
 * @param location - The location.
 * @returns It, as stored.
 */
export async function createBackupLocation(
  location: BackupLocationCreate,
): Promise<BackupLocationView> {
  return apiRequest('/backup/locations', backupLocationViewSchema, {
    method: 'POST',
    body: location,
  });
}

/**
 * Changes a location.
 *
 * @param id - Which.
 * @param change - What changes; a password left out stays.
 * @returns It, as stored.
 */
export async function updateBackupLocation(
  id: string,
  change: BackupLocationUpdate,
): Promise<BackupLocationView> {
  return apiRequest(`/backup/locations/${id}`, backupLocationViewSchema, {
    method: 'PATCH',
    body: change,
  });
}

/**
 * Removes a location; its archives stay where they are.
 *
 * @param id - Which.
 */
export async function deleteBackupLocation(id: string): Promise<void> {
  await apiRequest(`/backup/locations/${id}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Tries a location.
 *
 * @param test - The target as typed, and the saved location it belongs to.
 * @param signal - Cancels the request: a newer check took its place.
 * @returns What was found.
 */
export async function testBackupLocation(
  test: BackupLocationTest,
  signal?: AbortSignal,
): Promise<BackupLocationTestResult> {
  return apiRequest('/backup/locations/test', backupLocationTestResultSchema, {
    method: 'POST',
    body: test,
    signal,
  });
}

/**
 * Lists a folder's folders on the machine.
 *
 * @param path - The folder; the top when absent.
 * @returns Its folders.
 */
export async function browseFolders(path?: string): Promise<BackupBrowseResult> {
  return apiRequest('/backup/browse', backupBrowseResultSchema, {
    method: 'POST',
    body: path === undefined ? {} : { path },
  });
}

/**
 * Lists a location's backups, from the catalog: the first time, read from the location itself.
 *
 * @param locationId - The location.
 * @param signal - Cancels the request.
 * @returns Its backups, newest first.
 */
export async function fetchLocationArchives(
  locationId: string,
  signal?: AbortSignal,
): Promise<BackupArchiveList> {
  return apiRequest(archivePath(locationId), backupArchiveListSchema, { signal });
}

/**
 * Reads a location's backups again from the location itself.
 *
 * @param locationId - The location.
 * @param isEmptied - The owner's word that an empty folder was emptied, not unplugged.
 * @returns Its backups, newest first.
 */
export async function scanLocation(
  locationId: string,
  isEmptied = false,
): Promise<BackupArchiveList> {
  return apiRequest(
    `/backup/locations/${locationId}/scan${isEmptied ? '?emptied=true' : ''}`,
    backupArchiveListSchema,
    { method: 'POST' },
  );
}

/**
 * Has a backup prepared for downloading.
 *
 * @param locationId - Its location.
 * @param name - Its file name.
 * @returns The one-use ticket its file is fetched with, and its size.
 */
export async function prepareArchiveDownload(
  locationId: string,
  name: string,
): Promise<{ ticket: string; bytes: number }> {
  return apiRequest(`${archivePath(locationId, name)}/download`, backupDownloadTicketSchema, {
    method: 'POST',
  });
}

/**
 * Deletes a backup from a location, for good.
 *
 * @param locationId - Its location.
 * @param name - Its file name.
 */
export async function deleteArchive(locationId: string, name: string): Promise<void> {
  await apiRequest(archivePath(locationId, name), z.undefined(), { method: 'DELETE' });
}

/**
 * Keeps a backup from the clean-up, or lets the clean-up have it again.
 *
 * @param locationId - Its location.
 * @param name - Its file name.
 * @param isKept - Whether to keep it.
 * @returns The backup.
 */
export async function setArchiveKept(
  locationId: string,
  name: string,
  isKept: boolean,
): Promise<BackupArchive> {
  return apiRequest(`${archivePath(locationId, name)}/keep`, backupArchiveSchema, {
    method: 'PUT',
    body: { isKept },
  });
}

/**
 * Uploads a backup file to a location.
 *
 * The state is asked for first. It is a few bytes: a session that ran out is renewed by them, and a
 * run that is on is known, before gigabytes are sent to be refused.
 *
 * @param locationId - The location.
 * @param file - The file.
 * @param options - Progress and cancellation.
 * @returns The backup, as the location now holds it.
 */
export async function uploadArchive(
  locationId: string,
  file: File,
  options: UploadOptions = {},
): Promise<BackupArchive> {
  if ((await fetchBackupStatus(options.signal)).active !== null) {
    throw new ApiError({
      code: 'CONFLICT',
      status: 409,
      message: translate('backup.card.busy', 'Waits for the backup that is running'),
      details: { reason: 'busy' },
    });
  }

  return apiUpload(
    `${archivePath(locationId)}?name=${encodeURIComponent(file.name)}`,
    file,
    backupArchiveSchema,
    options,
  );
}

/**
 * Lists the latest runs.
 *
 * @param signal - Cancels the request.
 * @returns The runs, newest first.
 */
export async function fetchBackupRuns(signal?: AbortSignal): Promise<BackupRunView[]> {
  return (await apiRequest('/backup/runs?limit=10', backupRunListSchema, { signal })).items;
}

/**
 * Takes a backup now.
 *
 * @returns The run's id.
 */
export async function startBackup(): Promise<string> {
  return (await apiRequest('/backup/runs', backupRunStartedSchema, { method: 'POST' })).runId;
}

/**
 * Stops the backup in progress.
 *
 * @param runId - Which.
 */
export async function cancelBackup(runId: string): Promise<void> {
  await apiRequest(`/backup/runs/${runId}/cancel`, z.undefined(), { method: 'POST' });
}

/**
 * Downloads the backup key.
 *
 * @param password - The password, again.
 * @returns The key file.
 */
export async function downloadBackupKey(password: string): Promise<BackupKeyFile> {
  return apiRequest('/backup/key', backupKeyFileSchema, { method: 'POST', body: { password } });
}

/**
 * Starts restoring an archive.
 *
 * @param request - Which archive, the password, the key file when it needs another key, and
 * whether to back up first.
 * @param request.locationId - The location it is in.
 * @param request.archiveName - Its name.
 * @param request.password - The password, again.
 * @param request.keyFile - The key file's text.
 * @param request.takeSafetyBackup - Whether to back up what is here now, first.
 * @returns The run's id.
 */
export async function startRestore(request: {
  readonly locationId: string;
  readonly archiveName: string;
  readonly password: string;
  readonly keyFile?: string;
  readonly takeSafetyBackup: boolean;
}): Promise<string> {
  return (
    await apiRequest('/backup/restores', backupRunStartedSchema, { method: 'POST', body: request })
  ).runId;
}

/**
 * Has a backup file judged by its first bytes, on a machine without an account.
 *
 * @param head - Its first bytes, in base64.
 * @returns What it is, whether this machine can take it, and what this machine runs.
 */
export async function checkFirstRunArchive(head: string): Promise<BackupFirstRunCheck> {
  return apiRequest('/backup/first-run/check', backupFirstRunCheckSchema, {
    method: 'POST',
    body: { head },
    isAuthenticated: false,
  });
}

/**
 * Sends a backup file to a machine without an account.
 *
 * @param file - The file.
 * @param options - Progress and cancellation.
 * @returns The name it has there.
 */
export async function uploadFirstRunArchive(
  file: File,
  options: UploadOptions = {},
): Promise<string> {
  return (
    await apiUpload(
      `/backup/first-run/archive?name=${encodeURIComponent(file.name)}`,
      file,
      backupFirstRunArchiveSchema,
      options,
    )
  ).name;
}

/**
 * Starts restoring the backup just sent, on a machine without an account.
 *
 * @param request - Which, and what opens it.
 * @param request.archiveName - Its name on the machine.
 * @param request.keyFile - The key file's text.
 * @returns The run's id.
 */
export async function startFirstRunRestore(request: {
  readonly archiveName: string;
  readonly keyFile?: string;
}): Promise<string> {
  return (
    await apiRequest('/backup/first-run/restore', backupRunStartedSchema, {
      method: 'POST',
      body: request,
      isAuthenticated: false,
    })
  ).runId;
}

/**
 * Reads the maintenance state, without a credential: during a restore nobody is signed in.
 *
 * @param signal - Cancels the request.
 * @returns The state.
 */
export async function fetchMaintenance(signal?: AbortSignal): Promise<MaintenanceState> {
  return apiRequest('/system/maintenance', maintenanceStateSchema, {
    isAuthenticated: false,
    signal,
  });
}
