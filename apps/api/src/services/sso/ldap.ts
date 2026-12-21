/**
 * Hardened LDAP protocol engine built on `ldapts`.
 *
 * Enforces mandatory encrypted transport (`ldaps://` or `ldap://` upgraded with StartTLS before
 * any bind), `rejectUnauthorized: true` with optional custom Root CA, pre-bind rejection of empty
 * or whitespace-only passwords, RFC 4514/4515 and binary `objectGUID` escaping, disabled referral
 * chasing, paged searches for Active Directory's 1000-row limit, separate connections for service
 * lookups and user credential binds, directory lock/expiry detection, nested AD group resolution,
 * bounded unknown-username rate limiting, and magic-byte avatar validation.
 */
import type { X509Certificate } from 'node:crypto';
import { connect as tlsConnect, type ConnectionOptions, type TLSSocket } from 'node:tls';

import {
  Client,
  Filter,
  InvalidCredentialsError,
  type ClientOptions,
  type Entry,
  type SearchOptions,
  type SearchResult,
} from 'ldapts';

import {
  AuthenticationError,
  SSO_GROUP_NAME_MAX_LENGTH,
  SSO_UNKNOWN_USER_LIMIT,
  SSO_UNKNOWN_USER_WINDOW_SECONDS,
  UpstreamError,
  ValidationError,
  errorMessage,
  type CaCertificateInfo,
  type LdapAttributeMapping,
  type LdapPresetId,
  type LdapSecurityMode,
  type SsoKnownGroup,
  type SsoLdapOuEntry,
  type SsoLdapPreviewResponse,
  type SsoLdapPreviewUser,
  type SsoTestConnectionResponse,
} from '@nebulahome/contracts';

import {
  buildTlsOptions,
  certificateInfoFromX509,
  validateLdapAvatar,
  type ValidatedLdapAvatar,
} from './crypto.js';
import { AD_NESTED_GROUP_OID, LDAP_PRESETS, type LdapPreset } from './presets.js';

/** Default LDAP paged-search size staying well under Active Directory's 1000-entry cap. */
const LDAP_PAGE_SIZE = 500;

/** Default LDAP connection timeout in milliseconds. */
const LDAP_DEFAULT_CONNECT_TIMEOUT_MS = 10_000;

/** Default LDAP operation timeout in milliseconds. */
const LDAP_DEFAULT_TIMEOUT_MS = 15_000;

/** Default maximum number of distinct unknown usernames tracked in memory. */
const UNKNOWN_USER_LIMITER_MAX_ENTRIES = 5_000;

/** Maximum number of sample users returned by {@link LdapClientService.previewDirectory}. */
const PREVIEW_MAX_LIMIT = 50;

/** Active Directory `userAccountControl` bit marking a disabled account. */
const AD_UAC_ACCOUNTDISABLE = 0x0002;

/** Active Directory `userAccountControl` bit marking a locked-out account. */
const AD_UAC_LOCKOUT = 0x0010;

/** Difference in milliseconds between the Windows FILETIME epoch (1601) and Unix epoch (1970). */
const AD_FILETIME_EPOCH_OFFSET_MS = 11_644_473_600_000n;

/** Sentinel Windows FILETIME value representing an account that never expires (`int64::MAX`). */
const AD_NEVER_EXPIRES_FILETIME = 9_223_372_036_854_775_807n;

/** UUID canonical pattern checked by {@link parseAdObjectGuid}. */
const UUID_PATTERN = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})$/iu;

/** Maximum length of sanitized LDAP diagnostic error messages. */
const MAX_ERROR_MESSAGE_LENGTH = 240;

/**
 * Escapes ASCII control characters (0x00-0x1f and 0x7f) as RFC 4514 `\xx` sequences.
 *
 * @param value - Input string after delimiter escaping.
 * @returns String with control characters encoded as two-digit lowercase hex escapes.
 */
function escapeDnControlChars(value: string): string {
  let out = '';

  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code <= 0x1f || code === 0x7f) {
      out += `\\${code.toString(16).padStart(2, '0')}`;
    } else {
      out += value[index] ?? '';
    }
  }

  return out;
}

/** Maximum number of OU entries collected during wizard preview. */
const PREVIEW_MAX_OUS = 50;

/** Runtime LDAP provider configuration with bind password already opened in memory. */
export type LdapRuntimeConfig = {
  /** Directory preset governing status attributes, binary IDs, and nested group matching. */
  readonly preset: LdapPresetId;

  /** `ldaps://` or `ldap://` server URL without embedded credentials. */
  readonly serverUrl: string;

  /** Encrypted transport mode (`ldaps` or `starttls`). */
  readonly security: LdapSecurityMode;

  /** Read-only service account DN used for searches. */
  readonly bindDn: string;

  /** Plaintext service account bind password (opened from `sealed.ts`). */
  readonly bindPassword: string;

  /** Base DN for directory lookups. */
  readonly baseDn: string;

  /** Optional narrower subtree DN for user searches (defaults to `baseDn`). */
  readonly userSearchBase?: string | null;

  /** Optional narrower subtree DN for group searches (defaults to `baseDn`). */
  readonly groupSearchBase?: string | null;

  /** RFC 4515 filter matching user entries. */
  readonly userFilter: string;

  /** RFC 4515 filter matching group entries. */
  readonly groupFilter: string;

  /** Enables transitive nested group resolution when supported by the preset. */
  readonly nestedGroups?: boolean;

  /** Attribute mapping from LDAP entry attributes to NebulaHome identity fields. */
  readonly attributes: LdapAttributeMapping;

  /** Optional custom Root CA PEM bundle. */
  readonly customCaPem?: string | null;
};

/** Subset of `ldapts.Client` invoked by {@link LdapClientService}, enabling deterministic fakes. */
export type LdapClientLike = {
  /** Upgrades a plain `ldap://` connection using StartTLS before any bind. */
  startTLS(options?: ConnectionOptions): Promise<void>;

  /** Authenticates the connection with a DN and password. */
  bind(dn: string, password: string): Promise<void>;

  /** Runs a directory search (supporting paged results). */
  search(baseDN: string, options?: SearchOptions): Promise<SearchResult>;

  /** Closes the LDAP connection cleanly. */
  unbind(): Promise<void>;
};

/** Factory creating a fresh LDAP client connection (one per service lookup or user bind). */
export type LdapClientFactory = (
  options: ClientOptions,
  onPeerCertificate?: (cert: X509Certificate) => void,
) => LdapClientLike;

/** Directory account lock and disable state derived from server-specific attributes. */
export type DirectoryAccountStatus = {
  /** True when the account is administratively disabled or expired in the directory. */
  readonly isDisabled: boolean;

  /** True when the account is temporarily locked out (for example repeated failed binds). */
  readonly isTemporarilyLocked: boolean;

  /** Stable internal reason codes explaining why the account is unavailable. */
  readonly reasons: readonly string[];
};

/** Mapped directory user returned from listing or credential verification. */
export type LdapDirectoryUser = {
  /** Distinguished Name returned directly by the directory server. */
  readonly dn: string;

  /** Stable immutable external ID (canonical UUID for binary AD `objectGUID`). */
  readonly externalId: string;

  /** Directory username attribute, or `null` when absent. */
  readonly username: string | null;

  /** Directory email attribute, or `null` when absent. */
  readonly email: string | null;

  /** Directory display name attribute, or `null` when absent. */
  readonly displayName: string | null;

  /** Extracted group names (flattened from DNs when needed, including nested AD groups). */
  readonly groups: readonly string[];

  /** True when the directory marks the account disabled or expired. */
  readonly isDisabled: boolean;

  /** True when the directory marks the account temporarily locked. */
  readonly isTemporarilyLocked: boolean;

  /** Reason codes explaining disabled or locked status. */
  readonly statusReasons: readonly string[];

  /** Validated avatar image (PNG/JPEG/WebP, <= 64 KiB), or `null` when absent or rejected. */
  readonly avatar: ValidatedLdapAvatar | null;
};

/** Lookup selector for verifying a single user's credentials. */
export type LdapUserLookup =
  | {
      /** Look up an already-linked user by stable directory ID. */
      readonly by: 'externalId';

      /** Stable ID (`objectGUID` UUID for AD or string ID for other directories). */
      readonly value: string;
    }
  | {
      /** Look up an unlinked user by username. */
      readonly by: 'username';

      /** Raw untrusted username submitted in the login form (always RFC 4515 escaped). */
      readonly value: string;
    };

/** Outcome of {@link LdapClientService.verifyUserCredentials}. */
export type LdapCredentialCheckResult =
  | {
      /** Both service lookup and separate user bind succeeded. */
      readonly ok: true;

      /** Mapped directory user including post-bind account status flags. */
      readonly user: LdapDirectoryUser;
    }
  | {
      /** User was missing, ambiguous, or password bind failed (generic anti-enumeration outcome). */
      readonly ok: false;

      /** Generic failure reason revealing zero account-existence information. */
      readonly reason: 'invalid_credentials';
    };

/** Construction options for {@link UnknownUsernameLimiter}. */
export type UnknownUsernameLimiterOptions = {
  /** Maximum failures permitted inside the sliding window (defaults to 5). */
  readonly limit?: number;

  /** Sliding window duration in seconds (defaults to 900 / 15 minutes). */
  readonly windowSeconds?: number;

  /** Maximum number of distinct usernames kept in memory (defaults to 5000). */
  readonly maxEntries?: number;

  /** Injectable clock returning epoch milliseconds (defaults to `Date.now`). */
  readonly now?: () => number;
};

/** Result of recording a failed sign-in attempt for an unknown username. */
export type UnknownUsernameAttemptResult = {
  /** True once the failure count has reached or exceeded the configured limit. */
  readonly blocked: boolean;

  /** Current number of failures recorded inside the active sliding window. */
  readonly count: number;

  /** Seconds until the oldest failure leaves the window and space opens up (0 when unblocked). */
  readonly retryAfterSeconds: number;
};

/** Construction options for {@link LdapClientService}. */
export type LdapClientServiceOptions = {
  /** Injectable client factory for deterministic unit tests. */
  readonly clientFactory?: LdapClientFactory;

  /** TCP connect timeout in milliseconds (defaults to 10s). */
  readonly connectTimeoutMs?: number;

  /** Operation timeout in milliseconds (defaults to 15s). */
  readonly timeoutMs?: number;

  /** Injectable clock returning epoch milliseconds (defaults to `Date.now`). */
  readonly now?: () => number;
};

/**
 * Escapes an untrusted value for safe interpolation inside an RFC 4515 LDAP search filter.
 *
 * Delegates directly to `ldapts`'s `Filter.escape`.
 *
 * @param value - Untrusted string input.
 * @returns RFC 4515 escaped filter value.
 */
export function escapeLdapFilterValue(value: string): string {
  return Filter.escape(value);
}

/**
 * Escapes raw binary bytes byte-by-byte (`\xx`) for RFC 4515 binary filter assertions.
 *
 * @param bytes - Raw binary attribute value (for example Active Directory `objectGUID`).
 * @returns Lowercase `\xx`-escaped byte string.
 */
export function escapeLdapBinaryFilter(bytes: Buffer): string {
  return Filter.escape(bytes);
}

/**
 * Escapes an untrusted value for safe interpolation inside an RFC 4514 Distinguished Name (DN).
 *
 * @param value - Raw RDN attribute value.
 * @returns RFC 4514 escaped DN value.
 */
export function escapeLdapDnValue(value: string): string {
  const hasLeadingSpecial = value.startsWith('#') || value.startsWith(' ');
  const hasTrailingSpace = value.endsWith(' ') && value.length > 1;
  const inner = escapeDnControlChars(
    value
      .replaceAll('\\', '\\\\')
      .replaceAll(',', '\\,')
      .replaceAll('+', '\\+')
      .replaceAll('"', '\\"')
      .replaceAll('<', '\\<')
      .replaceAll('>', '\\>')
      .replaceAll(';', '\\;')
      .replaceAll('=', '\\='),
  );
  const withLeading = hasLeadingSpecial ? `\\${inner}` : inner;

  return hasTrailingSpace ? `${withLeading.slice(0, -1)}\\ ` : withLeading;
}

/**
 * Formats a 16-byte Active Directory mixed-endian `objectGUID` buffer as a canonical UUID string.
 *
 * @param bytes - Raw 16-byte `objectGUID` buffer.
 * @returns Lowercase canonical UUID (`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`).
 * @throws {ValidationError} When `bytes` is not exactly 16 bytes long.
 */
export function formatAdObjectGuid(bytes: Buffer): string {
  if (bytes.length !== 16) {
    throw new ValidationError('Active Directory objectGUID must be exactly 16 bytes', {
      details: { length: bytes.length },
    });
  }

  const data1 = Buffer.from([
    bytes.readUInt8(3),
    bytes.readUInt8(2),
    bytes.readUInt8(1),
    bytes.readUInt8(0),
  ]).toString('hex');
  const data2 = Buffer.from([bytes.readUInt8(5), bytes.readUInt8(4)]).toString('hex');
  const data3 = Buffer.from([bytes.readUInt8(7), bytes.readUInt8(6)]).toString('hex');
  const data4 = bytes.subarray(8, 10).toString('hex');
  const data5 = bytes.subarray(10, 16).toString('hex');

  return `${data1}-${data2}-${data3}-${data4}-${data5}`;
}

/**
 * Converts a canonical UUID string back into Active Directory's 16-byte mixed-endian `objectGUID`.
 *
 * @param uuid - Canonical UUID string produced by {@link formatAdObjectGuid}.
 * @returns Raw 16-byte mixed-endian buffer ready for {@link escapeLdapBinaryFilter}.
 * @throws {ValidationError} When `uuid` is not a valid UUID string.
 */
export function parseAdObjectGuid(uuid: string): Buffer {
  const match = UUID_PATTERN.exec(uuid.trim());

  if (match === null) {
    throw new ValidationError('Invalid Active Directory objectGUID UUID format');
  }

  const part1 = match[1];
  const part2 = match[2];
  const part3 = match[3];
  const part4 = match[4];
  const part5 = match[5];

  if (
    part1 === undefined ||
    part2 === undefined ||
    part3 === undefined ||
    part4 === undefined ||
    part5 === undefined
  ) {
    throw new ValidationError('Invalid Active Directory objectGUID UUID format');
  }

  const d1 = Buffer.from(part1, 'hex');
  const d2 = Buffer.from(part2, 'hex');
  const d3 = Buffer.from(part3, 'hex');
  const d4 = Buffer.from(part4, 'hex');
  const d5 = Buffer.from(part5, 'hex');

  return Buffer.from([
    d1.readUInt8(3),
    d1.readUInt8(2),
    d1.readUInt8(1),
    d1.readUInt8(0),
    d2.readUInt8(1),
    d2.readUInt8(0),
    d3.readUInt8(1),
    d3.readUInt8(0),
    ...d4,
    ...d5,
  ]);
}

/**
 * Bounded in-memory sliding-window limiter for failed logins against unknown usernames.
 *
 * Protects Active Directory and other directories from being used as account-lockout oracles or
 * unbounded memory growth targets.
 */
export class UnknownUsernameLimiter {
  /** Maximum failures permitted inside the sliding window. */
  readonly #limit: number;

  /** Sliding window length in milliseconds. */
  readonly #windowMs: number;

  /** Maximum number of distinct normalized usernames tracked concurrently. */
  readonly #maxEntries: number;

  /** Injectable clock returning epoch milliseconds. */
  readonly #now: () => number;

  /** Failure timestamp lists keyed by normalized username. */
  readonly #attempts = new Map<string, number[]>();

  /**
   * Creates an unknown-username limiter.
   *
   * @param options - Optional limit, window length, capacity cap, and injectable clock.
   * @throws {ValidationError} When numeric bounds are not positive safe integers.
   */
  public constructor(options: UnknownUsernameLimiterOptions = {}) {
    const limit = options.limit ?? SSO_UNKNOWN_USER_LIMIT;
    const windowSeconds = options.windowSeconds ?? SSO_UNKNOWN_USER_WINDOW_SECONDS;
    const maxEntries = options.maxEntries ?? UNKNOWN_USER_LIMITER_MAX_ENTRIES;

    if (
      !Number.isSafeInteger(limit) ||
      limit <= 0 ||
      !Number.isSafeInteger(windowSeconds) ||
      windowSeconds <= 0 ||
      !Number.isSafeInteger(maxEntries) ||
      maxEntries <= 0
    ) {
      throw new ValidationError('Unknown-username limiter bounds must be positive integers');
    }

    this.#limit = limit;
    this.#windowMs = windowSeconds * 1_000;
    this.#maxEntries = maxEntries;
    this.#now = options.now ?? (() => Date.now());
  }

  /**
   * Number of distinct usernames currently tracked in memory.
   *
   * @returns Current map size.
   */
  public get size(): number {
    return this.#attempts.size;
  }

  /**
   * Reports whether a username is currently blocked inside the sliding window.
   *
   * @param username - Untrusted username submitted on login.
   * @returns True when recent failures meet or exceed the configured limit.
   */
  public isBlocked(username: string): boolean {
    const key = username.trim().toLowerCase();

    if (key.length === 0) {
      return false;
    }

    const active = this.#pruneEntry(key, this.#now());

    return active.length >= this.#limit;
  }

  /**
   * Records a failed login attempt for an unknown username.
   *
   * @param username - Untrusted username submitted on login.
   * @returns Updated blocked state, active count, and retry-after duration in seconds.
   */
  public recordFailure(username: string): UnknownUsernameAttemptResult {
    const key = username.trim().toLowerCase();

    if (key.length === 0) {
      return { blocked: false, count: 0, retryAfterSeconds: 0 };
    }

    const now = this.#now();
    this.#sweepExpired(now);

    if (!this.#attempts.has(key) && this.#attempts.size >= this.#maxEntries) {
      const oldest = this.#attempts.keys().next();

      if (!oldest.done) {
        this.#attempts.delete(oldest.value);
      }
    }

    const active = this.#pruneEntry(key, now);
    active.push(now);
    this.#attempts.set(key, active);

    const blocked = active.length >= this.#limit;
    const oldestTimestamp = active[0] ?? now;
    const retryAfterSeconds = blocked
      ? Math.max(1, Math.ceil((oldestTimestamp + this.#windowMs - now) / 1_000))
      : 0;

    return {
      blocked,
      count: active.length,
      retryAfterSeconds,
    };
  }

  /**
   * Clears recorded failures for a username.
   *
   * @param username - Username to reset.
   */
  public reset(username: string): void {
    const key = username.trim().toLowerCase();

    if (key.length > 0) {
      this.#attempts.delete(key);
    }
  }

  /**
   * Prunes expired timestamps for a single key and removes the key if empty.
   *
   * @param key - Normalized lowercase username.
   * @param now - Current epoch milliseconds.
   * @returns Remaining active timestamps in ascending order.
   */
  #pruneEntry(key: string, now: number): number[] {
    const existing = this.#attempts.get(key);

    if (existing === undefined) {
      return [];
    }

    const cutoff = now - this.#windowMs;
    const active = existing.filter((timestamp) => timestamp > cutoff);

    if (active.length === 0) {
      this.#attempts.delete(key);
    } else if (active.length !== existing.length) {
      this.#attempts.set(key, active);
    }

    return active;
  }

  /**
   * Drops expired timestamps across tracked keys to reclaim memory.
   *
   * @param now - Current epoch milliseconds.
   */
  #sweepExpired(now: number): void {
    const cutoff = now - this.#windowMs;

    for (const [key, timestamps] of this.#attempts) {
      const latest = timestamps[timestamps.length - 1];

      if (latest === undefined || latest <= cutoff) {
        this.#attempts.delete(key);
      }
    }
  }
}

/**
 * Evaluates directory-specific disabled, expired, and locked account flags from an LDAP entry.
 *
 * @param entry - LDAP search entry returned by the directory.
 * @param preset - Directory preset governing which status attributes apply.
 * @param nowMs - Current epoch timestamp in milliseconds (injectable for tests).
 * @returns Disabled/locked booleans and non-sensitive reason codes.
 */
export function parseDirectoryAccountStatus(
  entry: Entry,
  preset: LdapPresetId,
  nowMs = Date.now(),
): DirectoryAccountStatus {
  const reasons: string[] = [];
  let isDisabled = false;
  let isTemporarilyLocked = false;

  if (preset === 'ad') {
    const uacRaw = readSingleString(entry, 'userAccountControl');

    if (uacRaw !== null && /^-?\d+$/u.test(uacRaw)) {
      const uac = Number.parseInt(uacRaw, 10);

      if ((uac & AD_UAC_ACCOUNTDISABLE) !== 0) {
        isDisabled = true;
        reasons.push('account_disabled');
      }

      if ((uac & AD_UAC_LOCKOUT) !== 0) {
        isTemporarilyLocked = true;
        reasons.push('lockout');
      }
    }

    const lockoutRaw = readSingleString(entry, 'lockoutTime');

    if (lockoutRaw !== null && /^\d+$/u.test(lockoutRaw)) {
      if (BigInt(lockoutRaw) > 0n) {
        isTemporarilyLocked = true;
        reasons.push('lockout_time');
      }
    }

    const expiresRaw = readSingleString(entry, 'accountExpires');

    if (expiresRaw !== null && /^\d+$/u.test(expiresRaw)) {
      const expiresFiletime = BigInt(expiresRaw);

      if (expiresFiletime > 0n && expiresFiletime !== AD_NEVER_EXPIRES_FILETIME) {
        const expiresMs = Number(expiresFiletime / 10_000n - AD_FILETIME_EPOCH_OFFSET_MS);

        if (expiresMs <= nowMs) {
          isDisabled = true;
          reasons.push('account_expired');
        }
      }
    }
  } else if (preset === 'openldap') {
    const lockedTime = readSingleString(entry, 'pwdAccountLockedTime');

    if (lockedTime !== null && lockedTime.length > 0) {
      isDisabled = true;
      isTemporarilyLocked = true;
      reasons.push('pwd_account_locked');
    }
  } else if (preset === 'freeipa') {
    const nsLock = readSingleString(entry, 'nsAccountLock');

    if (nsLock !== null && nsLock.toLowerCase() === 'true') {
      isDisabled = true;
      reasons.push('ns_account_lock');
    }
  } else if (preset === 'authentik') {
    const akActive = readSingleString(entry, 'ak-active');

    if (akActive !== null && akActive.toLowerCase() === 'false') {
      isDisabled = true;
      reasons.push('ak_inactive');
    }
  }

  return { isDisabled, isTemporarilyLocked, reasons };
}

/**
 * Looks up an attribute value on an LDAP entry case-insensitively.
 *
 * @param entry - LDAP search entry.
 * @param attributeName - Requested attribute name.
 * @returns Raw attribute value, or `undefined` when absent.
 */
function findEntryAttribute(entry: Entry, attributeName: string): Entry[string] | undefined {
  if (Object.hasOwn(entry, attributeName)) {
    return entry[attributeName];
  }

  const target = attributeName.toLowerCase();

  for (const [key, value] of Object.entries(entry)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }

  return undefined;
}

/**
 * Reads a single trimmed string attribute value from an LDAP entry.
 *
 * @param entry - LDAP search entry.
 * @param attributeName - Requested attribute name.
 * @returns First non-empty string value, or `null` when absent.
 */
function readSingleString(entry: Entry, attributeName: string): string | null {
  const value = findEntryAttribute(entry, attributeName);

  if (typeof value === 'string') {
    const trimmed = value.trim();

    return trimmed.length > 0 ? trimmed : null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string') {
        const trimmed = item.trim();

        if (trimmed.length > 0) {
          return trimmed;
        }
      }
    }
  }

  return null;
}

/**
 * Reads all non-empty string values of a multi-valued LDAP attribute.
 *
 * @param entry - LDAP search entry.
 * @param attributeName - Requested attribute name.
 * @returns Array of trimmed non-empty strings.
 */
function readStringArray(entry: Entry, attributeName: string): string[] {
  const value = findEntryAttribute(entry, attributeName);

  if (typeof value === 'string') {
    const trimmed = value.trim();

    return trimmed.length > 0 ? [trimmed] : [];
  }

  if (!Array.isArray(value)) {
    return [];
  }

  const result: string[] = [];

  for (const item of value) {
    if (typeof item === 'string') {
      const trimmed = item.trim();

      if (trimmed.length > 0) {
        result.push(trimmed);
      }
    }
  }

  return result;
}

/**
 * Reads a raw binary Buffer attribute (such as `objectGUID`, `jpegPhoto`, or `thumbnailPhoto`).
 *
 * @param entry - LDAP search entry.
 * @param attributeName - Requested attribute name.
 * @returns Buffer value, or `null` when absent or empty.
 */
function readSingleBuffer(entry: Entry, attributeName: string): Buffer | null {
  const value = findEntryAttribute(entry, attributeName);

  if (Buffer.isBuffer(value)) {
    return value.length > 0 ? value : null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      if (Buffer.isBuffer(item) && item.length > 0) {
        return item;
      }
    }
  }

  return null;
}

/**
 * Extracts a clean group name from either a full LDAP DN (`CN=Family,OU=Groups,...`) or a plain name.
 *
 * Handles escaped commas (`\,`) inside the leading RDN value without breaking.
 *
 * @param rawValue - Group DN or plain group name from `memberOf` or a group entry's `cn`.
 * @returns Unescaped group name, or `null` if blank or longer than `SSO_GROUP_NAME_MAX_LENGTH`.
 */
function extractGroupName(rawValue: string): string | null {
  const trimmed = rawValue.trim();

  if (trimmed.length === 0) {
    return null;
  }

  const eqIndex = trimmed.indexOf('=');

  if (eqIndex <= 0) {
    return trimmed.length <= SSO_GROUP_NAME_MAX_LENGTH ? trimmed : null;
  }

  const rdnKey = trimmed.slice(0, eqIndex).trim().toLowerCase();

  if (rdnKey !== 'cn' && rdnKey !== 'name' && rdnKey !== 'ou' && rdnKey !== 'uid') {
    return trimmed.length <= SSO_GROUP_NAME_MAX_LENGTH ? trimmed : null;
  }

  let extracted = '';

  for (let index = eqIndex + 1; index < trimmed.length; index += 1) {
    const char = trimmed[index];

    if (char === '\\' && index + 1 < trimmed.length) {
      const next = trimmed[index + 1];

      if (next !== undefined) {
        extracted += next;
      }
      index += 1;
      continue;
    }

    if (char === ',') {
      break;
    }

    if (char !== undefined) {
      extracted += char;
    }
  }

  const clean = extracted.trim();

  return clean.length > 0 && clean.length <= SSO_GROUP_NAME_MAX_LENGTH ? clean : null;
}

/**
 * Validates that an LDAP URL matches the configured encrypted transport mode with no userinfo.
 *
 * Plaintext `ldap://` without StartTLS is structurally impossible because `security` only accepts
 * `'ldaps'` or `'starttls'`.
 *
 * @param config - Runtime LDAP configuration.
 * @returns Parsed server URL.
 * @throws {ValidationError} When the URL is malformed, carries credentials, or mismatches `security`.
 */
function assertLdapTransport(config: LdapRuntimeConfig): URL {
  let parsed: URL;

  try {
    parsed = new URL(config.serverUrl);
  } catch (error: unknown) {
    throw new ValidationError('Invalid LDAP server URL', {
      cause: error,
      details: { reason: 'invalid_ldap_url' },
    });
  }

  if (parsed.hostname.length === 0 || parsed.username !== '' || parsed.password !== '') {
    throw new ValidationError('LDAP server URL must have a host and no embedded credentials', {
      details: { reason: 'invalid_ldap_url' },
    });
  }

  const expectedProtocol = config.security === 'ldaps' ? 'ldaps:' : 'ldap:';

  if (parsed.protocol !== expectedProtocol) {
    throw new ValidationError(
      config.security === 'ldaps'
        ? 'LDAPS mode requires an ldaps:// server URL'
        : 'StartTLS mode requires an ldap:// server URL',
      { details: { reason: 'ldap_transport_mismatch', security: config.security } },
    );
  }

  return parsed;
}

/**
 * Rejects empty or whitespace-only passwords before any LDAP connection or bind is attempted.
 *
 * Many LDAP directories treat a bind with a DN and empty password as a successful anonymous bind.
 *
 * @param password - Candidate bind password.
 * @param kind - `'service'` for bind account password, `'user'` for user login password.
 * @throws {ValidationError} When the service bind password is blank.
 * @throws {AuthenticationError} When a user password is blank.
 */
function assertNonEmptyPassword(password: string, kind: 'service' | 'user'): void {
  if (password.trim().length > 0) {
    return;
  }

  if (kind === 'service') {
    throw new ValidationError('LDAP service bind password cannot be empty', {
      details: { reason: 'empty_bind_password' },
    });
  }

  throw new AuthenticationError('Password cannot be empty', {
    details: { reason: 'invalid_credentials' },
  });
}

/**
 * Strips secrets and truncates LDAP error messages before surfacing diagnostics.
 *
 * @param error - Unknown caught error value.
 * @param bindPassword - Service bind password to scrub if echoed by a server or library.
 * @returns Short sanitized error message.
 */
function sanitizeLdapError(error: unknown, bindPassword: string): string {
  let message = errorMessage(error, MAX_ERROR_MESSAGE_LENGTH);

  if (bindPassword.length > 0) {
    message = message.replaceAll(bindPassword, '[redacted]');
  }

  return message.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

/**
 * Default client factory constructing a hardened `ldapts.Client` with optional cert capture.
 *
 * @param options - `ldapts` client options built with verified TLS settings.
 * @param onPeerCertificate - Optional observer invoked with the peer leaf certificate.
 * @returns Live `ldapts.Client`.
 */
function defaultLdapClientFactory(
  options: ClientOptions,
  onPeerCertificate?: (cert: X509Certificate) => void,
): LdapClientLike {
  if (onPeerCertificate === undefined) {
    return new Client({
      ...options,
      strictDN: true,
      autoRebind: false,
    });
  }

  const notifyPeer = onPeerCertificate;

  /**
   * Opens a verified TLS socket using `tls.connect` and reports its leaf certificate.
   *
   * @param options - TLS connection options.
   * @param secureConnectListener - Optional listener for `secureConnect`.
   * @returns Connected TLS socket.
   */
  function createSecureConnection(
    options: ConnectionOptions,
    secureConnectListener?: () => void,
  ): TLSSocket;
  function createSecureConnection(
    port: number,
    host?: string,
    options?: ConnectionOptions,
    secureConnectListener?: () => void,
  ): TLSSocket;
  function createSecureConnection(
    port: number,
    options?: ConnectionOptions,
    secureConnectListener?: () => void,
  ): TLSSocket;
  function createSecureConnection(
    first: number | ConnectionOptions,
    second?: string | ConnectionOptions | (() => void),
    third?: ConnectionOptions | (() => void),
    fourth?: () => void,
  ): TLSSocket {
    let socket: TLSSocket;

    if (typeof first === 'number') {
      if (typeof second === 'string') {
        const opts = typeof third === 'function' ? undefined : third;
        const listener = typeof third === 'function' ? third : fourth;
        socket = tlsConnect(first, second, opts, listener);
      } else {
        const opts = typeof second === 'function' ? undefined : second;
        const listener =
          typeof second === 'function' ? second : typeof third === 'function' ? third : undefined;
        socket = tlsConnect(first, opts, listener);
      }
    } else {
      socket = tlsConnect(first, typeof second === 'function' ? second : undefined);
    }

    /** Captures the peer leaf certificate once the TLS handshake completes. */
    const handleSecureConnect = (): void => {
      const peerCert = socket.getPeerX509Certificate();

      if (peerCert !== undefined) {
        notifyPeer(peerCert);
      }
    };

    socket.once('secureConnect', handleSecureConnect);

    return socket;
  }

  return new Client({
    ...options,
    strictDN: true,
    autoRebind: false,
    createSecureConnection,
  });
}

/**
 * Extracts the list of LDAP attributes requested for user searches.
 *
 * @param config - Runtime LDAP config.
 * @param preset - Resolved directory preset metadata.
 * @returns Deduplicated user attributes and explicit binary buffer attributes.
 */
function buildUserSearchAttributes(
  config: LdapRuntimeConfig,
  preset: LdapPreset,
): {
  readonly attributes: string[];
  readonly explicitBufferAttributes: string[];
} {
  const attrs = new Set<string>([
    config.attributes.externalId,
    config.attributes.username,
    config.attributes.email,
    config.attributes.displayName,
    config.attributes.groups,
    ...preset.statusAttributes,
  ]);
  const bufferAttrs = new Set<string>();

  if (preset.binaryExternalId) {
    bufferAttrs.add(config.attributes.externalId);
  }

  if (config.attributes.avatar !== null && config.attributes.avatar.trim().length > 0) {
    attrs.add(config.attributes.avatar);
    bufferAttrs.add(config.attributes.avatar);
  }

  return {
    attributes: [...attrs],
    explicitBufferAttributes: [...bufferAttrs],
  };
}

/**
 * Builds the exact LDAP search filter locating one user inside `config.userFilter`.
 *
 * @param config - Runtime LDAP config.
 * @param preset - Resolved directory preset metadata.
 * @param lookup - Lookup selector (`externalId` or `username`).
 * @returns Safe RFC 4515 filter string.
 */
function buildUserLookupFilter(
  config: LdapRuntimeConfig,
  preset: LdapPreset,
  lookup: LdapUserLookup,
): string {
  if (lookup.by === 'externalId') {
    const escapedId = preset.binaryExternalId
      ? escapeLdapBinaryFilter(parseAdObjectGuid(lookup.value))
      : escapeLdapFilterValue(lookup.value);

    return `(&${config.userFilter}(${config.attributes.externalId}=${escapedId}))`;
  }

  return `(&${config.userFilter}(${config.attributes.username}=${escapeLdapFilterValue(lookup.value)}))`;
}

/**
 * Service performing hardened LDAP connection tests, previews, user sync reads, and credential binds.
 */
export class LdapClientService {
  /** Factory creating isolated LDAP connections (never shared between service and user binds). */
  readonly #clientFactory: LdapClientFactory;

  /** TCP connect timeout in milliseconds. */
  readonly #connectTimeoutMs: number;

  /** Operation timeout in milliseconds. */
  readonly #timeoutMs: number;

  /** Injectable clock returning epoch milliseconds. */
  readonly #now: () => number;

  /**
   * Creates an LDAP client service.
   *
   * @param options - Optional client factory, timeouts, and clock.
   */
  public constructor(options: LdapClientServiceOptions = {}) {
    this.#clientFactory = options.clientFactory ?? defaultLdapClientFactory;
    this.#connectTimeoutMs = options.connectTimeoutMs ?? LDAP_DEFAULT_CONNECT_TIMEOUT_MS;
    this.#timeoutMs = options.timeoutMs ?? LDAP_DEFAULT_TIMEOUT_MS;
    this.#now = options.now ?? (() => Date.now());
  }

  /**
   * Verifies a user's directory credentials using strictly separate service and user connections.
   *
   * Rejects empty/whitespace passwords before opening any socket. Searches via the service account
   * using escaped RFC 4515 filters, closes that connection, and binds on a fresh second connection
   * with the DN returned by the server. Account disabled/locked status is inspected and returned
   * only after a valid user bind.
   *
   * @param config - Runtime LDAP configuration.
   * @param lookup - Stable external ID or untrusted login username.
   * @param password - Plaintext password supplied by the user.
   * @returns Verified directory user (with status flags) or generic `invalid_credentials`.
   * @throws {ValidationError} When transport config or service bind password is invalid.
   * @throws {AuthenticationError} When the user password is empty or whitespace-only.
   * @throws {UpstreamError} When the directory is unreachable or TLS/StartTLS fails.
   */
  public async verifyUserCredentials(
    config: LdapRuntimeConfig,
    lookup: LdapUserLookup,
    password: string,
  ): Promise<LdapCredentialCheckResult> {
    assertNonEmptyPassword(password, 'user');
    assertNonEmptyPassword(config.bindPassword, 'service');
    const parsedUrl = assertLdapTransport(config);
    const preset = LDAP_PRESETS[config.preset];
    const searchBase = config.userSearchBase ?? config.baseDn;
    const { attributes, explicitBufferAttributes } = buildUserSearchAttributes(config, preset);
    const filter = buildUserLookupFilter(config, preset, lookup);

    let entry: Entry | undefined;
    let nestedGroups: string[] | null = null;
    const serviceClient = await this.#openSecureClient(config, parsedUrl);

    try {
      await serviceClient.bind(config.bindDn, config.bindPassword);
      const result = await serviceClient.search(searchBase, {
        scope: 'sub',
        filter,
        attributes,
        explicitBufferAttributes,
        derefAliases: 'never',
        sizeLimit: 2,
        timeLimit: Math.max(1, Math.ceil(this.#timeoutMs / 1_000)),
        paged: { pageSize: LDAP_PAGE_SIZE },
      });

      if (result.searchEntries.length !== 1) {
        return { ok: false, reason: 'invalid_credentials' };
      }

      entry = result.searchEntries[0];

      if (entry !== undefined && this.#shouldUseNestedGroups(config, preset)) {
        nestedGroups = await this.#searchNestedGroups(serviceClient, config, preset, entry.dn);
      }
    } catch (error: unknown) {
      if (error instanceof ValidationError) {
        throw error;
      }

      throw new UpstreamError('LDAP directory lookup failed', {
        cause: error,
        details: { reason: 'provider_unreachable' },
      });
    } finally {
      await this.#safeUnbind(serviceClient);
    }

    if (entry === undefined || entry.dn.length === 0) {
      return { ok: false, reason: 'invalid_credentials' };
    }

    const userClient = await this.#openSecureClient(config, parsedUrl);

    try {
      await userClient.bind(entry.dn, password);
    } catch (error: unknown) {
      if (error instanceof InvalidCredentialsError) {
        return { ok: false, reason: 'invalid_credentials' };
      }

      throw new UpstreamError('LDAP credential verification failed', {
        cause: error,
        details: { reason: 'provider_unreachable' },
      });
    } finally {
      await this.#safeUnbind(userClient);
    }

    return {
      ok: true,
      user: this.#mapUserEntry(entry, config, preset, nestedGroups),
    };
  }

  /**
   * Looks up a single directory user by immutable external id using an escaped targeted filter.
   *
   * Supports Active Directory binary `objectGUID` byte escaping via {@link parseAdObjectGuid} and
   * {@link escapeLdapBinaryFilter} without scanning the entire directory.
   *
   * @param config - Runtime LDAP configuration.
   * @param externalId - Stable external identifier (`objectGUID` UUID for AD or string ID).
   * @returns Mapped directory user, or `null` when missing or ambiguous.
   * @throws {ValidationError} When transport config, bind password, or AD GUID format is invalid.
   * @throws {UpstreamError} When TLS, bind, or search fails.
   */
  public async lookupDirectoryUserByExternalId(
    config: LdapRuntimeConfig,
    externalId: string,
  ): Promise<LdapDirectoryUser | null> {
    assertNonEmptyPassword(config.bindPassword, 'service');
    const parsedUrl = assertLdapTransport(config);
    const preset = LDAP_PRESETS[config.preset];
    const searchBase = config.userSearchBase ?? config.baseDn;
    const { attributes, explicitBufferAttributes } = buildUserSearchAttributes(config, preset);
    const filter = buildUserLookupFilter(config, preset, { by: 'externalId', value: externalId });
    const client = await this.#openSecureClient(config, parsedUrl);

    try {
      await client.bind(config.bindDn, config.bindPassword);
      const result = await client.search(searchBase, {
        scope: 'sub',
        filter,
        attributes,
        explicitBufferAttributes,
        derefAliases: 'never',
        sizeLimit: 2,
        timeLimit: Math.max(1, Math.ceil(this.#timeoutMs / 1_000)),
        paged: { pageSize: LDAP_PAGE_SIZE },
      });

      if (result.searchEntries.length !== 1) {
        return null;
      }

      const entry = result.searchEntries[0];

      if (entry === undefined) {
        return null;
      }

      const nestedGroups = this.#shouldUseNestedGroups(config, preset)
        ? await this.#searchNestedGroups(client, config, preset, entry.dn)
        : null;

      return this.#mapUserEntry(entry, config, preset, nestedGroups);
    } catch (error: unknown) {
      if (error instanceof ValidationError) {
        throw error;
      }

      throw new UpstreamError('LDAP directory lookup failed', {
        cause: error,
        details: { reason: 'provider_unreachable' },
      });
    } finally {
      await this.#safeUnbind(client);
    }
  }

  /**
   * Lists directory users matching `config.userFilter` using paged search.
   *
   * Any search error throws `UpstreamError` so directory sync never treats a failed search as an
   * empty directory.
   *
   * @param config - Runtime LDAP configuration.
   * @param options - Optional search limit (defaults to unlimited paged scan).
   * @param options.sizeLimit - Optional maximum number of user entries to fetch.
   * @returns Mapped directory user entries.
   * @throws {ValidationError} When transport config or service bind password is invalid.
   * @throws {UpstreamError} When TLS, bind, or paged search fails.
   */
  public async listDirectoryUsers(
    config: LdapRuntimeConfig,
    options: { readonly sizeLimit?: number } = {},
  ): Promise<LdapDirectoryUser[]> {
    assertNonEmptyPassword(config.bindPassword, 'service');
    const parsedUrl = assertLdapTransport(config);
    const preset = LDAP_PRESETS[config.preset];
    const searchBase = config.userSearchBase ?? config.baseDn;
    const { attributes, explicitBufferAttributes } = buildUserSearchAttributes(config, preset);
    const client = await this.#openSecureClient(config, parsedUrl);

    try {
      await client.bind(config.bindDn, config.bindPassword);
      const result = await client.search(searchBase, {
        scope: 'sub',
        filter: config.userFilter,
        attributes,
        explicitBufferAttributes,
        derefAliases: 'never',
        ...(options.sizeLimit !== undefined ? { sizeLimit: options.sizeLimit } : {}),
        timeLimit: Math.max(1, Math.ceil(this.#timeoutMs / 1_000)),
        paged: { pageSize: LDAP_PAGE_SIZE },
      });

      const useNested = this.#shouldUseNestedGroups(config, preset);
      const nestedByDn = useNested
        ? await this.#searchAllNestedGroups(client, config, preset, result.searchEntries)
        : null;

      const users: LdapDirectoryUser[] = [];

      for (const entry of result.searchEntries) {
        const externalId = this.#readExternalId(entry, config, preset);

        if (externalId === null) {
          continue;
        }

        const nested = nestedByDn?.get(entry.dn) ?? null;
        users.push(this.#mapUserEntry(entry, config, preset, nested));
      }

      return users;
    } catch (error: unknown) {
      if (error instanceof ValidationError) {
        throw error;
      }

      throw new UpstreamError('LDAP directory user listing failed', {
        cause: error,
        details: { reason: 'provider_unreachable' },
      });
    } finally {
      await this.#safeUnbind(client);
    }
  }

  /**
   * Tests encrypted transport, service bind, and base DN readability for Wizard Step 2.
   *
   * @param config - Candidate LDAP configuration.
   * @returns Structured connection test diagnostic including latency and certificate metadata.
   */
  public async testBind(config: LdapRuntimeConfig): Promise<SsoTestConnectionResponse> {
    const startMs = performance.now();
    let certificate: CaCertificateInfo | null = null;
    let client: LdapClientLike | undefined;

    try {
      assertNonEmptyPassword(config.bindPassword, 'service');
      const parsedUrl = assertLdapTransport(config);
      client = await this.#openSecureClient(config, parsedUrl, (cert) => {
        certificate ??= certificateInfoFromX509(cert);
      });

      await client.bind(config.bindDn, config.bindPassword);

      const baseCheck = await client.search(config.baseDn, {
        scope: 'base',
        filter: '(objectClass=*)',
        attributes: ['objectClass'],
        derefAliases: 'never',
        timeLimit: Math.max(1, Math.ceil(this.#timeoutMs / 1_000)),
      });

      const baseDnFound = baseCheck.searchEntries.length > 0;
      const userSearchBase = config.userSearchBase ?? config.baseDn;
      const countCheck = await client.search(userSearchBase, {
        scope: 'sub',
        filter: config.userFilter,
        attributes: [config.attributes.username],
        derefAliases: 'never',
        sizeLimit: 100,
        timeLimit: Math.max(1, Math.ceil(this.#timeoutMs / 1_000)),
        paged: { pageSize: 100 },
      });

      return {
        ok: baseDnFound,
        kind: 'ldap',
        latencyMs: Math.max(0, Math.round(performance.now() - startMs)),
        ldap: {
          bindSucceeded: true,
          security: config.security,
          baseDnFound,
          userCountEstimate: countCheck.searchEntries.length,
          certificate,
        },
        error: baseDnFound ? null : 'Base DN returned no directory entry',
      };
    } catch (error: unknown) {
      return {
        ok: false,
        kind: 'ldap',
        latencyMs: Math.max(0, Math.round(performance.now() - startMs)),
        ldap: null,
        error: sanitizeLdapError(error, config.bindPassword),
      };
    } finally {
      if (client !== undefined) {
        await this.#safeUnbind(client);
      }
    }
  }

  /**
   * Lists sample OUs, mapped users, and detected groups with member counts for Wizard Step 3.
   *
   * @param config - Candidate LDAP configuration.
   * @param limit - Maximum sample users to return (clamped to 1..50, defaults to 25).
   * @returns Preview payload suitable for `POST /api/v1/sso/ldap/preview`.
   * @throws {ValidationError} When transport config or service bind password is invalid.
   * @throws {UpstreamError} When the LDAP server fails or times out.
   */
  public async previewDirectory(
    config: LdapRuntimeConfig,
    limit = 25,
  ): Promise<SsoLdapPreviewResponse> {
    assertNonEmptyPassword(config.bindPassword, 'service');
    const parsedUrl = assertLdapTransport(config);
    const preset = LDAP_PRESETS[config.preset];
    const safeLimit = Math.min(PREVIEW_MAX_LIMIT, Math.max(1, Math.floor(limit)));
    const userSearchBase = config.userSearchBase ?? config.baseDn;
    const groupSearchBase = config.groupSearchBase ?? config.baseDn;
    const timeLimit = Math.max(1, Math.ceil(this.#timeoutMs / 1_000));
    const { attributes, explicitBufferAttributes } = buildUserSearchAttributes(config, preset);
    const client = await this.#openSecureClient(config, parsedUrl);

    try {
      await client.bind(config.bindDn, config.bindPassword);

      const [ouResult, userResult, groupResult] = await Promise.all([
        client.search(config.baseDn, {
          scope: 'sub',
          filter: '(objectClass=organizationalUnit)',
          attributes: ['ou', 'name'],
          derefAliases: 'never',
          sizeLimit: PREVIEW_MAX_OUS,
          timeLimit,
          paged: { pageSize: PREVIEW_MAX_OUS },
        }),
        client.search(userSearchBase, {
          scope: 'sub',
          filter: config.userFilter,
          attributes,
          explicitBufferAttributes,
          derefAliases: 'never',
          sizeLimit: safeLimit + 1,
          timeLimit,
          paged: { pageSize: Math.min(LDAP_PAGE_SIZE, safeLimit + 1) },
        }),
        client.search(groupSearchBase, {
          scope: 'sub',
          filter: config.groupFilter,
          attributes: ['cn', 'name', preset.memberAttribute],
          derefAliases: 'never',
          sizeLimit: 200,
          timeLimit,
          paged: { pageSize: 200 },
        }),
      ]);

      const ous: SsoLdapOuEntry[] = ouResult.searchEntries.map((entry) => ({
        dn: entry.dn,
        name:
          readSingleString(entry, 'ou') ??
          readSingleString(entry, 'name') ??
          extractGroupName(entry.dn) ??
          entry.dn,
        userCount: null,
      }));

      const truncated = userResult.searchEntries.length > safeLimit;
      const sampleEntries = userResult.searchEntries.slice(0, safeLimit);
      const users: SsoLdapPreviewUser[] = [];
      const groupCounts = new Map<string, number>();

      for (const groupEntry of groupResult.searchEntries) {
        const groupName =
          readSingleString(groupEntry, 'cn') ??
          readSingleString(groupEntry, 'name') ??
          extractGroupName(groupEntry.dn);

        if (groupName === null) {
          continue;
        }

        const members = readStringArray(groupEntry, preset.memberAttribute);
        const existing = groupCounts.get(groupName) ?? 0;
        groupCounts.set(groupName, Math.max(existing, members.length));
      }

      for (const entry of sampleEntries) {
        const mapped = this.#mapUserEntry(entry, config, preset, null);
        users.push({
          dn: mapped.dn,
          externalId: mapped.externalId,
          username: mapped.username,
          email: mapped.email,
          displayName: mapped.displayName,
          groups: [...mapped.groups],
          isDisabled: mapped.isDisabled,
        });

        for (const groupName of mapped.groups) {
          if (!groupCounts.has(groupName)) {
            groupCounts.set(groupName, 0);
          }
        }
      }

      const detectedGroups: SsoKnownGroup[] = [...groupCounts.entries()]
        .map(([name, memberCount]) => ({ name, memberCount, lastSeenAt: null }))
        .sort(
          (left, right) =>
            right.memberCount - left.memberCount || left.name.localeCompare(right.name),
        );

      return {
        ous,
        users,
        detectedGroups,
        totalUsersEstimate: truncated ? null : users.length,
        truncated,
      };
    } catch (error: unknown) {
      if (error instanceof ValidationError) {
        throw error;
      }

      throw new UpstreamError('LDAP directory preview failed', {
        cause: error,
        details: { reason: 'provider_unreachable' },
      });
    } finally {
      await this.#safeUnbind(client);
    }
  }

  /**
   * Opens a fresh LDAP connection and enforces LDAPS or mandatory StartTLS before returning.
   *
   * @param config - Runtime LDAP config.
   * @param parsedUrl - Pre-validated LDAP server URL.
   * @param onPeerCertificate - Optional observer for peer certificate metadata.
   * @returns Encrypted client connection ready for `bind`.
   * @throws {UpstreamError} When StartTLS negotiation fails.
   */
  async #openSecureClient(
    config: LdapRuntimeConfig,
    parsedUrl: URL,
    onPeerCertificate?: (cert: X509Certificate) => void,
  ): Promise<LdapClientLike> {
    const tlsOptions = buildTlsOptions(config.customCaPem, parsedUrl.hostname);
    const client = this.#clientFactory(
      {
        url: config.serverUrl,
        timeout: this.#timeoutMs,
        connectTimeout: this.#connectTimeoutMs,
        tlsOptions,
        strictDN: true,
        autoRebind: false,
      },
      onPeerCertificate,
    );

    if (config.security === 'starttls') {
      try {
        await client.startTLS(tlsOptions);
      } catch (error: unknown) {
        await this.#safeUnbind(client);
        throw new UpstreamError('LDAP StartTLS upgrade failed', {
          cause: error,
          details: { reason: 'provider_unreachable' },
        });
      }
    }

    return client;
  }

  /**
   * Reports whether nested group matching should run for the given config and preset.
   *
   * @param config - Runtime LDAP config.
   * @param preset - Resolved preset metadata.
   * @returns True when nested groups are enabled and the preset provides a matching-rule OID.
   */
  #shouldUseNestedGroups(config: LdapRuntimeConfig, preset: LdapPreset): boolean {
    return (config.nestedGroups ?? preset.nestedGroups) && preset.nestedGroupOid !== null;
  }

  /**
   * Resolves transitive nested group memberships for one user via AD's matching-rule OID.
   *
   * @param client - Bound service LDAP client.
   * @param config - Runtime LDAP config.
   * @param preset - Preset metadata (with `nestedGroupOid`).
   * @param userDn - Server-returned user DN (escaped strictly for RFC 4515 filter value context).
   * @returns Deduplicated list of direct and nested group names.
   */
  async #searchNestedGroups(
    client: LdapClientLike,
    config: LdapRuntimeConfig,
    preset: LdapPreset,
    userDn: string,
  ): Promise<string[]> {
    const oid = preset.nestedGroupOid ?? AD_NESTED_GROUP_OID;
    const groupSearchBase = config.groupSearchBase ?? config.baseDn;
    const filter = `(&${config.groupFilter}(${preset.memberAttribute}:${oid}:=${escapeLdapFilterValue(userDn)}))`;
    const result = await client.search(groupSearchBase, {
      scope: 'sub',
      filter,
      attributes: ['cn', 'name'],
      derefAliases: 'never',
      timeLimit: Math.max(1, Math.ceil(this.#timeoutMs / 1_000)),
      paged: { pageSize: LDAP_PAGE_SIZE },
    });

    const groups = new Set<string>();

    for (const groupEntry of result.searchEntries) {
      const name =
        readSingleString(groupEntry, 'cn') ??
        readSingleString(groupEntry, 'name') ??
        extractGroupName(groupEntry.dn);

      if (name !== null) {
        groups.add(name);
      }
    }

    return [...groups];
  }

  /**
   * Resolves transitive nested group memberships across a batch of listed user entries.
   *
   * @param client - Bound service LDAP client.
   * @param config - Runtime LDAP config.
   * @param preset - Preset metadata.
   * @param entries - User entries whose DNs should be checked.
   * @returns Map from user DN to resolved nested group names.
   */
  async #searchAllNestedGroups(
    client: LdapClientLike,
    config: LdapRuntimeConfig,
    preset: LdapPreset,
    entries: readonly Entry[],
  ): Promise<Map<string, string[]>> {
    const resolved = await Promise.all(
      entries.map(async (entry): Promise<readonly [string, string[]]> => {
        const groups = await this.#searchNestedGroups(client, config, preset, entry.dn);

        return [entry.dn, groups];
      }),
    );

    return new Map(resolved);
  }

  /**
   * Extracts the stable external identifier for a directory entry.
   *
   * @param entry - LDAP search entry.
   * @param config - Runtime LDAP config.
   * @param preset - Preset metadata.
   * @returns Canonical UUID string (for binary AD `objectGUID`), string ID, or `null` when missing.
   */
  #readExternalId(entry: Entry, config: LdapRuntimeConfig, preset: LdapPreset): string | null {
    if (preset.binaryExternalId) {
      const buffer = readSingleBuffer(entry, config.attributes.externalId);

      if (buffer !== null && buffer.length === 16) {
        return formatAdObjectGuid(buffer);
      }
    }

    return readSingleString(entry, config.attributes.externalId);
  }

  /**
   * Maps a raw `ldapts` entry to a normalized {@link LdapDirectoryUser}.
   *
   * @param entry - LDAP search entry returned by the server.
   * @param config - Runtime LDAP config.
   * @param preset - Resolved preset metadata.
   * @param nestedGroups - Optional resolved nested groups overriding direct `memberOf` parsing.
   * @returns Mapped directory user with validated avatar and status flags.
   */
  #mapUserEntry(
    entry: Entry,
    config: LdapRuntimeConfig,
    preset: LdapPreset,
    nestedGroups: readonly string[] | null,
  ): LdapDirectoryUser {
    const externalId = this.#readExternalId(entry, config, preset) ?? '';
    const status = parseDirectoryAccountStatus(entry, config.preset, this.#now());
    const groupSet = new Set<string>();

    if (nestedGroups !== null) {
      for (const groupName of nestedGroups) {
        groupSet.add(groupName);
      }
    }

    for (const rawGroup of readStringArray(entry, config.attributes.groups)) {
      const groupName = extractGroupName(rawGroup);

      if (groupName !== null) {
        groupSet.add(groupName);
      }
    }

    let avatar: ValidatedLdapAvatar | null = null;

    if (config.attributes.avatar !== null && config.attributes.avatar.trim().length > 0) {
      const rawAvatar = readSingleBuffer(entry, config.attributes.avatar);

      if (rawAvatar !== null) {
        avatar = validateLdapAvatar(rawAvatar);
      }
    }

    return {
      dn: entry.dn,
      externalId,
      username: readSingleString(entry, config.attributes.username),
      email: readSingleString(entry, config.attributes.email),
      displayName: readSingleString(entry, config.attributes.displayName),
      groups: [...groupSet],
      isDisabled: status.isDisabled,
      isTemporarilyLocked: status.isTemporarilyLocked,
      statusReasons: status.reasons,
      avatar,
    };
  }

  /**
   * Best-effort unbind that swallows disconnect errors so primary outcomes are never masked.
   *
   * @param client - Client connection to close.
   */
  async #safeUnbind(client: LdapClientLike): Promise<void> {
    try {
      await client.unbind();
    } catch {
      // Closing a failed or already-dropped socket must not replace the original error.
    }
  }
}
