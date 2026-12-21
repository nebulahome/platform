/**
 * Hardened OpenID Connect protocol engine built on `openid-client` v6 and `jose`.
 *
 * Enforces Authorization Code + PKCE S256, 32-byte single-use `state` and `nonce`, cookie-less
 * browser binding (`browserTokenHash` at start, `browserToken` at complete), HTTPS-only endpoints
 * with optional custom Root CA, JWKS signature verification via `enableNonRepudiationChecks`,
 * asymmetric-only signing algorithms (`RS256`, `PS256`, `ES256`, `EdDSA`), RFC 9207 `iss` checks,
 * UserInfo subject matching, mandatory refresh tokens, and zero fetching of OIDC `picture` URLs.
 */
import type { X509Certificate } from 'node:crypto';
import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from 'node:dns';
import { request as httpRequest, type ClientRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { TLSSocket } from 'node:tls';

import { decodeProtectedHeader } from 'jose';
import * as client from 'openid-client';

import {
  AuthenticationError,
  SSO_COMPLETE_TTL_SECONDS,
  SSO_FLOW_TTL_SECONDS,
  SSO_GROUP_NAME_MAX_LENGTH,
  ValidationError,
  errorMessage,
  type CaCertificateInfo,
  type JsonObject,
  type SsoTestConnectionResponse,
  type SsoTestSignInResult,
} from '@nebulahome/contracts';
import { isSealed, openSecret, type SealedValue } from '@nebulahome/db';

import {
  buildTlsAgent,
  caCacheKey,
  certificateInfoFromX509,
  randomToken,
  safeEqualHex,
  safeReturnTo,
  sha256Hex,
} from './crypto.js';

/** Asymmetric ID token JWS algorithms accepted by NebulaHome (rejects `none`, `HS*`, etc.). */
export const ALLOWED_ID_TOKEN_ALGS: ReadonlySet<string> = new Set([
  'RS256',
  'PS256',
  'ES256',
  'EdDSA',
]);

/** Default OIDC scopes requested for non-Google providers. */
export const DEFAULT_OIDC_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const;

/** Google OIDC issuer origin, which uses `access_type=offline&prompt=consent` instead of `offline_access`. */
const GOOGLE_ISSUER_ORIGIN = 'https://accounts.google.com';

/** Clock skew tolerance applied to ID token timestamp checks, in seconds. */
const OIDC_CLOCK_TOLERANCE_SECONDS = 60;

/** Default outbound HTTP timeout for OIDC discovery, token, JWKS, and userinfo calls, in seconds. */
const OIDC_DEFAULT_TIMEOUT_SECONDS = 10;

/** Default discovery and JWKS cache TTL, in milliseconds. */
const OIDC_DEFAULT_CACHE_TTL_MS = 5 * 60 * 1_000;

/** Maximum combined number of pending and completed flows kept in memory. */
const OIDC_FLOW_STORE_CAPACITY = 500;

/** Maximum response body size read from an OIDC endpoint, in bytes. */
const MAX_OIDC_RESPONSE_BYTES = 1_024 * 1_024;

/** Maximum length of a sanitized diagnostic or error string surfaced to callers. */
const MAX_ERROR_MESSAGE_LENGTH = 240;

/** Forbidden property names rejected when traversing nested dot-path group claims. */
const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

/** Mode distinguishing normal user sign-in flows from owner dry-run diagnostic flows. */
export type OidcFlowMode = 'login' | 'test';

/** Runtime OIDC provider settings with any client secret already opened in memory. */
export type OidcRuntimeConfig = {
  /** Exact HTTPS issuer identifier configured by the owner. */
  readonly issuer: string;

  /** OAuth client identifier registered with the provider. */
  readonly clientId: string;

  /** Optional plaintext client secret (omit or null for public PKCE-only clients). */
  readonly clientSecret?: string | null;

  /** Scopes to request; defaults to `openid profile email offline_access`. */
  readonly scopes?: readonly string[];

  /** Claim name (or dot path) holding group memberships. */
  readonly groupsClaim?: string;

  /** Claim name holding the username hint. */
  readonly usernameClaim?: string;

  /** Claim name holding the email address. */
  readonly emailClaim?: string;

  /** Claim name holding the display name. */
  readonly displayNameClaim?: string;

  /** Optional custom Root CA PEM bundle for self-signed homelab providers. */
  readonly customCaPem?: string | null;

  /** Explicit opt-in allowing unencrypted `http://` endpoints on a trusted LAN. */
  readonly allowInsecureHttp?: boolean;

  /** Explicit Google mode toggle; also auto-detected when issuer origin is Google's. */
  readonly isGoogleProvider?: boolean;
};

/** Verified identity claims extracted from a validated ID token (and matching UserInfo). */
export type OidcVerifiedClaims = {
  /** Exact validated issuer (`iss`). */
  readonly issuer: string;

  /** Stable provider subject identifier (`sub`). */
  readonly sub: string;

  /** Email address claim, or `null` when absent. */
  readonly email: string | null;

  /** Strict boolean indicating whether the provider asserted `email_verified === true`. */
  readonly emailVerified: boolean;

  /** Username claim value, or `null` when absent. */
  readonly preferredUsername: string | null;

  /** Display name claim value, or `null` when absent. */
  readonly displayName: string | null;

  /** Sanitized, deduplicated group membership strings. */
  readonly groups: readonly string[];

  /** Verified asymmetric JWS `alg` header parameter from the ID token. */
  readonly signingAlg: string;

  /** Optional JWS `kid` header parameter from the ID token. */
  readonly kid: string | null;
};

/** Structured non-sensitive failure attached to a completed OIDC flow. */
export type OidcFlowFailure = {
  /** Machine-readable outcome code. */
  readonly reason: 'provider_unreachable' | 'sso_error';

  /** Short sanitized message safe for user display. */
  readonly message: string;
};

/** Phase-1 OIDC flow record waiting for the provider redirect callback. */
export type OidcPendingFlow = {
  /** Opaque flow identifier returned to the browser. */
  readonly flowId: string;

  /** Whether this flow signs a user in or runs an owner diagnostic test. */
  readonly mode: OidcFlowMode;

  /** Single-use CSRF `state` token sent to the provider. */
  readonly state: string;

  /** Single-use ID token `nonce` bound to this authorization request. */
  readonly nonce: string;

  /** PKCE S256 `code_verifier` kept strictly server-side. */
  readonly codeVerifier: string;

  /** SHA-256 hex hash of the browser's `sessionStorage` secret (required for `login` flows). */
  readonly browserTokenHash: string | null;

  /** Sanitized same-origin return path. */
  readonly returnTo: string;

  /** Owner user ID that initiated a `test` flow, when applicable. */
  readonly ownerUserId?: string;

  /** Exact callback URI sent on `/start` and enforced on callback token exchange. */
  readonly redirectUri: string;

  /** Creation timestamp in epoch milliseconds. */
  readonly createdAt: number;

  /** Expiry timestamp in epoch milliseconds (`SSO_FLOW_TTL_SECONDS`). */
  readonly expiresAt: number;
};

/** Phase-2 OIDC flow record waiting for single-use browser completion or owner test polling. */
export type OidcCompletedFlow = {
  /** Opaque flow identifier carried in `/sign-in/sso?flow=<id>`. */
  readonly flowId: string;

  /** Flow mode (`login` or `test`). */
  readonly mode: OidcFlowMode;

  /** SHA-256 hex hash of the browser-held binding secret. */
  readonly browserTokenHash: string | null;

  /** Sanitized same-origin return path. */
  readonly returnTo: string;

  /** Owner user ID for `test` flows, when applicable. */
  readonly ownerUserId?: string;

  /** Verified claims when token exchange and validation succeeded. */
  readonly verifiedClaims?: OidcVerifiedClaims;

  /** Plaintext provider refresh token (never logged; caller seals immediately with `sealed.ts`). */
  readonly refreshToken?: string;

  /** Dry-run diagnostic summary populated for `test` flows. */
  readonly diagnostic?: SsoTestSignInResult;

  /** Failure metadata populated when the callback failed validation or lacked a refresh token. */
  readonly error?: OidcFlowFailure;

  /** Creation timestamp in epoch milliseconds. */
  readonly createdAt: number;

  /** Expiry timestamp in epoch milliseconds (`SSO_COMPLETE_TTL_SECONDS`). */
  readonly expiresAt: number;
};

/** Options for creating an authorization URL via {@link OidcClientService.createAuthorizationUrl}. */
export type CreateAuthorizationUrlOptions = {
  /** Exact callback URL registered with the provider (no query string or fragment). */
  readonly redirectUri: string;

  /** Optional post-login return path (validated with `safeReturnTo`). */
  readonly returnTo?: string;

  /** SHA-256 hex hash of the browser binding secret (`null` allowed only for `test` flows). */
  readonly browserTokenHash: string | null;

  /** Flow mode; defaults to `'login'`. */
  readonly mode?: OidcFlowMode;

  /** Authenticated owner user ID initiating a `'test'` flow. */
  readonly ownerUserId?: string;
};

/** Result returned after initiating an OIDC authorization redirect. */
export type OidcAuthorizationStart = {
  /** Provider authorization URL to redirect the browser to. */
  readonly authorizationUrl: string;

  /** Opaque flow identifier bound to this authorization attempt. */
  readonly flowId: string;

  /** Expiry timestamp for completing the provider callback. */
  readonly expiresAt: Date;
};

/** Summary returned by {@link OidcClientService.handleCallback}. */
export type OidcCallbackResult = {
  /** Completed flow identifier to pass in `/sign-in/sso?flow=<id>`. */
  readonly flowId: string;

  /** Flow mode (`login` or `test`). */
  readonly mode: OidcFlowMode;

  /** Sanitized return path captured at flow start. */
  readonly returnTo: string;

  /** True when code exchange, token verification, and refresh-token presence all succeeded. */
  readonly ok: boolean;
};

/** Result of checking an OIDC user's refresh token against the provider. */
export type OidcRefreshCheckResult =
  | {
      /** The provider confirmed the account remains active. */
      readonly status: 'ok';

      /** Newly rotated refresh token, when the provider issued one. */
      readonly rotatedRefreshToken?: string;

      /** The groups the provider sends now, or `null` when this answer carries no groups claim. */
      readonly groups: readonly string[] | null;
    }
  | {
      /** The provider rejected the token with `invalid_grant` (user revoked or disabled). */
      readonly status: 'invalid_grant';
    }
  | {
      /** Network, TLS, timeout, 5xx, or client configuration error; not a user revocation. */
      readonly status: 'unreachable';

      /** Sanitized non-sensitive error description. */
      readonly error: string;
    };

/** Construction options for {@link OidcFlowStore}. */
export type OidcFlowStoreOptions = {
  /** Maximum total number of active entries across both phases (defaults to 500). */
  readonly maxEntries?: number;

  /** Injectable clock returning epoch milliseconds (defaults to `Date.now`). */
  readonly now?: () => number;
};

/** Construction options for {@link OidcClientService}. */
export type OidcClientServiceOptions = {
  /** Shared flow store instance (a fresh bounded store is created when omitted). */
  readonly flowStore?: OidcFlowStore;

  /** Injectable clock returning epoch milliseconds (defaults to `Date.now`). */
  readonly now?: () => number;

  /** HTTP request timeout in seconds (defaults to 10). */
  readonly timeoutSeconds?: number;

  /** Discovery cache lifetime in milliseconds (defaults to 5 minutes). */
  readonly discoveryCacheTtlMs?: number;
};

/** Cached OIDC discovery result paired with its derived client configuration. */
type CachedDiscovery = {
  /** Configured `openid-client` instance with non-repudiation checks enabled. */
  readonly configuration: client.Configuration;

  /** Leaf certificate metadata observed from the HTTPS discovery connection, if any. */
  readonly certificate: CaCertificateInfo | null;

  /** Expiry timestamp in epoch milliseconds. */
  readonly expiresAt: number;
};

/** Parsed ID token protected header metadata needed for allow-list checks and diagnostics. */
type VerifiedHeaderInfo = {
  /** Allowed asymmetric JWS algorithm. */
  readonly signingAlg: string;

  /** Optional key ID from the protected header. */
  readonly kid: string | null;
};

/** Bounded in-memory store for two-phase, single-use OIDC flows. */
export class OidcFlowStore {
  /** Maximum combined count across pending callback and pending complete maps. */
  readonly #maxEntries: number;

  /** Injectable clock returning epoch milliseconds. */
  readonly #now: () => number;

  /** Phase-1 flows awaiting callback, keyed by `flowId`. */
  readonly #pendingByFlowId = new Map<string, OidcPendingFlow>();

  /** Index mapping single-use `state` values to their Phase-1 `flowId`. */
  readonly #flowIdByState = new Map<string, string>();

  /** Phase-2 flows awaiting completion or diagnostic polling, keyed by `flowId`. */
  readonly #completedByFlowId = new Map<string, OidcCompletedFlow>();

  /**
   * Creates a bounded OIDC flow store.
   *
   * @param options - Optional capacity limit and injectable clock.
   * @throws {ValidationError} When `maxEntries` is not a positive safe integer.
   */
  public constructor(options: OidcFlowStoreOptions = {}) {
    const maxEntries = options.maxEntries ?? OIDC_FLOW_STORE_CAPACITY;

    if (!Number.isSafeInteger(maxEntries) || maxEntries <= 0) {
      throw new ValidationError('Flow store capacity must be a positive integer', {
        details: { maxEntries },
      });
    }

    this.#maxEntries = maxEntries;
    this.#now = options.now ?? (() => Date.now());
  }

  /**
   * Total number of stored entries across both phases.
   *
   * @returns Combined size of pending and completed flow maps.
   */
  public get size(): number {
    return this.#pendingByFlowId.size + this.#completedByFlowId.size;
  }

  /**
   * Stores a new Phase-1 flow waiting for the provider callback.
   *
   * Sweeps expired records first and evicts the oldest entry if the store remains at capacity.
   *
   * @param flow - Pending flow record to store.
   * @returns The stored pending flow with computed `createdAt` and `expiresAt`.
   */
  public savePending(flow: Omit<OidcPendingFlow, 'createdAt' | 'expiresAt'>): OidcPendingFlow {
    this.sweep();
    this.#evictIfFull();

    const createdAt = this.#now();
    const record: OidcPendingFlow = {
      ...flow,
      createdAt,
      expiresAt: createdAt + SSO_FLOW_TTL_SECONDS * 1_000,
    };

    this.#pendingByFlowId.set(record.flowId, record);
    this.#flowIdByState.set(record.state, record.flowId);

    return record;
  }

  /**
   * Consumes a pending Phase-1 flow by its single-use `state` token.
   *
   * @param state - Callback `state` parameter.
   * @returns The pending flow when found and unexpired, otherwise `undefined`.
   */
  public consumePendingByState(state: string): OidcPendingFlow | undefined {
    const flowId = this.#flowIdByState.get(state);

    if (flowId === undefined) {
      return undefined;
    }

    this.#flowIdByState.delete(state);
    const pending = this.#pendingByFlowId.get(flowId);
    this.#pendingByFlowId.delete(flowId);

    if (pending === undefined || pending.expiresAt <= this.#now()) {
      return undefined;
    }

    return pending;
  }

  /**
   * Stores a completed Phase-2 flow awaiting browser completion or test diagnostic polling.
   *
   * Sweeps expired records first and evicts the oldest entry if the store remains at capacity.
   *
   * @param flow - Completed flow payload to store.
   * @returns The stored completed flow with computed `createdAt` and `expiresAt`.
   */
  public saveCompleted(
    flow: Omit<OidcCompletedFlow, 'createdAt' | 'expiresAt'>,
  ): OidcCompletedFlow {
    this.sweep();
    this.#evictIfFull();

    const createdAt = this.#now();
    const record: OidcCompletedFlow = {
      ...flow,
      createdAt,
      expiresAt: createdAt + SSO_COMPLETE_TTL_SECONDS * 1_000,
    };

    this.#completedByFlowId.set(record.flowId, record);

    return record;
  }

  /**
   * Consumes a completed `login` flow after verifying the browser's binding secret in constant time.
   *
   * A wrong `browserToken` leaves the entry intact so an attacker cannot deny the legitimate
   * browser its sign-in attempt; a matching secret removes the entry immediately (single-use).
   *
   * @param flowId - Opaque flow identifier received from `/sign-in/sso?flow=<id>`.
   * @param browserToken - Plaintext binding secret from the browser's `sessionStorage`.
   * @returns The completed login flow when valid and unexpired, otherwise `undefined`.
   */
  public consumeCompleted(flowId: string, browserToken: string): OidcCompletedFlow | undefined {
    const entry = this.#completedByFlowId.get(flowId);

    if (entry === undefined) {
      return undefined;
    }

    if (entry.expiresAt <= this.#now()) {
      this.#completedByFlowId.delete(flowId);

      return undefined;
    }

    if (entry.mode !== 'login' || entry.browserTokenHash === null) {
      return undefined;
    }

    const presentedHash = sha256Hex(browserToken);

    if (!safeEqualHex(presentedHash, entry.browserTokenHash)) {
      return undefined;
    }

    this.#completedByFlowId.delete(flowId);

    return entry;
  }

  /**
   * Checks whether a dry-run `test` flow belonging to the given owner is still pending callback.
   *
   * @param flowId - Flow identifier returned when starting the test sign-in.
   * @param ownerUserId - Authenticated owner user ID.
   * @returns True when the flow is pending and unexpired for this owner.
   */
  public hasPendingTestFlow(flowId: string, ownerUserId: string): boolean {
    const entry = this.#pendingByFlowId.get(flowId);

    if (entry === undefined) {
      return false;
    }

    if (entry.expiresAt <= this.#now()) {
      this.#pendingByFlowId.delete(flowId);
      this.#flowIdByState.delete(entry.state);

      return false;
    }

    return entry.mode === 'test' && entry.ownerUserId === ownerUserId;
  }

  /**
   * Consumes a completed dry-run `test` flow result belonging to the given owner.
   *
   * @param flowId - Flow identifier returned when starting the test sign-in.
   * @param ownerUserId - Authenticated owner user ID.
   * @returns The completed test flow when present, owned by `ownerUserId`, and unexpired.
   */
  public consumeTestResult(flowId: string, ownerUserId: string): OidcCompletedFlow | undefined {
    const entry = this.#completedByFlowId.get(flowId);

    if (entry === undefined) {
      return undefined;
    }

    if (entry.expiresAt <= this.#now()) {
      this.#completedByFlowId.delete(flowId);

      return undefined;
    }

    if (entry.mode !== 'test' || entry.ownerUserId !== ownerUserId) {
      return undefined;
    }

    this.#completedByFlowId.delete(flowId);

    return entry;
  }

  /**
   * Removes all expired pending and completed entries.
   *
   * @returns Count of removed entries.
   */
  public sweep(): number {
    const now = this.#now();
    let removed = 0;

    for (const [flowId, pending] of this.#pendingByFlowId) {
      if (pending.expiresAt <= now) {
        this.#pendingByFlowId.delete(flowId);
        this.#flowIdByState.delete(pending.state);
        removed += 1;
      }
    }

    for (const [flowId, completed] of this.#completedByFlowId) {
      if (completed.expiresAt <= now) {
        this.#completedByFlowId.delete(flowId);
        removed += 1;
      }
    }

    return removed;
  }

  /**
   * Evicts the oldest entry (by `createdAt`) when the combined maps reach capacity.
   */
  #evictIfFull(): void {
    while (this.size >= this.#maxEntries) {
      const oldestPending = this.#pendingByFlowId.entries().next();
      const oldestCompleted = this.#completedByFlowId.entries().next();

      if (oldestPending.done && oldestCompleted.done) {
        break;
      }

      if (oldestCompleted.done) {
        if (!oldestPending.done) {
          this.#pendingByFlowId.delete(oldestPending.value[0]);
          this.#flowIdByState.delete(oldestPending.value[1].state);
        }
        continue;
      }

      if (oldestPending.done) {
        this.#completedByFlowId.delete(oldestCompleted.value[0]);
        continue;
      }

      if (oldestPending.value[1].createdAt <= oldestCompleted.value[1].createdAt) {
        this.#pendingByFlowId.delete(oldestPending.value[0]);
        this.#flowIdByState.delete(oldestPending.value[1].state);
      } else {
        this.#completedByFlowId.delete(oldestCompleted.value[0]);
      }
    }
  }
}

/** Where plain http may go: private, loopback, link-local and carrier-grade (VPN) addresses. */
const LAN_ADDRESSES = new BlockList();

LAN_ADDRESSES.addSubnet('10.0.0.0', 8, 'ipv4');
LAN_ADDRESSES.addSubnet('172.16.0.0', 12, 'ipv4');
LAN_ADDRESSES.addSubnet('192.168.0.0', 16, 'ipv4');
LAN_ADDRESSES.addSubnet('127.0.0.0', 8, 'ipv4');
LAN_ADDRESSES.addSubnet('169.254.0.0', 16, 'ipv4');
LAN_ADDRESSES.addSubnet('100.64.0.0', 10, 'ipv4');
LAN_ADDRESSES.addAddress('::1', 'ipv6');
LAN_ADDRESSES.addSubnet('fc00::', 7, 'ipv6');
LAN_ADDRESSES.addSubnet('fe80::', 10, 'ipv6');

/**
 * Tells whether an address belongs to the local network, reading IPv4-mapped IPv6 as IPv4.
 *
 * @param address - An IP address.
 * @returns True for a LAN address.
 */
export function isLanAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/iu.exec(address)?.[1];

  if (mapped !== undefined) {
    return LAN_ADDRESSES.check(mapped, 'ipv4');
  }

  const family = isIP(address);

  return family !== 0 && LAN_ADDRESSES.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * A `dns.lookup` that answers only addresses on the local network, used for plain http: checked
 * when the socket connects, so a name cannot resolve to the internet after it was validated.
 *
 * @param hostname - The name to resolve.
 * @param options - Lookup options from the http stack.
 * @param callback - Receives the addresses, or an error when any of them is outside the LAN.
 */
function lanOnlyLookup(
  hostname: string,
  options: LookupOptions,
  callback: (
    error: NodeJS.ErrnoException | null,
    address: string | LookupAddress[],
    family?: number,
  ) => void,
): void {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error !== null) {
      callback(error, []);

      return;
    }

    if (addresses.length === 0 || !addresses.every((entry) => isLanAddress(entry.address))) {
      const refused: NodeJS.ErrnoException = new Error(
        'Plain http is allowed only to addresses on the local network',
      );
      refused.code = 'ENOTLAN';
      callback(refused, []);

      return;
    }

    if (options.all === true) {
      callback(null, addresses);
    } else {
      const [first] = addresses;
      callback(null, first?.address ?? '', first?.family);
    }
  });
}

/**
 * Validates that an OIDC endpoint URL uses HTTPS (or HTTP when explicitly permitted) with no
 * embedded userinfo credentials.
 *
 * @param rawUrl - Candidate issuer or endpoint URL.
 * @param label - Human-readable endpoint label for error details.
 * @param allowInsecureHttp - Whether unencrypted `http://` URLs are explicitly allowed.
 * @returns The parsed URL instance.
 * @throws {ValidationError} When the URL is invalid, contains credentials, or violates transport rules (http off the LAN).
 */
function assertEndpointUrl(rawUrl: string, label: string, allowInsecureHttp = false): URL {
  let parsed: URL;

  try {
    parsed = new URL(rawUrl);
  } catch (error: unknown) {
    throw new ValidationError(`Invalid OIDC ${label} URL`, {
      cause: error,
      details: { reason: 'invalid_endpoint', endpoint: label },
    });
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new ValidationError(`OIDC ${label} URL must not include embedded credentials`, {
      details: { reason: 'invalid_endpoint', endpoint: label },
    });
  }

  if (parsed.protocol === 'https:') {
    return parsed;
  }

  if (parsed.protocol === 'http:' && allowInsecureHttp) {
    // A literal address never reaches the lookup, so it is checked here; names are at connect.
    const host = parsed.hostname.replace(/^\[(.*)\]$/u, '$1');

    if (isIP(host) !== 0 && !isLanAddress(host)) {
      throw new ValidationError(`OIDC ${label} over http must be on the local network`, {
        details: { reason: 'http_not_lan', endpoint: label },
      });
    }

    return parsed;
  }

  throw new ValidationError(`OIDC ${label} URL must use HTTPS`, {
    details: { reason: 'https_required', endpoint: label },
  });
}

/**
 * Validates a redirect URI (local HTTP allowed for development; no query, hash, or userinfo).
 *
 * @param redirectUri - Registered callback URI.
 * @returns Parsed URL instance.
 * @throws {ValidationError} When the URI is malformed or includes credentials, query, or hash.
 */
function assertRedirectUri(redirectUri: string): URL {
  let parsed: URL;

  try {
    parsed = new URL(redirectUri);
  } catch (error: unknown) {
    throw new ValidationError('Invalid OIDC redirect URI', {
      cause: error,
      details: { reason: 'invalid_redirect_uri' },
    });
  }

  const allowedProtocol = parsed.protocol === 'https:' || parsed.protocol === 'http:';

  if (
    !allowedProtocol ||
    parsed.hostname.length === 0 ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new ValidationError(
      'OIDC redirect URI must be an http(s) URL without credentials, query, or fragment',
      { details: { reason: 'invalid_redirect_uri' } },
    );
  }

  return parsed;
}

/**
 * Returns whether the given issuer config targets Google's OIDC provider.
 *
 * @param config - Runtime OIDC config.
 * @returns True when explicitly flagged as Google or matching Google's issuer origin.
 */
function isGoogleIssuer(config: OidcRuntimeConfig): boolean {
  if (config.isGoogleProvider === true) {
    return true;
  }

  try {
    return new URL(config.issuer).origin === GOOGLE_ISSUER_ORIGIN;
  } catch {
    return false;
  }
}

/**
 * Resolves the space-delimited scope string for an authorization request.
 *
 * Standard providers receive `openid profile email offline_access` plus any extras. Google does
 * not accept `offline_access` and instead receives `access_type=offline&prompt=consent`.
 *
 * @param config - Runtime OIDC config.
 * @returns Space-delimited scope string.
 */
function resolveScopes(config: OidcRuntimeConfig): string {
  const configured =
    config.scopes !== undefined && config.scopes.length > 0 ? config.scopes : DEFAULT_OIDC_SCOPES;
  const unique = new Set<string>(['openid']);

  for (const scope of configured) {
    const trimmed = scope.trim();

    if (trimmed.length > 0) {
      unique.add(trimmed);
    }
  }

  if (isGoogleIssuer(config)) {
    unique.delete('offline_access');
  } else {
    unique.add('offline_access');
  }

  return [...unique].join(' ');
}

/**
 * Checks an ID token's JWS protected header against the strict asymmetric algorithm allow-list.
 *
 * @param idToken - Raw compact JWS ID token returned by the token endpoint.
 * @returns Allowed signing algorithm and optional key identifier.
 * @throws {AuthenticationError} When the header cannot be decoded or uses a disallowed algorithm.
 */
function assertAllowedIdTokenAlg(idToken: string): VerifiedHeaderInfo {
  let alg: unknown;
  let kid: unknown;

  try {
    const header = decodeProtectedHeader(idToken);
    alg = header.alg;
    kid = header.kid;
  } catch (error: unknown) {
    throw new AuthenticationError('ID token header could not be decoded', {
      cause: error,
      details: { reason: 'sso_error' },
    });
  }

  if (typeof alg !== 'string' || !ALLOWED_ID_TOKEN_ALGS.has(alg)) {
    throw new AuthenticationError('ID token signing algorithm is not permitted', {
      details: { reason: 'sso_error', alg: typeof alg === 'string' ? alg : 'unknown' },
    });
  }

  return {
    signingAlg: alg,
    kid: typeof kid === 'string' && kid.length > 0 ? kid : null,
  };
}

/**
 * Reads a possibly nested claim value using a dot-delimited path while blocking prototype keys.
 *
 * @param claims - Claims object returned from the ID token or UserInfo response.
 * @param path - Claim name or dot path (for example `groups` or `realm_access.roles`).
 * @returns Resolved claim value, or `undefined` if absent or blocked.
 */
function readNestedClaim(claims: Readonly<Record<string, unknown>>, path: string): unknown {
  if (path in claims && !FORBIDDEN_PATH_SEGMENTS.has(path)) {
    return claims[path];
  }

  const segments = path.split('.');
  let current: unknown = claims;

  for (const segment of segments) {
    if (segment.length === 0 || FORBIDDEN_PATH_SEGMENTS.has(segment)) {
      return undefined;
    }

    if (typeof current !== 'object' || current === null || Array.isArray(current)) {
      return undefined;
    }

    const record = current;

    if (!Object.hasOwn(record, segment)) {
      return undefined;
    }

    current = Reflect.get(record, segment);
  }

  return current;
}

/**
 * Extracts a trimmed non-empty string claim, or `null` if absent or not a string.
 *
 * @param claims - Source claims map.
 * @param claimName - Claim key to look up.
 * @returns Trimmed string value or `null`.
 */
function readStringClaim(
  claims: Readonly<Record<string, unknown>>,
  claimName: string,
): string | null {
  const value = readNestedClaim(claims, claimName);

  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Extracts and sanitizes group names from a string array claim.
 *
 * @param idClaims - Validated ID token claims.
 * @param userInfoClaims - Optional validated UserInfo claims.
 * @param groupsClaim - Configured claim name or dot path.
 * @returns Deduplicated, bounded array of group names.
 */
function extractGroups(
  idClaims: Readonly<Record<string, unknown>>,
  userInfoClaims: Readonly<Record<string, unknown>> | null,
  groupsClaim: string,
): string[] {
  const fromId = readNestedClaim(idClaims, groupsClaim);
  const raw =
    fromId !== undefined
      ? fromId
      : userInfoClaims !== null
        ? readNestedClaim(userInfoClaims, groupsClaim)
        : undefined;

  if (!Array.isArray(raw)) {
    return [];
  }

  const seen = new Set<string>();
  const groups: string[] = [];

  for (const entry of raw) {
    if (typeof entry !== 'string') {
      continue;
    }

    const trimmed = entry.trim();

    if (trimmed.length === 0 || trimmed.length > SSO_GROUP_NAME_MAX_LENGTH) {
      continue;
    }

    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      groups.push(trimmed);
    }
  }

  return groups;
}

/**
 * Converts a `FetchBody` accepted by `openid-client` into raw bytes and optional content type.
 *
 * @param body - Body supplied by `openid-client`.
 * @returns Serialized buffer and default `content-type` header when implied by the body type.
 * @throws {ValidationError} When a streaming `ReadableStream` body is supplied.
 */
function serializeFetchBody(body: client.FetchBody): {
  readonly payload: Buffer | undefined;
  readonly defaultContentType: string | undefined;
} {
  if (body === undefined || body === null) {
    return { payload: undefined, defaultContentType: undefined };
  }

  if (typeof body === 'string') {
    return { payload: Buffer.from(body, 'utf8'), defaultContentType: undefined };
  }

  if (body instanceof URLSearchParams) {
    return {
      payload: Buffer.from(body.toString(), 'utf8'),
      defaultContentType: 'application/x-www-form-urlencoded;charset=UTF-8',
    };
  }

  if (body instanceof Uint8Array) {
    return { payload: Buffer.from(body), defaultContentType: undefined };
  }

  if (body instanceof ArrayBuffer) {
    return { payload: Buffer.from(body), defaultContentType: undefined };
  }

  throw new ValidationError('Unsupported streaming request body for OIDC HTTP transport', {
    details: { reason: 'unsupported_request_body' },
  });
}

/**
 * Copies Node `IncomingMessage` headers into a standard Fetch API `Headers` instance.
 *
 * @param incoming - Node HTTP response headers.
 * @returns Normalized Fetch `Headers`.
 */
function toFetchHeaders(incoming: IncomingMessage['headers']): Headers {
  const headers = new Headers();

  for (const [name, value] of Object.entries(incoming)) {
    if (value === undefined) {
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(name, item);
      }
    } else {
      headers.set(name, value);
    }
  }

  return headers;
}

/**
 * Strips query parameters and truncates error text so URLs, tokens, or secrets never leak.
 *
 * @param error - Unknown caught error value.
 * @returns Short sanitized error message.
 */
function sanitizeProtocolError(error: unknown): string {
  if (error instanceof client.ResponseBodyError) {
    return `Provider rejected request (${error.error})`.slice(0, MAX_ERROR_MESSAGE_LENGTH);
  }

  if (error instanceof client.AuthorizationResponseError) {
    return `Provider returned authorization error (${error.error})`.slice(
      0,
      MAX_ERROR_MESSAGE_LENGTH,
    );
  }

  return errorMessage(error, MAX_ERROR_MESSAGE_LENGTH)
    .replaceAll(/[A-Za-z0-9_-]{32,}/gu, '[redacted]')
    .slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

/**
 * Builds an `openid-client` `customFetch` implementation backed by Node's `node:https` (and
 * `node:http` only when `allowInsecureHttp` is explicitly enabled).
 *
 * Applies the hardened TLS agent with optional custom Root CA for HTTPS, never follows redirects,
 * enforces timeouts and response body size limits, and optionally reports the peer leaf
 * certificate.
 *
 * @param tlsAgent - Hardened TLS options and agent from {@link buildTlsAgent}.
 * @param timeoutMs - Per-request timeout in milliseconds.
 * @param allowInsecureHttp - Whether unencrypted `http://` requests are permitted.
 * @param onPeerCertificate - Optional observer invoked with the peer X.509 certificate.
 * @returns Fetch-compatible callback suitable for `openid-client`'s `customFetch` symbol.
 */
function createTlsCustomFetch(
  tlsAgent: ReturnType<typeof buildTlsAgent>,
  timeoutMs: number,
  allowInsecureHttp = false,
  onPeerCertificate?: (cert: X509Certificate) => void,
): client.CustomFetch {
  return async (url: string, options: client.CustomFetchOptions): Promise<Response> => {
    const parsedUrl = assertEndpointUrl(url, 'request', allowInsecureHttp);
    const { payload, defaultContentType } = serializeFetchBody(options.body);
    const outgoingHeaders: Record<string, string> = { ...options.headers };

    const hasContentType = Object.keys(outgoingHeaders).some(
      (key) => key.toLowerCase() === 'content-type',
    );

    if (!hasContentType && defaultContentType !== undefined) {
      outgoingHeaders['content-type'] = defaultContentType;
    }

    if (payload !== undefined) {
      outgoingHeaders['content-length'] = String(payload.byteLength);
    }

    return new Promise<Response>((resolve, reject) => {
      let settled = false;

      /**
       * Ensures the returned promise resolves or rejects at most once.
       *
       * @param action - Settlement callback to invoke once.
       */
      const finish = (action: () => void): void => {
        if (!settled) {
          settled = true;
          action();
        }
      };

      /**
       * Streams and validates an incoming HTTP(S) response into a Fetch `Response`.
       *
       * @param res - Node incoming HTTP message.
       */
      const onResponse = (res: IncomingMessage): void => {
        if (onPeerCertificate !== undefined && res.socket instanceof TLSSocket) {
          const peerCert = res.socket.getPeerX509Certificate();

          if (peerCert !== undefined) {
            onPeerCertificate(peerCert);
          }
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.byteLength;

          if (totalBytes > MAX_OIDC_RESPONSE_BYTES) {
            req.destroy();
            finish(() => {
              reject(
                new ValidationError('OIDC endpoint response exceeded the size limit', {
                  details: { reason: 'response_too_large' },
                }),
              );
            });

            return;
          }

          chunks.push(chunk);
        });

        res.on('end', () => {
          const status = res.statusCode ?? 502;
          const statusText = res.statusMessage ?? '';
          const headers = toFetchHeaders(res.headers);
          const hasNullBody = status < 200 || status === 204 || status === 205 || status === 304;
          const body = hasNullBody ? null : new Uint8Array(Buffer.concat(chunks));

          finish(() => {
            resolve(new Response(body, { status, statusText, headers }));
          });
        });

        res.on('error', (error: Error) => {
          finish(() => {
            reject(error);
          });
        });
      };

      const req: ClientRequest =
        parsedUrl.protocol === 'http:'
          ? httpRequest(
              parsedUrl,
              {
                method: options.method,
                headers: outgoingHeaders,
                timeout: timeoutMs,
                lookup: lanOnlyLookup,
              },
              onResponse,
            )
          : httpsRequest(
              parsedUrl,
              {
                method: options.method,
                headers: outgoingHeaders,
                agent: tlsAgent.httpsAgent,
                timeout: timeoutMs,
              },
              onResponse,
            );

      /** Aborts the active HTTPS request when the caller's AbortSignal fires. */
      const onAbort = (): void => {
        req.destroy(new Error('OIDC request aborted'));
      };

      if (options.signal !== undefined) {
        if (options.signal.aborted) {
          onAbort();

          return;
        }
        options.signal.addEventListener('abort', onAbort, { once: true });
      }

      req.on('close', () => {
        options.signal?.removeEventListener('abort', onAbort);
      });

      req.on('timeout', () => {
        req.destroy(new Error('OIDC request timed out'));
      });

      req.on('error', (error: Error) => {
        finish(() => {
          reject(error);
        });
      });

      if (payload !== undefined) {
        req.write(payload);
      }

      req.end();
    });
  };
}

/**
 * Checks whether an object holds a string `refresh_token` suitable for periodic liveness checks.
 *
 * @param tokens - Token endpoint response returned by `openid-client`.
 * @param tokens.refresh_token - Optional refresh token returned by the provider.
 * @returns Non-empty refresh token string, or `null` when absent.
 */
function readRefreshToken(tokens: { readonly refresh_token?: string }): string | null {
  if (typeof tokens.refresh_token !== 'string') {
    return null;
  }

  const trimmed = tokens.refresh_token.trim();

  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds the `ClientMetadata` and `ClientAuth` arguments for `openid-client` v6 discovery.
 *
 * @param config - Runtime OIDC configuration.
 * @returns Client metadata and authentication callback.
 */
function buildClientAuth(config: OidcRuntimeConfig): {
  readonly metadata: Partial<client.ClientMetadata>;
  readonly auth: client.ClientAuth;
} {
  const hasSecret =
    config.clientSecret !== undefined &&
    config.clientSecret !== null &&
    config.clientSecret.length > 0;

  const metadata: Partial<client.ClientMetadata> = {
    client_id: config.clientId,
    [client.clockTolerance]: OIDC_CLOCK_TOLERANCE_SECONDS,
    ...(hasSecret ? { client_secret: config.clientSecret } : {}),
  };

  const auth = hasSecret ? client.ClientSecretPost(config.clientSecret) : client.None();

  return { metadata, auth };
}

/**
 * Checks that every endpoint advertised in OIDC discovery uses HTTPS (or HTTP when explicitly
 * enabled for a LAN provider).
 *
 * @param serverMetadata - Discovered authorization server metadata.
 * @param allowInsecureHttp - Whether unencrypted `http://` endpoints are permitted.
 * @throws {ValidationError} When a required endpoint is missing or violates transport rules.
 */
function assertDiscoveredEndpoints(
  serverMetadata: Readonly<client.ServerMetadata>,
  allowInsecureHttp: boolean,
): void {
  if (serverMetadata.authorization_endpoint === undefined) {
    throw new ValidationError('OIDC discovery document is missing authorization_endpoint', {
      details: { reason: 'invalid_discovery' },
    });
  }

  if (serverMetadata.token_endpoint === undefined) {
    throw new ValidationError('OIDC discovery document is missing token_endpoint', {
      details: { reason: 'invalid_discovery' },
    });
  }

  if (serverMetadata.jwks_uri === undefined) {
    throw new ValidationError('OIDC discovery document is missing jwks_uri', {
      details: { reason: 'invalid_discovery' },
    });
  }

  assertEndpointUrl(
    serverMetadata.authorization_endpoint,
    'authorization_endpoint',
    allowInsecureHttp,
  );
  assertEndpointUrl(serverMetadata.token_endpoint, 'token_endpoint', allowInsecureHttp);
  assertEndpointUrl(serverMetadata.jwks_uri, 'jwks_uri', allowInsecureHttp);

  if (serverMetadata.userinfo_endpoint !== undefined) {
    assertEndpointUrl(serverMetadata.userinfo_endpoint, 'userinfo_endpoint', allowInsecureHttp);
  }
}

/**
 * Service managing OIDC discovery caching, authorization redirects, callback verification,
 * dry-run diagnostics, and refresh-token liveness checks.
 */
export class OidcClientService {
  /** Bounded two-phase in-memory flow store. */
  readonly #flowStore: OidcFlowStore;

  /** Injectable clock returning epoch milliseconds. */
  readonly #now: () => number;

  /** Request timeout in seconds. */
  readonly #timeoutSeconds: number;

  /** Discovery cache TTL in milliseconds. */
  readonly #discoveryCacheTtlMs: number;

  /** Cached discovery configurations keyed by issuer, CA fingerprint, and client credentials. */
  readonly #discoveryCache = new Map<string, CachedDiscovery>();

  /**
   * Creates an OIDC client service.
   *
   * @param options - Optional flow store, clock, timeouts, and cache TTL.
   */
  public constructor(options: OidcClientServiceOptions = {}) {
    this.#flowStore =
      options.flowStore ?? new OidcFlowStore(options.now !== undefined ? { now: options.now } : {});
    this.#now = options.now ?? (() => Date.now());
    this.#timeoutSeconds = options.timeoutSeconds ?? OIDC_DEFAULT_TIMEOUT_SECONDS;
    this.#discoveryCacheTtlMs = options.discoveryCacheTtlMs ?? OIDC_DEFAULT_CACHE_TTL_MS;
  }

  /**
   * Clears cached discovery metadata globally or for a specific issuer.
   *
   * @param issuer - Optional issuer URL whose cache entries should be dropped.
   */
  public invalidateDiscoveryCache(issuer?: string): void {
    if (issuer === undefined) {
      this.#discoveryCache.clear();

      return;
    }

    const prefix = `${issuer}\0`;

    for (const key of this.#discoveryCache.keys()) {
      if (key.startsWith(prefix)) {
        this.#discoveryCache.delete(key);
      }
    }
  }

  /**
   * Builds a PKCE S256 authorization URL and stores the pending Phase-1 flow.
   *
   * @param config - Runtime OIDC configuration.
   * @param options - Redirect URI, optional return path, browser binding hash, and mode.
   * @returns Redirect URL, opaque flow ID, and expiry timestamp.
   * @throws {ValidationError} When `browserTokenHash` is missing for a `login` flow or URLs are invalid.
   */
  public async createAuthorizationUrl(
    config: OidcRuntimeConfig,
    options: CreateAuthorizationUrlOptions,
  ): Promise<OidcAuthorizationStart> {
    const mode = options.mode ?? 'login';

    if (mode === 'login' && options.browserTokenHash === null) {
      throw new ValidationError('browserTokenHash is required for OIDC login flows', {
        details: { reason: 'missing_browser_binding' },
      });
    }

    const redirectUri = assertRedirectUri(options.redirectUri).href;
    const { configuration } = await this.#discover(config, false);
    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
    const state = randomToken(32);
    const nonce = randomToken(32);
    const flowId = randomToken(32);

    const params = new URLSearchParams({
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: resolveScopes(config),
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      nonce,
    });

    if (isGoogleIssuer(config)) {
      params.set('access_type', 'offline');
      params.set('prompt', 'consent');
    }

    const authorizationUrl = client.buildAuthorizationUrl(configuration, params).href;
    const pending = this.#flowStore.savePending({
      flowId,
      mode,
      state,
      nonce,
      codeVerifier,
      browserTokenHash: options.browserTokenHash,
      returnTo: safeReturnTo(options.returnTo),
      ...(options.ownerUserId !== undefined ? { ownerUserId: options.ownerUserId } : {}),
      redirectUri,
    });

    return {
      authorizationUrl,
      flowId: pending.flowId,
      expiresAt: new Date(pending.expiresAt),
    };
  }

  /**
   * Handles the provider redirect callback, exchanging the code and verifying all OIDC invariants.
   *
   * Consumes the pending `state` exactly once. Always stores the outcome in Phase 2 (`flowId`,
   * 2-minute TTL) so the browser redirect carries only `flow=<id>` and zero tokens.
   *
   * @param config - Runtime OIDC configuration.
   * @param callbackUrl - Full incoming callback URL containing provider query parameters.
   * @returns Flow ID, mode, safe return path, and overall success flag.
   * @throws {AuthenticationError} When `state` is missing, unknown, expired, or already consumed.
   */
  public async handleCallback(
    config: OidcRuntimeConfig,
    callbackUrl: URL,
  ): Promise<OidcCallbackResult> {
    const startMs = performance.now();
    const stateParam = callbackUrl.searchParams.get('state');

    if (stateParam === null || stateParam.length === 0) {
      throw new AuthenticationError('OIDC callback is missing state', {
        details: { reason: 'sso_error' },
      });
    }

    const pending = this.#flowStore.consumePendingByState(stateParam);

    if (pending === undefined) {
      throw new AuthenticationError('OIDC sign-in flow is invalid or has expired', {
        details: { reason: 'sso_error' },
      });
    }

    const providerError = callbackUrl.searchParams.get('error');

    if (providerError !== null && providerError.length > 0) {
      const failureMessage = `Provider denied sign-in (${providerError.slice(0, 64)})`;
      this.#saveFailure(pending, { reason: 'sso_error', message: failureMessage }, startMs);

      return { flowId: pending.flowId, mode: pending.mode, returnTo: pending.returnTo, ok: false };
    }

    try {
      const { configuration } = await this.#discover(config, false);
      const grantUrl = new URL(pending.redirectUri);
      grantUrl.search = callbackUrl.search;

      const tokens = await client.authorizationCodeGrant(configuration, grantUrl, {
        expectedState: pending.state,
        expectedNonce: pending.nonce,
        pkceCodeVerifier: pending.codeVerifier,
        idTokenExpected: true,
      });

      const rawIdToken = tokens.id_token;

      if (typeof rawIdToken !== 'string' || rawIdToken.length === 0) {
        throw new AuthenticationError('Provider did not return an ID token', {
          details: { reason: 'sso_error' },
        });
      }

      const headerInfo = assertAllowedIdTokenAlg(rawIdToken);
      const idClaims = tokens.claims();

      if (idClaims === undefined) {
        throw new AuthenticationError('Provider ID token claims could not be verified', {
          details: { reason: 'sso_error' },
        });
      }

      let userInfoClaims: Readonly<Record<string, unknown>> | null = null;
      const serverMetadata = configuration.serverMetadata();

      if (
        serverMetadata.userinfo_endpoint !== undefined &&
        typeof tokens.access_token === 'string' &&
        tokens.access_token.length > 0
      ) {
        const fetched = await client.fetchUserInfo(
          configuration,
          tokens.access_token,
          idClaims.sub,
        );

        if (fetched.sub !== idClaims.sub) {
          throw new AuthenticationError('UserInfo subject did not match ID token subject', {
            details: { reason: 'sso_error' },
          });
        }

        userInfoClaims = fetched;
      }

      const emailClaim = config.emailClaim ?? 'email';
      const usernameClaim = config.usernameClaim ?? 'preferred_username';
      const displayNameClaim = config.displayNameClaim ?? 'name';
      const groupsClaim = config.groupsClaim ?? 'groups';

      const email =
        readStringClaim(idClaims, emailClaim) ??
        (userInfoClaims !== null ? readStringClaim(userInfoClaims, emailClaim) : null);
      const emailVerified =
        idClaims['email_verified'] === true ||
        (idClaims['email_verified'] === undefined && userInfoClaims?.['email_verified'] === true);
      const preferredUsername =
        readStringClaim(idClaims, usernameClaim) ??
        (userInfoClaims !== null ? readStringClaim(userInfoClaims, usernameClaim) : null);
      const displayName =
        readStringClaim(idClaims, displayNameClaim) ??
        (userInfoClaims !== null ? readStringClaim(userInfoClaims, displayNameClaim) : null);
      const groups = extractGroups(idClaims, userInfoClaims, groupsClaim);

      const verifiedClaims: OidcVerifiedClaims = {
        issuer: idClaims.iss,
        sub: idClaims.sub,
        email,
        emailVerified,
        preferredUsername,
        displayName,
        groups,
        signingAlg: headerInfo.signingAlg,
        kid: headerInfo.kid,
      };

      const refreshToken = readRefreshToken(tokens);
      const latencyMs = Math.max(0, Math.round(performance.now() - startMs));

      if (refreshToken === null) {
        const diagnostic: SsoTestSignInResult = {
          status: 'failed',
          sub: verifiedClaims.sub,
          email: verifiedClaims.email,
          emailVerified: verifiedClaims.emailVerified,
          groups: [...verifiedClaims.groups],
          hasRefreshToken: false,
          signingAlg: verifiedClaims.signingAlg,
          kid: verifiedClaims.kid,
          latencyMs,
          error:
            'Provider did not return a refresh token. Enable offline_access (or Google offline consent).',
        };

        this.#flowStore.saveCompleted({
          flowId: pending.flowId,
          mode: pending.mode,
          browserTokenHash: pending.browserTokenHash,
          returnTo: pending.returnTo,
          ...(pending.ownerUserId !== undefined ? { ownerUserId: pending.ownerUserId } : {}),
          ...(pending.mode === 'test' ? { diagnostic } : {}),
          error: {
            reason: 'sso_error',
            message:
              'Provider did not return a refresh token. Enable offline_access (or Google offline consent).',
          },
        });

        return {
          flowId: pending.flowId,
          mode: pending.mode,
          returnTo: pending.returnTo,
          ok: false,
        };
      }

      const diagnostic: SsoTestSignInResult = {
        status: 'passed',
        sub: verifiedClaims.sub,
        email: verifiedClaims.email,
        emailVerified: verifiedClaims.emailVerified,
        groups: [...verifiedClaims.groups],
        hasRefreshToken: true,
        signingAlg: verifiedClaims.signingAlg,
        kid: verifiedClaims.kid,
        latencyMs,
        error: null,
      };

      this.#flowStore.saveCompleted({
        flowId: pending.flowId,
        mode: pending.mode,
        browserTokenHash: pending.browserTokenHash,
        returnTo: pending.returnTo,
        ...(pending.ownerUserId !== undefined ? { ownerUserId: pending.ownerUserId } : {}),
        verifiedClaims,
        refreshToken,
        ...(pending.mode === 'test' ? { diagnostic } : {}),
      });

      return { flowId: pending.flowId, mode: pending.mode, returnTo: pending.returnTo, ok: true };
    } catch (error: unknown) {
      const reason =
        error instanceof AuthenticationError ||
        error instanceof ValidationError ||
        error instanceof client.ClientError ||
        error instanceof client.ResponseBodyError ||
        error instanceof client.AuthorizationResponseError
          ? 'sso_error'
          : 'provider_unreachable';
      this.#saveFailure(pending, { reason, message: sanitizeProtocolError(error) }, startMs);

      return { flowId: pending.flowId, mode: pending.mode, returnTo: pending.returnTo, ok: false };
    }
  }

  /**
   * Consumes a completed `login` flow after verifying the browser-held binding secret.
   *
   * @param flowId - Flow identifier from `/sign-in/sso?flow=<id>`.
   * @param browserToken - Plaintext binding secret from `sessionStorage`.
   * @returns The completed login flow, or `undefined` when missing, expired, replayed, or mismatched.
   */
  public completeFlow(flowId: string, browserToken: string): OidcCompletedFlow | undefined {
    return this.#flowStore.consumeCompleted(flowId, browserToken);
  }

  /**
   * Reads the current status or final result of an owner's dry-run test sign-in flow.
   *
   * @param flowId - Flow identifier returned when starting the test sign-in.
   * @param ownerUserId - Authenticated owner user ID.
   * @returns Pending placeholder, completed diagnostic result, or `null` when unknown/expired.
   */
  public getTestSignInResult(flowId: string, ownerUserId: string): SsoTestSignInResult | null {
    if (this.#flowStore.hasPendingTestFlow(flowId, ownerUserId)) {
      return {
        status: 'pending',
        sub: null,
        email: null,
        emailVerified: null,
        groups: [],
        hasRefreshToken: null,
        signingAlg: null,
        kid: null,
        latencyMs: null,
        error: null,
      };
    }

    const completed = this.#flowStore.consumeTestResult(flowId, ownerUserId);

    if (completed === undefined) {
      return null;
    }

    if (completed.diagnostic !== undefined) {
      return completed.diagnostic;
    }

    return {
      status: 'failed',
      sub: null,
      email: null,
      emailVerified: null,
      groups: [],
      hasRefreshToken: null,
      signingAlg: null,
      kid: null,
      latencyMs: null,
      error: completed.error?.message ?? 'Test sign-in failed',
    };
  }

  /**
   * Tests live OIDC discovery and JWKS reachability without modifying cached state or creating users.
   *
   * @param config - Candidate OIDC configuration.
   * @returns Structured connection test diagnostic including latency and certificate metadata.
   */
  public async testConnection(config: OidcRuntimeConfig): Promise<SsoTestConnectionResponse> {
    const startMs = performance.now();

    try {
      const { configuration, certificate } = await this.#discover(config, true);
      const serverMetadata = configuration.serverMetadata();
      const jwksUri = serverMetadata.jwks_uri;

      if (jwksUri === undefined) {
        throw new ValidationError('OIDC discovery document is missing jwks_uri', {
          details: { reason: 'invalid_discovery' },
        });
      }

      const tlsAgent = buildTlsAgent(config.customCaPem);
      const customFetch = createTlsCustomFetch(
        tlsAgent,
        this.#timeoutSeconds * 1_000,
        config.allowInsecureHttp === true,
      );
      const jwksResponse = await customFetch(jwksUri, {
        method: 'GET',
        headers: { accept: 'application/jwk-set+json, application/json' },
        body: undefined,
        redirect: 'manual',
      });

      if (!jwksResponse.ok) {
        throw new ValidationError(`JWKS endpoint returned HTTP ${String(jwksResponse.status)}`, {
          details: { reason: 'jwks_unreachable', status: jwksResponse.status },
        });
      }

      const jwksBody: unknown = await jwksResponse.json();
      const keys =
        typeof jwksBody === 'object' && jwksBody !== null && 'keys' in jwksBody
          ? jwksBody.keys
          : undefined;

      if (!Array.isArray(keys) || keys.length === 0) {
        throw new ValidationError('JWKS endpoint returned no signing keys', {
          details: { reason: 'jwks_empty' },
        });
      }

      const supportedAlgs = Array.isArray(serverMetadata.id_token_signing_alg_values_supported)
        ? serverMetadata.id_token_signing_alg_values_supported.filter(
            (alg): alg is string => typeof alg === 'string',
          )
        : [];
      const supportsOfflineAccess =
        isGoogleIssuer(config) ||
        (Array.isArray(serverMetadata.scopes_supported) &&
          serverMetadata.scopes_supported.includes('offline_access'));

      return {
        ok: true,
        kind: 'oidc',
        latencyMs: Math.max(0, Math.round(performance.now() - startMs)),
        discovery: {
          issuer: serverMetadata.issuer,
          authorizationEndpoint: serverMetadata.authorization_endpoint ?? '',
          tokenEndpoint: serverMetadata.token_endpoint ?? '',
          userinfoEndpoint: serverMetadata.userinfo_endpoint ?? null,
          jwksUri,
          supportedAlgs,
          supportsOfflineAccess,
          certificate,
        },
        error: null,
      };
    } catch (error: unknown) {
      return {
        ok: false,
        kind: 'oidc',
        latencyMs: Math.max(0, Math.round(performance.now() - startMs)),
        discovery: null,
        error: sanitizeProtocolError(error),
      };
    }
  }

  /**
   * Verifies a sealed provider refresh token against the token endpoint.
   *
   * Classifies `invalid_grant` (user disabled or revoked at the provider) separately from
   * transient network, TLS, timeout, or configuration errors so callers never falsely revoke
   * accounts during a provider outage.
   *
   * @param config - Runtime OIDC configuration.
   * @param sealedRefreshToken - Sealed `{ $sealed: "v1:..." }` refresh token stored in Postgres.
   * @param secretsKey - 32-byte `NEBULA_SECRETS_KEY` buffer.
   * @param expectedSubject - The identity's `sub`, so UserInfo can be read for its groups.
   * @returns Verification outcome, any rotated refresh token, and the groups sent now.
   */
  public async verifyRefreshToken(
    config: OidcRuntimeConfig,
    sealedRefreshToken: SealedValue | JsonObject | null | undefined,
    secretsKey: Buffer,
    expectedSubject?: string,
  ): Promise<OidcRefreshCheckResult> {
    if (!isSealed(sealedRefreshToken)) {
      return { status: 'invalid_grant' };
    }

    let refreshToken: string;

    try {
      refreshToken = openSecret(sealedRefreshToken, secretsKey);
    } catch {
      return { status: 'invalid_grant' };
    }

    if (refreshToken.trim().length === 0) {
      return { status: 'invalid_grant' };
    }

    try {
      const { configuration } = await this.#discover(config, false);
      const tokens = await client.refreshTokenGrant(configuration, refreshToken);

      if (typeof tokens.id_token === 'string' && tokens.id_token.length > 0) {
        assertAllowedIdTokenAlg(tokens.id_token);
      }

      const rotated = readRefreshToken(tokens);
      const groups = await this.#readRefreshedGroups(
        config,
        configuration,
        tokens,
        expectedSubject,
      );

      return rotated !== null
        ? { status: 'ok', rotatedRefreshToken: rotated, groups }
        : { status: 'ok', groups };
    } catch (error: unknown) {
      if (error instanceof client.ResponseBodyError && error.error === 'invalid_grant') {
        return { status: 'invalid_grant' };
      }

      return { status: 'unreachable', error: sanitizeProtocolError(error) };
    }
  }

  /**
   * Reads the groups a refreshed answer carries, from its ID token or else from UserInfo.
   *
   * Some providers put groups only in the sign-in token: an answer without the claim says nothing
   * about membership, so it reads as `null` rather than as no groups at all.
   *
   * @param config - Runtime OIDC config.
   * @param configuration - Discovered client configuration.
   * @param tokens - The refresh grant's answer.
   * @param expectedSubject - The identity's `sub`, which UserInfo must match.
   * @returns The groups, or `null` when neither source names any.
   */
  async #readRefreshedGroups(
    config: OidcRuntimeConfig,
    configuration: client.Configuration,
    tokens: Awaited<ReturnType<typeof client.refreshTokenGrant>>,
    expectedSubject: string | undefined,
  ): Promise<readonly string[] | null> {
    const groupsClaim = config.groupsClaim ?? 'groups';
    const idClaims = tokens.claims() ?? {};

    if (readNestedClaim(idClaims, groupsClaim) !== undefined) {
      return extractGroups(idClaims, null, groupsClaim);
    }

    if (
      expectedSubject === undefined ||
      configuration.serverMetadata().userinfo_endpoint === undefined ||
      typeof tokens.access_token !== 'string' ||
      tokens.access_token.length === 0
    ) {
      return null;
    }

    try {
      const userInfo = await client.fetchUserInfo(
        configuration,
        tokens.access_token,
        expectedSubject,
      );

      return readNestedClaim(userInfo, groupsClaim) === undefined
        ? null
        : extractGroups({}, userInfo, groupsClaim);
    } catch {
      return null;
    }
  }

  /**
   * Performs (or returns cached) OIDC discovery with `enableNonRepudiationChecks` always enabled.
   *
   * @param config - Runtime OIDC config.
   * @param bypassCache - True when running live connection diagnostics.
   * @returns Discovered `openid-client` configuration and observed peer certificate metadata.
   * @throws {ValidationError} When the issuer or any discovered endpoint fails HTTPS validation.
   */
  async #discover(
    config: OidcRuntimeConfig,
    bypassCache: boolean,
  ): Promise<{
    readonly configuration: client.Configuration;
    readonly certificate: CaCertificateInfo | null;
  }> {
    const allowHttp = config.allowInsecureHttp === true;
    const issuerUrl = assertEndpointUrl(config.issuer, 'issuer', allowHttp);
    const cacheKey = [
      issuerUrl.href,
      allowHttp ? 'http' : 'https',
      caCacheKey(config.customCaPem),
      config.clientId,
      sha256Hex(config.clientSecret ?? ''),
    ].join('\0');

    if (!bypassCache) {
      const cached = this.#discoveryCache.get(cacheKey);

      if (cached !== undefined && cached.expiresAt > this.#now()) {
        return { configuration: cached.configuration, certificate: cached.certificate };
      }
    }

    const tlsAgent = buildTlsAgent(config.customCaPem);
    let peerCertificate: CaCertificateInfo | null = null;
    const customFetch = createTlsCustomFetch(
      tlsAgent,
      this.#timeoutSeconds * 1_000,
      allowHttp,
      (cert) => {
        peerCertificate ??= certificateInfoFromX509(cert);
      },
    );

    const { metadata, auth } = buildClientAuth(config);
    const execute: ((cfg: client.Configuration) => void)[] = [client.enableNonRepudiationChecks];

    if (allowHttp) {
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- owner opt-in for LAN-only HTTP providers
      execute.push(client.allowInsecureRequests);
    }

    const configuration = await client.discovery(issuerUrl, config.clientId, metadata, auth, {
      [client.customFetch]: customFetch,
      execute,
      timeout: this.#timeoutSeconds,
    });

    const serverMetadata = configuration.serverMetadata();
    assertDiscoveredEndpoints(serverMetadata, allowHttp);

    if (new URL(serverMetadata.issuer).href !== issuerUrl.href) {
      throw new ValidationError('Discovered OIDC issuer does not match configured issuer', {
        details: { reason: 'issuer_mismatch' },
      });
    }

    if (!bypassCache) {
      this.#discoveryCache.set(cacheKey, {
        configuration,
        certificate: peerCertificate,
        expiresAt: this.#now() + this.#discoveryCacheTtlMs,
      });
    }

    return { configuration, certificate: peerCertificate };
  }

  /**
   * Stores a sanitized Phase-2 failure outcome for a consumed Phase-1 flow.
   *
   * @param pending - Consumed pending flow record.
   * @param failure - Sanitized failure code and message.
   * @param startMs - `performance.now()` timestamp recorded at callback entry.
   */
  #saveFailure(pending: OidcPendingFlow, failure: OidcFlowFailure, startMs: number): void {
    const latencyMs = Math.max(0, Math.round(performance.now() - startMs));
    const diagnostic: SsoTestSignInResult = {
      status: 'failed',
      sub: null,
      email: null,
      emailVerified: null,
      groups: [],
      hasRefreshToken: null,
      signingAlg: null,
      kid: null,
      latencyMs,
      error: failure.message,
    };

    this.#flowStore.saveCompleted({
      flowId: pending.flowId,
      mode: pending.mode,
      browserTokenHash: pending.browserTokenHash,
      returnTo: pending.returnTo,
      ...(pending.ownerUserId !== undefined ? { ownerUserId: pending.ownerUserId } : {}),
      ...(pending.mode === 'test' ? { diagnostic } : {}),
      error: failure,
    });
  }
}
