/**
 * Background SSO health monitoring, outage enforcement (D8), LDAP directory synchronization,
 * periodic OIDC refresh-token checks, and stored provider configuration sealing helpers.
 *
 * Every background runner enforces a single-flight guard and unrefs its timers so API shutdown
 * is never blocked. Provider errors never deactivate accounts or leak secrets, passwords, or
 * raw tokens into logs, health samples, or audit entries.
 */
import { and, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';

import { newTraceId } from '@nebulahome/bus';
import {
  caCertificateInfoSchema,
  ConfigurationError,
  errorMessage,
  ldapAttributeMappingSchema,
  ldapPresetIdSchema,
  ldapSecurityModeSchema,
  SSO_CUSTOM_CA_MAX_BYTES,
  SSO_HEALTH_BUCKET_SECONDS,
  SSO_HEALTH_RETENTION_HOURS,
  SSO_PROBE_INTERVAL_SECONDS,
  SSO_SYNC_INTERVAL_SECONDS,
  SSO_UNREACHABLE_GRACE_SECONDS,
  ValidationError,
  type CaCertificateInfo,
  type SsoHealthStatus,
  type SsoLastSyncResult,
  type SsoProviderConfig,
  type SsoProviderConfigInput,
} from '@nebulahome/contracts';
import { isSealed, openSecret, schema, sealSecret, type Database } from '@nebulahome/db';

/* eslint-disable-next-line no-restricted-imports -- Node ESM runtime and unit vitest do not resolve @/ in apps/api */
import type { ApiContext } from '../../context.js';
import { deactivateUser, reactivateUser, type UserLifecycleContext } from '../user-lifecycle.js';

import {
  evaluateGroupAccess,
  loadRolesById,
  narrowIdentityStatus,
  upsertSeenGroups,
} from './access.js';
import { parseCustomCaPem } from './crypto.js';
import type { LdapClientService, LdapDirectoryUser, LdapRuntimeConfig } from './ldap.js';
import type { OidcClientService, OidcRuntimeConfig } from './oidc.js';
import {
  loadAccessGroupRules,
  loadRoleMappingRules,
  loadSsoProvider,
  provisionOrQueueIdentity,
  syncLinkedUserProfile,
} from './provisioning.js';

/** Default startup delay before the first background LDAP directory sync, in milliseconds. */
const DEFAULT_SYNC_STARTUP_DELAY_MS = 10_000;

/** Maximum sanitized error text length persisted in health buckets and sync summaries. */
const MAX_SANITIZED_ERROR_LENGTH = 240;

/** Sealed value schema accepted inside stored `auth.sso_providers.config`. */
const storedSealedValueSchema = z.strictObject({
  $sealed: z.string().min(1),
});

/** Stored OIDC configuration inside `auth.sso_providers.config`. */
export const storedOidcConfigSchema = z.strictObject({
  kind: z.literal('oidc'),
  issuer: z.string().min(1),
  clientId: z.string().min(1),
  clientSecret: storedSealedValueSchema.nullable().default(null),
  scopes: z.array(z.string().min(1)).min(1),
  groupsClaim: z.string().min(1).default('groups'),
  usernameClaim: z.string().min(1).default('preferred_username'),
  emailClaim: z.string().min(1).default('email'),
  displayNameClaim: z.string().min(1).default('name'),
  customCaPem: z.string().max(SSO_CUSTOM_CA_MAX_BYTES).nullable().default(null),
  customCaInfo: caCertificateInfoSchema.nullable().default(null),
  allowInsecureHttp: z.boolean().default(false),
  isGoogleProvider: z.boolean().default(false),
  pkceMethod: z.literal('S256').default('S256'),
});

/** Stored OIDC provider configuration. */
export type StoredOidcConfig = z.output<typeof storedOidcConfigSchema>;

/** Stored LDAP configuration inside `auth.sso_providers.config`. */
export const storedLdapConfigSchema = z.strictObject({
  kind: z.literal('ldap'),
  preset: ldapPresetIdSchema,
  serverUrl: z.string().min(1),
  security: ldapSecurityModeSchema,
  bindDn: z.string().min(1),
  bindPassword: storedSealedValueSchema.nullable().default(null),
  baseDn: z.string().min(1),
  userSearchBase: z.string().nullable().default(null),
  groupSearchBase: z.string().nullable().default(null),
  userFilter: z.string().min(1),
  groupFilter: z.string().min(1),
  nestedGroups: z.boolean().default(false),
  attributes: ldapAttributeMappingSchema,
  customCaPem: z.string().max(SSO_CUSTOM_CA_MAX_BYTES).nullable().default(null),
  customCaInfo: caCertificateInfoSchema.nullable().default(null),
  hint: z.string().nullable().default(null),
});

/** Stored LDAP provider configuration. */
export type StoredLdapConfig = z.output<typeof storedLdapConfigSchema>;

/** Discriminated union of stored provider configurations. */
export const storedProviderConfigSchema = z.discriminatedUnion('kind', [
  storedOidcConfigSchema,
  storedLdapConfigSchema,
]);

/** Stored provider configuration read from `auth.sso_providers.config`. */
export type StoredProviderConfig = z.output<typeof storedProviderConfigSchema>;

/** Default OIDC scopes stored when the caller omits `scopes`. */
const DEFAULT_STORED_OIDC_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const;

/** Collaborators required by {@link SsoHealthMonitor}. */
export type SsoHealthMonitorOptions = Pick<
  ApiContext,
  'db' | 'authenticator' | 'reauth' | 'wsRegistry' | 'audit' | 'logger' | 'secretsKey' | 'now'
> & {
  /** OIDC protocol engine used for discovery health probes. */
  readonly oidc: Pick<OidcClientService, 'testConnection'>;

  /** LDAP protocol engine used for bind health probes. */
  readonly ldap: Pick<LdapClientService, 'testBind'>;

  /** Optional probe interval override in milliseconds (defaults to 60s). */
  readonly probeIntervalMs?: number;
};

/** Collaborators required by {@link SsoDirectorySync}. */
export type SsoDirectorySyncOptions = UserLifecycleContext &
  Pick<ApiContext, 'secretsKey'> & {
    /** LDAP protocol engine used to list directory users and groups. */
    readonly ldap: Pick<LdapClientService, 'listDirectoryUsers'>;

    /** Optional sync interval override in milliseconds (defaults to 15m). */
    readonly intervalMs?: number;

    /** Optional startup delay override in milliseconds (defaults to 10s). */
    readonly startupDelayMs?: number;
  };

/** Collaborators required by {@link SsoOidcCheck}. */
export type SsoOidcCheckOptions = Pick<
  ApiContext,
  'db' | 'authenticator' | 'reauth' | 'wsRegistry' | 'audit' | 'logger' | 'secretsKey' | 'now'
> & {
  /** OIDC protocol engine used to verify stored refresh tokens. */
  readonly oidc: Pick<OidcClientService, 'verifyRefreshToken'>;

  /** Optional check interval override in milliseconds (defaults to 15m). */
  readonly intervalMs?: number;
};

/** Input accepted by {@link recordHealthSample}. */
export type HealthSampleInput = {
  /** True when the probe succeeded. */
  readonly ok: boolean;

  /** Measured probe latency in milliseconds, or `null` when unavailable. */
  readonly latencyMs: number | null;

  /** Optional sanitized error description when `ok === false`. */
  readonly error: string | null;

  /** Timestamp of the probe (defaults to `new Date()`). */
  readonly now?: Date;
};

/**
 * Strips sensitive strings and bounds length on provider errors before persistence or logging.
 *
 * @param error - Unknown error or message string.
 * @param secrets - Optional plaintext secrets to redact defensively.
 * @returns Short sanitized error message.
 */
export function sanitizeSsoError(error: unknown, secrets: readonly string[] = []): string {
  let message = typeof error === 'string' ? error : errorMessage(error);

  for (const secret of secrets) {
    if (secret.length > 0) {
      message = message.replaceAll(secret, '[redacted]');
    }
  }

  return message
    .replaceAll(/[\r\n]+/gu, ' ')
    .trim()
    .slice(0, MAX_SANITIZED_ERROR_LENGTH);
}

/**
 * Parses and validates a raw `auth.sso_providers.config` JSON document.
 *
 * @param rawConfig - Value read from Postgres `jsonb`.
 * @returns Parsed {@link StoredProviderConfig}.
 * @throws {ConfigurationError} When the stored document does not match expected schemas.
 */
export function parseStoredProviderConfig(rawConfig: unknown): StoredProviderConfig {
  const parsed = storedProviderConfigSchema.safeParse(rawConfig);

  if (!parsed.success) {
    throw new ConfigurationError('Stored SSO provider configuration is invalid', {
      details: { reason: 'invalid_stored_config' },
    });
  }

  return parsed.data;
}

/**
 * Masks sealed secrets in a stored provider configuration for safe API responses.
 *
 * @param rawConfig - Stored `auth.sso_providers.config` JSON document.
 * @returns Public masked provider configuration where secrets appear only as `{ $sealed: true }`.
 */
export function maskStoredProviderConfig(rawConfig: unknown): SsoProviderConfig {
  const stored = parseStoredProviderConfig(rawConfig);

  if (stored.kind === 'oidc') {
    return {
      ...stored,
      clientSecret: stored.clientSecret !== null ? { $sealed: true } : null,
    };
  }

  return {
    ...stored,
    bindPassword: stored.bindPassword !== null ? { $sealed: true } : null,
  };
}

/**
 * Opens an OIDC stored config into memory for outbound protocol requests.
 *
 * @param rawConfig - Stored `auth.sso_providers.config` JSON document.
 * @param secretsKey - 32-byte `NEBULA_SECRETS_KEY` buffer.
 * @returns Runtime OIDC config with optional plaintext client secret.
 * @throws {ConfigurationError} When the config is not OIDC or the secret cannot be opened.
 */
export function openOidcRuntimeConfig(rawConfig: unknown, secretsKey: Buffer): OidcRuntimeConfig {
  const stored = parseStoredProviderConfig(rawConfig);

  if (stored.kind !== 'oidc') {
    throw new ConfigurationError('Expected an OIDC provider configuration');
  }

  const clientSecret =
    stored.clientSecret !== null ? openSecret(stored.clientSecret, secretsKey) : null;

  return {
    issuer: stored.issuer,
    clientId: stored.clientId,
    clientSecret,
    scopes: stored.scopes,
    groupsClaim: stored.groupsClaim,
    usernameClaim: stored.usernameClaim,
    emailClaim: stored.emailClaim,
    displayNameClaim: stored.displayNameClaim,
    customCaPem: stored.customCaPem,
    allowInsecureHttp: stored.allowInsecureHttp,
    isGoogleProvider: stored.isGoogleProvider,
  };
}

/**
 * Opens an LDAP stored config into memory for outbound protocol requests.
 *
 * @param rawConfig - Stored `auth.sso_providers.config` JSON document.
 * @param secretsKey - 32-byte `NEBULA_SECRETS_KEY` buffer.
 * @returns Runtime LDAP config with plaintext service bind password.
 * @throws {ConfigurationError} When the config is not LDAP, lacks a bind password, or fails to open.
 */
export function openLdapRuntimeConfig(rawConfig: unknown, secretsKey: Buffer): LdapRuntimeConfig {
  const stored = parseStoredProviderConfig(rawConfig);

  if (stored.kind !== 'ldap') {
    throw new ConfigurationError('Expected an LDAP provider configuration');
  }

  if (stored.bindPassword === null) {
    throw new ConfigurationError('LDAP bind password is not configured', {
      details: { reason: 'missing_bind_password' },
    });
  }

  return {
    preset: stored.preset,
    serverUrl: stored.serverUrl,
    security: stored.security,
    bindDn: stored.bindDn,
    bindPassword: openSecret(stored.bindPassword, secretsKey),
    baseDn: stored.baseDn,
    userSearchBase: stored.userSearchBase,
    groupSearchBase: stored.groupSearchBase,
    userFilter: stored.userFilter,
    groupFilter: stored.groupFilter,
    nestedGroups: stored.nestedGroups,
    attributes: stored.attributes,
    customCaPem: stored.customCaPem,
  };
}

/**
 * Computes a normalized `scheme://host:port` key for non-special `ldap:`/`ldaps:` URLs.
 *
 * Node's WHATWG `URL.origin` evaluates to the literal string `"null"` for non-special schemes,
 * so comparing protocol, lowercase hostname, and effective port is required to distinguish hosts.
 *
 * @param rawUrl - Candidate LDAP or LDAPS server URL.
 * @returns Canonical origin key, or `null` when parsing fails.
 */
function ldapOriginKey(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);

    if (parsed.protocol !== 'ldaps:' && parsed.protocol !== 'ldap:') {
      return null;
    }

    const effectivePort =
      parsed.port.length > 0 ? parsed.port : parsed.protocol === 'ldaps:' ? '636' : '389';

    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}:${effectivePort}`;
  } catch {
    return null;
  }
}

/**
 * Checks whether two OIDC configs target the exact same issuer URL and client identifier.
 *
 * @param nextIssuer - Candidate issuer URL.
 * @param nextClientId - Candidate client id.
 * @param previous - Stored OIDC config to compare against.
 * @returns True only when normalized issuer href and client id both match.
 */
function isSameOidcTarget(
  nextIssuer: string,
  nextClientId: string,
  previous: StoredOidcConfig,
): boolean {
  try {
    return (
      new URL(nextIssuer).href === new URL(previous.issuer).href &&
      nextClientId === previous.clientId
    );
  } catch {
    return false;
  }
}

/**
 * Checks whether two LDAP configs target the exact same server origin and service bind DN.
 *
 * @param nextServerUrl - Candidate LDAP/LDAPS server URL.
 * @param nextBindDn - Candidate service bind DN.
 * @param previous - Stored LDAP config to compare against.
 * @returns True only when canonical server origin and bind DN both match.
 */
function isSameLdapTarget(
  nextServerUrl: string,
  nextBindDn: string,
  previous: StoredLdapConfig,
): boolean {
  const nextOrigin = ldapOriginKey(nextServerUrl);
  const previousOrigin = ldapOriginKey(previous.serverUrl);

  return (
    nextOrigin !== null &&
    previousOrigin !== null &&
    nextOrigin === previousOrigin &&
    nextBindDn === previous.bindDn
  );
}

/**
 * Validates and seals a provider configuration input while preserving omitted stored secrets only
 * when the destination host/issuer and principal match the existing stored provider.
 *
 * @param input - Validated write payload from connection save, activate, or switch.
 * @param existingRawConfig - Existing stored config (or `null` when configuring for the first time).
 * @param secretsKey - 32-byte `NEBULA_SECRETS_KEY` buffer.
 * @param options - Controls whether missing LDAP bind password is rejected immediately.
 * @param options.requireLdapBindPassword - Defaults to true.
 * @returns Sealed stored provider configuration ready for Postgres `jsonb`.
 * @throws {ValidationError} When a custom Root CA PEM is invalid or LDAP lacks a bind password.
 */
export function sealProviderConfigInput(
  input: SsoProviderConfigInput,
  existingRawConfig: unknown,
  secretsKey: Buffer,
  options: { readonly requireLdapBindPassword?: boolean } = {},
): StoredProviderConfig {
  const existing =
    existingRawConfig === null || existingRawConfig === undefined
      ? null
      : storedProviderConfigSchema.safeParse(existingRawConfig);
  const previous = existing?.success === true ? existing.data : null;

  let customCaPem: string | null;
  let customCaInfo: CaCertificateInfo | null;

  if (input.customCaPem === undefined) {
    customCaPem = previous?.kind === input.kind ? previous.customCaPem : null;
    customCaInfo = previous?.kind === input.kind ? previous.customCaInfo : null;
  } else if (input.customCaPem === null || input.customCaPem.trim().length === 0) {
    customCaPem = null;
    customCaInfo = null;
  } else {
    customCaPem = input.customCaPem.trim();
    customCaInfo = parseCustomCaPem(customCaPem);
  }

  if (input.kind === 'oidc') {
    const previousOidc = previous?.kind === 'oidc' ? previous : null;
    const preserveOidcSecret =
      previousOidc !== null && isSameOidcTarget(input.issuer, input.clientId, previousOidc);
    const clientSecret =
      input.clientSecret !== undefined
        ? sealSecret(input.clientSecret, secretsKey)
        : preserveOidcSecret
          ? previousOidc.clientSecret
          : null;

    return {
      kind: 'oidc',
      issuer: input.issuer,
      clientId: input.clientId,
      clientSecret,
      scopes:
        input.scopes !== undefined && input.scopes.length > 0
          ? input.scopes
          : [...DEFAULT_STORED_OIDC_SCOPES],
      groupsClaim: input.groupsClaim ?? 'groups',
      usernameClaim: input.usernameClaim ?? 'preferred_username',
      emailClaim: input.emailClaim ?? 'email',
      displayNameClaim: input.displayNameClaim ?? 'name',
      customCaPem,
      customCaInfo,
      allowInsecureHttp: input.allowInsecureHttp ?? false,
      isGoogleProvider: input.isGoogleProvider ?? false,
      pkceMethod: 'S256',
    };
  }

  const previousLdap = previous?.kind === 'ldap' ? previous : null;
  const preserveLdapSecret =
    previousLdap !== null && isSameLdapTarget(input.serverUrl, input.bindDn, previousLdap);
  const bindPassword =
    input.bindPassword !== undefined
      ? sealSecret(input.bindPassword, secretsKey)
      : preserveLdapSecret
        ? previousLdap.bindPassword
        : null;

  if ((options.requireLdapBindPassword ?? true) && bindPassword === null) {
    throw new ValidationError('LDAP bind password is required', {
      details: { reason: 'missing_bind_password' },
    });
  }

  return {
    kind: 'ldap',
    preset: input.preset,
    serverUrl: input.serverUrl,
    security: input.security,
    bindDn: input.bindDn,
    bindPassword,
    baseDn: input.baseDn,
    userSearchBase:
      input.userSearchBase === undefined
        ? (previousLdap?.userSearchBase ?? null)
        : input.userSearchBase,
    groupSearchBase:
      input.groupSearchBase === undefined
        ? (previousLdap?.groupSearchBase ?? null)
        : input.groupSearchBase,
    userFilter: input.userFilter,
    groupFilter: input.groupFilter,
    nestedGroups: input.nestedGroups ?? false,
    attributes: input.attributes,
    customCaPem,
    customCaInfo,
    hint: input.hint === undefined ? (previousLdap?.hint ?? null) : input.hint,
  };
}

/**
 * Truncates a timestamp down to its aligned 20-minute UTC reachability bucket boundary.
 *
 * @param date - Timestamp to bucket.
 * @returns UTC bucket start timestamp.
 */
export function bucketStartFor(date: Date): Date {
  const bucketMs = SSO_HEALTH_BUCKET_SECONDS * 1_000;

  return new Date(Math.floor(date.getTime() / bucketMs) * bucketMs);
}

/**
 * Reports whether an enabled SSO provider has exceeded the 5-minute outage grace period (D8).
 *
 * @param provider - Provider enablement flag and outage start timestamp.
 * @param provider.isEnabled - Whether SSO enforcement is active.
 * @param provider.unreachableSince - When consecutive probe failures started, or `null`.
 * @param now - Current timestamp (defaults to `new Date()`).
 * @returns True when logins for SSO-linked users must be blocked.
 */
export function isProviderInOutage(
  provider: { readonly isEnabled: boolean; readonly unreachableSince: Date | null },
  now: Date = new Date(),
): boolean {
  if (!provider.isEnabled || provider.unreachableSince === null) {
    return false;
  }

  return (
    now.getTime() - provider.unreachableSince.getTime() >= SSO_UNREACHABLE_GRACE_SECONDS * 1_000
  );
}

/**
 * Computes bucket status from success and failure counts.
 *
 * @param okCount - Successful probe count inside the bucket.
 * @param failCount - Failed probe count inside the bucket.
 * @returns `'up'`, `'degraded'`, or `'down'`.
 */
export function computeBucketStatus(okCount: number, failCount: number): SsoHealthStatus {
  if (failCount <= 0) {
    return 'up';
  }

  if (okCount <= 0) {
    return 'down';
  }

  return 'degraded';
}

/**
 * Records one probe result into the 20-minute UTC rollup table and prunes samples older than 48h.
 *
 * @param db - Database handle.
 * @param providerId - Provider row id.
 * @param input - Probe success flag, latency, sanitized error, and optional timestamp.
 */
export async function recordHealthSample(
  db: Pick<Database, 'insert' | 'delete'>,
  providerId: string,
  input: HealthSampleInput,
): Promise<void> {
  const now = input.now ?? new Date();
  const bucketAt = bucketStartFor(now);
  const okInc = input.ok ? 1 : 0;
  const failInc = input.ok ? 0 : 1;
  const status: SsoHealthStatus = input.ok ? 'up' : 'down';
  const latencyMs = input.latencyMs === null ? null : Math.max(0, Math.round(input.latencyMs));
  const lastError =
    input.error === null || input.error.trim().length === 0 ? null : sanitizeSsoError(input.error);

  const table = schema.auth.ssoHealthSamples;

  await db
    .insert(table)
    .values({
      providerId,
      bucketAt,
      status,
      okCount: okInc,
      failCount: failInc,
      latencyMs,
      lastError,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [table.providerId, table.bucketAt],
      set: {
        okCount: sql`${table.okCount} + ${okInc}`,
        failCount: sql`${table.failCount} + ${failInc}`,
        status: sql`CASE
          WHEN (${table.failCount} + ${failInc}) = 0 THEN 'up'
          WHEN (${table.okCount} + ${okInc}) = 0 THEN 'down'
          ELSE 'degraded'
        END`,
        latencyMs: latencyMs === null ? table.latencyMs : sql`${latencyMs}`,
        lastError: lastError === null ? table.lastError : sql`${lastError}`,
        updatedAt: now,
      },
    });

  const pruneBefore = new Date(now.getTime() - SSO_HEALTH_RETENTION_HOURS * 3_600_000);

  await db.delete(table).where(lt(table.bucketAt, pruneBefore));
}

/**
 * Periodically probes the active SSO provider and enforces D8 outage revocation after 5 minutes.
 */
export class SsoHealthMonitor {
  /** Dependencies injected at construction. */
  readonly #options: SsoHealthMonitorOptions;

  /** Interval length between probes, in milliseconds. */
  readonly #probeIntervalMs: number;

  /** Repeating probe timer handle. */
  #timer: NodeJS.Timeout | undefined;

  /** Active single-flight probe promise. */
  #inFlight: Promise<{ readonly ok: boolean; readonly outageEnforced: boolean } | null> | undefined;

  /** Epoch timestamp of the outage already audited and revoked, preventing duplicate audits. */
  #enforcedOutageAtMs: number | null = null;

  /**
   * Creates the health monitor.
   *
   * @param options - Collaborators and optional probe interval override.
   */
  public constructor(options: SsoHealthMonitorOptions) {
    this.#options = options;
    this.#probeIntervalMs = options.probeIntervalMs ?? SSO_PROBE_INTERVAL_SECONDS * 1_000;
  }

  /**
   * Starts periodic 60-second probing (idempotent; timer is unref'd).
   */
  public start(): void {
    if (this.#timer !== undefined) {
      return;
    }

    this.#timer = setInterval(() => {
      void this.probeNow().catch((error: unknown) => {
        this.#options.logger.error({ err: error }, 'SSO health probe cycle failed unexpectedly');
      });
    }, this.#probeIntervalMs);
    this.#timer.unref();
  }

  /**
   * Stops periodic probing.
   */
  public stop(): void {
    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  /**
   * Runs one health probe cycle under a single-flight guard.
   *
   * @returns Outcome summary, or `null` when SSO is disabled or unconfigured.
   */
  public async probeNow(): Promise<{
    readonly ok: boolean;
    readonly outageEnforced: boolean;
  } | null> {
    if (this.#inFlight !== undefined) {
      return this.#inFlight;
    }

    const work = this.#runProbe().finally(() => {
      this.#inFlight = undefined;
    });
    this.#inFlight = work;

    return work;
  }

  /**
   * Executes the probe, persists the rollup bucket, and triggers outage cutoff past grace.
   *
   * @returns Probe outcome summary, or `null` when SSO is disabled or unconfigured.
   */
  async #runProbe(): Promise<{ readonly ok: boolean; readonly outageEnforced: boolean } | null> {
    const provider = await loadSsoProvider(this.#options.db);

    if (provider?.isEnabled !== true) {
      this.#enforcedOutageAtMs = null;

      return null;
    }

    const now = this.#options.now();
    let ok: boolean;
    let latencyMs: number | null = null;
    let errorText: string | null;

    try {
      if (provider.kind === 'oidc') {
        const runtime = openOidcRuntimeConfig(provider.config, this.#options.secretsKey);
        const result = await this.#options.oidc.testConnection(runtime);
        ok = result.ok;
        latencyMs = result.latencyMs;
        errorText = result.error;
      } else {
        const runtime = openLdapRuntimeConfig(provider.config, this.#options.secretsKey);
        const result = await this.#options.ldap.testBind(runtime);
        ok = result.ok;
        latencyMs = result.latencyMs;
        errorText = result.error;
      }
    } catch (error: unknown) {
      ok = false;
      errorText = sanitizeSsoError(error);
    }

    await recordHealthSample(this.#options.db, provider.id, {
      ok,
      latencyMs,
      error: ok ? null : errorText,
      now,
    });

    if (ok) {
      if (provider.unreachableSince !== null) {
        await this.#options.db
          .update(schema.auth.ssoProviders)
          .set({ unreachableSince: null, updatedAt: now })
          .where(eq(schema.auth.ssoProviders.id, provider.id));
        await this.#options.audit.record({
          action: 'sso.provider_up',
          resourceType: 'sso_provider',
          resourceId: provider.id,
          result: 'success',
          isSystem: true,
          traceId: newTraceId(),
          details: {
            kind: provider.kind,
            downSeconds: Math.round((now.getTime() - provider.unreachableSince.getTime()) / 1_000),
          },
        });
      }

      this.#enforcedOutageAtMs = null;

      return { ok: true, outageEnforced: false };
    }

    const unreachableSince = provider.unreachableSince ?? now;

    if (provider.unreachableSince === null) {
      await this.#options.db
        .update(schema.auth.ssoProviders)
        .set({ unreachableSince: now, updatedAt: now })
        .where(eq(schema.auth.ssoProviders.id, provider.id));
      await this.#options.audit.record({
        action: 'sso.provider_down',
        resourceType: 'sso_provider',
        resourceId: provider.id,
        result: 'failure',
        isSystem: true,
        traceId: newTraceId(),
        details: { kind: provider.kind, error: errorText },
      });
    }

    const inOutage = isProviderInOutage({ isEnabled: true, unreachableSince }, now);

    if (!inOutage) {
      return { ok: false, outageEnforced: false };
    }

    const outageKey = unreachableSince.getTime();

    if (this.#enforcedOutageAtMs === outageKey) {
      return { ok: false, outageEnforced: false };
    }

    await this.#enforceOutage(provider.id, provider.kind, unreachableSince, errorText, now);
    this.#enforcedOutageAtMs = outageKey;

    return { ok: false, outageEnforced: true };
  }

  /**
   * Revokes ALL active sessions (including hybrid password sessions) for non-owner SSO-linked users,
   * cuts in-flight JWTs, clears reauth grace entries, closes open WS connections, and audits once.
   *
   * @param providerId - Active provider id.
   * @param kind - Active provider protocol.
   * @param unreachableSince - Timestamp when consecutive failures began.
   * @param errorText - Sanitized latest probe error.
   * @param now - Enforcement timestamp.
   */
  async #enforceOutage(
    providerId: string,
    kind: string,
    unreachableSince: Date,
    errorText: string | null,
    now: Date,
  ): Promise<void> {
    const linkedUsers = await this.#options.db
      .select({ userId: schema.auth.ssoIdentities.userId })
      .from(schema.auth.ssoIdentities)
      .innerJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, providerId),
          inArray(schema.auth.ssoIdentities.status, ['linked', 'reverify', 'relink']),
          isNull(schema.auth.users.deletedAt),
          ne(schema.auth.roles.key, 'owner'),
        ),
      );

    const userIds = [
      ...new Set(linkedUsers.map((row) => row.userId).filter((id): id is string => id !== null)),
    ];

    let revokedSessionIds: string[] = [];

    if (userIds.length > 0) {
      revokedSessionIds = await this.#options.db.transaction(async (tx) => {
        const revoked = await tx
          .update(schema.auth.sessions)
          .set({ revokedAt: now, revokedReason: 'sso_unreachable' })
          .where(
            and(
              inArray(schema.auth.sessions.userId, userIds),
              isNull(schema.auth.sessions.revokedAt),
            ),
          )
          .returning({ id: schema.auth.sessions.id });

        const ids = revoked.map((row) => row.id);

        if (ids.length > 0) {
          await tx
            .update(schema.auth.refreshTokens)
            .set({ revokedAt: now })
            .where(
              and(
                inArray(schema.auth.refreshTokens.sessionId, ids),
                isNull(schema.auth.refreshTokens.revokedAt),
              ),
            );
        }

        return ids;
      });
    }

    for (const userId of userIds) {
      this.#options.authenticator.rejectUserTokensIssuedBefore(userId, now);
      this.#options.wsRegistry.closeUser(userId);
    }

    this.#options.reauth.clearMany(revokedSessionIds);

    await this.#options.audit.record({
      action: 'sso.unreachable',
      resourceType: 'sso_provider',
      resourceId: providerId,
      result: 'failure',
      isSystem: true,
      traceId: newTraceId(),
      details: {
        kind,
        unreachableSince: unreachableSince.toISOString(),
        affectedUsers: userIds.length,
        revokedSessions: revokedSessionIds.length,
        error: errorText,
      },
    });
  }
}

/**
 * Periodically synchronizes linked LDAP identities, group memberships, roles, profiles, and
 * account disabled/reactivated states via `UserLifecycleService`.
 */
export class SsoDirectorySync {
  /** Dependencies injected at construction. */
  readonly #options: SsoDirectorySyncOptions;

  /** Sync interval in milliseconds. */
  readonly #intervalMs: number;

  /** Initial startup delay in milliseconds. */
  readonly #startupDelayMs: number;

  /** Initial startup timer handle. */
  #startupTimer: NodeJS.Timeout | undefined;

  /** Repeating sync interval handle. */
  #timer: NodeJS.Timeout | undefined;

  /** Active single-flight sync promise. */
  #inFlight: Promise<SsoLastSyncResult | null> | undefined;

  /**
   * Creates the LDAP directory sync runner.
   *
   * @param options - Collaborators and optional schedule overrides.
   */
  public constructor(options: SsoDirectorySyncOptions) {
    this.#options = options;
    this.#intervalMs = options.intervalMs ?? SSO_SYNC_INTERVAL_SECONDS * 1_000;
    this.#startupDelayMs = options.startupDelayMs ?? DEFAULT_SYNC_STARTUP_DELAY_MS;
  }

  /**
   * Starts scheduled background LDAP syncing (idempotent; timers are unref'd).
   */
  public start(): void {
    if (this.#timer !== undefined || this.#startupTimer !== undefined) {
      return;
    }

    this.#startupTimer = setTimeout(() => {
      this.#startupTimer = undefined;
      void this.syncNow().catch((error: unknown) => {
        this.#options.logger.error(
          { err: error },
          'Initial SSO directory sync failed unexpectedly',
        );
      });
    }, this.#startupDelayMs);
    this.#startupTimer.unref();

    this.#timer = setInterval(() => {
      void this.syncNow().catch((error: unknown) => {
        this.#options.logger.error({ err: error }, 'SSO directory sync failed unexpectedly');
      });
    }, this.#intervalMs);
    this.#timer.unref();
  }

  /**
   * Stops scheduled LDAP syncing.
   */
  public stop(): void {
    if (this.#startupTimer !== undefined) {
      clearTimeout(this.#startupTimer);
      this.#startupTimer = undefined;
    }

    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  /**
   * Runs one directory sync cycle under a single-flight guard.
   *
   * @returns Sync summary, or `null` when SSO is disabled, unconfigured, or not LDAP.
   */
  public async syncNow(): Promise<SsoLastSyncResult | null> {
    if (this.#inFlight !== undefined) {
      return this.#inFlight;
    }

    const work = this.#runSync().finally(() => {
      this.#inFlight = undefined;
    });
    this.#inFlight = work;

    return work;
  }

  /**
   * Executes one LDAP directory read and applies safe delta updates.
   *
   * @returns Sync summary, or `null` when SSO is disabled, unconfigured, or not LDAP.
   */
  async #runSync(): Promise<SsoLastSyncResult | null> {
    const provider = await loadSsoProvider(this.#options.db);

    if (provider === null || !provider.isEnabled || provider.kind !== 'ldap') {
      return null;
    }

    const now = this.#options.now();
    const traceId = newTraceId();
    let directoryUsers: LdapDirectoryUser[];

    try {
      const runtime = openLdapRuntimeConfig(provider.config, this.#options.secretsKey);
      directoryUsers = await this.#options.ldap.listDirectoryUsers(runtime);
    } catch (error: unknown) {
      const sanitized = sanitizeSsoError(error);
      const failureResult: SsoLastSyncResult = {
        outcome: 'failed',
        finishedAt: now,
        error: sanitized,
      };

      await this.#options.db
        .update(schema.auth.ssoProviders)
        .set({ lastSyncAt: now, lastSyncResult: failureResult, updatedAt: now })
        .where(eq(schema.auth.ssoProviders.id, provider.id));

      await this.#options.audit.record({
        action: 'sso.sync',
        resourceType: 'sso_provider',
        resourceId: provider.id,
        result: 'failure',
        isSystem: true,
        traceId,
        details: { kind: 'ldap', error: sanitized },
      });

      return failureResult;
    }

    const groupCounts = new Map<string, number>();
    const dirByExternalId = new Map<string, LdapDirectoryUser>();

    for (const dirUser of directoryUsers) {
      dirByExternalId.set(dirUser.externalId, dirUser);

      for (const groupName of dirUser.groups) {
        groupCounts.set(groupName, (groupCounts.get(groupName) ?? 0) + 1);
      }
    }

    await this.#options.db.transaction(async (tx) => {
      await upsertSeenGroups(tx, provider.id, groupCounts, now);
    });

    const [accessGroups, roleMappings, rolesById, identities] = await Promise.all([
      loadAccessGroupRules(this.#options.db, provider.id),
      loadRoleMappingRules(this.#options.db, provider.id),
      loadRolesById(this.#options.db),
      this.#options.db
        .select({
          id: schema.auth.ssoIdentities.id,
          userId: schema.auth.ssoIdentities.userId,
          externalId: schema.auth.ssoIdentities.externalId,
          status: schema.auth.ssoIdentities.status,
          profileFromDirectory: schema.auth.ssoIdentities.profileFromDirectory,
        })
        .from(schema.auth.ssoIdentities)
        .where(
          and(
            eq(schema.auth.ssoIdentities.providerId, provider.id),
            inArray(schema.auth.ssoIdentities.status, ['linked', 'disabled']),
          ),
        ),
    ]);

    const userIdsToLoad = [
      ...new Set(identities.map((row) => row.userId).filter((id): id is string => id !== null)),
    ];
    const loadedUsers =
      userIdsToLoad.length === 0
        ? []
        : await this.#options.db
            .select({
              id: schema.auth.users.id,
              username: schema.auth.users.username,
              displayName: schema.auth.users.displayName,
              email: schema.auth.users.email,
              roleId: schema.auth.users.roleId,
              roleKey: schema.auth.roles.key,
              isActive: schema.auth.users.isActive,
              deactivatedBy: schema.auth.users.deactivatedBy,
            })
            .from(schema.auth.users)
            .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
            .where(
              and(
                inArray(schema.auth.users.id, userIdsToLoad),
                isNull(schema.auth.users.deletedAt),
              ),
            );
    const usersById = new Map(loadedUsers.map((row) => [row.id, row]));

    /** Counters accumulated while synchronizing linked LDAP identities sequentially. */
    type SyncStats = {
      usersUpdated: number;
      usersDeactivated: number;
      hadPartialError: boolean;
    };

    const stats = await identities.reduce<Promise<SyncStats>>(
      async (chain, identity) => {
        const acc = await chain;

        if (identity.userId === null) {
          return acc;
        }

        const user = usersById.get(identity.userId);

        if (user === undefined) {
          return acc;
        }

        try {
          const status = narrowIdentityStatus(identity.status);
          const dirUser = dirByExternalId.get(identity.externalId);
          const allowed =
            dirUser !== undefined &&
            !dirUser.isDisabled &&
            evaluateGroupAccess({
              providerKind: 'ldap',
              defaultAccessPolicy: provider.defaultAccessPolicy,
              accessGroups,
              userGroups: dirUser.groups,
            }) !== 'blocked';

          if (!allowed) {
            if (user.roleKey === 'owner') {
              return acc;
            }

            if (user.isActive) {
              await deactivateUser(this.#options, user.id, {
                by: 'directory',
                actor: { isSystem: true },
                revokedReason: 'sso_disabled',
                traceId,
              });
              acc.usersDeactivated += 1;
            }

            if (status !== 'disabled') {
              await this.#options.db
                .update(schema.auth.ssoIdentities)
                .set({ status: 'disabled', updatedAt: now })
                .where(eq(schema.auth.ssoIdentities.id, identity.id));
            }

            return acc;
          }

          if (!user.isActive && user.deactivatedBy === 'directory') {
            await reactivateUser(this.#options, user.id, {
              by: 'directory',
              actor: { isSystem: true },
              traceId,
            });
          } else if (!user.isActive) {
            // Accounts disabled by an admin or sso_off stay inactive until manually restored.
            return acc;
          }

          await this.#options.db.transaction(async (tx) => {
            await syncLinkedUserProfile(tx, {
              providerKind: 'ldap',
              user,
              profileFromDirectory: identity.profileFromDirectory,
              profile: {
                externalId: dirUser.externalId,
                externalUsername: dirUser.username,
                email: dirUser.email,
                emailVerified: dirUser.email !== null,
                displayName: dirUser.displayName,
                groups: dirUser.groups,
                avatar: dirUser.avatar,
                isDisabled: dirUser.isDisabled,
              },
              roleMappings,
              defaultRoleId: provider.defaultRoleId,
              rolesById,
              now,
            });

            await tx
              .update(schema.auth.ssoIdentities)
              .set({
                externalUsername: dirUser.username,
                email: dirUser.email,
                displayName: dirUser.displayName,
                groups: [...dirUser.groups],
                status: 'linked',
                lastVerifiedAt: now,
                lastSeenAt: now,
                updatedAt: now,
              })
              .where(eq(schema.auth.ssoIdentities.id, identity.id));
          });

          acc.usersUpdated += 1;
        } catch (error: unknown) {
          acc.hadPartialError = true;
          this.#options.logger.warn(
            { err: error, identityId: identity.id },
            'Failed to synchronize one LDAP identity',
          );
        }

        return acc;
      },
      Promise.resolve({ usersUpdated: 0, usersDeactivated: 0, hadPartialError: false }),
    );

    // People new to the directory are created or queued now, not at their first sign-in. Anyone
    // with a row already (linked, waiting, declined, relink) is left as it is.
    const knownRows = await this.#options.db
      .select({ externalId: schema.auth.ssoIdentities.externalId })
      .from(schema.auth.ssoIdentities)
      .where(eq(schema.auth.ssoIdentities.providerId, provider.id));
    const known = new Set(knownRows.map((row) => row.externalId));
    const arrivals = await directoryUsers
      .filter((dirUser) => !dirUser.isDisabled && !known.has(dirUser.externalId))
      .reduce<Promise<{ created: number; pending: number; hadPartialError: boolean }>>(
        async (chain, dirUser) => {
          const acc = await chain;

          try {
            const outcome = await provisionOrQueueIdentity(this.#options, {
              provider,
              profile: {
                externalId: dirUser.externalId,
                externalUsername: dirUser.username,
                email: dirUser.email,
                emailVerified: dirUser.email !== null,
                displayName: dirUser.displayName,
                groups: dirUser.groups,
                avatar: dirUser.avatar,
              },
              accessGroups,
              roleMappings,
              rolesById,
              traceId,
            });

            if (outcome.outcome === 'authenticated' && outcome.created) {
              acc.created += 1;
            } else if (outcome.outcome === 'pending_approval') {
              acc.pending += 1;
            }
          } catch (error: unknown) {
            acc.hadPartialError = true;
            this.#options.logger.warn(
              { err: error, externalId: dirUser.externalId },
              'Failed to create one new LDAP directory user',
            );
          }

          return acc;
        },
        Promise.resolve({ created: 0, pending: 0, hadPartialError: false }),
      );

    const summary: SsoLastSyncResult = {
      outcome: stats.hadPartialError || arrivals.hadPartialError ? 'partial' : 'ok',
      finishedAt: now,
      usersSeen: directoryUsers.length,
      usersCreated: arrivals.created,
      usersPending: arrivals.pending,
      usersUpdated: stats.usersUpdated,
      usersDeactivated: stats.usersDeactivated,
      groupsSeen: groupCounts.size,
      error: null,
    };

    await this.#options.db
      .update(schema.auth.ssoProviders)
      .set({ lastSyncAt: now, lastSyncResult: summary, updatedAt: now })
      .where(eq(schema.auth.ssoProviders.id, provider.id));

    await this.#options.audit.record({
      action: 'sso.sync',
      resourceType: 'sso_provider',
      resourceId: provider.id,
      result: 'success',
      isSystem: true,
      traceId,
      details: {
        kind: 'ldap',
        outcome: summary.outcome,
        usersSeen: summary.usersSeen,
        usersCreated: summary.usersCreated,
        usersPending: summary.usersPending,
        usersUpdated: summary.usersUpdated,
        usersDeactivated: summary.usersDeactivated,
        groupsSeen: summary.groupsSeen,
      },
    });

    return summary;
  }
}

/**
 * Periodically verifies stored OIDC refresh tokens to detect users revoked or disabled at the IdP.
 *
 * When a provider responds with `invalid_grant`, the identity enters `status = 'reverify'` and its
 * refresh token is cleared. Owners keep local password sessions (only `auth_method = 'oidc'`
 * sessions are revoked); non-owners have all sessions revoked and JWTs/WS cut immediately.
 */
export class SsoOidcCheck {
  /** Dependencies injected at construction. */
  readonly #options: SsoOidcCheckOptions;

  /** Interval between checks, in milliseconds. */
  readonly #intervalMs: number;

  /** Repeating timer handle. */
  #timer: NodeJS.Timeout | undefined;

  /** Active single-flight check promise. */
  #inFlight: Promise<SsoLastSyncResult | null> | undefined;

  /**
   * Creates the OIDC refresh-token liveness checker.
   *
   * @param options - Collaborators and optional interval override.
   */
  public constructor(options: SsoOidcCheckOptions) {
    this.#options = options;
    this.#intervalMs = options.intervalMs ?? SSO_SYNC_INTERVAL_SECONDS * 1_000;
  }

  /**
   * Starts periodic OIDC liveness checking (idempotent; timer is unref'd).
   */
  public start(): void {
    if (this.#timer !== undefined) {
      return;
    }

    this.#timer = setInterval(() => {
      void this.checkNow().catch((error: unknown) => {
        this.#options.logger.error({ err: error }, 'OIDC liveness check failed unexpectedly');
      });
    }, this.#intervalMs);
    this.#timer.unref();
  }

  /**
   * Stops periodic OIDC liveness checking.
   */
  public stop(): void {
    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  /**
   * Runs one OIDC refresh-token check cycle under a single-flight guard.
   *
   * @returns Summary result, or `null` when SSO is disabled, unconfigured, or not OIDC.
   */
  public async checkNow(): Promise<SsoLastSyncResult | null> {
    if (this.#inFlight !== undefined) {
      return this.#inFlight;
    }

    const work = this.#runCheck().finally(() => {
      this.#inFlight = undefined;
    });
    this.#inFlight = work;

    return work;
  }

  /**
   * Executes refresh-token verification across all linked OIDC identities.
   *
   * @returns Liveness check summary, or `null` when SSO is disabled, unconfigured, or not OIDC.
   */
  async #runCheck(): Promise<SsoLastSyncResult | null> {
    const provider = await loadSsoProvider(this.#options.db);

    if (provider === null || !provider.isEnabled || provider.kind !== 'oidc') {
      return null;
    }

    const now = this.#options.now();
    const traceId = newTraceId();
    let runtime: OidcRuntimeConfig;

    try {
      runtime = openOidcRuntimeConfig(provider.config, this.#options.secretsKey);
    } catch (error: unknown) {
      const sanitized = sanitizeSsoError(error);
      const failureResult: SsoLastSyncResult = {
        outcome: 'failed',
        finishedAt: now,
        error: sanitized,
      };

      await this.#options.db
        .update(schema.auth.ssoProviders)
        .set({ lastSyncAt: now, lastSyncResult: failureResult, updatedAt: now })
        .where(eq(schema.auth.ssoProviders.id, provider.id));

      return failureResult;
    }

    const linkedIdentities = await this.#options.db
      .select({
        id: schema.auth.ssoIdentities.id,
        userId: schema.auth.ssoIdentities.userId,
        externalId: schema.auth.ssoIdentities.externalId,
        providerRefreshToken: schema.auth.ssoIdentities.providerRefreshToken,
        roleKey: schema.auth.roles.key,
        roleId: schema.auth.users.roleId,
        username: schema.auth.users.username,
        displayName: schema.auth.users.displayName,
        email: schema.auth.users.email,
      })
      .from(schema.auth.ssoIdentities)
      .innerJoin(schema.auth.users, eq(schema.auth.users.id, schema.auth.ssoIdentities.userId))
      .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, schema.auth.users.roleId))
      .where(
        and(
          eq(schema.auth.ssoIdentities.providerId, provider.id),
          eq(schema.auth.ssoIdentities.status, 'linked'),
          isNull(schema.auth.users.deletedAt),
        ),
      );

    const [accessGroups, roleMappings, rolesById] = await Promise.all([
      loadAccessGroupRules(this.#options.db, provider.id),
      loadRoleMappingRules(this.#options.db, provider.id),
      loadRolesById(this.#options.db),
    ]);

    /** Counters accumulated while verifying stored OIDC refresh tokens sequentially. */
    type CheckStats = {
      reverifyCount: number;
      unreachableError: string | null;
    };

    const stats = await linkedIdentities.reduce<Promise<CheckStats>>(
      async (chain, identity) => {
        const acc = await chain;

        if (identity.userId === null || !isSealed(identity.providerRefreshToken)) {
          return acc;
        }

        const check = await this.#options.oidc.verifyRefreshToken(
          runtime,
          identity.providerRefreshToken,
          this.#options.secretsKey,
          identity.externalId,
        );
        const targetUserId = identity.userId;
        // Taken out of every allowed group at the provider: out now, as at the next sign-in.
        const lostAccess =
          check.status === 'ok' &&
          check.groups !== null &&
          identity.roleKey !== 'owner' &&
          evaluateGroupAccess({
            providerKind: 'oidc',
            defaultAccessPolicy: provider.defaultAccessPolicy,
            accessGroups,
            userGroups: check.groups,
          }) === 'blocked';

        if (check.status === 'ok' && !lostAccess) {
          const groups = check.groups;

          if (groups !== null) {
            await this.#options.db.transaction(async (tx) => {
              await syncLinkedUserProfile(tx, {
                providerKind: 'oidc',
                user: { ...identity, id: targetUserId },
                profileFromDirectory: false,
                profile: {
                  externalId: identity.externalId,
                  externalUsername: null,
                  email: null,
                  emailVerified: false,
                  displayName: null,
                  groups,
                },
                roleMappings,
                defaultRoleId: provider.defaultRoleId,
                rolesById,
                now,
              });
              await tx
                .update(schema.auth.ssoIdentities)
                .set({ groups: [...groups] })
                .where(eq(schema.auth.ssoIdentities.id, identity.id));
            });
          }

          const nextToken =
            check.rotatedRefreshToken !== undefined
              ? sealSecret(check.rotatedRefreshToken, this.#options.secretsKey)
              : undefined;

          await this.#options.db
            .update(schema.auth.ssoIdentities)
            .set({
              lastVerifiedAt: now,
              updatedAt: now,
              ...(nextToken !== undefined ? { providerRefreshToken: nextToken } : {}),
            })
            .where(eq(schema.auth.ssoIdentities.id, identity.id));

          return acc;
        }

        if (check.status === 'unreachable') {
          acc.unreachableError = sanitizeSsoError(check.error);

          return acc;
        }

        const isOwner = identity.roleKey === 'owner';

        const revokedSessionIds = await this.#options.db.transaction(async (tx) => {
          await tx
            .update(schema.auth.ssoIdentities)
            .set({
              status: 'reverify',
              providerRefreshToken: null,
              updatedAt: now,
            })
            .where(eq(schema.auth.ssoIdentities.id, identity.id));

          const sessionFilter = isOwner
            ? and(
                eq(schema.auth.sessions.userId, targetUserId),
                eq(schema.auth.sessions.authMethod, 'oidc'),
                isNull(schema.auth.sessions.revokedAt),
              )
            : and(
                eq(schema.auth.sessions.userId, targetUserId),
                isNull(schema.auth.sessions.revokedAt),
              );

          const revoked = await tx
            .update(schema.auth.sessions)
            .set({ revokedAt: now, revokedReason: 'sso_disabled' })
            .where(sessionFilter)
            .returning({ id: schema.auth.sessions.id });

          const ids = revoked.map((row) => row.id);

          if (ids.length > 0) {
            await tx
              .update(schema.auth.refreshTokens)
              .set({ revokedAt: now })
              .where(
                and(
                  inArray(schema.auth.refreshTokens.sessionId, ids),
                  isNull(schema.auth.refreshTokens.revokedAt),
                ),
              );
          }

          return ids;
        });

        this.#options.reauth.clearMany(revokedSessionIds);

        if (isOwner) {
          // Owners retain local password sessions; close only their OIDC WebSockets.
          for (const sessionId of revokedSessionIds) {
            this.#options.wsRegistry.closeSession(sessionId);
          }
        } else {
          this.#options.authenticator.rejectUserTokensIssuedBefore(targetUserId, now);
          this.#options.wsRegistry.closeUser(targetUserId);
        }

        acc.reverifyCount += 1;

        await this.#options.audit.record({
          action: 'sso.user_reverify',
          resourceType: 'user',
          resourceId: targetUserId,
          result: 'success',
          isSystem: true,
          traceId,
          details: {
            providerId: provider.id,
            identityId: identity.id,
            username: identity.username,
            isOwner,
            revokedSessions: revokedSessionIds.length,
            reason: lostAccess ? 'removed_from_groups' : 'invalid_grant',
          },
        });

        return acc;
      },
      Promise.resolve({ reverifyCount: 0, unreachableError: null }),
    );

    const summary: SsoLastSyncResult = {
      outcome: stats.unreachableError !== null ? 'partial' : 'ok',
      finishedAt: now,
      usersSeen: linkedIdentities.length,
      reverifyCount: stats.reverifyCount,
      error: stats.unreachableError,
    };

    await this.#options.db
      .update(schema.auth.ssoProviders)
      .set({ lastSyncAt: now, lastSyncResult: summary, updatedAt: now })
      .where(eq(schema.auth.ssoProviders.id, provider.id));

    await this.#options.audit.record({
      action: 'sso.sync',
      resourceType: 'sso_provider',
      resourceId: provider.id,
      result: 'success',
      isSystem: true,
      traceId,
      details: {
        kind: 'oidc',
        outcome: summary.outcome,
        usersSeen: summary.usersSeen,
        reverifyCount: summary.reverifyCount,
      },
    });

    return summary;
  }
}
