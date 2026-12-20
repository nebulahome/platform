/**
 * Shared pure helpers for People management views (Users, Approvals, Declined, Relink, and
 * Person Detail).
 */
import type { QueryClient } from '@tanstack/react-query';

import {
  SSO_USERNAME_PATTERN,
  type SsoOverviewResponse,
  type UserSignInSource,
  type UserView,
} from '@nebulahome/contracts';

import { SETTINGS_QUERY_KEYS } from '@/settings/api';

/** Unambiguous characters used when generating temporary invite passwords in the browser. */
const TEMP_PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates a cryptographically strong temporary password using Web Crypto rejection sampling.
 *
 * Formatted in four 6-character segments separated by hyphens (27 characters total) so it is
 * easy to read and share privately while satisfying the password length policy.
 *
 * @returns A fresh temporary password.
 */
export function generateTemporaryPassword(): string {
  const length = 24;
  const alphabetLength = TEMP_PASSWORD_ALPHABET.length;
  const maxUnbiased = Math.floor(256 / alphabetLength) * alphabetLength;
  const chars: string[] = [];
  const buffer = new Uint8Array(64);

  while (chars.length < length) {
    globalThis.crypto.getRandomValues(buffer);

    for (const byte of buffer) {
      if (byte < maxUnbiased) {
        const next = TEMP_PASSWORD_ALPHABET[byte % alphabetLength];

        if (next !== undefined) {
          chars.push(next);
        }

        if (chars.length === length) {
          break;
        }
      }
    }
  }

  return [
    chars.slice(0, 6).join(''),
    chars.slice(6, 12).join(''),
    chars.slice(12, 18).join(''),
    chars.slice(18, 24).join(''),
  ].join('-');
}

/**
 * Normalizes a candidate local username to match {@link SSO_USERNAME_PATTERN}.
 *
 * @param raw - Raw user input or provider-suggested handle.
 * @returns Lowercased username containing only allowed characters, capped at 32 characters.
 */
export function normalizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/gu, '.')
    .replace(/^[._-]+/u, '')
    .slice(0, 32);
}

/**
 * Checks whether a username satisfies the server's SSO provisioning constraint.
 *
 * @param value - Candidate username.
 * @returns True when valid.
 */
export function isValidSsoUsername(value: string): boolean {
  return SSO_USERNAME_PATTERN.test(value);
}

/**
 * Reads a user's sign-in credential source, defaulting to `'local'` when omitted.
 *
 * @param user - Account view from the API.
 * @returns `'local'`, `'sso'`, or `'both'`.
 */
export function userSignInSource(user: UserView): UserSignInSource {
  return user.signIn?.source ?? 'local';
}

/**
 * Checks whether a user account is linked to an external SSO identity.
 *
 * @param user - Account view from the API.
 * @returns True when the user uses SSO or hybrid credentials.
 */
export function isSsoUser(user: UserView): boolean {
  const source = userSignInSource(user);

  return source === 'sso' || source === 'both';
}

/**
 * Reads the configured provider display label from an overview response.
 *
 * @param overview - Cached or loaded SSO overview.
 * @param fallback - Generic label shown before overview loads.
 * @returns Provider label string.
 */
export function providerLabelOf(
  overview: SsoOverviewResponse | undefined,
  fallback: string,
): string {
  return overview?.provider?.label ?? fallback;
}

/**
 * Returns whether an SSO provider is currently configured and enabled.
 *
 * @param overview - Cached or loaded SSO overview.
 * @returns True when SSO is enabled.
 */
export function isSsoActive(overview: SsoOverviewResponse | undefined): boolean {
  return overview?.provider?.isEnabled === true;
}

/**
 * Invalidates all queries affected by people, approval, relink, or lifecycle mutations.
 *
 * @param queryClient - Active React Query client.
 * @param userId - Optional user detail cache entry to refresh as well.
 */
export async function invalidatePeopleQueries(
  queryClient: QueryClient,
  userId?: string,
): Promise<void> {
  const keys = [
    SETTINGS_QUERY_KEYS.users,
    SETTINGS_QUERY_KEYS.roles,
    SETTINGS_QUERY_KEYS.sso,
    SETTINGS_QUERY_KEYS.ssoApprovals,
    SETTINGS_QUERY_KEYS.ssoDeclined,
    SETTINGS_QUERY_KEYS.ssoRelink,
    ...(userId === undefined ? [] : [SETTINGS_QUERY_KEYS.user(userId)]),
  ];

  await Promise.all(keys.map(async (queryKey) => queryClient.invalidateQueries({ queryKey })));
}
