/**
 * The authentication calls, one function per endpoint.
 *
 * Each names the contract schema its answer must satisfy, so the browser and the server are held
 * to the same definition rather than to two copies of it. There is no hand-written response type
 * in this file, and there should never be one: a type written here could agree with the server
 * today and quietly stop agreeing tomorrow.
 */
import { z } from 'zod';

import {
  authenticatedResponseSchema,
  authMethodsResponseSchema,
  loginResponseSchema,
  sessionUserSchema,
  setupResponseSchema,
  setupStatusSchema,
  setupTownsSchema,
  ssoCompleteResponseSchema,
  ssoStartResponseSchema,
  type AuthenticatedResponse,
  type AuthMethodsResponse,
  type LoginResponse,
  type SessionUser,
  type SetupRequest,
  type SetupStatus,
  type SetupTown,
  type SsoCompleteRequest,
  type SsoCompleteResponse,
  type SsoStartRequest,
  type SsoStartResponse,
} from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { apiRequest } from '@/lib/api-client';

/** Storage key for the single-use browser-binding secret of an in-flight OIDC sign-in. */
const SSO_BROWSER_TOKEN_KEY = 'nebula.sso-browser-token';

/** Number of random bytes generated for the OIDC browser-binding secret. */
const SSO_BROWSER_TOKEN_BYTES = 32;

/** Pair of plaintext browser-binding secret and its SHA-256 hex digest for `/auth/sso/start`. */
export type SsoBrowserBinding = {
  /** Base64url secret kept in `sessionStorage` and presented to `/auth/sso/complete`. */
  readonly browserToken: string;

  /** Lowercase 64-character SHA-256 hex digest sent to `/auth/sso/start`. */
  readonly browserTokenHash: string;
};

/**
 * Encodes raw bytes as unpadded base64url.
 *
 * @param bytes - Random bytes to encode.
 * @returns The base64url string.
 */
function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }

  return globalThis.btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

/**
 * Encodes raw bytes as lowercase hexadecimal.
 *
 * @param bytes - Digest bytes to encode.
 * @returns The lowercase hex string.
 */
function bytesToHex(bytes: Uint8Array): string {
  let hex = '';

  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }

  return hex;
}

/**
 * Reads the stored OIDC browser-binding secret without removing it.
 *
 * Storage access is guarded because private browsing or strict site-data policies can throw.
 *
 * @returns The stored secret, or null when missing or unreadable.
 */
export function readSsoBrowserToken(): string | null {
  try {
    return globalThis.sessionStorage.getItem(SSO_BROWSER_TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Writes or clears the OIDC browser-binding secret in `sessionStorage`.
 *
 * @param token - Secret to persist, or null to clear it.
 */
export function writeSsoBrowserToken(token: string | null): void {
  try {
    if (token === null) {
      globalThis.sessionStorage.removeItem(SSO_BROWSER_TOKEN_KEY);

      return;
    }

    globalThis.sessionStorage.setItem(SSO_BROWSER_TOKEN_KEY, token);
  } catch {
    // Storage refusal will surface cleanly when the callback looks for the secret.
  }
}

/**
 * Reads and removes the OIDC browser-binding secret in one step.
 *
 * @returns The secret that was stored, or null when absent or unreadable.
 */
export function consumeSsoBrowserToken(): string | null {
  const token = readSsoBrowserToken();

  writeSsoBrowserToken(null);

  return token;
}

/**
 * Generates a 32-byte CSPRNG browser-binding secret, stores it in `sessionStorage`, and computes
 * its SHA-256 hex digest for `POST /api/v1/auth/sso/start`.
 *
 * @returns The generated secret and its SHA-256 hex digest.
 * @throws {Error} When Web Crypto `subtle.digest` is unavailable (for example, an insecure origin).
 */
export async function createSsoBrowserToken(): Promise<SsoBrowserBinding> {
  if (typeof globalThis.crypto.subtle === 'undefined') {
    throw new Error(
      translate(
        'auth.sso.insecureContext',
        'Single sign-on requires a secure (HTTPS) connection in this browser.',
      ),
    );
  }

  const bytes = new Uint8Array(SSO_BROWSER_TOKEN_BYTES);

  globalThis.crypto.getRandomValues(bytes);

  const browserToken = bytesToBase64Url(bytes);
  const encoded = new TextEncoder().encode(browserToken);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  const browserTokenHash = bytesToHex(new Uint8Array(digest));

  writeSsoBrowserToken(browserToken);

  return { browserToken, browserTokenHash };
}

/**
 * Asks which sign-in methods this installation offers right now.
 *
 * @param signal - Cancels the request.
 * @returns Local sign-in availability and any active SSO provider summary.
 */
export async function fetchAuthMethods(signal?: AbortSignal): Promise<AuthMethodsResponse> {
  return apiRequest('/auth/methods', authMethodsResponseSchema, {
    isAuthenticated: false,
    signal,
  });
}

/**
 * Begins an OIDC sign-in flow and returns the identity provider authorization URL.
 *
 * @param body - The browser-binding digest and optional safe return path.
 * @returns The authorization URL and opaque flow identifier.
 */
export async function startSsoLogin(body: SsoStartRequest): Promise<SsoStartResponse> {
  return apiRequest('/auth/sso/start', ssoStartResponseSchema, {
    method: 'POST',
    body,
    isAuthenticated: false,
  });
}

/**
 * Completes an OIDC sign-in flow after the provider redirected back to `/sign-in/sso`.
 *
 * @param body - The callback flow identifier and matching browser-binding secret.
 * @returns Either an authenticated session pair or a structured outcome reason.
 */
export async function completeSsoLogin(body: SsoCompleteRequest): Promise<SsoCompleteResponse> {
  return apiRequest('/auth/sso/complete', ssoCompleteResponseSchema, {
    method: 'POST',
    body,
    isAuthenticated: false,
  });
}

/**
 * Asks whether this installation still needs its first account.
 *
 * @param signal - Cancels the request.
 * @returns Whether the setup flow is open.
 */
export async function fetchSetupStatus(signal?: AbortSignal): Promise<SetupStatus> {
  return apiRequest('/setup', setupStatusSchema, {
    isAuthenticated: false,
    signal,
  });
}

/**
 * Creates the first owner and signs them in.
 *
 * @param request - The account to create.
 * @returns The tokens and the new account.
 */
export async function completeSetup(request: SetupRequest): Promise<AuthenticatedResponse> {
  return apiRequest('/setup', setupResponseSchema, {
    method: 'POST',
    body: request,
    isAuthenticated: false,
  });
}

/**
 * Looks for towns to place the house in, before there is an account.
 *
 * @param query - The words typed, or a position.
 * @param signal - Cancels the request.
 * @returns The towns, best match first; none outside Italy.
 */
export async function fetchSetupTowns(
  query: { readonly q: string } | { readonly latitude: number; readonly longitude: number },
  signal?: AbortSignal,
): Promise<SetupTown[]> {
  const search = new URLSearchParams(
    Object.entries(query).map(([name, value]) => [name, String(value)]),
  );

  return (
    await apiRequest(`/setup/towns?${search.toString()}`, setupTownsSchema, {
      isAuthenticated: false,
      signal,
    })
  ).items;
}

/**
 * Exchanges a username and password.
 *
 * @param username - What they typed.
 * @param password - What they typed.
 * @returns Either the tokens or a two-factor challenge.
 */
export async function signIn(username: string, password: string): Promise<LoginResponse> {
  return apiRequest('/auth/login', loginResponseSchema, {
    method: 'POST',
    body: { username, password },
    isAuthenticated: false,
  });
}

/**
 * Completes a sign-in with a one-time code or a recovery code.
 *
 * @param challengeId - From the login response.
 * @param code - What they typed.
 * @returns The tokens and the account.
 */
export async function submitSecondFactor(
  challengeId: string,
  code: string,
): Promise<AuthenticatedResponse> {
  return apiRequest('/auth/two-factor', authenticatedResponseSchema, {
    method: 'POST',
    body: { challengeId, code },
    isAuthenticated: false,
  });
}

/**
 * Reads who the current credential belongs to.
 *
 * @param signal - Cancels the request.
 * @returns The signed-in user.
 */
export async function fetchSession(signal?: AbortSignal): Promise<SessionUser> {
  return apiRequest('/auth/session', sessionUserSchema, {
    signal,
  });
}

/**
 * Ends the session.
 *
 * @param allSessions - Whether to end every session this person has.
 */
export async function signOut(allSessions = false): Promise<void> {
  // `204`, so there is nothing to validate. `z.undefined()` says that rather than leaving the
  // call untyped, and it fails loudly if the endpoint ever starts answering with a body.
  await apiRequest('/auth/logout', z.undefined(), {
    method: 'POST',
    body: { allSessions },
  });
}
