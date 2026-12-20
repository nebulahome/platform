/**
 * Pure SSO group-access evaluation, role-mapping resolution, input validation, and group-discovery
 * bookkeeping.
 *
 * All policy decisions are kept pure and free of database I/O so every edge case of D2 (multi-group
 * access precedence) and D3 (role precedence and owner/service protection) can be tested directly.
 */
import { eq } from 'drizzle-orm';

import {
  ConfigurationError,
  SSO_GROUP_NAME_MAX_LENGTH,
  ValidationError,
  type SsoAccessPolicy,
  type SsoDefaultAccessPolicy,
  type SsoIdentityStatus,
  type SsoProviderKind,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

/** Built-in role keys that SSO is never permitted to assign through mappings or defaults. */
export const SSO_FORBIDDEN_ROLE_KEYS: ReadonlySet<string> = new Set(['owner', 'service']);

/** Built-in role keys that are never permitted as the SSO default fallback role. */
export const SSO_FORBIDDEN_DEFAULT_ROLE_KEYS: ReadonlySet<string> = new Set([
  'owner',
  'service',
  'admin',
]);

/** Effective access decision produced by {@link evaluateGroupAccess}. */
export type AccessDecision = 'auto' | 'approve' | 'blocked';

/** One per-group access policy entry evaluated by {@link evaluateGroupAccess}. */
export type AccessGroupRule = {
  /** Group name as stored on the provider rule. */
  readonly groupName: string;

  /** Access behavior granted to members of this group. */
  readonly policy: SsoAccessPolicy;
};

/** One ordered group-to-role mapping evaluated by {@link resolveMappedRole}. */
export type RoleMappingRule = {
  /** Group name matched case-insensitively against the user's groups. */
  readonly groupName: string;

  /** Target role identifier in `auth.roles`. */
  readonly roleId: string;

  /** Precedence order where lower values win when multiple groups match. */
  readonly sortOrder: number;
};

/** Minimal role metadata required for validation and role resolution. */
export type RoleSummary = {
  /** Role identifier in `auth.roles`. */
  readonly id: string;

  /** Stable role key (`owner`, `admin`, `member`, `service`, or custom key). */
  readonly key: string;

  /** Human-readable display name. */
  readonly name: string;

  /** True for built-in roles seeded by migrations. */
  readonly isBuiltin: boolean;
};

/** Input accepted by {@link evaluateGroupAccess}. */
export type EvaluateGroupAccessInput = {
  /** Active provider protocol (`oidc` or `ldap`). */
  readonly providerKind: SsoProviderKind;

  /** Fallback policy when no explicit group rule matches. */
  readonly defaultAccessPolicy: SsoDefaultAccessPolicy;

  /** Configured per-group access policy matrix. */
  readonly accessGroups: readonly AccessGroupRule[];

  /** Groups reported by the identity provider for the signing-in user. */
  readonly userGroups: readonly string[];
};

/** Input accepted by {@link resolveMappedRole}. */
export type ResolveMappedRoleInput = {
  /** Configured group-to-role mappings. */
  readonly mappings: readonly RoleMappingRule[];

  /** Groups reported by the identity provider for the user. */
  readonly userGroups: readonly string[];

  /** Fallback role id when no mapping matches. */
  readonly defaultRoleId: string;

  /** User's existing role key when updating an already-provisioned account. */
  readonly currentRoleKey?: string | null;

  /** User's existing role id, returned untouched when `currentRoleKey === 'owner'`. */
  readonly currentRoleId?: string | null;

  /** Role ids (`owner` and `service`) that SSO must never assign. */
  readonly builtInForbiddenRoleIds: ReadonlySet<string>;
};

/** Role resolution result produced by {@link resolveMappedRole}. */
export type ResolvedRoleResult = {
  /** Effective role id to assign (or keep untouched for an owner). */
  readonly roleId: string;

  /** Mapping group name that won precedence, or `null` when the default or owner role applied. */
  readonly matchedGroup: string | null;
};

/** Input validated by {@link validateAccessPolicyInput}. */
export type AccessPolicyValidationInput = {
  /** Provider protocol (`oidc` or `ldap`). */
  readonly kind: SsoProviderKind;

  /** Fallback policy for users matching no explicit group entry. */
  readonly defaultAccessPolicy: SsoDefaultAccessPolicy;

  /** Per-group policy rows supplied by the caller. */
  readonly groups: readonly AccessGroupRule[];
};

/** Input validated by {@link validateRoleMappingsInput}. */
export type RoleMappingsValidationInput = {
  /** Default role id applied when no group mapping matches. */
  readonly defaultRoleId: string;

  /** Ordered group-to-role mapping rows supplied by the caller. */
  readonly mappings: readonly RoleMappingRule[];

  /** Roles loaded from `auth.roles`, indexed by id. */
  readonly rolesById: ReadonlyMap<string, RoleSummary>;
};

/** Minimal Drizzle query surface required by group-discovery helpers. */
export type AccessGroupWriter = Pick<Database, 'select' | 'insert' | 'update'>;

/** Precedence ranking for deduplicating conflicting access policies defensively. */
const POLICY_RANK: Readonly<Record<SsoAccessPolicy, number>> = {
  blocked: 0,
  approve: 1,
  auto: 2,
};

/**
 * Normalizes a group name for case-insensitive comparison.
 *
 * @param groupName - Raw group name from configuration or an identity provider.
 * @returns Trimmed lowercase group name.
 */
export function normalizeGroupKey(groupName: string): string {
  return groupName.trim().toLowerCase();
}

/**
 * Narrows a stored provider `kind` string without type assertions.
 *
 * @param value - Value read from `auth.sso_providers.kind`.
 * @returns Narrowed provider kind.
 * @throws {ConfigurationError} When the database contains an unknown provider kind.
 */
export function narrowProviderKind(value: string): SsoProviderKind {
  if (value === 'oidc' || value === 'ldap') {
    return value;
  }

  throw new ConfigurationError('Unsupported SSO provider kind in database', {
    details: { reason: 'invalid_provider_kind', kind: value },
  });
}

/**
 * Narrows a stored default access policy string without type assertions.
 *
 * @param value - Value read from `auth.sso_providers.default_access_policy`.
 * @returns Narrowed default access policy.
 * @throws {ConfigurationError} When the database contains an unknown default access policy.
 */
export function narrowDefaultAccessPolicy(value: string): SsoDefaultAccessPolicy {
  if (value === 'blocked' || value === 'approve') {
    return value;
  }

  throw new ConfigurationError('Unsupported SSO default access policy in database', {
    details: { reason: 'invalid_default_access_policy', policy: value },
  });
}

/**
 * Narrows a stored per-group access policy string without type assertions.
 *
 * @param value - Value read from `auth.sso_access_groups.policy`.
 * @returns Narrowed access policy.
 * @throws {ConfigurationError} When the database contains an unknown group access policy.
 */
export function narrowAccessPolicy(value: string): SsoAccessPolicy {
  if (value === 'blocked' || value === 'approve' || value === 'auto') {
    return value;
  }

  throw new ConfigurationError('Unsupported SSO group access policy in database', {
    details: { reason: 'invalid_access_policy', policy: value },
  });
}

/**
 * Narrows a stored external identity status string without type assertions.
 *
 * @param value - Value read from `auth.sso_identities.status`.
 * @returns Narrowed identity status.
 * @throws {ConfigurationError} When the database contains an unknown identity status.
 */
export function narrowIdentityStatus(value: string): SsoIdentityStatus {
  if (
    value === 'linked' ||
    value === 'pending' ||
    value === 'conflict' ||
    value === 'excluded' ||
    value === 'disabled' ||
    value === 'reverify' ||
    value === 'relink'
  ) {
    return value;
  }

  throw new ConfigurationError('Unsupported SSO identity status in database', {
    details: { reason: 'invalid_identity_status', status: value },
  });
}

/**
 * Evaluates whether a user may auto-create, wait for approval, or be blocked under D2.
 *
 * Matching is case-insensitive and whitespace-trimmed. Precedence across all groups a user
 * belongs to is: any `'auto'` group -> `'auto'`; else any `'approve'` group -> `'approve'`;
 * else if `providerKind === 'oidc' && defaultAccessPolicy === 'approve'` -> `'approve'`;
 * else `'blocked'`.
 *
 * @param input - Provider kind, fallback policy, configured rules, and user's groups.
 * @returns Effective access decision.
 */
export function evaluateGroupAccess(input: EvaluateGroupAccessInput): AccessDecision {
  const policyByGroup = new Map<string, SsoAccessPolicy>();

  for (const rule of input.accessGroups) {
    const key = normalizeGroupKey(rule.groupName);

    if (key.length === 0) {
      continue;
    }

    const existing = policyByGroup.get(key);

    if (existing === undefined || POLICY_RANK[rule.policy] > POLICY_RANK[existing]) {
      policyByGroup.set(key, rule.policy);
    }
  }

  let hasApprove = false;

  for (const group of input.userGroups) {
    const policy = policyByGroup.get(normalizeGroupKey(group));

    if (policy === 'auto') {
      return 'auto';
    }

    if (policy === 'approve') {
      hasApprove = true;
    }
  }

  if (hasApprove) {
    return 'approve';
  }

  if (input.providerKind === 'oidc' && input.defaultAccessPolicy === 'approve') {
    return 'approve';
  }

  return 'blocked';
}

/**
 * Resolves the NebulaHome role for an SSO user according to D3.
 *
 * Never alters a user whose current role is `owner`. Never assigns any role id contained in
 * `builtInForbiddenRoleIds` (`owner` or `service`), skipping forbidden mappings defensively.
 * Among matching rows, the lowest `sortOrder` wins (deterministic tie-break by group name).
 *
 * @param input - Role mappings, user groups, fallback role id, current role, and forbidden ids.
 * @returns Resolved role id and the winning mapping group name (or `null`).
 * @throws {ValidationError} When the fallback `defaultRoleId` is forbidden and the user is not owner.
 */
export function resolveMappedRole(input: ResolveMappedRoleInput): ResolvedRoleResult {
  if (input.currentRoleKey === 'owner') {
    return { roleId: input.currentRoleId ?? input.defaultRoleId, matchedGroup: null };
  }

  const userGroupKeys = new Set<string>();

  for (const group of input.userGroups) {
    const key = normalizeGroupKey(group);

    if (key.length > 0) {
      userGroupKeys.add(key);
    }
  }

  const sortedMappings = [...input.mappings].sort(
    (left, right) =>
      left.sortOrder - right.sortOrder || left.groupName.localeCompare(right.groupName),
  );

  for (const mapping of sortedMappings) {
    if (input.builtInForbiddenRoleIds.has(mapping.roleId)) {
      continue;
    }

    if (userGroupKeys.has(normalizeGroupKey(mapping.groupName))) {
      return { roleId: mapping.roleId, matchedGroup: mapping.groupName };
    }
  }

  if (input.builtInForbiddenRoleIds.has(input.defaultRoleId)) {
    throw new ValidationError('Default SSO role cannot be owner or service', {
      details: { reason: 'forbidden_role', roleId: input.defaultRoleId },
    });
  }

  return { roleId: input.defaultRoleId, matchedGroup: null };
}

/**
 * Validates multi-group access policy input before saving or activating a provider.
 *
 * Enforces unique case-insensitive group names and LDAP's requirement that `defaultAccessPolicy`
 * stays `'blocked'` with at least one `'approve'` or `'auto'` group.
 *
 * @param input - Access policy configuration to validate.
 * @throws {ValidationError} When any policy invariant is violated.
 */
export function validateAccessPolicyInput(input: AccessPolicyValidationInput): void {
  const seen = new Set<string>();
  let hasAllowedGroup = false;

  for (const group of input.groups) {
    const trimmed = group.groupName.trim();

    if (trimmed.length === 0 || trimmed.length > SSO_GROUP_NAME_MAX_LENGTH) {
      throw new ValidationError('Group name must be between 1 and 256 characters', {
        details: { reason: 'invalid_group_name' },
      });
    }

    const key = trimmed.toLowerCase();

    if (seen.has(key)) {
      throw new ValidationError('Each group may appear only once in the access matrix', {
        details: { reason: 'duplicate_group', groupName: trimmed },
      });
    }

    seen.add(key);

    if (group.policy === 'approve' || group.policy === 'auto') {
      hasAllowedGroup = true;
    }
  }

  if (input.kind === 'ldap' && input.defaultAccessPolicy !== 'blocked') {
    throw new ValidationError('LDAP requires defaultAccessPolicy to be blocked', {
      details: { reason: 'ldap_default_policy_must_be_blocked' },
    });
  }

  if (input.kind === 'ldap' && !hasAllowedGroup) {
    throw new ValidationError('LDAP requires at least one group set to approve or auto', {
      details: { reason: 'ldap_requires_allowed_group' },
    });
  }
}

/**
 * Validates SSO default role and group-to-role mappings against existing roles in `auth.roles`.
 *
 * Enforces: `defaultRoleId` cannot be `owner`, `service`, or `admin`; mapped roles cannot be
 * `owner` or `service`; each group can map to at most one role (case-insensitive); and all
 * `sortOrder` values are non-negative integers.
 *
 * @param input - Default role id, mapping rows, and role lookup map.
 * @throws {ValidationError} When any role mapping invariant is violated.
 */
export function validateRoleMappingsInput(input: RoleMappingsValidationInput): void {
  const defaultRole = input.rolesById.get(input.defaultRoleId);

  if (defaultRole === undefined) {
    throw new ValidationError('Default SSO role does not exist', {
      details: { reason: 'unknown_role', roleId: input.defaultRoleId },
    });
  }

  if (SSO_FORBIDDEN_DEFAULT_ROLE_KEYS.has(defaultRole.key)) {
    throw new ValidationError(
      `The "${defaultRole.key}" role cannot be used as the default SSO role`,
      { details: { reason: 'forbidden_default_role', roleKey: defaultRole.key } },
    );
  }

  const seenGroups = new Set<string>();

  for (const mapping of input.mappings) {
    const trimmed = mapping.groupName.trim();

    if (trimmed.length === 0 || trimmed.length > SSO_GROUP_NAME_MAX_LENGTH) {
      throw new ValidationError('Mapped group name must be between 1 and 256 characters', {
        details: { reason: 'invalid_group_name' },
      });
    }

    const key = trimmed.toLowerCase();

    if (seenGroups.has(key)) {
      throw new ValidationError('Each group may map to only one role', {
        details: { reason: 'duplicate_group_mapping', groupName: trimmed },
      });
    }

    seenGroups.add(key);

    if (!Number.isSafeInteger(mapping.sortOrder) || mapping.sortOrder < 0) {
      throw new ValidationError('Role mapping sortOrder must be a non-negative integer', {
        details: { reason: 'invalid_sort_order', groupName: trimmed },
      });
    }

    const targetRole = input.rolesById.get(mapping.roleId);

    if (targetRole === undefined) {
      throw new ValidationError('Mapped SSO role does not exist', {
        details: { reason: 'unknown_role', roleId: mapping.roleId, groupName: trimmed },
      });
    }

    if (SSO_FORBIDDEN_ROLE_KEYS.has(targetRole.key)) {
      throw new ValidationError(`The "${targetRole.key}" role cannot be assigned by SSO`, {
        details: { reason: 'forbidden_role', roleKey: targetRole.key, groupName: trimmed },
      });
    }
  }
}

/**
 * Computes the set of role ids (`owner` and `service`) that SSO may never assign.
 *
 * @param rolesById - Role lookup map loaded from `auth.roles`.
 * @returns Set of forbidden role ids.
 */
export function builtInForbiddenRoleIdsFrom(
  rolesById: ReadonlyMap<string, RoleSummary>,
): Set<string> {
  const forbidden = new Set<string>();

  for (const role of rolesById.values()) {
    if (SSO_FORBIDDEN_ROLE_KEYS.has(role.key)) {
      forbidden.add(role.id);
    }
  }

  return forbidden;
}

/**
 * Loads all roles from `auth.roles` indexed by id.
 *
 * @param db - Database handle or active transaction.
 * @returns Map from role id to {@link RoleSummary}.
 */
export async function loadRolesById(
  db: Pick<Database, 'select'>,
): Promise<Map<string, RoleSummary>> {
  const rows = await db
    .select({
      id: schema.auth.roles.id,
      key: schema.auth.roles.key,
      name: schema.auth.roles.name,
      isBuiltin: schema.auth.roles.isBuiltin,
    })
    .from(schema.auth.roles);

  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Updates observed member counts and timestamps for provider groups in `auth.sso_access_groups`.
 *
 * Newly discovered groups are inserted with `policy: 'blocked'` so they surface in the UI picker
 * without accidentally granting access. Existing group policies are always preserved.
 *
 * @param tx - Database handle or active transaction.
 * @param providerId - Singleton provider id.
 * @param groupCounts - Map from provider group name to latest member count.
 * @param now - Timestamp recorded in `last_seen_at` and `updated_at`.
 */
export async function upsertSeenGroups(
  tx: AccessGroupWriter,
  providerId: string,
  groupCounts: ReadonlyMap<string, number>,
  now: Date = new Date(),
): Promise<void> {
  if (groupCounts.size === 0) {
    return;
  }

  const existingRows = await tx
    .select({
      id: schema.auth.ssoAccessGroups.id,
      groupName: schema.auth.ssoAccessGroups.groupName,
    })
    .from(schema.auth.ssoAccessGroups)
    .where(eq(schema.auth.ssoAccessGroups.providerId, providerId));

  const existingByKey = new Map(existingRows.map((row) => [normalizeGroupKey(row.groupName), row]));
  const updates: { readonly id: string; readonly seenMemberCount: number }[] = [];
  const inserts: {
    readonly providerId: string;
    readonly groupName: string;
    readonly policy: 'blocked';
    readonly seenMemberCount: number;
    readonly lastSeenAt: Date;
    readonly createdAt: Date;
    readonly updatedAt: Date;
  }[] = [];

  for (const [rawName, rawCount] of groupCounts) {
    const groupName = rawName.trim();

    if (groupName.length === 0 || groupName.length > SSO_GROUP_NAME_MAX_LENGTH) {
      continue;
    }

    const key = groupName.toLowerCase();
    const seenMemberCount = Math.max(0, Math.floor(rawCount));
    const existing = existingByKey.get(key);

    if (existing !== undefined) {
      updates.push({ id: existing.id, seenMemberCount });
    } else {
      inserts.push({
        providerId,
        groupName,
        policy: 'blocked',
        seenMemberCount,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      });
      existingByKey.set(key, { id: '', groupName });
    }
  }

  await Promise.all(
    updates.map((row) =>
      tx
        .update(schema.auth.ssoAccessGroups)
        .set({ seenMemberCount: row.seenMemberCount, lastSeenAt: now, updatedAt: now })
        .where(eq(schema.auth.ssoAccessGroups.id, row.id)),
    ),
  );

  if (inserts.length > 0) {
    await tx.insert(schema.auth.ssoAccessGroups).values(inserts).onConflictDoNothing();
  }
}

/**
 * Records newly observed group names from a single sign-in without overwriting directory member counts.
 *
 * Groups not yet present in `auth.sso_access_groups` are inserted with `policy: 'blocked'` and
 * `seenMemberCount: 0`.
 *
 * @param tx - Database handle or active transaction.
 * @param providerId - Singleton provider id.
 * @param groupNames - Group names observed on the signing-in identity.
 * @param now - Timestamp recorded in `last_seen_at`.
 */
export async function recordSeenGroupNames(
  tx: AccessGroupWriter,
  providerId: string,
  groupNames: readonly string[],
  now: Date = new Date(),
): Promise<void> {
  if (groupNames.length === 0) {
    return;
  }

  const existingRows = await tx
    .select({
      groupName: schema.auth.ssoAccessGroups.groupName,
    })
    .from(schema.auth.ssoAccessGroups)
    .where(eq(schema.auth.ssoAccessGroups.providerId, providerId));

  const existingKeys = new Set(existingRows.map((row) => normalizeGroupKey(row.groupName)));
  const inserts: {
    readonly providerId: string;
    readonly groupName: string;
    readonly policy: 'blocked';
    readonly seenMemberCount: number;
    readonly lastSeenAt: Date;
    readonly createdAt: Date;
    readonly updatedAt: Date;
  }[] = [];

  for (const rawName of groupNames) {
    const groupName = rawName.trim();

    if (groupName.length === 0 || groupName.length > SSO_GROUP_NAME_MAX_LENGTH) {
      continue;
    }

    const key = groupName.toLowerCase();

    if (existingKeys.has(key)) {
      continue;
    }

    inserts.push({
      providerId,
      groupName,
      policy: 'blocked',
      seenMemberCount: 0,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    });
    existingKeys.add(key);
  }

  if (inserts.length > 0) {
    await tx.insert(schema.auth.ssoAccessGroups).values(inserts).onConflictDoNothing();
  }
}
