/**
 * A `cloud` connection: an account, and every device on it (ROOT PLAN_INTEGRATIONS_V2.md §5.3,
 * D25, D29).
 *
 * Signing in to the account is the pairing: there is no address, and nothing is recognised here.
 * Once the account is kept, the vendor starts again and the cloud's listener lists the account's
 * devices, which discovery adds by themselves (`origin: account`; the cloud's plan adopts
 * `automatic` whatever its `adopt` says).
 */
import type { AccountService } from '../services/accounts.js';
import type { PairingRunner } from '../services/pairing.js';

/**
 * What adds the devices of a `cloud` connection: signing in to the vendor's account.
 *
 * @param accounts - The accounts.
 * @param vendorId - The vendor.
 * @returns The account's runner.
 * @throws {NotFoundError} When the vendor has no account.
 */
export function cloudRunner(accounts: AccountService, vendorId: string): PairingRunner {
  return accounts.runner(vendorId);
}
