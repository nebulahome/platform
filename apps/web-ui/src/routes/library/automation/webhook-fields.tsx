/**
 * The fields of a webhook trigger (board N-Blocks-Triggers): its address, to copy or to make
 * anew, the method it takes, where it may be called from, and its last call.
 *
 * The address is `/api/hooks/<id>` on whatever this page was opened at; the id is the secret, so
 * a new one stops the old address the moment the automation is saved.
 */

/**
 * A webhook's address, as callers reach it from this browser's view of the house.
 *
 * @param hookId - The webhook's id.
 * @returns The address.
 */
export function webhookAddress(hookId: string): string {
  return `${globalThis.location.origin}/api/hooks/${hookId}`;
}
