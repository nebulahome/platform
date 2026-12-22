/**
 * The `system` schema: packages, settings, migration bookkeeping, the audit log and the backups'
 * locations and runs.
 *
 * Mirrors DATABASE.md 7.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  cidr,
  index,
  inet,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './auth.js';
import { jsonbValue } from './columns.js';

/** The `system` schema. */
export const systemSchema = pgSchema('system');

/**
 * Installed packages.
 *
 * The primary key is the package id rather than a generated uuid: it is already unique, stable
 * and human-readable, and it is what appears in bus subjects and log lines.
 *
 * There are deliberately no `granted_permissions` or `signature_key_id` columns. Every package is
 * first-party, released on GitHub and checked against the digest the package index gives, so
 * there is no permission grant to record and no signature to verify.
 */
export const packages = systemSchema.table(
  'packages',
  {
    id: text('id').primaryKey(),
    version: text('version').notNull(),
    runtime: text('runtime').notNull(),
    state: text('state').notNull().default('installed'),

    /** `index` or `local`: a release of the package index, or a file of the local folder. */
    source: text('source').notNull().default('index'),

    /** Validated against `packageManifestSchema` in `@nebulahome/contracts`. */
    manifest: jsonb('manifest').notNull(),

    config: jsonb('config')
      .notNull()
      .default(sql`'{}'::jsonb`),

    /** What was running before an update, so a failed one is reverted by reinstalling it. */
    previousVersion: text('previous_version'),

    /**
     * The SHA-256 of the archive it was unpacked from: a local file of the same version with
     * other bytes is a new build, and its interface is served under another address.
     */
    artifactSha256: text('artifact_sha256'),

    lastStartedAt: timestamp('last_started_at', { withTimezone: true }),
    lastError: text('last_error'),
    installedAt: timestamp('installed_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    installedBy: uuid('installed_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [index('packages_state_idx').on(table.state)],
);

/**
 * The house's registration at each Community Hub it reported an install to.
 *
 * One row per Hub address: the installation the Hub made of the house after a proof of work, and
 * the token it showed once, sealed (`{ "$sealed": "v1:…" }`) as every secret at rest is. Written by
 * `packet-manager`, which reports what it installs, and read by nothing else.
 */
export const communityHubInstallations = systemSchema.table('community_hub_installations', {
  hubUrl: text('hub_url').primaryKey(),
  installationId: uuid('installation_id').notNull(),
  token: jsonb('token').notNull(),
  registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Runtime-changeable configuration, as opposed to environment variables.
 *
 * Anything an owner can change while the system runs lives here: retention periods, timeouts,
 * unit preferences. Anything fixed for the life of a process is an environment variable.
 */
export const settings = systemSchema.table('settings', {
  key: text('key').primaryKey(),
  value: jsonbValue('value').notNull(),

  /** Names the Zod schema in `@nebulahome/contracts` that validates `value`. */
  schemaRef: text('schema_ref').notNull(),

  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
});

/**
 * Applied migrations.
 *
 * Written by the migrator, never by application code. The column shape matches what drizzle-kit
 * writes, so switching back to its own migrator later requires no data change.
 */
export const schemaMigrations = systemSchema.table('schema_migrations', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  hash: text('hash').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

/**
 * The audit trail.
 *
 * **Append-only, enforced by privilege**: `nebula_api` holds INSERT and SELECT here and nothing
 * else, so a compromised API process cannot erase its own trail.
 *
 * `actorUserId` is deliberately not a foreign key, and `actorLabel` snapshots the username at
 * the time of the action: an audit record has to survive the deletion of the user it names, and
 * still say who did the thing.
 */
export const auditLog = systemSchema.table(
  'audit_log',
  {
    time: timestamp('time', { withTimezone: true }).notNull().defaultNow(),
    id: uuid('id').notNull().defaultRandom(),
    actorType: text('actor_type').notNull(),
    actorUserId: uuid('actor_user_id'),

    /** A username snapshot, which survives the user being deleted. */
    actorLabel: text('actor_label').notNull(),

    action: text('action').notNull(),
    resourceType: text('resource_type'),
    resourceId: text('resource_id'),
    result: text('result').notNull(),
    ipAddress: inet('ip_address'),
    userAgent: text('user_agent'),
    traceId: text('trace_id'),
    details: jsonb('details')
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (table) => [
    index('audit_log_actor_user_id_time_idx')
      .on(table.actorUserId, table.time.desc())
      .where(sql`actor_user_id IS NOT NULL`),
    index('audit_log_action_time_idx').on(table.action, table.time.desc()),
    index('audit_log_resource_idx')
      .on(table.resourceType, table.resourceId, table.time.desc())
      .where(sql`resource_type IS NOT NULL`),
  ],
);

/**
 * Where backups are written.
 *
 * One row of kind `system` - the data directory's `backups/`, seeded by the migration and never
 * deleted - and the owner's own: a folder, an SMB share, an FTP server, an NFS export. `config`
 * holds the kind's settings, validated by `backupTargetInputSchema` in `@nebulahome/contracts`,
 * with the password sealed as `{ "$sealed": "v1:…" }` (sealed.ts).
 */
export const backupLocations = systemSchema.table(
  'backup_locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    config: jsonb('config')
      .notNull()
      .default(sql`'{}'::jsonb`),
    isEnabled: boolean('is_enabled').notNull().default(true),
    retentionMode: text('retention_mode').notNull().default('count'),
    retentionValue: integer('retention_value').notNull().default(7),
    lastResult: text('last_result'),
    lastError: text('last_error'),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    freeBytes: bigint('free_bytes', { mode: 'number' }),
    totalBytes: bigint('total_bytes', { mode: 'number' }),
    spaceCheckedAt: timestamp('space_checked_at', { withTimezone: true }),
    scannedAt: timestamp('scanned_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('backup_locations_single_system_idx')
      .on(table.kind)
      .where(sql`kind = 'system'`),
    index('backup_locations_created_by_idx').on(table.createdBy),
  ],
);

/**
 * The backup catalog: every archive in every location, from its plain header.
 *
 * Written by the `backup` service only (by backups, uploads, deletes, retention and scans);
 * `api` reads it. A kept archive is never removed by retention, nor counted by it; one that was
 * not where it was is missing - listed nowhere, and kept still when it is found again.
 */
export const backupArchives = systemSchema.table(
  'backup_archives',
  {
    locationId: uuid('location_id')
      .notNull()
      .references(() => backupLocations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    bytes: bigint('bytes', { mode: 'number' }).notNull(),
    madeAt: timestamp('made_at', { withTimezone: true }).notNull(),
    sections: text('sections').array().notNull(),
    keyId: text('key_id'),
    platformVersion: text('platform_version'),
    schemaVersion: integer('schema_version'),
    schemaHash: text('schema_hash'),
    timescaledbVersion: text('timescaledb_version'),
    isReadable: boolean('is_readable').notNull(),
    isKept: boolean('is_kept').notNull().default(false),
    isMissing: boolean('is_missing').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.locationId, table.name] }),
    index('backup_archives_name_idx').on(table.name),
  ],
);

/**
 * Every backup and restore: as it runs, and how it ended.
 *
 * Written by the `backup` service only; `api` reads it. `sectionBytes` is what each part of the
 * archive measured, which the next size estimate scales.
 */
export const backupRuns = systemSchema.table(
  'backup_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    trigger: text('trigger').notNull(),
    status: text('status').notNull().default('running'),
    sections: text('sections').array().notNull(),
    archiveName: text('archive_name'),
    archiveBytes: bigint('archive_bytes', { mode: 'number' }),
    sectionBytes: jsonb('section_bytes')
      .notNull()
      .default(sql`'{}'::jsonb`),
    keyId: text('key_id'),
    destinations: jsonb('destinations')
      .notNull()
      .default(sql`'[]'::jsonb`),
    source: jsonb('source'),
    error: text('error'),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('backup_runs_started_at_idx').on(table.startedAt.desc(), table.id),
    index('backup_runs_requested_by_idx').on(table.requestedBy),
  ],
);

/**
 * The firewall's rules: an address, a range or a network blocked or always let in, and the blocks made
 * automatically. Written by `api` alone; `netwatch` reads them to apply in the kernel, `core` to name them.
 */
export const firewallRules = systemSchema.table(
  'firewall_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    /** block, allow, or auto: a block made automatically. */
    kind: text('kind').notNull(),

    /** An address or a range; null when the rule names a network by its AS number. */
    target: cidr('target'),
    asn: integer('asn'),

    /** nebula: every port of Nebula; web: the web interface only. */
    scope: text('scope').notNull().default('nebula'),

    /** When it ends by itself; null for always. */
    until: timestamp('until', { withTimezone: true }),

    note: text('note').notNull().default(''),

    /** Who made it; null when it was made automatically. */
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),

    /** For an automatic block, its step on the ladder: 0 is 15 minutes. */
    autoLevel: smallint('auto_level'),

    hits: bigint('hits', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('firewall_rules_until_idx')
      .on(table.until)
      .where(sql`until IS NOT NULL`),
  ],
);

/** Where an address stands on the ladder of automatic blocks; an IPv6 address is kept as its /64. */
export const firewallAutoState = systemSchema.table('firewall_auto_state', {
  address: inet('address').primaryKey(),
  level: smallint('level').notNull(),
  lastAt: timestamp('last_at', { withTimezone: true }).notNull(),
});
