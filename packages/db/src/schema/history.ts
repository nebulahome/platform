/**
 * The `history` schema: everything that accumulates over time.
 *
 * The tables are TimescaleDB hypertables and none has a `uuid` primary key, which is the
 * deliberate deviation from RULES.md 13 documented in DATABASE.md 16: a surrogate key on a table
 * written thousands of times a minute costs 16 bytes and an index per row to identify something
 * nothing ever looks up by id. The log lines are the exception: their id is what keeps a line read
 * twice from being stored twice.
 *
 * There are also no foreign keys to `registry.entities`. A hypertable is many chunks, and a
 * foreign key would mean a constraint check per insert plus a lock relationship that makes
 * dropping an aged-out chunk far more expensive than a file unlink.
 *
 * Mirrors DATABASE.md 6.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  index,
  inet,
  integer,
  jsonb,
  pgSchema,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** The `history` schema. */
export const historySchema = pgSchema('history');

/**
 * Every entity state change.
 *
 * `contextId` and `contextType` are what make "why did this light turn on?" answerable: every
 * change records what caused it, and the index on `contextId` retrieves every change one
 * automation run produced.
 */
export const stateHistory = historySchema.table(
  'state_history',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    entityId: uuid('entity_id').notNull(),
    state: jsonb('state').notNull(),
    previousState: jsonb('previous_state'),
    attributes: jsonb('attributes'),
    isAvailable: boolean('is_available').notNull().default(true),
    source: text('source').notNull(),
    contextId: uuid('context_id'),
    contextType: text('context_type'),
  },
  (table) => [
    index('state_history_entity_id_time_idx').on(table.entityId, table.time.desc()),
    index('state_history_context_id_idx')
      .on(table.contextId, table.time.desc())
      .where(sql`context_id IS NOT NULL`),
  ],
);

/**
 * Numeric readings.
 *
 * Deliberately narrow: no unit, no attributes, no source. Those live once on `registry.entities`
 * and are joined in when needed. A table written thousands of times per minute earns every byte
 * it does not store.
 *
 * `double precision` rather than `numeric`: sensor readings are measurements with their own
 * error, far larger than any floating-point rounding, and `numeric` is variable-width and
 * arithmetically slower on exactly the operations the aggregates perform.
 */
export const telemetry = historySchema.table(
  'telemetry',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    entityId: uuid('entity_id').notNull(),
    value: doublePrecision('value').notNull(),
  },
  (table) => [index('telemetry_entity_id_time_idx').on(table.entityId, table.time.desc())],
);

/**
 * The stretches of past readings `core` imported (0012, 0013), waiting for the job that brings the
 * 1m/1h/1d summaries up to date over them; the job deletes what it summarised.
 */
export const telemetryRefreshes = historySchema.table('telemetry_refreshes', {
  /** What the job deletes the row by, once it summarised it (0013). */
  id: uuid('id').notNull().defaultRandom(),
  fromTime: timestamp('from_time', { withTimezone: true }).notNull(),
  toTime: timestamp('to_time', { withTimezone: true }).notNull(),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The execution trace behind the automation timeline.
 *
 * `conditionNotMet` is a distinct result from `failed` on purpose: an automation whose
 * conditions did not match did the right thing, and treating that as a failure would drown the
 * real failures.
 */
export const automationRuns = historySchema.table(
  'automation_runs',
  {
    /** When the run started. */
    time: timestamp('time', { withTimezone: true }).notNull(),

    id: uuid('id').notNull().defaultRandom(),
    automationId: uuid('automation_id').notNull(),

    /** Which trigger fired, and with what. */
    trigger: jsonb('trigger').notNull(),

    result: text('result').notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),

    /** An ordered array of steps, stored whole because it is read whole, by one screen. */
    trace: jsonb('trace')
      .notNull()
      .default(sql`'[]'::jsonb`),

    error: text('error'),
  },
  (table) => [
    index('automation_runs_automation_id_time_idx').on(table.automationId, table.time.desc()),
    index('automation_runs_result_time_idx')
      .on(table.result, table.time.desc())
      .where(sql`result <> 'success'`),
  ],
);

/**
 * What an alias's actions did: one row per run, as `automation_runs` keeps an automation's. Written
 * by `core`, which runs a part's actions when a command reaches it or its value changes.
 */
export const aliasActionRuns = historySchema.table(
  'alias_action_runs',
  {
    /** When the run started. */
    time: timestamp('time', { withTimezone: true }).notNull(),

    id: uuid('id').notNull().defaultRandom(),
    aliasId: uuid('alias_id').notNull(),

    /** The part the action belongs to, and its id within it. */
    part: text('part').notNull(),
    actionId: text('action_id').notNull(),

    /** The command with its values, or the change. */
    when: jsonb('when').notNull(),

    /** Who or what sent it: the change context. */
    origin: jsonb('origin').notNull(),

    result: text('result').notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    trace: jsonb('trace')
      .notNull()
      .default(sql`'[]'::jsonb`),
    error: text('error'),
  },
  (table) => [index('alias_action_runs_alias_id_time_idx').on(table.aliasId, table.time.desc())],
);

/**
 * The times a scene was applied, by somebody, an automation or an alias: one row each, with how
 * every entity it set fared. Kept 30 days, as the runs of the automations are.
 */
export const sceneRuns = historySchema.table(
  'scene_runs',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    id: uuid('id').notNull().defaultRandom(),
    sceneId: uuid('scene_id').notNull(),

    /** What applied it, validated against `automationRunTriggerSchema`. */
    startedBy: jsonb('started_by').notNull(),
    result: text('result').notNull(),
    durationMs: integer('duration_ms').notNull(),

    /** How each entity fared, validated against `sceneEntityOutcomeSchema`. */
    entities: jsonb('entities').notNull().default([]),
  },
  (table) => [index('scene_runs_scene_id_time_idx').on(table.sceneId, table.time.desc())],
);

/**
 * Every call a webhook address received, and what it was answered. Written by `core`, which
 * decides the answer; the body is never kept, and secret header values are hidden.
 */
export const webhookCalls = historySchema.table(
  'webhook_calls',
  {
    /** When it was received. */
    time: timestamp('time', { withTimezone: true }).notNull(),

    id: uuid('id').notNull().defaultRandom(),
    hookId: text('hook_id').notNull(),

    /** The automation whose webhook it was; null when no webhook has the id. */
    automationId: uuid('automation_id'),

    method: text('method').notNull(),
    path: text('path').notNull(),
    remoteIp: text('remote_ip').notNull(),
    isLocal: boolean('is_local').notNull(),
    userAgent: text('user_agent'),
    headers: jsonb('headers')
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: smallint('status').notNull(),
    durationMs: integer('duration_ms').notNull(),
    outcome: text('outcome').notNull(),
    runId: uuid('run_id'),

    /** Where the call came from, from the location data on the server; null for your network. */
    country: text('country'),
    asn: integer('asn'),
  },
  (table) => [index('webhook_calls_hook_id_time_idx').on(table.hookId, table.time.desc())],
);

/**
 * Every service's lines, written by `logger`.
 *
 * `level` is the numeric pino level rather than a string: one byte instead of five, and
 * `WHERE level >= 40` is the query the interface actually runs - "show me warnings and worse" -
 * which a text column cannot answer from an index.
 */
export const logs = historySchema.table(
  'logs',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),

    /** Made from the file and the offset the line was read at: read twice, it is stored once. */
    id: uuid('id').notNull(),

    /** A pino level, 10 through 60. */
    level: smallint('level').notNull(),

    /** `service`, `integration`, `package` or `browser`. */
    sourceKind: text('source_kind').notNull(),

    /** The service's name, the vendor's id or the package's id. */
    sourceId: text('source_id').notNull(),

    /** The slug of the device it is about, when it is about one. */
    instanceId: text('instance_id'),
    message: text('message').notNull(),
    traceId: text('trace_id'),

    /** The same for two lines that are the same problem; null under level 40. */
    fingerprint: text('fingerprint'),
    context: jsonb('context')
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (table) => [
    uniqueIndex('logs_time_id_idx').on(table.time.desc(), table.id.desc()),
    index('logs_source_time_idx').on(table.sourceKind, table.sourceId, table.time.desc()),
    index('logs_instance_time_idx')
      .on(table.instanceId, table.time.desc())
      .where(sql`instance_id IS NOT NULL`),
    index('logs_level_time_idx')
      .on(table.level, table.time.desc())
      .where(sql`level >= 40`),
    index('logs_fingerprint_time_idx')
      .on(table.fingerprint, table.time.desc())
      .where(sql`fingerprint IS NOT NULL`),
    index('logs_trace_id_idx')
      .on(table.traceId, table.time.desc())
      .where(sql`trace_id IS NOT NULL`),
  ],
);

/**
 * Connections the firewall saw, a minute per remote address, service and outcome. Written by `core`; `remote` is
 * null for the addresses past the per-minute cap and for the count of the computer's other programs.
 */
export const firewallTraffic = historySchema.table(
  'firewall_traffic',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    remote: inet('remote'),

    /** in: to the server; out: opened by Nebula. */
    direction: text('direction').notNull(),

    service: text('service').notNull(),
    port: integer('port'),

    /** let_in, stopped, out, lan (your network) or other (not Nebula). */
    outcome: text('outcome').notNull(),

    connections: integer('connections').notNull(),
    bytesIn: bigint('bytes_in', { mode: 'number' }).notNull().default(0),
    bytesOut: bigint('bytes_out', { mode: 'number' }).notNull().default(0),
    country: text('country'),
    asn: integer('asn'),
  },
  (table) => [index('firewall_traffic_remote_time_idx').on(table.remote, table.time.desc())],
);

/**
 * Calls to the API, a row per run of repeats, written by `api`. The path has its secrets hidden and no query; the
 * username tried at a sign-in is kept, a password never.
 */
export const firewallRequests = historySchema.table(
  'firewall_requests',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    lastAt: timestamp('last_at', { withTimezone: true }).notNull(),
    remote: inet('remote').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    status: smallint('status').notNull(),
    repeats: integer('repeats').notNull().default(1),
    bytes: integer('bytes').notNull().default(0),
    durationMs: integer('duration_ms').notNull().default(0),
    userAgent: text('user_agent'),
    username: text('username'),
  },
  (table) => [index('firewall_requests_remote_time_idx').on(table.remote, table.time.desc())],
);

/** What the firewall itself did or noticed: shown among an address's requests and as toasts. Written by `api`. */
export const firewallEvents = historySchema.table(
  'firewall_events',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    remote: inet('remote'),
    kind: text('kind').notNull(),
    details: jsonb('details')
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (table) => [index('firewall_events_remote_time_idx').on(table.remote, table.time.desc())],
);
