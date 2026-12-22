/**
 * Writing the audit trail.
 *
 * ARCHITECTURE.md 12.4 lists what has to be recorded: sign-in and sign-out, failed
 * authentication, permission changes, user creation and deletion, package changes, automation
 * and scene changes, settings changes, and manual commands to locks and security devices.
 *
 * `actorLabel` snapshots the username at the time of the action, and `actorUserId` is
 * deliberately not a foreign key, so that a record survives the deletion of the person it names.
 * An audit trail that forgets who did the thing when the account is closed is not one.
 */
import { isNebulaError, type AuditAction, type Identity } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

/**
 * What kind of actor performed an action.
 *
 * Exactly the three the `audit_log_actor_type` constraint allows. There is deliberately no
 * `anonymous`: an unauthenticated sign-in attempt is still a person trying to be a user, and it
 * is recorded as one with a null `actor_user_id` and whatever username they typed in
 * `actor_label`. That is the shape DATABASE.md designed for - a record that survives not knowing
 * who - rather than a fourth kind that would need a migration to express.
 */
export const ACTOR_TYPES = ['user', 'token', 'system'] as const;

/** What kind of actor performed an action. */
export type ActorType = (typeof ACTOR_TYPES)[number];

/**
 * How an action ended.
 *
 * Exactly the three the `audit_log_result` constraint allows.
 */
export const AUDIT_RESULTS = ['success', 'failure', 'denied'] as const;

/** How an action ended. */
export type AuditResult = (typeof AUDIT_RESULTS)[number];

/** One thing worth remembering that somebody did. */
export type AuditEntry = {
  /** What happened, in `resource.verb` form, e.g. `auth.login`. */
  readonly action: AuditAction;

  /** What kind of thing it happened to. */
  readonly resourceType: string;

  /** Which one. */
  readonly resourceId?: string | null;

  /** Whether it worked. */
  readonly result: AuditResult;

  /** Who did it, when the request was authenticated. */
  readonly identity?: Identity | undefined;

  /** Whether the platform did it on its own, with nobody asking: a device its vendor adds. */
  readonly isSystem?: boolean;

  /** Who they claimed to be, when it was not. */
  readonly actorLabel?: string;

  /** Where from. */
  readonly ipAddress?: string | null;

  /** What with. */
  readonly userAgent?: string | null;

  /** The request's trace id, so an entry links to the log lines it produced. */
  readonly traceId: string;

  /** Anything else worth keeping. Never secrets or personal data. */
  readonly details?: Record<string, unknown>;
};

/** Who asked and from where, as a route has it. */
export type AuditRoute = {
  readonly identity: Identity | undefined;
  readonly request: {
    readonly ip: string;
    readonly traceId: string;
    readonly headers?: { readonly 'user-agent'?: string | undefined };
  };
};

/**
 * The part of an entry every route fills the same way: who asked, from where, and the trace.
 *
 * @param route - The request.
 * @returns The entry's `identity`, `ipAddress` and `traceId`.
 */
export function auditOrigin(
  route: AuditRoute,
): Pick<AuditEntry, 'identity' | 'ipAddress' | 'traceId' | 'userAgent'> {
  const userAgent = route.request.headers?.['user-agent'];

  return {
    identity: route.identity,
    ipAddress: route.request.ip,
    traceId: route.request.traceId,
    ...(userAgent === undefined ? {} : { userAgent: userAgent.slice(0, 500) }),
  };
}

/**
 * Runs an action and records it, refused or not: `denied` on a conflict, `failure` on any other
 * error, which is thrown on.
 *
 * @param audit - Where the entry goes.
 * @param route - Who asked, and from where.
 * @param entry - What is done, to what.
 * @param entry.action - What happened.
 * @param entry.resourceType - What kind of thing.
 * @param entry.resourceId - Which one.
 * @param work - The action.
 * @param detailsOf - What of its result a successful entry keeps; nothing when left out.
 * @returns What the action gave.
 */
export async function audited<TResult>(
  audit: Pick<AuditLog, 'record'>,
  route: AuditRoute,
  entry: {
    readonly action: AuditAction;
    readonly resourceType: string;
    readonly resourceId: string;
  },
  work: () => Promise<TResult>,
  detailsOf?: (result: TResult) => Record<string, unknown>,
): Promise<TResult> {
  /**
   * Writes the entry.
   *
   * @param result - How it went.
   * @param details - What it did.
   */
  const record = async (result: AuditResult, details?: Record<string, unknown>): Promise<void> => {
    await audit.record({
      ...entry,
      result,
      ...auditOrigin(route),
      ...(details === undefined ? {} : { details }),
    });
  };

  try {
    const result = await work();

    await record('success', detailsOf?.(result));

    return result;
  } catch (error: unknown) {
    await record(isNebulaError(error) && error.code === 'CONFLICT' ? 'denied' : 'failure');

    throw error;
  }
}

/** Writes audit entries, and never lets a failure to write one break the request. */
export class AuditLog {
  /** The database. */
  readonly #db: Database;

  /** Where a failed write is reported. */
  readonly #logger: PlatformLogger;

  /** Told of every entry recorded, whether or not it could be written. */
  readonly #onRecorded: ((entry: AuditEntry) => void) | undefined;

  /**
   * Creates the writer.
   *
   * @param db - The database.
   * @param logger - Where failures are reported.
   * @param onRecorded - Told of every entry: what was done is done, written down or not.
   */
  public constructor(
    db: Database,
    logger: PlatformLogger,
    onRecorded?: (entry: AuditEntry) => void,
  ) {
    this.#db = db;
    this.#logger = logger;
    this.#onRecorded = onRecorded;
  }

  /**
   * Records one entry.
   *
   * A failed write is logged and swallowed. The alternative - failing the request - would mean
   * a full audit table stops people signing in, and a system that locks its owner out to protect
   * its own bookkeeping has the priorities backwards. The log line is what makes the gap
   * visible.
   *
   * @param entry - What happened.
   */
  public async record(entry: AuditEntry): Promise<void> {
    const actorType: ActorType =
      entry.isSystem === true
        ? 'system'
        : entry.identity?.credential === 'access_token'
          ? 'token'
          : 'user';

    try {
      await this.#db.insert(schema.system.auditLog).values({
        actorType,
        actorUserId: entry.identity?.userId ?? null,

        // Not null: the column is NOT NULL because an entry that cannot say who acted is
        // not worth keeping. An unauthenticated attempt records what was typed as the
        // username, which is the only identity there is at that moment.
        actorLabel:
          entry.identity?.username ??
          entry.actorLabel ??
          (entry.isSystem === true ? 'system' : 'unknown'),

        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId ?? null,
        result: entry.result,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent ?? null,
        traceId: entry.traceId,
        details: sanitizeAuditDetails(entry.details ?? {}),
      });
    } catch (error: unknown) {
      this.#logger.error(
        { err: error, action: entry.action, traceId: entry.traceId },
        'Audit entry could not be written',
      );
    }

    try {
      this.#onRecorded?.(entry);
    } catch (error: unknown) {
      this.#logger.warn({ err: error, action: entry.action }, 'Could not announce an audit entry');
    }
  }
}

/** Sensitive audit-detail keys stripped defensively before returning entries to the UI. */
const SENSITIVE_DETAIL_KEYS = new Set([
  'password',
  'confirmpassword',
  'newpassword',
  'onetimepassword',
  'onetimepasswords',
  'secret',
  'clientsecret',
  'bindpassword',
  'refreshtoken',
  'providerrefreshtoken',
  'directorypasswordhash',
  'passwordhash',
  'accesstoken',
  'idtoken',
  'token',
  'nonce',
  'codeverifier',
]);

/**
 * Keys that hold a secret only as text: the code and the state of a sign-in. An alias's code is a
 * list of lines and a lock's a setting, which its history needs.
 */
const SENSITIVE_TEXT_KEYS = new Set(['code', 'state']);

/** What stands for the value of an Authorization header. */
const HIDDEN = '[hidden]';

/**
 * Whether an entry of an object is one to leave out.
 *
 * @param key - Its key.
 * @param value - Its value.
 * @returns True for a secret.
 */
function isSensitive(key: string, value: unknown): boolean {
  const name = key.toLowerCase();

  return (
    SENSITIVE_DETAIL_KEYS.has(name) || (SENSITIVE_TEXT_KEYS.has(name) && typeof value === 'string')
  );
}

/**
 * Takes the sensitive keys out of a value, at any depth, and hides what an HTTP request sends as
 * its Authorization header.
 *
 * @param value - The value.
 * @returns A copy, without them.
 */
function withoutSensitive(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => withoutSensitive(item));
  }

  if (typeof value !== 'object' || value === null || value instanceof Date) {
    return value;
  }

  const { name } = value as { readonly name?: unknown };
  const isHeader =
    typeof name === 'string' && name.toLowerCase() === 'authorization' && 'value' in value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, inner]) => !isSensitive(key, inner))
      .map(([key, inner]) => [key, isHeader && key === 'value' ? HIDDEN : withoutSensitive(inner)]),
  );
}

/**
 * Scrubs any potentially sensitive keys from an audit details object, however deep: before it is
 * written, so that no search finds them, and before it is served, for what was written earlier.
 *
 * @param raw - Raw `system.audit_log.details` value.
 * @returns A sanitized record safe to keep and to serve.
 */
export function sanitizeAuditDetails(raw: unknown): Record<string, unknown> {
  return typeof raw !== 'object' || raw === null || Array.isArray(raw)
    ? {}
    : (withoutSensitive(raw) as Record<string, unknown>);
}
