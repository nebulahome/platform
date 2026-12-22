/**
 * Reading the audit trail: who did what, newest first.
 *
 * An entry keeps the id of what it is about, and a name goes stale the day somebody renames it, so
 * names are read as they are now and fall back on the one written down then. Everything an id can
 * name is one small table each, so they are joined in the query itself, never asked for a row at a
 * time; that also lets a search find a device by its name.
 */
import { sql, type SQL } from 'drizzle-orm';

import {
  AUDIT_ACTOR_SYSTEM,
  AUDIT_ACTOR_UNKNOWN,
  auditActorOptionSchema,
  auditEntryViewSchema,
  type AuditAction,
  type AuditActorOption,
  type AuditChange,
  type AuditEntryView,
  type AuditFilter,
  type AuditView,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';

import { decodeTimeCursor, encodeCursor, type PageResult } from '../http/pagination.js';

import { sanitizeAuditDetails } from './audit.js';
import { readAvatarUrls } from './avatars.js';
import { isLocalAddress } from './webhooks.js';

/** Signing in and out, and what is asked on the way. */
const SIGN_IN_ACTIONS: readonly AuditAction[] = [
  'auth.login',
  'auth.logout',
  'auth.logout_all',
  'auth.session_end',
  'auth.token_reuse',
  'auth.two_factor',
  'sso.login',
  'sso.login_failure',
];

/** What was done with the house rather than to it: nothing is set differently afterwards. */
const USE_ACTIONS: readonly AuditAction[] = [
  'area.map.fetch',
  'automation.test',
  'alias.test',
  'automation.trigger',
  'backup.archive_download',
  'backup.key_download',
  'entity.command',
  'modbus.test_write',
  'scene.apply',
  'scene.try',
  'serial.console.open',
  'sso.provider_down',
  'sso.provider_up',
  'sso.sync',
  'sso.unreachable',
  'thread.dataset.reveal',
  'thread.network_key.reveal',
];

/** The most entries a download carries. */
export const AUDIT_EXPORT_MAXIMUM = 50_000;

/** One row of the query. */
type AuditRow = {
  readonly [key: string]: unknown;
  readonly at: string;
  readonly id: string;
  readonly actor_type: string;
  readonly actor_user_id: string | null;
  readonly actor_label: string;
  readonly actor_name: string | null;
  readonly action: string;
  readonly result: string;
  readonly resource_type: string | null;
  readonly resource_id: string | null;
  readonly resource_name: string | null;
  readonly details: unknown;
  readonly ip_address: string | null;
  readonly user_agent: string | null;
  readonly trace_id: string | null;
};

/** What every id an entry may keep is called now. */
const NAMES = sql`
  SELECT 'user' AS type, id::text AS id, display_name AS name FROM auth.users
  UNION ALL SELECT 'role', id::text, name FROM auth.roles
  -- A device's public id is its slug; one no integration reaches has none, and keeps its own.
  UNION ALL SELECT 'device', coalesce(slug, id::text), name FROM registry.devices
  UNION ALL SELECT 'entity', entity_id, name FROM registry.entities
  UNION ALL SELECT 'area', id::text, name FROM registry.areas
  UNION ALL SELECT 'tag', id::text, name FROM registry.tags
  UNION ALL SELECT 'scene', id::text, name FROM registry.scenes
  UNION ALL SELECT 'automation', id::text, name FROM registry.automations
  UNION ALL SELECT 'alias', a.id::text, e.name
    FROM registry.aliases a JOIN registry.entities e ON e.id = a.entity_id
  UNION ALL SELECT 'dashboard', id::text, name FROM registry.dashboards
  UNION ALL SELECT 'icon', id::text, name FROM registry.icons
  UNION ALL SELECT 'calendar', id::text, name FROM registry.calendars
  UNION ALL SELECT 'calendar', id::text, name FROM registry.calendar_models
  UNION ALL SELECT 'calendar', id::text, title FROM registry.calendar_events
  UNION ALL SELECT 'calendar_feed', id::text, name FROM registry.calendar_feeds
  UNION ALL SELECT 'infrared', id::text, name FROM registry.infrared_remotes
  UNION ALL SELECT 'infrared', id::text, name FROM registry.infrared_buttons
  UNION ALL SELECT 'serial', id::text, name FROM registry.serial_ports
  UNION ALL SELECT 'modbus', id::text, name FROM registry.modbus_devices
  UNION ALL SELECT 'modbus', id::text, document ->> 'name' FROM registry.modbus_templates
    WHERE document ->> 'name' IS NOT NULL
  UNION ALL SELECT 'bluetooth', coalesce(slug, id::text), name FROM registry.devices
  UNION ALL SELECT 'backup_location', id::text, name FROM system.backup_locations
  UNION ALL SELECT 'package', id, coalesce(manifest ->> 'name', id) FROM system.packages
`;

/**
 * What something is called now: read before it is renamed or removed, so the entry can say it.
 *
 * @param db - The database.
 * @param type - What kind of thing, as the entry's `resourceType`.
 * @param id - Which one.
 * @returns Its name; null when there is no such thing.
 */
export async function readAuditName(
  db: Pick<Database, 'execute'>,
  type: string,
  id: string,
): Promise<string | null> {
  try {
    const [row] = await db.execute<{ readonly [key: string]: unknown; readonly name: string }>(sql`
    WITH names AS (${NAMES}) SELECT name FROM names WHERE type = ${type} AND id = ${id} LIMIT 1
  `);

    return row?.name ?? null;
  } catch {
    // An entry without a name is better than a change refused for want of one.
    return null;
  }
}

/**
 * A change of role, in the roles' names: read before it is made.
 *
 * @param db - The database.
 * @param userId - Whose.
 * @param roleKey - The role they are given.
 * @returns The change, for an entry's `changes`.
 */
export async function readRoleChange(
  db: Pick<Database, 'execute'>,
  userId: string,
  roleKey: string,
): Promise<{ field: string; from: string | null; to: string }> {
  const [row] = await db.execute<{
    readonly [key: string]: unknown;
    readonly before: string | null;
    readonly after: string | null;
  }>(sql`
    SELECT
      (SELECT r.name FROM auth.users u JOIN auth.roles r ON r.id = u.role_id
        WHERE u.id = ${userId}::uuid) AS before,
      (SELECT name FROM auth.roles WHERE key = ${roleKey}) AS after
  `);

  return { field: 'role', from: row?.before ?? null, to: row?.after ?? roleKey };
}

/**
 * What a change asked for, for an entry's `changes`: a new name with the one before it, the other
 * parts by name alone.
 *
 * @param body - What was asked for.
 * @param nameBefore - What it was called.
 * @returns The changes.
 */
export function askedChanges(
  body: Readonly<Record<string, unknown>>,
  nameBefore: string | null,
): { field: string; from?: string | null; to?: unknown }[] {
  return Object.entries(body).map(([field, value]) =>
    field === 'name' ? { field, from: nameBefore, to: value } : { field },
  );
}

/**
 * Writes a list of actions as SQL.
 *
 * @param actions - The actions.
 * @returns The list, for an `IN`.
 */
function listed(actions: readonly AuditAction[]): SQL {
  return sql.join(
    actions.map((action) => sql`${action}`),
    sql`, `,
  );
}

/**
 * What a view leaves in.
 *
 * @param view - The view.
 * @returns The condition.
 */
function viewCondition(view: AuditView): SQL {
  switch (view) {
    case 'all': {
      return sql`true`;
    }
    case 'signins': {
      return sql`a.action IN (${listed(SIGN_IN_ACTIONS)})`;
    }
    case 'refused': {
      return sql`a.result <> 'success'`;
    }
    case 'changes': {
      return sql`a.result = 'success' AND a.action NOT IN (${listed([...SIGN_IN_ACTIONS, ...USE_ACTIONS])})`;
    }
  }
}

/**
 * What a period leaves in. Today is the house's day, not the server's.
 *
 * @param period - The period.
 * @returns The condition.
 */
function periodCondition(period: AuditFilter['period']): SQL {
  switch (period) {
    case 'all': {
      return sql`true`;
    }
    case 'today': {
      return sql`a.time >= date_trunc('day', now(), (SELECT value #>> '{}' FROM system.settings WHERE key = 'house.timezone'))`;
    }
    case '7d': {
      return sql`a.time >= now() - interval '7 days'`;
    }
    case '30d': {
      return sql`a.time >= now() - interval '30 days'`;
    }
  }
}

/**
 * Whose entries are left in.
 *
 * @param actors - Their keys; none is everybody.
 * @returns The condition.
 */
function actorCondition(actors: readonly string[] | undefined): SQL {
  if (actors === undefined || actors.length === 0) {
    return sql`true`;
  }

  const people = actors.filter((key) => key !== AUDIT_ACTOR_SYSTEM && key !== AUDIT_ACTOR_UNKNOWN);

  return sql.join(
    [
      ...(people.length === 0
        ? []
        : [
            sql`a.actor_user_id IN (${sql.join(
              people.map((id) => sql`${id}::uuid`),
              sql`, `,
            )})`,
          ]),
      ...(actors.includes(AUDIT_ACTOR_SYSTEM) ? [sql`a.actor_type = 'system'`] : []),
      ...(actors.includes(AUDIT_ACTOR_UNKNOWN)
        ? [sql`(a.actor_type = 'user' AND a.actor_user_id IS NULL)`]
        : []),
    ],
    sql` OR `,
  );
}

/**
 * What a search leaves in: every word, in any of the things a person would look for.
 *
 * @param q - What was typed.
 * @returns The condition.
 */
function searchCondition(q: string | undefined): SQL {
  const words = (q ?? '').split(/\s+/).filter((word) => word !== '');

  if (words.length === 0) {
    return sql`true`;
  }

  return sql.join(
    words.map((word) => {
      const like = `%${word.replaceAll(/[\\%_]/g, String.raw`\$&`)}%`;

      return sql`concat_ws(' ', a.actor_label, u.display_name, a.action, n.name, a.resource_id, host(a.ip_address), a.details::text) ILIKE ${like}`;
    }),
    sql` AND `,
  );
}

/**
 * Puts a value in words short enough for a line.
 *
 * @param value - What was written down.
 * @returns It as text; null when there is nothing.
 */
function wordOf(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  const text = typeof value === 'string' ? value : JSON.stringify(value);

  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}

/**
 * What changed, from what the entry wrote down: `changes` as `{ field, from, to }`, or as settings
 * wrote them before (`{ key, value }`), or `changed`, the names of the parts alone.
 *
 * @param details - The entry's details.
 * @returns The changes.
 */
export function changesOf(details: Readonly<Record<string, unknown>>): AuditChange[] {
  if (Array.isArray(details['changes'])) {
    return details['changes'].flatMap((change: unknown): AuditChange[] => {
      if (typeof change !== 'object' || change === null) {
        return [];
      }

      const { field, key, from, to, value } = change as Record<string, unknown>;
      const name = wordOf(field ?? key);

      return name === null
        ? []
        : [{ field: name, from: wordOf(from), to: wordOf(to === undefined ? value : to) }];
    });
  }

  if (Array.isArray(details['changed'])) {
    return details['changed'].flatMap((name: unknown): AuditChange[] =>
      typeof name === 'string' ? [{ field: name, from: null, to: null }] : [],
    );
  }

  return [];
}

/**
 * The name an entry wrote down for what it is about.
 *
 * @param details - The entry's details.
 * @returns The name, or null.
 */
function writtenName(details: Readonly<Record<string, unknown>>): string | null {
  for (const key of ['name', 'targetUsername', 'username', 'title', 'key']) {
    const value = details[key];

    if (typeof value === 'string' && value !== '') {
      return value;
    }
  }

  return null;
}

/**
 * Reads entries, newest first.
 *
 * @param db - The database.
 * @param filter - What to leave in.
 * @param limit - How many at most.
 * @param cursor - Where the previous page ended.
 * @returns The rows.
 */
async function readRows(
  db: Database,
  filter: AuditFilter,
  limit: number,
  cursor?: string,
): Promise<AuditRow[]> {
  const from = cursor === undefined ? undefined : decodeTimeCursor(cursor);

  // The time as Postgres wrote it: JavaScript keeps milliseconds, and two entries can share one.
  return [
    ...(await db.execute<AuditRow>(sql`
      WITH names AS (${NAMES})
      SELECT
        a.time::text AS at, a.id, a.actor_type, a.actor_user_id, a.actor_label,
        u.display_name AS actor_name, a.action, a.result, a.resource_type, a.resource_id,
        n.name AS resource_name, a.details, host(a.ip_address) AS ip_address, a.user_agent, a.trace_id
      FROM system.audit_log a
      LEFT JOIN auth.users u ON u.id = a.actor_user_id
      LEFT JOIN names n ON n.type = a.resource_type AND n.id = a.resource_id
      WHERE ${viewCondition(filter.view)}
        AND ${periodCondition(filter.period)}
        AND (${actorCondition(filter.actors)})
        AND ${searchCondition(filter.q)}
        AND ${filter.trace === undefined ? sql`true` : sql`a.trace_id = ${filter.trace}`}
        AND ${from === undefined ? sql`true` : sql`(a.time, a.id) < (${from.key}::timestamptz, ${from.id}::uuid)`}
      ORDER BY a.time DESC, a.id DESC
      LIMIT ${limit}
    `)),
  ];
}

/**
 * Turns rows into what the interface reads.
 *
 * @param db - The database, for people's pictures.
 * @param rows - The rows.
 * @returns The entries.
 */
async function toEntries(db: Database, rows: readonly AuditRow[]): Promise<AuditEntryView[]> {
  const avatars = await readAvatarUrls(db, [
    ...new Set(rows.flatMap((row) => (row.actor_user_id === null ? [] : [row.actor_user_id]))),
  ]);

  return rows.map((row) => {
    const raw: unknown = typeof row.details === 'string' ? JSON.parse(row.details) : row.details;
    const details = sanitizeAuditDetails(raw);

    return auditEntryViewSchema.parse({
      id: row.id,
      time: new Date(row.at),
      actor: {
        type: row.actor_type,
        userId: row.actor_user_id,
        name: row.actor_name ?? row.actor_label,
        avatarUrl: row.actor_user_id === null ? null : (avatars.get(row.actor_user_id) ?? null),
      },
      action: row.action,
      result: row.result,
      resource: {
        type: row.resource_type,
        id: row.resource_id,
        name: row.resource_name ?? writtenName(details),
        exists: row.resource_name !== null,
      },
      changes: changesOf(details),
      details,
      ipAddress: row.ip_address,
      isLocal: row.ip_address !== null && isLocalAddress(row.ip_address),
      userAgent: row.user_agent,
      traceId: row.trace_id,
    });
  });
}

/**
 * Reads one page of the audit trail.
 *
 * @param db - The database.
 * @param query - What to leave in, and the page.
 * @param query.limit - The page's size.
 * @param query.cursor - Where the previous page ended.
 * @returns The page.
 */
export async function readAuditTrail(
  db: Database,
  query: AuditFilter & { readonly limit: number; readonly cursor?: string | undefined },
): Promise<PageResult<AuditEntryView>> {
  const rows = await readRows(db, query, query.limit + 1, query.cursor);
  const kept = rows.slice(0, query.limit);
  const last = rows.length > query.limit ? kept.at(-1) : undefined;

  return {
    items: await toEntries(db, kept),
    ...(last === undefined ? {} : { nextCursor: encodeCursor({ key: last.at, id: last.id }) }),
  };
}

/**
 * Reads everything a download carries.
 *
 * @param db - The database.
 * @param filter - What to leave in.
 * @returns The entries, at most {@link AUDIT_EXPORT_MAXIMUM}.
 */
export async function readAuditExport(
  db: Database,
  filter: AuditFilter,
): Promise<AuditEntryView[]> {
  return toEntries(db, await readRows(db, filter, AUDIT_EXPORT_MAXIMUM));
}

/**
 * Who the audit trail can be narrowed to: everybody with an entry in the period.
 *
 * @param db - The database.
 * @param period - How far back.
 * @returns The people by name, then Nebula itself and whoever never signed in.
 */
export async function readAuditActors(
  db: Database,
  period: AuditFilter['period'],
): Promise<AuditActorOption[]> {
  const rows = [
    ...(await db.execute<{
      readonly [key: string]: unknown;
      readonly key: string;
      readonly name: string;
    }>(sql`
      SELECT DISTINCT ON (key) key, name FROM (
        SELECT
          CASE
            WHEN a.actor_type = 'system' THEN ${AUDIT_ACTOR_SYSTEM}
            ELSE coalesce(a.actor_user_id::text, ${AUDIT_ACTOR_UNKNOWN})
          END AS key,
          coalesce(u.display_name, a.actor_label) AS name,
          a.time
        FROM system.audit_log a
        LEFT JOIN auth.users u ON u.id = a.actor_user_id
        WHERE ${periodCondition(period)}
      ) seen
      ORDER BY key, time DESC
    `)),
  ];
  /**
   * Whether a key is somebody's id rather than Nebula or nobody known.
   *
   * @param key - The key.
   * @returns True for a person.
   */
  const isPerson = (key: string): boolean =>
    key !== AUDIT_ACTOR_SYSTEM && key !== AUDIT_ACTOR_UNKNOWN;
  const avatars = await readAvatarUrls(
    db,
    rows.map(({ key }) => key).filter((key) => isPerson(key)),
  );

  return rows
    .map((row) =>
      auditActorOptionSchema.parse({
        key: row.key,
        name: row.name,
        avatarUrl: avatars.get(row.key) ?? null,
      }),
    )
    .sort(
      (a, b) => Number(isPerson(b.key)) - Number(isPerson(a.key)) || a.name.localeCompare(b.name),
    );
}
