/**
 * The `auth` schema: users, roles, permissions, sessions and tokens.
 *
 * Only `api` holds a role with access to these tables. `core` never reads a password hash or a
 * token, which is why the grants in DATABASE.md 12 give it nothing here at all.
 *
 * Mirrors DATABASE.md 4. The migration is the authority on the SQL; this file is the authority
 * on the types the query builder produces.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  smallint,
  timestamp,
  text,
  unique,
  uniqueIndex,
  uuid,
  inet,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

import { bytea, citext } from './columns.js';

/** The `auth` schema. */
export const authSchema = pgSchema('auth');

/**
 * Roles: named permission templates.
 *
 * Built-in roles are seeded with `isBuiltin` and can be neither changed nor deleted; custom roles
 * are made by people with `role:manage`. `icon` is a catalogue id.
 */
export const roles = authSchema.table(
  'roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    key: text('key').notNull().unique(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    icon: text('icon'),
    isBuiltin: boolean('is_builtin').notNull().default(false),
    sortOrder: smallint('sort_order').notNull().default(100),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  () => [],
);

/**
 * The catalogue of permission kinds.
 *
 * Seeded by migration, never created at runtime: a permission exists because the code checks
 * for it, so a row nothing checks would be a control that does nothing.
 */
export const permissions = authSchema.table('permissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  resource: text('resource').notNull(),
  action: text('action').notNull(),
  description: text('description').notNull().default(''),
  isScopable: boolean('is_scopable').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Users.
 *
 * Soft deleted: the audit log and `registry.automations.created_by` reference them, and an audit
 * trail that loses the identity of the actor is not an audit trail. Deleting in the interface
 * sets `deletedAt`, clears the password hash and revokes every session.
 */
export const users = authSchema.table(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: citext('username').notNull(),
    email: citext('email'),
    displayName: text('display_name').notNull(),

    /** An argon2id encoded string, never a raw digest. */
    passwordHash: text('password_hash').notNull(),

    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),

    /** The language they chose; null follows the `house.locale` setting. */
    locale: text('locale'),
    timezone: text('timezone').notNull().default('UTC'),
    isActive: boolean('is_active').notNull().default(true),

    /** Who deactivated the account (`admin`, `directory`, `sso_off`); null while active. */
    deactivatedBy: text('deactivated_by'),

    /**
     * The surviving account when this row was soft-deleted by a merge.
     *
     * Typed through {@link AnyPgColumn} because it points back at this table.
     */
    mergedInto: uuid('merged_into').references((): AnyPgColumn => users.id, {
      onDelete: 'set null',
    }),
    mustChangePassword: boolean('must_change_password').notNull().default(false),

    /** Combined with `lockedUntil` to throttle sign-in. The policy itself lives in `api`. */
    failedLoginCount: integer('failed_login_count').notNull().default(0),

    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Uniqueness applies to living users only, so a name is reusable after a deletion.
    uniqueIndex('users_username_active_key')
      .on(table.username)
      .where(sql`deleted_at IS NULL`),
    uniqueIndex('users_email_active_key')
      .on(table.email)
      .where(sql`deleted_at IS NULL AND email IS NOT NULL`),
    index('users_role_id_idx').on(table.roleId),
  ],
);

/** What a role grants, optionally narrowed to an area, entity or tag. */
export const rolePermissions = authSchema.table(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),

    /** `*` rather than null: null values do not compare equal, so a null would let duplicates through. */
    scope: text('scope').notNull().default('*'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('role_permissions_permission_id_idx').on(table.permissionId)],
);

/**
 * Per-user grants layered on top of the role, including denials.
 *
 * Resolution order - deny beats allow, narrower scope beats wider, expired grants are ignored -
 * is implemented once in `api`, in TypeScript, where it is unit-tested. Encoding it in SQL as
 * well would mean two implementations of one security policy that can silently diverge.
 */
export const userPermissions = authSchema.table(
  'user_permissions',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('*'),
    effect: text('effect').notNull().default('allow'),
    grantedBy: uuid('granted_by').references((): typeof users.id => users.id, {
      onDelete: 'set null',
    }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('user_permissions_permission_id_idx').on(table.permissionId),
    index('user_permissions_expires_at_idx')
      .on(table.expiresAt)
      .where(sql`expires_at IS NOT NULL`),
  ],
);

/** A sign-in session, which is also the refresh token family used for reuse detection. */
export const sessions = authSchema.table(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ipAddress: inet('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: text('revoked_reason'),

    /** The address the session was last seen from, and when; not only the one it signed in from. */
    lastIp: inet('last_ip'),
    lastIpAt: timestamp('last_ip_at', { withTimezone: true }),

    /** Passes the firewall's country rule and is never blocked automatically. */
    trusted: boolean('trusted').notNull().default(false),

    /** How the session authenticated: `password`, `ldap` or `oidc`. */
    authMethod: text('auth_method').notNull().default('password'),
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx')
      .on(table.expiresAt)
      .where(sql`revoked_at IS NULL`),
  ],
);

/**
 * Refresh tokens, one family per session.
 *
 * Only `sha256(token)` is stored. Presenting a token whose `usedAt` is already set means it was
 * stolen, so `api` revokes the whole session with `revokedReason = 'token_reuse'`.
 */
export const refreshTokens = authSchema.table(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    tokenHash: bytea('token_hash').notNull().unique(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    /**
     * The token issued in this one's place on rotation.
     *
     * Typed through {@link AnyPgColumn} because it points back at this table, and Drizzle
     * cannot infer the type of a reference to the table being defined.
     */
    replacedBy: uuid('replaced_by').references((): AnyPgColumn => refreshTokens.id, {
      onDelete: 'set null',
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    index('refresh_tokens_session_id_idx').on(table.sessionId),
    index('refresh_tokens_expires_at_idx').on(table.expiresAt),
  ],
);

/**
 * Personal access tokens for scripts and external integrations.
 *
 * A token's effective permissions are the intersection of its declared set and the owning user's
 * current permissions, so demoting a user immediately narrows every token they issued.
 */
export const accessTokens = authSchema.table(
  'access_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: bytea('token_hash').notNull().unique(),

    /** Shown in the interface so a user can recognise which token a row refers to. */
    tokenPrefix: text('token_prefix').notNull(),

    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

    /** The address the token was last used from. */
    lastIp: inet('last_ip'),

    /** Passes the firewall's country rule and is never blocked automatically. */
    trusted: boolean('trusted').notNull().default(false),
  },
  (table) => [index('access_tokens_user_id_idx').on(table.userId)],
);

/** What one access token is allowed to do. */
export const accessTokenPermissions = authSchema.table(
  'access_token_permissions',
  {
    accessTokenId: uuid('access_token_id')
      .notNull()
      .references(() => accessTokens.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('*'),
  },
  (table) => [index('access_token_permissions_permission_id_idx').on(table.permissionId)],
);

/**
 * Two-factor secrets.
 *
 * Enabled only once `confirmedAt` is set: a user proves they can generate a code before codes
 * start being required, otherwise a mistyped setup locks them out permanently.
 */
export const totpSecrets = authSchema.table('totp_secrets', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),

  /** Encrypted with the instance key. Never stored in plaintext. */
  secret: bytea('secret').notNull(),

  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A picture for each person.
 *
 * Its own table rather than columns on {@link users}, for the same reason {@link totpSecrets} is:
 * the users row is read on every authenticated request, and a `bytea` in it would be dragged
 * along by any query that ever forgets to name its columns.
 */
export const userAvatars = authSchema.table('user_avatars', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),

  /** The image itself. Capped at 64 KiB by a CHECK, not only by the application. */
  image: bytea('image').notNull(),

  /** One of `image/webp`, `image/png` or `image/jpeg`. Never SVG: it is a document. */
  mime: text('mime').notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Single-use recovery codes for when the second factor is unavailable. */
export const totpRecoveryCodes = authSchema.table(
  'totp_recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: bytea('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('totp_recovery_codes_user_id_idx').on(table.userId)],
);

/**
 * Singleton configuration for the active SSO identity provider (OIDC or LDAP).
 *
 * Protocol secrets inside `config` are sealed with `NEBULA_SECRETS_KEY` (`{ "$sealed": "v1:..." }`).
 * A unique index on the constant `(true)` enforces at most one provider row in the database.
 */
export const ssoProviders = authSchema.table(
  'sso_providers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    realm: text('realm').notNull(),
    label: text('label').notNull(),
    isEnabled: boolean('is_enabled').notNull().default(false),
    config: jsonb('config').notNull(),
    publicUrl: text('public_url'),
    defaultAccessPolicy: text('default_access_policy').notNull().default('blocked'),
    defaultRoleId: uuid('default_role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
    allowLocalCredentials: boolean('allow_local_credentials').notNull().default(false),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    lastSyncResult: jsonb('last_sync_result'),
    unreachableSince: timestamp('unreachable_since', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  () => [uniqueIndex('sso_providers_singleton_key').on(sql`(true)`)],
);

/** Per-group access policy matrix (`blocked`, `approve`, `auto`) for the configured SSO provider. */
export const ssoAccessGroups = authSchema.table(
  'sso_access_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => ssoProviders.id, { onDelete: 'cascade' }),
    groupName: text('group_name').notNull(),
    policy: text('policy').notNull(),
    seenMemberCount: integer('seen_member_count').notNull().default(0),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sso_access_groups_provider_group_key').on(table.providerId, table.groupName),
    index('sso_access_groups_provider_idx').on(table.providerId),
  ],
);

/** Ordered group-to-role mappings for SSO; one role per group with lower `sortOrder` taking precedence. */
export const ssoRoleMappings = authSchema.table(
  'sso_role_mappings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => ssoProviders.id, { onDelete: 'cascade' }),
    groupName: text('group_name').notNull(),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
    sortOrder: integer('sort_order').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sso_role_mappings_provider_group_key').on(table.providerId, table.groupName),
    index('sso_role_mappings_order_idx').on(table.providerId, table.sortOrder),
  ],
);

/**
 * External identities observed through the active SSO provider.
 *
 * Covers linked accounts, pending approvals, conflicts with existing local users, exclusions,
 * disabled accounts, OIDC `reverify` states and `relink` candidates after a provider switch.
 */
export const ssoIdentities = authSchema.table(
  'sso_identities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => ssoProviders.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    externalId: text('external_id').notNull(),
    externalUsername: text('external_username'),
    email: citext('email'),
    emailVerified: boolean('email_verified').notNull().default(false),
    displayName: text('display_name'),
    groups: text('groups')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    status: text('status').notNull(),
    conflictUserId: uuid('conflict_user_id').references(() => users.id, { onDelete: 'set null' }),
    profileFromDirectory: boolean('profile_from_directory').notNull().default(true),

    /** Argon2id hash cached after a successful LDAP login for turn-off conversion; null for OIDC. */
    directoryPasswordHash: text('directory_password_hash'),

    /** Sealed OIDC refresh token (`{ "$sealed": "v1:..." }`); null for LDAP. */
    providerRefreshToken: jsonb('provider_refresh_token'),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    excludedReason: text('excluded_reason'),
    excludedBy: uuid('excluded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sso_identities_provider_external_key').on(table.providerId, table.externalId),
    uniqueIndex('sso_identities_user_key')
      .on(table.providerId, table.userId)
      .where(sql`user_id IS NOT NULL`),
    index('sso_identities_status_idx').on(
      table.providerId,
      table.status,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('sso_identities_conflict_idx')
      .on(table.conflictUserId)
      .where(sql`conflict_user_id IS NOT NULL`),
  ],
);

/** 20-minute aligned UTC reachability buckets backing the 24-hour uptime strip and overview rollup. */
export const ssoHealthSamples = authSchema.table(
  'sso_health_samples',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => ssoProviders.id, { onDelete: 'cascade' }),
    bucketAt: timestamp('bucket_at', { withTimezone: true }).notNull(),
    status: text('status').notNull(),
    okCount: integer('ok_count').notNull().default(0),
    failCount: integer('fail_count').notNull().default(0),
    latencyMs: integer('latency_ms'),
    lastError: text('last_error'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sso_health_samples_provider_bucket_key').on(table.providerId, table.bucketAt),
    index('sso_health_samples_bucket_idx').on(table.providerId, table.bucketAt.desc()),
  ],
);
