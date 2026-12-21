/**
 * Having the supervisor remove what an uninstalled package or integration ran: its containers, its
 * compose project and, when asked, what they kept. The folders are root's, so only the supervisor
 * can delete them.
 */
import type { BusClient } from '@nebulahome/bus';
import {
  busSubjects,
  SUPERVISOR_METHODS,
  SUPERVISOR_SERVICE,
  supervisorAcknowledgementSchema,
  type RemoveManagedRequest,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

/** How long the supervisor has: each container is given twenty seconds to stop. */
const REMOVE_TIMEOUT_MS = 60_000;

/**
 * Removes them. A supervisor that cannot is said in the log and stops nothing: what is uninstalled
 * is gone already, and its containers are then the owner's to remove from the containers page.
 *
 * @param context - The bus and the logger.
 * @param context.client - The bus.
 * @param context.logger - The logger.
 * @param request - Whose containers, and whether their data goes too.
 * @returns Once they are gone, or could not be.
 */
export async function removeManaged(
  context: { readonly client: BusClient; readonly logger: PlatformLogger },
  request: RemoveManagedRequest,
): Promise<void> {
  try {
    await context.client.request(
      busSubjects.service(SUPERVISOR_SERVICE, SUPERVISOR_METHODS.removeManaged),
      request,
      supervisorAcknowledgementSchema,
      { timeoutMs: REMOVE_TIMEOUT_MS },
    );
  } catch (error: unknown) {
    context.logger.warn(
      { err: error, ownerKind: request.ownerKind, ownerId: request.vendorId },
      'The supervisor did not remove the containers of something uninstalled',
    );
  }
}
