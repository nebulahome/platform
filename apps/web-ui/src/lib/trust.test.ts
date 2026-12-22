/**
 * Reading the API's refusal of an install or update that needs the owner's trust.
 */
import { describe, expect, it } from 'vitest';

import { ApiError } from '@/lib/api-error';

import { trustRequiredOf } from './trust';

/**
 * A refusal as the API client throws it.
 *
 * @param status - The HTTP status.
 * @param details - What it carries.
 * @returns The error.
 */
function refusal(status: number, details: Record<string, unknown>): ApiError {
  return new ApiError({ code: 'CONFLICT', status, message: 'Refused', details });
}

describe('trustRequiredOf', () => {
  it('reads why trust is asked, and for which release', () => {
    expect(
      trustRequiredOf(
        refusal(409, { reason: 'trust-required', reasons: ['code', 'cards'], version: '1.3.0' }),
      ),
    ).toEqual({ reasons: ['code', 'cards'], version: '1.3.0', packages: [] });
  });

  it('reads whose code goes in with a package', () => {
    expect(
      trustRequiredOf(
        refusal(409, {
          reason: 'trust-required',
          reasons: ['code'],
          version: '1.0.0',
          packages: [{ id: 'maps', name: 'Maps' }],
        }),
      )?.packages,
    ).toEqual([{ id: 'maps', name: 'Maps' }]);
  });

  it('is null for any other error', () => {
    expect(trustRequiredOf(new Error('boom'))).toBeNull();
    expect(trustRequiredOf(refusal(409, { reason: 'in-use' }))).toBeNull();
    expect(
      trustRequiredOf(
        refusal(400, { reason: 'trust-required', reasons: ['code'], version: '1.0.0' }),
      ),
    ).toBeNull();
    expect(
      trustRequiredOf(refusal(409, { reason: 'trust-required', reasons: ['bogus'], version: '1' })),
    ).toBeNull();
    expect(
      trustRequiredOf(refusal(409, { reason: 'trust-required', reasons: [], version: '1' })),
    ).toBeNull();
  });
});
