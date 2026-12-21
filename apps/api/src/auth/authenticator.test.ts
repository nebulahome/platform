/**
 * Per-user JWT cutoffs, global restore cutoffs, pruning and forced password-change markers.
 */
import { describe, expect, it } from 'vitest';

import { ACCESS_TOKEN_TTL_SECONDS, AuthenticationError } from '@nebulahome/contracts';

import { emptyDatabase } from '../testing/hub-harness.js';

import { Authenticator } from './authenticator.js';
import { signAccessToken } from './tokens.js';

const SECRET = new TextEncoder().encode('authenticator-unit-test-secret-32b');
const USER_A = '00000000-0000-4000-8000-00000000000a';
const USER_B = '00000000-0000-4000-8000-00000000000b';
const SESSION_A = '00000000-0000-4000-8000-00000000001a';
const SESSION_B = '00000000-0000-4000-8000-00000000001b';

/**
 * Mints a signed session token for tests.
 *
 * @param userId - Subject user id.
 * @param sessionId - Session id.
 * @param issuedAt - Token issue timestamp.
 * @param mustChangePassword - Whether to embed the `mcp` marker.
 * @returns Compact JWS.
 */
async function mint(
  userId: string,
  sessionId: string,
  issuedAt: Date,
  mustChangePassword = false,
): Promise<string> {
  return signAccessToken(
    {
      userId,
      sessionId,
      username: userId === USER_A ? 'alice' : 'bob',
      role: 'member',
      permissions: [{ key: 'entity:read', scope: '*', effect: 'allow' }],
      mustChangePassword,
    },
    SECRET,
    () => issuedAt,
  );
}

describe('Authenticator per-user cutoff', () => {
  it('rejects only tokens issued before the target user cutoff and keeps other users valid', async () => {
    const base = Date.now();
    const now = base;
    const authenticator = new Authenticator({
      db: emptyDatabase(),
      secret: SECRET,
      now: () => new Date(now),
    });

    const oldA = await mint(USER_A, SESSION_A, new Date(base - 10_000));
    const userBToken = await mint(USER_B, SESSION_B, new Date(base - 10_000));
    const freshA = await mint(USER_A, SESSION_A, new Date(base + 2_000));

    authenticator.rejectUserTokensIssuedBefore(USER_A, new Date(base));

    await expect(authenticator.authenticate(oldA)).rejects.toBeInstanceOf(AuthenticationError);
    await expect(authenticator.authenticate(userBToken)).resolves.toMatchObject({
      userId: USER_B,
    });
    await expect(authenticator.authenticate(freshA)).resolves.toMatchObject({
      userId: USER_A,
    });
  });

  it('never moves a user cutoff backwards when given an earlier moment', async () => {
    const base = Date.now();
    const authenticator = new Authenticator({
      db: emptyDatabase(),
      secret: SECRET,
      now: () => new Date(base),
    });

    const midToken = await mint(USER_A, SESSION_A, new Date(base - 5_000));

    authenticator.rejectUserTokensIssuedBefore(USER_A, new Date(base));
    authenticator.rejectUserTokensIssuedBefore(USER_A, new Date(base - 20_000));

    await expect(authenticator.authenticate(midToken)).rejects.toBeInstanceOf(AuthenticationError);
  });

  it('prunes expired per-user cutoffs automatically', () => {
    let now = Date.now();
    const authenticator = new Authenticator({
      db: emptyDatabase(),
      secret: SECRET,
      now: () => new Date(now),
    });

    authenticator.rejectUserTokensIssuedBefore(USER_A, new Date(now));
    expect(authenticator.userCutoffCount).toBe(1);

    now += ACCESS_TOKEN_TTL_SECONDS * 1_000 + 1;
    authenticator.rejectUserTokensIssuedBefore(USER_B, new Date(now));

    expect(authenticator.userCutoffCount).toBe(1);
  });

  it('tracks the mcp marker without mutating normal identities', async () => {
    const now = new Date();
    const authenticator = new Authenticator({
      db: emptyDatabase(),
      secret: SECRET,
      now: () => now,
    });

    const normal = await authenticator.authenticate(await mint(USER_A, SESSION_A, now, false));
    const restricted = await authenticator.authenticate(await mint(USER_B, SESSION_B, now, true));

    expect(authenticator.requiresPasswordChangeCheck(normal)).toBe(false);
    expect(authenticator.requiresPasswordChangeCheck(restricted)).toBe(true);
  });

  it('allows a newly opened session in the cutoff second while still rejecting pre-cutoff sessions', async () => {
    const baseMs = Math.floor(Date.now() / 1_000) * 1_000 + 500;
    const cutoff = new Date(baseMs);
    const authenticator = new Authenticator({
      db: emptyDatabase(),
      secret: SECRET,
      now: () => cutoff,
    });

    const preCutoffToken = await mint(USER_A, SESSION_A, new Date(baseMs - 200));
    const postCutoffToken = await mint(USER_A, SESSION_B, new Date(baseMs));

    authenticator.rejectUserTokensIssuedBefore(USER_A, cutoff);
    authenticator.allowIssuedSession(USER_A, SESSION_A, new Date(baseMs - 1));
    authenticator.allowIssuedSession(USER_A, SESSION_B, new Date(baseMs));

    await expect(authenticator.authenticate(preCutoffToken)).rejects.toBeInstanceOf(
      AuthenticationError,
    );
    await expect(authenticator.authenticate(postCutoffToken)).resolves.toMatchObject({
      userId: USER_A,
      sessionId: SESSION_B,
    });

    // A later revocation (even at the same millisecond) invalidates the exempted session too.
    authenticator.rejectUserTokensIssuedBefore(USER_A, cutoff);
    await expect(authenticator.authenticate(postCutoffToken)).rejects.toBeInstanceOf(
      AuthenticationError,
    );
  });

  it('rejects a single revoked session immediately without affecting sibling sessions and prunes expired entries', async () => {
    let now = Date.now();
    const authenticator = new Authenticator({
      db: emptyDatabase(),
      secret: SECRET,
      now: () => new Date(now),
    });

    const revokedSessionToken = await mint(USER_A, SESSION_A, new Date(now));
    const siblingSessionToken = await mint(USER_A, SESSION_B, new Date(now));

    authenticator.rejectSession(SESSION_A, new Date(now));
    authenticator.rejectSession(SESSION_A, new Date(now - 30_000));
    expect(authenticator.revokedSessionCount).toBe(1);

    await expect(authenticator.authenticate(revokedSessionToken)).rejects.toBeInstanceOf(
      AuthenticationError,
    );
    await expect(authenticator.authenticate(siblingSessionToken)).resolves.toMatchObject({
      userId: USER_A,
      sessionId: SESSION_B,
    });

    now += ACCESS_TOKEN_TTL_SECONDS * 1_000 + 1;
    authenticator.rejectSession(SESSION_B, new Date(now));
    expect(authenticator.revokedSessionCount).toBe(1);
  });
});
