/**
 * Trusting a publisher (ROOT PLAN_INTEGRATIONS_V2.md §5.12): an install or update that brings code
 * of a publisher the Community Hub does not mark official - code where there was none, or a card
 * the installed release did not draw - runs only once the owner says they trust the publisher.
 *
 * What the release holds is the packet-manager's word (`*_release_facts`), resolved as the install
 * resolves it; what is installed is what runs: the hub's catalogue for an integration, the
 * packet-manager's list for a package. Integrations and packages follow the same rule; a package is
 * asked about once with the packages that go in with it, which are named.
 */
import {
  ConflictError,
  packageListReplySchema,
  packageReleaseFactsReplySchema,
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

/** A package whose publisher the owner is asked to trust. */
export type UntrustedPackage = { readonly id: string; readonly name: string };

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
 * Refuses a release that needs the owner's trust.
 *
 * @param name - What is installed, for the message.
 * @param version - The release asked for.
 * @param reasons - Why trust is needed; none when it is not.
 * @param packages - The packages it is needed for, for an install that may bring in several.
 * @throws {ConflictError} With `reason: 'trust-required'` and the `reasons`, when there are any.
 */
function refuseUntrusted(
  name: string,
  version: string,
  reasons: readonly TrustReason[],
  packages?: readonly UntrustedPackage[],
): void {
  if (reasons.length > 0) {
    throw new ConflictError(
      `${name} ${version} runs code of a publisher that is not official: trust the publisher to install it`,
      {
        details: {
          reason: 'trust-required',
          reasons,
          version,
          ...(packages === undefined ? {} : { packages }),
        },
      },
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

  if (trustPublisher) {
    return;
  }

  // A hub that does not answer lists nothing: the release is then judged as a new install.
  const vendor = catalogue.find((each) => each.id === vendorId);

  refuseUntrusted(
    vendor?.name ?? vendorId,
    target.version,
    trustReasons(
      target,
      vendor === undefined
        ? null
        : { hasCode: vendor.hasCode, cards: vendor.cards.map((card) => card.id) },
    ),
  );
}

/**
 * Refuses a package's install or update that needs the owner's trust when it was not given: its own
 * code, or that of a package it brings in with it.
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
      packageReleaseFactsReplySchema,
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

  if (trustPublisher) {
    return;
  }

  const name = list.items.find((each) => each.id === packageId)?.name ?? packageId;
  // Each against what of it is installed: one the house runs already has been trusted.
  const untrusted = [{ ...target, id: packageId, name }, ...target.others].flatMap((release) => {
    const installed = list.items.find((each) => each.id === release.id);
    const reasons = trustReasons(
      release,
      installed === undefined ? null : packageTrustFactsOf(installed),
    );

    return reasons.length === 0 ? [] : [{ id: release.id, name: release.name, reasons }];
  });

  refuseUntrusted(
    name,
    target.version,
    [...new Set(untrusted.flatMap((each) => each.reasons))],
    untrusted.map((each) => ({ id: each.id, name: each.name })),
  );
}
