/**
 * Single sign-on (OIDC and LDAP) configuration, diagnostics, approvals, relink, merge, and
 * public sign-in flow contracts.
 *
 * All sensitive credentials (client secrets and LDAP bind passwords) are sealed at rest and
 * returned exclusively as `{ $sealed: true }`. Input schemas omit secret fields to mean
 * "keep the stored value", and reject unknown keys so masked placeholders can never overwrite
 * stored secrets.
 */
import { z } from 'zod';

import { sessionUserSchema, tokenPairSchema } from './api-auth.js';
import { pageQuerySchema } from './api-http.js';
import {
  ssoAccessPolicySchema,
  ssoDefaultAccessPolicySchema,
  ssoHealthStatusSchema,
  ssoIdentityStatusSchema,
  ssoProviderKindSchema,
} from './auth.js';
import { timestampSchema } from './timestamp.js';

// ---------------------------------------------------------------------------------------------
// Constants and shared primitives
// ---------------------------------------------------------------------------------------------

/** Maximum length accepted for provider secrets (OIDC client secret or LDAP bind password). */
export const SSO_SECRET_MAX_LENGTH = 4_096;

/** Maximum byte/character size accepted for an optional custom Root CA PEM bundle. */
export const SSO_CUSTOM_CA_MAX_BYTES = 65_536;

/** Maximum length of a directory or identity-provider group name. */
export const SSO_GROUP_NAME_MAX_LENGTH = 256;

/** Number of rolled-up bars returned in the overview health mini-strip. */
export const SSO_HEALTH_OVERVIEW_BARS = 18;

/** Number of 20-minute buckets returned in the 24-hour activity health strip. */
export const SSO_HEALTH_ACTIVITY_BARS = 72;

/** Days of sign-ins counted for the activity chart, today included. */
export const SSO_SIGN_IN_DAYS = 7;

/** Username pattern matching the `auth.users` database constraint for SSO provisioning. */
export const SSO_USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,31}$/u;

/** Verified LDAP directory presets supported by the setup wizard. */
export const SSO_LDAP_PRESET_IDS = [
  'ad',
  'openldap',
  'freeipa',
  'lldap',
  'authentik',
  'kanidm',
] as const;

/** Verified LDAP directory preset identifier. */
export type LdapPresetId = (typeof SSO_LDAP_PRESET_IDS)[number];

/** Schema for {@link SSO_LDAP_PRESET_IDS}. */
export const ldapPresetIdSchema = z.enum(SSO_LDAP_PRESET_IDS);

/** Permitted encrypted transport modes for LDAP (plaintext LDAP is forbidden). */
export const SSO_LDAP_SECURITY_MODES = ['ldaps', 'starttls'] as const;

/** Permitted encrypted transport modes for LDAP. */
export type LdapSecurityMode = (typeof SSO_LDAP_SECURITY_MODES)[number];

/** Schema for {@link SSO_LDAP_SECURITY_MODES}. */
export const ldapSecurityModeSchema = z.enum(SSO_LDAP_SECURITY_MODES);

/** Outcomes for a dry-run OIDC test sign-in flow. */
export const SSO_TEST_SIGN_IN_STATUSES = ['pending', 'passed', 'failed'] as const;

/** Outcomes for a dry-run OIDC test sign-in flow. */
export type SsoTestSignInStatus = (typeof SSO_TEST_SIGN_IN_STATUSES)[number];

/** Outcomes for a background or manual directory sync. */
export const SSO_SYNC_OUTCOMES = ['ok', 'partial', 'failed'] as const;

/** Outcomes for a background or manual directory sync. */
export type SsoSyncOutcome = (typeof SSO_SYNC_OUTCOMES)[number];

/** Status filter values accepted by the approvals queue endpoint. */
export const SSO_APPROVAL_STATUS_FILTERS = ['all', 'ready', 'conflicts'] as const;

/** Status filter values accepted by the approvals queue endpoint. */
export type SsoApprovalStatusFilter = (typeof SSO_APPROVAL_STATUS_FILTERS)[number];

/** Filter values accepted by the SSO activity endpoint. */
export const SSO_ACTIVITY_FILTERS = ['all', 'problems', 'accounts'] as const;

/** Filter values accepted by the SSO activity endpoint. */
export type SsoActivityFilter = (typeof SSO_ACTIVITY_FILTERS)[number];

/** Categories shown on entries in the SSO activity feed. */
export const SSO_ACTIVITY_CATEGORIES = ['problems', 'accounts', 'system'] as const;

/** Categories shown on entries in the SSO activity feed. */
export type SsoActivityCategory = (typeof SSO_ACTIVITY_CATEGORIES)[number];

/** Severity levels shown on entries in the SSO activity feed. */
export const SSO_ACTIVITY_SEVERITIES = ['info', 'warning', 'error'] as const;

/** Severity levels shown on entries in the SSO activity feed. */
export type SsoActivitySeverity = (typeof SSO_ACTIVITY_SEVERITIES)[number];

/** Reasons an external identity sits in the declined list. */
export const SSO_EXCLUDED_REASONS = ['rejected', 'deleted'] as const;

/** Reasons an external identity sits in the declined list. */
export type SsoExcludedReason = (typeof SSO_EXCLUDED_REASONS)[number];

/** Conflict resolution modes when approving a colliding external identity. */
export const SSO_CONFLICT_RESOLUTION_MODES = ['link', 'create_new'] as const;

/** Conflict resolution modes when approving a colliding external identity. */
export type SsoConflictResolutionMode = (typeof SSO_CONFLICT_RESOLUTION_MODES)[number];

/** Actions accepted by the bulk approvals endpoint. */
export const SSO_BULK_APPROVAL_ACTIONS = ['approve', 'decline'] as const;

/** Actions accepted by the bulk approvals endpoint. */
export type SsoBulkApprovalAction = (typeof SSO_BULK_APPROVAL_ACTIONS)[number];

/** How a user retained local login credentials during single-user unlink. */
export const SSO_UNLINK_CONVERTED_WITH = ['existing_hybrid_password', 'one_time_password'] as const;

/** How a user retained local login credentials during single-user unlink. */
export type SsoUnlinkConvertedWith = (typeof SSO_UNLINK_CONVERTED_WITH)[number];

/** How a kept user receives local login credentials when SSO is turned off. */
export const SSO_TURN_OFF_USER_SOURCES = [
  'directory_password',
  'existing_hybrid_password',
  'one_time_password',
] as const;

/** How a kept user receives local login credentials when SSO is turned off. */
export type SsoTurnOffUserSource = (typeof SSO_TURN_OFF_USER_SOURCES)[number];

/** Which account survives a post-hoc account merge. */
export const SSO_MERGE_WINNERS = ['sso', 'local'] as const;

/** Which account survives a post-hoc account merge. */
export type SsoMergeWinner = (typeof SSO_MERGE_WINNERS)[number];

/** Outcome reasons returned by `POST /api/v1/auth/sso/complete` when no session is issued. */
export const SSO_OUTCOME_REASONS = [
  'pending_approval',
  'account_disabled',
  'not_authorized',
  'provider_unreachable',
  'sso_error',
] as const;

/** Outcome reasons returned by `POST /api/v1/auth/sso/complete` when no session is issued. */
export type SsoOutcomeReason = (typeof SSO_OUTCOME_REASONS)[number];

/** Ways a local account matched an external identity during match preview or relink. */
export const SSO_MATCH_METHODS = ['email', 'username'] as const;

/** Ways a local account matched an external identity during relink preview. */
export const SSO_RELINK_MATCH_METHODS = ['previous_link', 'email', 'username'] as const;

/**
 * Checks whether a string parses as a URL using one of the allowed protocols without embedded
 * userinfo credentials.
 *
 * @param value - Candidate URL string.
 * @param allowedProtocols - Permitted URL schemes including the trailing colon.
 * @returns True when the URL is well formed, has a hostname, and omits embedded credentials.
 */
function isSafeUrl(value: string, allowedProtocols: readonly string[]): boolean {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    return false;
  }

  return (
    allowedProtocols.includes(parsed.protocol) &&
    parsed.hostname.length > 0 &&
    parsed.username === '' &&
    parsed.password === ''
  );
}

/**
 * Ensures every entry in a list has a distinct `groupName` after trimming and case folding.
 *
 * @param items - Entries containing a `groupName`.
 * @returns True when no two entries refer to the same group.
 */
function hasUniqueGroupNames(items: readonly { readonly groupName: string }[]): boolean {
  const seen = new Set<string>();

  for (const item of items) {
    const normalized = item.groupName.trim().toLowerCase();

    if (seen.has(normalized)) {
      return false;
    }
    seen.add(normalized);
  }

  return true;
}

/** Minimal shape checked by {@link refineOidcTransport}. */
type OidcTransportCandidate = {
  readonly kind: 'oidc' | 'ldap';
  readonly issuer?: string;
  readonly allowInsecureHttp?: boolean | undefined;
};

/**
 * Validates that an OIDC issuer uses `https://` unless the owner explicitly opted into
 * `allowInsecureHttp` for a LAN-only provider.
 *
 * @param config - Provider configuration candidate.
 * @param context - Zod refinement context.
 */
function refineOidcTransport(config: OidcTransportCandidate, context: z.RefinementCtx): void {
  if (config.kind !== 'oidc' || config.issuer === undefined) {
    return;
  }

  let actualProtocol: string;

  try {
    actualProtocol = new URL(config.issuer).protocol;
  } catch {
    return;
  }

  if (actualProtocol === 'http:' && config.allowInsecureHttp !== true) {
    context.addIssue({
      code: 'custom',
      path: ['issuer'],
      message: 'OIDC issuer URL must use https:// unless allowInsecureHttp is enabled',
    });
  }
}

/** Minimal shape checked by {@link refineLdapTransport}. */
type LdapTransportCandidate = {
  readonly kind: 'oidc' | 'ldap';
  readonly security?: LdapSecurityMode;
  readonly serverUrl?: string;
};

/**
 * Validates that an LDAP config pairs `ldaps` with `ldaps://` and `starttls` with `ldap://`.
 *
 * @param config - Provider configuration candidate.
 * @param context - Zod refinement context.
 */
function refineLdapTransport(config: LdapTransportCandidate, context: z.RefinementCtx): void {
  if (config.kind !== 'ldap' || config.security === undefined || config.serverUrl === undefined) {
    return;
  }

  const expectedProtocol = config.security === 'ldaps' ? 'ldaps:' : 'ldap:';
  let actualProtocol: string;

  try {
    actualProtocol = new URL(config.serverUrl).protocol;
  } catch {
    return;
  }

  if (actualProtocol !== expectedProtocol) {
    context.addIssue({
      code: 'custom',
      path: ['serverUrl'],
      message:
        config.security === 'ldaps'
          ? 'LDAPS mode requires an ldaps:// server URL'
          : 'StartTLS mode requires an ldap:// server URL',
    });
  }
}

/** Minimal shape checked by {@link refineAccessPolicyForKind}. */
type AccessPolicyCandidate = {
  readonly config: { readonly kind: 'oidc' | 'ldap' };
  readonly defaultAccessPolicy: 'blocked' | 'approve';
  readonly groups: readonly { readonly policy: 'blocked' | 'approve' | 'auto' }[];
};

/**
 * Validates provider-specific access policy rules on activate and switch payloads.
 *
 * For LDAP, the default policy must stay `'blocked'` and at least one group must grant
 * `'approve'` or `'auto'`.
 *
 * @param payload - Activate or switch request candidate.
 * @param context - Zod refinement context.
 */
function refineAccessPolicyForKind(payload: AccessPolicyCandidate, context: z.RefinementCtx): void {
  if (payload.config.kind !== 'ldap') {
    return;
  }

  if (payload.defaultAccessPolicy !== 'blocked') {
    context.addIssue({
      code: 'custom',
      path: ['defaultAccessPolicy'],
      message: 'LDAP requires defaultAccessPolicy to be blocked',
    });
  }

  if (!payload.groups.some((group) => group.policy === 'approve' || group.policy === 'auto')) {
    context.addIssue({
      code: 'custom',
      path: ['groups'],
      message: 'LDAP requires at least one group with approve or auto policy',
    });
  }
}

/** Optional owner password confirmation field (omitted when session grace is still active). */
const confirmPasswordField = z.string().min(1).max(1_024).optional();

/** HTTP or HTTPS URL without embedded credentials, used for OIDC issuers (refined by `allowInsecureHttp`). */
const oidcIssuerUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2_048)
  .refine(
    (value) => isSafeUrl(value, ['https:', 'http:']),
    'Must be a valid https:// or http:// URL',
  );

/** LDAP/LDAPS server URL without embedded credentials. */
const ldapUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2_048)
  .refine(
    (value) => isSafeUrl(value, ['ldaps:', 'ldap:']),
    'Must be a valid ldaps:// or ldap:// URL',
  );

/** Canonical NebulaHome base URL used to build OIDC redirect URIs (no query, hash, or userinfo). */
export const ssoPublicUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2_048)
  .refine((value) => {
    if (!isSafeUrl(value, ['https:', 'http:'])) {
      return false;
    }

    const parsed = new URL(value);

    return parsed.search === '' && parsed.hash === '';
  }, 'Must be a valid http:// or https:// base URL without query or fragment');

/** Normalized local username accepted during identity approval or conflict resolution. */
export const ssoUsernameSchema = z
  .string()
  .regex(
    SSO_USERNAME_PATTERN,
    'Must be 2-32 lowercase letters, digits, dot, dash, or underscore, starting with a letter or digit',
  );

/** Trimmed, bounded group name from OIDC claims or LDAP directories. */
export const ssoGroupNameSchema = z.string().trim().min(1).max(SSO_GROUP_NAME_MAX_LENGTH);

/** Masked marker served in API responses wherever a secret is stored sealed at rest. */
export const sealedSecretMaskSchema = z.strictObject({
  $sealed: z.literal(true),
});

/** Masked marker served in API responses wherever a secret is stored sealed at rest. */
export type SealedSecretMask = z.output<typeof sealedSecretMaskSchema>;

/** Summary metadata extracted from a custom Root CA or server TLS certificate. */
export const caCertificateInfoSchema = z.object({
  subject: z.string(),
  issuer: z.string(),
  validFrom: timestampSchema,
  validTo: timestampSchema,
  fingerprintSha256: z.string(),
});

/** Summary metadata extracted from a custom Root CA or server TLS certificate. */
export type CaCertificateInfo = z.output<typeof caCertificateInfoSchema>;

// ---------------------------------------------------------------------------------------------
// Provider configuration schemas
// ---------------------------------------------------------------------------------------------

/** Base object schema for a masked OIDC provider configuration returned by the API. */
const oidcProviderConfigObjectSchema = z.strictObject({
  kind: z.literal('oidc'),
  issuer: oidcIssuerUrlSchema,
  clientId: z.string().min(1).max(512),
  clientSecret: sealedSecretMaskSchema.nullable(),
  scopes: z.array(z.string().min(1).max(128)).min(1).max(32),
  groupsClaim: z.string().min(1).max(128).default('groups'),
  usernameClaim: z.string().min(1).max(128).default('preferred_username'),
  emailClaim: z.string().min(1).max(128).default('email'),
  displayNameClaim: z.string().min(1).max(128).default('name'),
  customCaPem: z.string().max(SSO_CUSTOM_CA_MAX_BYTES).nullable().default(null),
  customCaInfo: caCertificateInfoSchema.nullable().default(null),
  allowInsecureHttp: z.boolean().default(false),
  isGoogleProvider: z.boolean().default(false),
  pkceMethod: z.literal('S256').default('S256'),
});

/** Masked OIDC provider configuration returned by the API. */
export const oidcProviderConfigSchema =
  oidcProviderConfigObjectSchema.superRefine(refineOidcTransport);

/** Masked OIDC provider configuration returned by the API. */
export type OidcProviderConfig = z.output<typeof oidcProviderConfigSchema>;

/** Base object schema for creating or updating an OIDC provider configuration. */
const oidcProviderConfigInputObjectSchema = z.strictObject({
  kind: z.literal('oidc'),
  issuer: oidcIssuerUrlSchema,
  clientId: z.string().trim().min(1).max(512),
  /** Omitted keeps the stored secret; never sent back masked. */
  clientSecret: z.string().min(1).max(SSO_SECRET_MAX_LENGTH).optional(),
  scopes: z.array(z.string().trim().min(1).max(128)).min(1).max(32).optional(),
  groupsClaim: z.string().trim().min(1).max(128).optional(),
  usernameClaim: z.string().trim().min(1).max(128).optional(),
  emailClaim: z.string().trim().min(1).max(128).optional(),
  displayNameClaim: z.string().trim().min(1).max(128).optional(),
  /** Omitted keeps the stored CA bundle; null removes it. */
  customCaPem: z.string().max(SSO_CUSTOM_CA_MAX_BYTES).nullable().optional(),
  /** Explicit owner opt-in allowing unencrypted `http://` OIDC endpoints on a trusted LAN. */
  allowInsecureHttp: z.boolean().optional(),
  isGoogleProvider: z.boolean().optional(),
});

/** OIDC provider configuration accepted on save, test, activate, or switch. */
export const oidcProviderConfigInputSchema =
  oidcProviderConfigInputObjectSchema.superRefine(refineOidcTransport);

/** OIDC provider configuration accepted on save, test, activate, or switch. */
export type OidcProviderConfigInput = z.output<typeof oidcProviderConfigInputSchema>;

/** Directory attribute mapping used when reading users and groups from LDAP. */
export const ldapAttributeMappingSchema = z.strictObject({
  externalId: z.string().trim().min(1).max(128),
  username: z.string().trim().min(1).max(128),
  email: z.string().trim().min(1).max(128),
  displayName: z.string().trim().min(1).max(128),
  groups: z.string().trim().min(1).max(128),
  avatar: z.string().trim().min(1).max(128).nullable().default(null),
});

/** Directory attribute mapping used when reading users and groups from LDAP. */
export type LdapAttributeMapping = z.output<typeof ldapAttributeMappingSchema>;

/** Base object schema for a masked LDAP provider configuration returned by the API. */
const ldapProviderConfigObjectSchema = z.strictObject({
  kind: z.literal('ldap'),
  preset: ldapPresetIdSchema,
  serverUrl: ldapUrlSchema,
  security: ldapSecurityModeSchema,
  bindDn: z.string().min(1).max(512),
  bindPassword: sealedSecretMaskSchema.nullable(),
  baseDn: z.string().min(1).max(512),
  userSearchBase: z.string().max(512).nullable().default(null),
  groupSearchBase: z.string().max(512).nullable().default(null),
  userFilter: z.string().min(1).max(512),
  groupFilter: z.string().min(1).max(512),
  nestedGroups: z.boolean().default(false),
  attributes: ldapAttributeMappingSchema,
  customCaPem: z.string().max(SSO_CUSTOM_CA_MAX_BYTES).nullable().default(null),
  customCaInfo: caCertificateInfoSchema.nullable().default(null),
  hint: z.string().max(256).nullable().default(null),
});

/** Masked LDAP provider configuration returned by the API. */
export const ldapProviderConfigSchema =
  ldapProviderConfigObjectSchema.superRefine(refineLdapTransport);

/** Masked LDAP provider configuration returned by the API. */
export type LdapProviderConfig = z.output<typeof ldapProviderConfigSchema>;

/** Base object schema for creating or updating an LDAP provider configuration. */
const ldapProviderConfigInputObjectSchema = z.strictObject({
  kind: z.literal('ldap'),
  preset: ldapPresetIdSchema,
  serverUrl: ldapUrlSchema,
  security: ldapSecurityModeSchema,
  bindDn: z.string().trim().min(1).max(512),
  /** Omitted keeps the stored bind password; empty strings are rejected. */
  bindPassword: z.string().min(1).max(SSO_SECRET_MAX_LENGTH).optional(),
  baseDn: z.string().trim().min(1).max(512),
  userSearchBase: z.string().trim().max(512).nullable().optional(),
  groupSearchBase: z.string().trim().max(512).nullable().optional(),
  userFilter: z.string().trim().min(1).max(512),
  groupFilter: z.string().trim().min(1).max(512),
  nestedGroups: z.boolean().optional(),
  attributes: ldapAttributeMappingSchema,
  /** Omitted keeps the stored CA bundle; null removes it. */
  customCaPem: z.string().max(SSO_CUSTOM_CA_MAX_BYTES).nullable().optional(),
  hint: z.string().trim().max(256).nullable().optional(),
});

/** LDAP provider configuration accepted on save, test, preview, activate, or switch. */
export const ldapProviderConfigInputSchema =
  ldapProviderConfigInputObjectSchema.superRefine(refineLdapTransport);

/** LDAP provider configuration accepted on save, test, preview, activate, or switch. */
export type LdapProviderConfigInput = z.output<typeof ldapProviderConfigInputSchema>;

/** Discriminated union of masked SSO provider configurations returned by the API. */
export const ssoProviderConfigSchema = z
  .discriminatedUnion('kind', [oidcProviderConfigObjectSchema, ldapProviderConfigObjectSchema])
  .superRefine(refineOidcTransport)
  .superRefine(refineLdapTransport);

/** Discriminated union of masked SSO provider configurations returned by the API. */
export type SsoProviderConfig = z.output<typeof ssoProviderConfigSchema>;

/** Discriminated union of SSO provider configurations accepted by write endpoints. */
export const ssoProviderConfigInputSchema = z
  .discriminatedUnion('kind', [
    oidcProviderConfigInputObjectSchema,
    ldapProviderConfigInputObjectSchema,
  ])
  .superRefine(refineOidcTransport)
  .superRefine(refineLdapTransport);

/** Discriminated union of SSO provider configurations accepted by write endpoints. */
export type SsoProviderConfigInput = z.output<typeof ssoProviderConfigInputSchema>;

// ---------------------------------------------------------------------------------------------
// Health, overview, and connection schemas
// ---------------------------------------------------------------------------------------------

/** One 20-minute reachability bucket or rolled-up overview bar. */
export const ssoHealthSampleSchema = z.object({
  bucketAt: timestampSchema,
  status: ssoHealthStatusSchema,
  okCount: z.int().min(0),
  failCount: z.int().min(0),
  latencyMs: z.int().min(0).nullable(),
  lastError: z.string().nullable(),
});

/** One 20-minute reachability bucket or rolled-up overview bar. */
export type SsoHealthSample = z.output<typeof ssoHealthSampleSchema>;

/** Health rollup shown on the SSO overview card. */
export const ssoHealthSummarySchema = z.object({
  status: ssoHealthStatusSchema,
  isReachable: z.boolean(),
  unreachableSince: timestampSchema.nullable(),
  uptimePercent24h: z.number().min(0).max(100).nullable(),
  lastLatencyMs: z.int().min(0).nullable(),
  lastError: z.string().nullable(),
  buckets: z.array(ssoHealthSampleSchema).max(SSO_HEALTH_OVERVIEW_BARS),
});

/** Health rollup shown on the SSO overview card. */
export type SsoHealthSummary = z.output<typeof ssoHealthSummarySchema>;

/** Summary of the latest background or manual sync / refresh-token check. */
export const ssoLastSyncResultSchema = z.object({
  outcome: z.enum(SSO_SYNC_OUTCOMES),
  finishedAt: timestampSchema,
  usersSeen: z.int().min(0).optional(),
  usersCreated: z.int().min(0).optional(),
  usersUpdated: z.int().min(0).optional(),
  usersDeactivated: z.int().min(0).optional(),
  usersPending: z.int().min(0).optional(),
  groupsSeen: z.int().min(0).optional(),
  reverifyCount: z.int().min(0).optional(),
  error: z.string().nullable().optional(),
});

/** Summary of the latest background or manual sync / refresh-token check. */
export type SsoLastSyncResult = z.output<typeof ssoLastSyncResultSchema>;

/** Identity counters shown across the SSO overview and Settings tree. */
export const ssoCountsSchema = z.object({
  linked: z.int().min(0),
  pending: z.int().min(0),
  conflicts: z.int().min(0),
  declined: z.int().min(0),
  relink: z.int().min(0),
});

/** Identity counters shown across the SSO overview and Settings tree. */
export type SsoCounts = z.output<typeof ssoCountsSchema>;

/** Active or configured SSO provider overview returned by `GET /api/v1/sso`. */
export const ssoProviderOverviewSchema = z.object({
  id: z.uuid(),
  kind: ssoProviderKindSchema,
  realm: z.string(),
  label: z.string(),
  isEnabled: z.boolean(),
  publicUrl: z.string().nullable(),
  defaultAccessPolicy: ssoDefaultAccessPolicySchema,
  allowLocalCredentials: z.boolean(),
  config: ssoProviderConfigSchema,
  health: ssoHealthSummarySchema,
  unreachableSince: timestampSchema.nullable(),
  counts: ssoCountsSchema,
  lastSyncAt: timestampSchema.nullable(),
  lastSyncResult: ssoLastSyncResultSchema.nullable(),
  updatedAt: timestampSchema,
});

/** Active or configured SSO provider overview returned by `GET /api/v1/sso`. */
export type SsoProviderOverview = z.output<typeof ssoProviderOverviewSchema>;

/** Full response body of `GET /api/v1/sso`, supporting the unconfigured empty state. */
export const ssoOverviewResponseSchema = z.object({
  provider: ssoProviderOverviewSchema.nullable(),
  counts: ssoCountsSchema,
});

/** Full response body of `GET /api/v1/sso`. */
export type SsoOverviewResponse = z.output<typeof ssoOverviewResponseSchema>;

/** Connection settings returned by `GET /api/v1/sso/connection`. */
export const ssoConnectionViewSchema = z.object({
  id: z.uuid(),
  kind: ssoProviderKindSchema,
  realm: z.string(),
  label: z.string(),
  isEnabled: z.boolean(),
  publicUrl: z.string().nullable(),
  redirectUri: z.string().nullable(),
  config: ssoProviderConfigSchema,
  updatedAt: timestampSchema,
});

/** Connection settings returned by `GET /api/v1/sso/connection`. */
export type SsoConnectionView = z.output<typeof ssoConnectionViewSchema>;

/** What `PUT /api/v1/sso/connection` accepts. */
export const updateSsoConnectionSchema = z
  .strictObject({
    label: z.string().trim().min(1).max(80).optional(),
    publicUrl: ssoPublicUrlSchema.nullable().optional(),
    config: ssoProviderConfigInputSchema.optional(),
    confirmPassword: confirmPasswordField,
  })
  .refine(
    (body) => body.label !== undefined || body.publicUrl !== undefined || body.config !== undefined,
    { message: 'Nothing to change' },
  );

/** What `PUT /api/v1/sso/connection` accepts. */
export type UpdateSsoConnection = z.output<typeof updateSsoConnectionSchema>;

// ---------------------------------------------------------------------------------------------
// Connection test, dry-run OIDC sign-in, and LDAP preview
// ---------------------------------------------------------------------------------------------

/** What `POST /api/v1/sso/test-connection` accepts. */
export const ssoTestConnectionRequestSchema = z.strictObject({
  config: ssoProviderConfigInputSchema,
  publicUrl: ssoPublicUrlSchema.nullable().optional(),
  useStoredSecrets: z.boolean().default(false),
});

/** What `POST /api/v1/sso/test-connection` accepts. */
export type SsoTestConnectionRequest = z.output<typeof ssoTestConnectionRequestSchema>;

/** Discovered OIDC provider metadata returned by connection diagnostics. */
export const ssoOidcDiscoveryInfoSchema = z.object({
  issuer: z.string(),
  authorizationEndpoint: z.string(),
  tokenEndpoint: z.string(),
  userinfoEndpoint: z.string().nullable(),
  jwksUri: z.string(),
  supportedAlgs: z.array(z.string()),
  supportsOfflineAccess: z.boolean(),
  certificate: caCertificateInfoSchema.nullable(),
});

/** Discovered OIDC provider metadata returned by connection diagnostics. */
export type SsoOidcDiscoveryInfo = z.output<typeof ssoOidcDiscoveryInfoSchema>;

/** LDAP bind and TLS diagnostic summary returned by connection testing. */
export const ssoLdapTestInfoSchema = z.object({
  bindSucceeded: z.boolean(),
  security: ldapSecurityModeSchema,
  baseDnFound: z.boolean(),
  userCountEstimate: z.int().min(0).nullable(),
  certificate: caCertificateInfoSchema.nullable(),
});

/** LDAP bind and TLS diagnostic summary returned by connection testing. */
export type SsoLdapTestInfo = z.output<typeof ssoLdapTestInfoSchema>;

/** What `POST /api/v1/sso/test-connection` answers. */
export const ssoTestConnectionResponseSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ok: z.boolean(),
    kind: z.literal('oidc'),
    latencyMs: z.int().min(0),
    discovery: ssoOidcDiscoveryInfoSchema.nullable(),
    error: z.string().nullable(),
  }),
  z.strictObject({
    ok: z.boolean(),
    kind: z.literal('ldap'),
    latencyMs: z.int().min(0),
    ldap: ssoLdapTestInfoSchema.nullable(),
    error: z.string().nullable(),
  }),
]);

/** What `POST /api/v1/sso/test-connection` answers. */
export type SsoTestConnectionResponse = z.output<typeof ssoTestConnectionResponseSchema>;

/** What `POST /api/v1/sso/test-sign-in/start` answers. */
export const ssoTestSignInStartResponseSchema = z.object({
  authorizationUrl: z.string(),
  flowId: z.string().min(1).max(128),
  expiresAt: timestampSchema,
});

/** What `POST /api/v1/sso/test-sign-in/start` answers. */
export type SsoTestSignInStartResponse = z.output<typeof ssoTestSignInStartResponseSchema>;

/** What `GET /api/v1/sso/test-sign-in/:flowId` answers. */
export const ssoTestSignInResultSchema = z.object({
  status: z.enum(SSO_TEST_SIGN_IN_STATUSES),
  sub: z.string().nullable(),
  email: z.string().nullable(),
  emailVerified: z.boolean().nullable(),
  groups: z.array(z.string()),
  hasRefreshToken: z.boolean().nullable(),
  signingAlg: z.string().nullable(),
  kid: z.string().nullable(),
  latencyMs: z.int().min(0).nullable(),
  error: z.string().nullable(),
});

/** What `GET /api/v1/sso/test-sign-in/:flowId` answers. */
export type SsoTestSignInResult = z.output<typeof ssoTestSignInResultSchema>;

/** What `POST /api/v1/sso/ldap/preview` accepts. */
export const ssoLdapPreviewRequestSchema = z.strictObject({
  config: ldapProviderConfigInputSchema,
  useStoredSecrets: z.boolean().default(false),
  limit: z.int().min(1).max(50).default(10),
});

/** What `POST /api/v1/sso/ldap/preview` accepts. */
export type SsoLdapPreviewRequest = z.output<typeof ssoLdapPreviewRequestSchema>;

/** One organizational unit entry discovered during LDAP preview. */
export const ssoLdapOuEntrySchema = z.object({
  dn: z.string(),
  name: z.string(),
  userCount: z.int().min(0).nullable(),
});

/** One organizational unit entry discovered during LDAP preview. */
export type SsoLdapOuEntry = z.output<typeof ssoLdapOuEntrySchema>;

/** One sample directory user mapped using the candidate LDAP attribute mapping. */
export const ssoLdapPreviewUserSchema = z.object({
  dn: z.string(),
  externalId: z.string(),
  username: z.string().nullable(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  groups: z.array(z.string()),
  isDisabled: z.boolean(),
});

/** One sample directory user mapped using the candidate LDAP attribute mapping. */
export type SsoLdapPreviewUser = z.output<typeof ssoLdapPreviewUserSchema>;

/** A group seen in the provider with its latest member count. */
export const ssoKnownGroupSchema = z.object({
  name: z.string(),
  memberCount: z.int().min(0),
  lastSeenAt: timestampSchema.nullable().default(null),
});

/** A group seen in the provider with its latest member count. */
export type SsoKnownGroup = z.output<typeof ssoKnownGroupSchema>;

/** What `POST /api/v1/sso/ldap/preview` answers. */
export const ssoLdapPreviewResponseSchema = z.object({
  ous: z.array(ssoLdapOuEntrySchema),
  users: z.array(ssoLdapPreviewUserSchema),
  detectedGroups: z.array(ssoKnownGroupSchema),
  totalUsersEstimate: z.int().min(0).nullable(),
  truncated: z.boolean(),
});

/** What `POST /api/v1/sso/ldap/preview` answers. */
export type SsoLdapPreviewResponse = z.output<typeof ssoLdapPreviewResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Access policy matrix and role mapping schemas
// ---------------------------------------------------------------------------------------------

/** One configured group access rule as returned by the API. */
export const ssoAccessGroupSchema = z.object({
  groupName: ssoGroupNameSchema,
  policy: ssoAccessPolicySchema,
  seenMemberCount: z.int().min(0).default(0),
  lastSeenAt: timestampSchema.nullable().default(null),
});

/** One configured group access rule as returned by the API. */
export type SsoAccessGroup = z.output<typeof ssoAccessGroupSchema>;

/** One group access rule accepted in write payloads. */
export const ssoAccessGroupInputSchema = z.strictObject({
  groupName: ssoGroupNameSchema,
  policy: ssoAccessPolicySchema,
});

/** One group access rule accepted in write payloads. */
export type SsoAccessGroupInput = z.output<typeof ssoAccessGroupInputSchema>;

/** What `GET /api/v1/sso/access` answers. */
export const ssoAccessViewSchema = z.object({
  kind: ssoProviderKindSchema,
  defaultAccessPolicy: ssoDefaultAccessPolicySchema,
  groups: z.array(ssoAccessGroupSchema),
  knownGroups: z.array(ssoKnownGroupSchema),
});

/** What `GET /api/v1/sso/access` answers. */
export type SsoAccessView = z.output<typeof ssoAccessViewSchema>;

/** What `PUT /api/v1/sso/access` accepts. */
export const updateSsoAccessSchema = z.strictObject({
  defaultAccessPolicy: ssoDefaultAccessPolicySchema,
  groups: z
    .array(ssoAccessGroupInputSchema)
    .max(500)
    .refine(hasUniqueGroupNames, 'Each group may appear only once'),
  confirmPassword: confirmPasswordField,
});

/** What `PUT /api/v1/sso/access` accepts. */
export type UpdateSsoAccess = z.output<typeof updateSsoAccessSchema>;

/** One group-to-role mapping row returned by `GET /api/v1/sso/roles`. */
export const ssoRoleMappingItemSchema = z.object({
  groupName: ssoGroupNameSchema,
  roleId: z.uuid(),
  roleKey: z.string().optional(),
  roleName: z.string().optional(),
  sortOrder: z.int().min(0),
});

/** One group-to-role mapping row returned by `GET /api/v1/sso/roles`. */
export type SsoRoleMappingItem = z.output<typeof ssoRoleMappingItemSchema>;

/** One group-to-role mapping row accepted in write payloads. */
export const ssoRoleMappingInputSchema = z.strictObject({
  groupName: ssoGroupNameSchema,
  roleId: z.uuid(),
  sortOrder: z.int().min(0),
});

/** One group-to-role mapping row accepted in write payloads. */
export type SsoRoleMappingInput = z.output<typeof ssoRoleMappingInputSchema>;

/** A role eligible for SSO assignment (excludes `owner` and `service`). */
export const ssoEligibleRoleSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  isBuiltin: z.boolean(),
  canBeDefault: z.boolean(),
});

/** A role eligible for SSO assignment. */
export type SsoEligibleRole = z.output<typeof ssoEligibleRoleSchema>;

/** What `GET /api/v1/sso/roles` answers. */
export const ssoRolesViewSchema = z.object({
  defaultRoleId: z.uuid(),
  mappings: z.array(ssoRoleMappingItemSchema),
  knownGroups: z.array(ssoKnownGroupSchema),
  eligibleRoles: z.array(ssoEligibleRoleSchema),
});

/** What `GET /api/v1/sso/roles` answers. */
export type SsoRolesView = z.output<typeof ssoRolesViewSchema>;

/** What `PUT /api/v1/sso/roles` accepts. */
export const updateSsoRolesSchema = z.strictObject({
  defaultRoleId: z.uuid(),
  mappings: z
    .array(ssoRoleMappingInputSchema)
    .max(500)
    .refine(hasUniqueGroupNames, 'Each group may map to only one role'),
  confirmPassword: confirmPasswordField,
});

/** What `PUT /api/v1/sso/roles` accepts. */
export type UpdateSsoRoles = z.output<typeof updateSsoRolesSchema>;

// ---------------------------------------------------------------------------------------------
// Match preview, activate, switch, and hybrid credentials
// ---------------------------------------------------------------------------------------------

/** What `POST /api/v1/sso/match-preview` accepts. */
export const ssoMatchPreviewRequestSchema = z.strictObject({
  config: ssoProviderConfigInputSchema,
  publicUrl: ssoPublicUrlSchema.nullable().optional(),
  defaultAccessPolicy: ssoDefaultAccessPolicySchema.optional(),
  groups: z
    .array(ssoAccessGroupInputSchema)
    .max(500)
    .refine(hasUniqueGroupNames, 'Each group may appear only once')
    .optional(),
  useStoredSecrets: z.boolean().default(false),
});

/** What `POST /api/v1/sso/match-preview` accepts. */
export type SsoMatchPreviewRequest = z.output<typeof ssoMatchPreviewRequestSchema>;

/** One candidate match between an external identity and an existing local account. */
export const ssoMatchPreviewItemSchema = z.object({
  externalId: z.string(),
  externalUsername: z.string().nullable(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  matchedUserId: z.uuid(),
  matchedUsername: z.string(),
  matchedDisplayName: z.string(),
  matchedEmail: z.string().nullable(),
  matchBy: z.enum(SSO_MATCH_METHODS),
});

/** One candidate match between an external identity and an existing local account. */
export type SsoMatchPreviewItem = z.output<typeof ssoMatchPreviewItemSchema>;

/** What `POST /api/v1/sso/match-preview` answers. */
export const ssoMatchPreviewResponseSchema = z.object({
  matches: z.array(ssoMatchPreviewItemSchema),
  newUsersCount: z.int().min(0),
  existingSsoUsersCount: z.int().min(0),
});

/** What `POST /api/v1/sso/match-preview` answers. */
export type SsoMatchPreviewResponse = z.output<typeof ssoMatchPreviewResponseSchema>;

/** Base object schema shared by activate and switch requests. */
const ssoActivateObjectSchema = z.strictObject({
  label: z.string().trim().min(1).max(80),
  publicUrl: ssoPublicUrlSchema.nullable().default(null),
  config: ssoProviderConfigInputSchema,
  defaultAccessPolicy: ssoDefaultAccessPolicySchema,
  groups: z
    .array(ssoAccessGroupInputSchema)
    .max(500)
    .refine(hasUniqueGroupNames, 'Each group may appear only once'),
  defaultRoleId: z.uuid().optional(),
  roleMappings: z
    .array(ssoRoleMappingInputSchema)
    .max(500)
    .refine(hasUniqueGroupNames, 'Each group may map to only one role')
    .optional(),
  allowLocalCredentials: z.boolean().default(false),
  confirmPassword: confirmPasswordField,
});

/** What `POST /api/v1/sso/activate` accepts. */
export const ssoActivateRequestSchema =
  ssoActivateObjectSchema.superRefine(refineAccessPolicyForKind);

/** What `POST /api/v1/sso/activate` accepts. */
export type SsoActivateRequest = z.output<typeof ssoActivateRequestSchema>;

/** What `POST /api/v1/sso/switch` accepts (atomic cut-over to a new provider). */
export const ssoSwitchRequestSchema =
  ssoActivateObjectSchema.superRefine(refineAccessPolicyForKind);

/** What `POST /api/v1/sso/switch` accepts. */
export type SsoSwitchRequest = z.output<typeof ssoSwitchRequestSchema>;

/** What `PUT /api/v1/sso/hybrid` accepts. */
export const ssoHybridUpdateSchema = z.strictObject({
  allowLocalCredentials: z.boolean(),
  confirmPassword: confirmPasswordField,
});

/** What `PUT /api/v1/sso/hybrid` accepts. */
export type SsoHybridUpdate = z.output<typeof ssoHybridUpdateSchema>;

// ---------------------------------------------------------------------------------------------
// Identities, approvals queue, declined list, and relink
// ---------------------------------------------------------------------------------------------

/** Summary of a colliding local user attached to a conflict identity. */
export const ssoConflictUserSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  displayName: z.string(),
  email: z.email().nullable(),
  role: z.string(),
  matchedBy: z.enum(SSO_MATCH_METHODS),
});

/** Summary of a colliding local user attached to a conflict identity. */
export type SsoConflictUser = z.output<typeof ssoConflictUserSchema>;

/** Minimal role summary attached to a pending or linked identity. */
export const ssoAssignedRoleSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
});

/** Minimal role summary attached to a pending or linked identity. */
export type SsoAssignedRole = z.output<typeof ssoAssignedRoleSchema>;

/** One external identity record as returned in queues and detail views. */
export const ssoIdentityViewSchema = z.object({
  id: z.uuid(),
  providerId: z.uuid(),
  userId: z.uuid().nullable(),
  externalId: z.string(),
  externalUsername: z.string().nullable(),
  email: z.email().nullable(),
  emailVerified: z.boolean(),
  displayName: z.string().nullable(),
  groups: z.array(z.string()),
  status: ssoIdentityStatusSchema,
  suggestedUsername: z.string().nullable(),
  assignedRole: ssoAssignedRoleSchema.nullable(),
  conflictUser: ssoConflictUserSchema.nullable(),
  profileFromDirectory: z.boolean(),
  lastVerifiedAt: timestampSchema.nullable(),
  lastSeenAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
});

/** One external identity record as returned in queues and detail views. */
export type SsoIdentityView = z.output<typeof ssoIdentityViewSchema>;

/** Query parameters accepted by `GET /api/v1/sso/approvals`. */
export const ssoApprovalsQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().max(128).optional(),
  status: z.enum(SSO_APPROVAL_STATUS_FILTERS).default('all'),
  group: ssoGroupNameSchema.optional(),
});

/** Query parameters accepted by `GET /api/v1/sso/approvals`. */
export type SsoApprovalsQuery = z.output<typeof ssoApprovalsQuerySchema>;

/** Counts displayed alongside the approvals queue. */
export const ssoApprovalsCountsSchema = z.object({
  total: z.int().min(0),
  ready: z.int().min(0),
  conflicts: z.int().min(0),
});

/** Counts displayed alongside the approvals queue. */
export type SsoApprovalsCounts = z.output<typeof ssoApprovalsCountsSchema>;

/** Cursor-paginated response returned by `GET /api/v1/sso/approvals`. */
export const ssoApprovalsPageSchema = z.object({
  items: z.array(ssoIdentityViewSchema),
  nextCursor: z.string().optional(),
  counts: ssoApprovalsCountsSchema,
  groups: z.array(z.string()),
});

/** Cursor-paginated response returned by `GET /api/v1/sso/approvals`. */
export type SsoApprovalsPage = z.output<typeof ssoApprovalsPageSchema>;

/** What `POST /api/v1/sso/approvals/:identityId/approve` accepts. */
export const ssoApproveIdentityRequestSchema = z.strictObject({
  /** Optional username override when creating a new local account. */
  username: ssoUsernameSchema.optional(),
  /** Required when approving an identity flagged as a conflict. */
  conflictResolution: z.enum(SSO_CONFLICT_RESOLUTION_MODES).optional(),
  /** Explicit target user when resolving a conflict with `link`. */
  linkUserId: z.uuid().optional(),
  /** Optional role override for the approved user (never `owner` or `service`). */
  roleId: z.uuid().optional(),
  /** Required (subject to 5-minute grace) when linking to an existing local account. */
  confirmPassword: confirmPasswordField,
});

/** What `POST /api/v1/sso/approvals/:identityId/approve` accepts. */
export type SsoApproveIdentityRequest = z.output<typeof ssoApproveIdentityRequestSchema>;

/** What `POST /api/v1/sso/approvals/bulk` accepts. */
export const ssoBulkApprovalsRequestSchema = z.strictObject({
  action: z.enum(SSO_BULK_APPROVAL_ACTIONS),
  identityIds: z.array(z.uuid()).min(1).max(200),
});

/** What `POST /api/v1/sso/approvals/bulk` accepts. */
export type SsoBulkApprovalsRequest = z.output<typeof ssoBulkApprovalsRequestSchema>;

/** What `POST /api/v1/sso/approvals/bulk` answers. */
export const ssoBulkApprovalsResponseSchema = z.object({
  action: z.enum(SSO_BULK_APPROVAL_ACTIONS),
  processedIds: z.array(z.uuid()),
  skipped: z.array(
    z.object({
      identityId: z.uuid(),
      reason: z.string(),
    }),
  ),
});

/** What `POST /api/v1/sso/approvals/bulk` answers. */
export type SsoBulkApprovalsResponse = z.output<typeof ssoBulkApprovalsResponseSchema>;

/** One declined or deleted external identity shown on `Users > Declined`. */
export const ssoDeclinedIdentitySchema = z.object({
  id: z.uuid(),
  externalId: z.string(),
  externalUsername: z.string().nullable(),
  email: z.email().nullable(),
  displayName: z.string().nullable(),
  groups: z.array(z.string()),
  excludedReason: z.enum(SSO_EXCLUDED_REASONS),
  excludedBy: z
    .object({
      id: z.uuid(),
      username: z.string(),
      displayName: z.string(),
    })
    .nullable(),
  updatedAt: timestampSchema,
});

/** One declined or deleted external identity shown on `Users > Declined`. */
export type SsoDeclinedIdentity = z.output<typeof ssoDeclinedIdentitySchema>;

/** What `GET /api/v1/sso/declined` answers. */
export const ssoDeclinedListResponseSchema = z.object({
  items: z.array(ssoDeclinedIdentitySchema),
});

/** What `GET /api/v1/sso/declined` answers. */
export type SsoDeclinedListResponse = z.output<typeof ssoDeclinedListResponseSchema>;

/** One candidate identity awaiting relink after switching providers. */
export const ssoRelinkCandidateSchema = z.object({
  identityId: z.uuid(),
  externalId: z.string(),
  externalUsername: z.string().nullable(),
  email: z.email().nullable(),
  displayName: z.string().nullable(),
  groups: z.array(z.string()),
  matchedUser: z
    .object({
      id: z.uuid(),
      username: z.string(),
      displayName: z.string(),
      email: z.email().nullable(),
      role: z.string(),
    })
    .nullable(),
  matchBy: z.enum(SSO_RELINK_MATCH_METHODS).nullable(),
});

/** One candidate identity awaiting relink after switching providers. */
export type SsoRelinkCandidate = z.output<typeof ssoRelinkCandidateSchema>;

/** What `GET /api/v1/sso/relink` answers. */
export const ssoRelinkPreviewResponseSchema = z.object({
  items: z.array(ssoRelinkCandidateSchema),
  total: z.int().min(0),
});

/** What `GET /api/v1/sso/relink` answers. */
export type SsoRelinkPreviewResponse = z.output<typeof ssoRelinkPreviewResponseSchema>;

/** What `POST /api/v1/sso/relink` accepts. */
export const ssoRelinkApplyRequestSchema = z.strictObject({
  links: z
    .array(
      z.strictObject({
        identityId: z.uuid(),
        userId: z.uuid(),
      }),
    )
    .min(1)
    .max(500),
  keepProfile: z.boolean().default(true),
  confirmPassword: confirmPasswordField,
});

/** What `POST /api/v1/sso/relink` accepts. */
export type SsoRelinkApplyRequest = z.output<typeof ssoRelinkApplyRequestSchema>;

// ---------------------------------------------------------------------------------------------
// Turn off, unlink, link, and merge
// ---------------------------------------------------------------------------------------------

/** Per-user conversion preview returned before turning SSO off. */
export const ssoTurnOffUserPreviewSchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  displayName: z.string(),
  email: z.email().nullable(),
  role: z.string(),
  conversionSource: z.enum(SSO_TURN_OFF_USER_SOURCES),
  hasHybridPassword: z.boolean(),
  hasCachedDirectoryPassword: z.boolean(),
});

/** Per-user conversion preview returned before turning SSO off. */
export type SsoTurnOffUserPreview = z.output<typeof ssoTurnOffUserPreviewSchema>;

/** What `GET /api/v1/sso/turn-off/preview` answers. */
export const ssoTurnOffPreviewResponseSchema = z.object({
  kind: ssoProviderKindSchema,
  label: z.string(),
  users: z.array(ssoTurnOffUserPreviewSchema),
  counts: z.object({
    total: z.int().min(0),
    directoryPassword: z.int().min(0),
    existingHybridPassword: z.int().min(0),
    oneTimePassword: z.int().min(0),
  }),
});

/** What `GET /api/v1/sso/turn-off/preview` answers. */
export type SsoTurnOffPreviewResponse = z.output<typeof ssoTurnOffPreviewResponseSchema>;

/** What `POST /api/v1/sso/turn-off` accepts. */
export const ssoTurnOffRequestSchema = z.strictObject({
  /** Users to keep active as local accounts; unselected SSO users are deactivated (`sso_off`). */
  keepUserIds: z.array(z.uuid()).max(10_000),
  confirmPassword: confirmPasswordField,
});

/** What `POST /api/v1/sso/turn-off` accepts. */
export type SsoTurnOffRequest = z.output<typeof ssoTurnOffRequestSchema>;

/** One generated one-time password returned once after turn-off conversion (never logged). */
export const ssoOneTimePasswordEntrySchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  password: z.string().min(20),
});

/** One generated one-time password returned once after turn-off conversion. */
export type SsoOneTimePasswordEntry = z.output<typeof ssoOneTimePasswordEntrySchema>;

/** What `POST /api/v1/sso/turn-off` answers. */
export const ssoTurnOffResponseSchema = z.object({
  keptUserCount: z.int().min(0),
  deactivatedUserCount: z.int().min(0),
  oneTimePasswords: z.array(ssoOneTimePasswordEntrySchema),
});

/** What `POST /api/v1/sso/turn-off` answers. */
export type SsoTurnOffResponse = z.output<typeof ssoTurnOffResponseSchema>;

/** What `POST /api/v1/users/:userId/unlink-sso` accepts. */
export const ssoUnlinkUserRequestSchema = z.strictObject({
  confirmPassword: confirmPasswordField,
});

/** What `POST /api/v1/users/:userId/unlink-sso` accepts. */
export type SsoUnlinkUserRequest = z.output<typeof ssoUnlinkUserRequestSchema>;

/** What `POST /api/v1/users/:userId/unlink-sso` answers. */
export const ssoUnlinkUserResponseSchema = z
  .object({
    userId: z.uuid(),
    username: z.string(),
    convertedWith: z.enum(SSO_UNLINK_CONVERTED_WITH),
    oneTimePassword: z.string().min(20).optional(),
  })
  .superRefine((response, context) => {
    if (response.convertedWith === 'one_time_password' && response.oneTimePassword === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['oneTimePassword'],
        message: 'oneTimePassword is required when convertedWith is one_time_password',
      });
    }

    if (
      response.convertedWith === 'existing_hybrid_password' &&
      response.oneTimePassword !== undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['oneTimePassword'],
        message: 'oneTimePassword must be omitted when convertedWith is existing_hybrid_password',
      });
    }
  });

/** What `POST /api/v1/users/:userId/unlink-sso` answers. */
export type SsoUnlinkUserResponse = z.output<typeof ssoUnlinkUserResponseSchema>;

/** What `POST /api/v1/users/:userId/link-sso` accepts. */
export const ssoLinkUserRequestSchema = z.strictObject({
  identityId: z.uuid(),
  profileFromDirectory: z.boolean().default(true),
  confirmPassword: confirmPasswordField,
});

/** What `POST /api/v1/users/:userId/link-sso` accepts. */
export type SsoLinkUserRequest = z.output<typeof ssoLinkUserRequestSchema>;

/** Minimal user summary shown in post-hoc merge previews. */
export const ssoMergeUserSummarySchema = z.object({
  id: z.uuid(),
  username: z.string(),
  displayName: z.string(),
  email: z.email().nullable(),
  role: z.string(),
  isActive: z.boolean(),
  hasLocalPassword: z.boolean(),
  hasSsoIdentity: z.boolean(),
});

/** Minimal user summary shown in post-hoc merge previews. */
export type SsoMergeUserSummary = z.output<typeof ssoMergeUserSummarySchema>;

/** Resource counts reassigned from the losing account to the winning account on merge. */
export const ssoMergeResourceCountsSchema = z.object({
  automations: z.int().min(0),
  scenes: z.int().min(0),
  aliases: z.int().min(0),
  dashboards: z.int().min(0),
  dashboardShares: z.int().min(0),
  calendars: z.int().min(0),
  accessTokens: z.int().min(0),
  firewallRules: z.int().min(0),
  packages: z.int().min(0),
  backups: z.int().min(0),
  renamedCalendars: z.array(z.string()).default([]),
  renamedAccessTokens: z.array(z.string()).default([]),
});

/** Resource counts reassigned during merge. */
export type SsoMergeResourceCounts = z.output<typeof ssoMergeResourceCountsSchema>;

/** What `POST /api/v1/users/merge/preview` accepts. */
export const ssoMergePreviewRequestSchema = z
  .strictObject({
    ssoUserId: z.uuid(),
    localUserId: z.uuid(),
    winner: z.enum(SSO_MERGE_WINNERS).default('sso'),
  })
  .refine((body) => body.ssoUserId !== body.localUserId, {
    message: 'Cannot merge an account with itself',
    path: ['localUserId'],
  });

/** What `POST /api/v1/users/merge/preview` accepts. */
export type SsoMergePreviewRequest = z.output<typeof ssoMergePreviewRequestSchema>;

/** What `POST /api/v1/users/merge/preview` answers. */
export const ssoMergePreviewResponseSchema = z.object({
  ssoUser: ssoMergeUserSummarySchema,
  localUser: ssoMergeUserSummarySchema,
  winner: z.enum(SSO_MERGE_WINNERS),
  loserResources: ssoMergeResourceCountsSchema,
  deduplicatesPersonalCalendar: z.boolean(),
});

/** What `POST /api/v1/users/merge/preview` answers. */
export type SsoMergePreviewResponse = z.output<typeof ssoMergePreviewResponseSchema>;

/** What `POST /api/v1/users/merge` accepts. */
export const ssoMergeRequestSchema = z
  .strictObject({
    ssoUserId: z.uuid(),
    localUserId: z.uuid(),
    winner: z.enum(SSO_MERGE_WINNERS),
    confirmPassword: confirmPasswordField,
  })
  .refine((body) => body.ssoUserId !== body.localUserId, {
    message: 'Cannot merge an account with itself',
    path: ['localUserId'],
  });

/** What `POST /api/v1/users/merge` accepts. */
export type SsoMergeRequest = z.output<typeof ssoMergeRequestSchema>;

/** What `POST /api/v1/users/merge` answers. */
export const ssoMergeResponseSchema = z.object({
  winnerUserId: z.uuid(),
  loserUserId: z.uuid(),
  movedResources: ssoMergeResourceCountsSchema,
});

/** What `POST /api/v1/users/merge` answers. */
export type SsoMergeResponse = z.output<typeof ssoMergeResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Activity log and 24-hour health history
// ---------------------------------------------------------------------------------------------

/** One sanitized entry in the SSO activity feed. */
export const ssoActivityEntrySchema = z.object({
  id: z.string(),
  occurredAt: timestampSchema,
  action: z.string(),
  category: z.enum(SSO_ACTIVITY_CATEGORIES),
  severity: z.enum(SSO_ACTIVITY_SEVERITIES),
  summary: z.string(),
  actorUsername: z.string().nullable(),
  targetUsername: z.string().nullable(),
  /** Sanitized context; never carries secrets, passwords, tokens, or OIDC code/state. */
  details: z.record(z.string(), z.unknown()).default({}),
});

/** One sanitized entry in the SSO activity feed. */
export type SsoActivityEntry = z.output<typeof ssoActivityEntrySchema>;

/** Query parameters accepted by `GET /api/v1/sso/activity`. */
export const ssoActivityQuerySchema = pageQuerySchema.extend({
  filter: z.enum(SSO_ACTIVITY_FILTERS).default('all'),
});

/** Query parameters accepted by `GET /api/v1/sso/activity`. */
export type SsoActivityQuery = z.output<typeof ssoActivityQuerySchema>;

/** Sign-ins through the provider on one day of the house's calendar. */
export const ssoSignInDaySchema = z.object({
  /** The day, `YYYY-MM-DD`, in the house's time zone. */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),

  /** Sign-ins that opened a session. */
  succeeded: z.int().min(0),

  /** Sign-ins refused (a wrong password, someone not let in, the provider down); not those waiting. */
  failed: z.int().min(0),
});

/** Sign-ins through the provider on one day of the house's calendar. */
export type SsoSignInDay = z.output<typeof ssoSignInDaySchema>;

/** What `GET /api/v1/sso/activity` answers. */
export const ssoActivityResponseSchema = z.object({
  buckets: z.array(ssoHealthSampleSchema).max(SSO_HEALTH_ACTIVITY_BARS),

  /** The last {@link SSO_SIGN_IN_DAYS} days, oldest first, days without sign-ins included. */
  signIns: z.array(ssoSignInDaySchema).max(SSO_SIGN_IN_DAYS),
  uptimePercent24h: z.number().min(0).max(100).nullable(),
  unreachableSince: timestampSchema.nullable(),
  items: z.array(ssoActivityEntrySchema),
  nextCursor: z.string().optional(),
});

/** What `GET /api/v1/sso/activity` answers. */
export type SsoActivityResponse = z.output<typeof ssoActivityResponseSchema>;

// ---------------------------------------------------------------------------------------------
// Public OIDC flow schemas
// ---------------------------------------------------------------------------------------------

/** What `POST /api/v1/auth/sso/start` accepts. */
export const ssoStartRequestSchema = z.strictObject({
  /** SHA-256 hex digest of the browser-held `sessionStorage` binding secret. */
  browserTokenHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/u, 'Must be a lowercase 64-character SHA-256 hex digest'),
  /** Optional relative return path, validated server-side with `safeReturnTo`. */
  returnTo: z.string().max(1_024).optional(),
});

/** What `POST /api/v1/auth/sso/start` accepts. */
export type SsoStartRequest = z.output<typeof ssoStartRequestSchema>;

/** What `POST /api/v1/auth/sso/start` answers. */
export const ssoStartResponseSchema = z.object({
  authorizationUrl: z.string(),
  flowId: z.string().min(1).max(128),
});

/** What `POST /api/v1/auth/sso/start` answers. */
export type SsoStartResponse = z.output<typeof ssoStartResponseSchema>;

/** What `POST /api/v1/auth/sso/complete` accepts. */
export const ssoCompleteRequestSchema = z.strictObject({
  flowId: z.string().min(1).max(128),
  /** Plaintext secret kept in `sessionStorage`, verified against `browserTokenHash`. */
  browserToken: z.string().min(32).max(256),
});

/** What `POST /api/v1/auth/sso/complete` accepts. */
export type SsoCompleteRequest = z.output<typeof ssoCompleteRequestSchema>;

/** What `POST /api/v1/auth/sso/complete` answers. */
export const ssoCompleteResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('authenticated'),
    tokens: tokenPairSchema,
    user: sessionUserSchema,
    returnTo: z.string().nullable().optional(),
  }),
  z.object({
    status: z.literal('outcome'),
    reason: z.enum(SSO_OUTCOME_REASONS),
    message: z.string().optional(),
  }),
]);

/** What `POST /api/v1/auth/sso/complete` answers. */
export type SsoCompleteResponse = z.output<typeof ssoCompleteResponseSchema>;
