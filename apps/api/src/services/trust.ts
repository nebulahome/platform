/**
 * Trusting a publisher (ROOT PLAN_INTEGRATIONS_V2.md §5.12): an install or update that brings code
 * of a publisher the Community Hub does not mark official - code where there was none, or a card
 * the installed release did not draw - runs only once the owner says they trust the publisher.
 *
 * What the release holds is the packet-manager's word (`*_release_facts`), resolved as the install
 * resolves it; what is installed is what runs: the hub's catalogue for an integration, the
 * packet-manager's list for a package. Integrations and packages follow the same rule.
 */
import {
  ConflictError,
  packageListReplySchema,
  packageTrustFactsOf,
  PACKET_MANAGER_METHODS,
  PACKET_MANAGER_SERVICE,
  releaseFactsSchema,
  type ReleaseFacts,
} from '@nebulahome/contracts';

import { askService, type AskServiceContext } from './ask-service.js';
import { catalogueIfUp, type IntegrationsContext } from './integrations.js';

/** How long the packet-manager has to read the index, and a package's archive, for the facts. */
const FACTS_TIMEOUT_MS = 120_000;

/** Why the owner's trust is asked: the release runs code, or draws cards, it did not before. */
export type TrustReason = 'code' | 'cards';

/** What an installed release holds, as far as trust reads it. */
export type InstalledFacts = { readonly hasCode: boolean; readonly cards: readonly string[] };

/**
 * Why a release needs the owner's trust in its publisher, by the rule of §5.12.
 *
 * @param target - The release an install or update would take.
 * @param installed - What is installed; null for a new install.
 * @returns The reasons; none when it needs no trust.
 */
export function trustReasons(
  target: Pick<ReleaseFacts, 'isOfficial' | 'hasCode' | 'cards'>,
  installed: InstalledFacts | null,
): TrustReason[] {
  if (target.isOfficial || !target.hasCode) {
    return [];
  }

  const reasons: TrustReason[] = [];

  if (installed?.hasCode !== true) {
    reasons.push('code');
  }

  if (target.cards.some((id) => !(installed?.cards.includes(id) ?? false))) {
    reasons.push('cards');
  }

  return reasons;
}

/**
 * Refuses a release that needs the owner's trust when it was not given.
 *
 * @param name - What is installed, for the message.
 * @param target - The release.
 * @param installed - What is installed; null for a new install.
 * @param trustPublisher - Whether the owner said they trust the publisher.
 * @throws {ConflictError} With `reason: 'trust-required'` and the `reasons`, when trust is needed
 *   and not given.
 */
export function assertTrusted(
  name: string,
  target: ReleaseFacts,
  installed: InstalledFacts | null,
  trustPublisher: boolean,
): void {
  const reasons = trustReasons(target, installed);

  if (reasons.length > 0 && !trustPublisher) {
    throw new ConflictError(
      `${name} ${target.version} runs code of a publisher that is not official: trust the publisher to install it`,
      { details: { reason: 'trust-required', reasons, version: target.version } },
    );
  }
}

/**
 * Refuses an integration's install or update that needs the owner's trust when it was not given.
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @param version - A release; the one the install takes when not said.
 * @param trustPublisher - Whether the owner said they trust the publisher.
 * @throws {ConflictError} When trust is needed and not given, or the install would be refused.
 */
export async function assertIntegrationTrusted(
  context: IntegrationsContext,
  vendorId: string,
  version: string | undefined,
  trustPublisher: boolean,
): Promise<void> {
  const [target, catalogue] = await Promise.all([
    askService(
      context,
      PACKET_MANAGER_SERVICE,
      PACKET_MANAGER_METHODS.integrationReleaseFacts,
      { vendorId, ...(version === undefined ? {} : { version }) },
      releaseFactsSchema,
      FACTS_TIMEOUT_MS,
    ),
    catalogueIfUp(context),
  ]);
  // A hub that does not answer lists nothing: the release is then judged as a new install.
  const vendor = catalogue.find((each) => each.id === vendorId);

  assertTrusted(
    vendor?.name ?? vendorId,
    target,
    vendor === undefined
      ? null
      : { hasCode: vendor.hasCode, cards: vendor.cards.map((card) => card.id) },
    trustPublisher,
  );
}

/**
 * Refuses a package's install or update that needs the owner's trust when it was not given.
 *
 * @param context - The request's collaborators.
 * @param packageId - The package.
 * @param request - Which release: the one an update takes, or an install's.
 * @param request.isUpdate - Whether it is an update.
 * @param request.version - For an install, a release; the newest that fits when not said.
 * @param trustPublisher - Whether the owner said they trust the publisher.
 * @throws {ConflictError} When trust is needed and not given, or the install would be refused.
 */
export async function assertPackageTrusted(
  context: AskServiceContext,
  packageId: string,
  request: { readonly isUpdate: boolean; readonly version?: string | undefined },
  trustPublisher: boolean,
): Promise<void> {
  const [target, list] = await Promise.all([
    askService(
      context,
      PACKET_MANAGER_SERVICE,
      PACKET_MANAGER_METHODS.packageReleaseFacts,
      {
        packageId,
        isUpdate: request.isUpdate,
        ...(request.version === undefined ? {} : { version: request.version }),
      },
      releaseFactsSchema,
      FACTS_TIMEOUT_MS,
    ),
    askService(
      context,
      PACKET_MANAGER_SERVICE,
      PACKET_MANAGER_METHODS.packageList,
      {},
      packageListReplySchema,
    ),
  ]);
  const installed = list.items.find((each) => each.id === packageId);

  assertTrusted(
    installed?.name ?? packageId,
    target,
    installed === undefined ? null : packageTrustFactsOf(installed),
    trustPublisher,
  );
}
