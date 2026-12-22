/**
 * Trusting a publisher (ROOT PLAN_INTEGRATIONS_V2.md §5.12): the API refuses an install or update
 * of code nobody reviewed with a 409 `trust-required` until the request says the owner trusts the
 * publisher. This reads that refusal, so a flow can ask the owner and send the request again.
 */
import { z } from 'zod';

import { ApiError } from '@/lib/api-error';

/** What the refusal carries in its details. */
const trustRequiredSchema = z.object({
  reason: z.literal('trust-required'),
  reasons: z.array(z.enum(['code', 'cards'])).min(1),
  version: z.string(),
  packages: z.array(z.object({ id: z.string(), name: z.string() })).default([]),
});

/** Why the owner's trust is asked, and for which release. */
export type TrustRequired = {
  /** `code`: it runs code where there was none; `cards`: it draws cards it did not before. */
  readonly reasons: readonly ('code' | 'cards')[];

  /** The release the install or update would take. */
  readonly version: string;

  /** For a package, whose code it is: its own, or of what goes in with it. None for an integration. */
  readonly packages: readonly { readonly id: string; readonly name: string }[];
};

/**
 * Reads the API's refusal of an install or update that needs the owner's trust.
 *
 * @param error - What a request threw.
 * @returns Why trust is asked and for which release; null for any other error.
 */
export function trustRequiredOf(error: unknown): TrustRequired | null {
  if (!(error instanceof ApiError) || error.status !== 409) {
    return null;
  }

  const parsed = trustRequiredSchema.safeParse(error.details);

  if (!parsed.success) {
    return null;
  }

  const { reasons, version, packages } = parsed.data;

  return { reasons, version, packages };
}
