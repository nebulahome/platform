/**
 * How a restore goes, as a page that waits on it asks: the maintenance screen of a house that had
 * accounts, and the first run of one that had none.
 */
import type { BackupPhase, MaintenanceState } from '@nebulahome/contracts';

import { fetchMaintenance } from '@/backup/api';

/** How often a page asks how the restore goes. */
export const RESTORE_POLL_MS = 2000;

/** In progress, or how it ended. */
export type RestoreProgress =
  | {
      readonly kind: 'running';
      readonly phase: BackupPhase | null;
      readonly percent: number | null;
    }
  | { readonly kind: 'ended'; readonly state: MaintenanceState };

/**
 * Asks how the restore goes, of the one endpoint that answers through it and to anybody.
 *
 * @param runId - The restore this page started, when it did.
 * @param signal - Cancels the request.
 * @returns The progress.
 */
export async function readRestoreProgress(
  runId: string | null,
  signal: AbortSignal,
): Promise<RestoreProgress> {
  let state: MaintenanceState;

  try {
    state = await fetchMaintenance(signal);
  } catch {
    // `api` restarting, in the middle of the switch.
    return { kind: 'running', phase: 'starting_services', percent: null };
  }

  const isOurs = runId === null || state.runId === runId;

  return isOurs && state.state === 'normal' && state.outcome !== null
    ? { kind: 'ended', state }
    : { kind: 'running', phase: state.phase, percent: state.percent };
}
