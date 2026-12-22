/**
 * What Nebula did on its own, for the audit trail: an update nobody asked for, a scheduled backup.
 *
 * What a person does is written by `api`, which knows who asked. This is for the services that act
 * by themselves, each through its own role's INSERT on `system.audit_log`.
 */
import { randomUUID } from 'node:crypto';

import type { AuditAction } from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import type { Database } from './client.js';
import { auditLog } from './schema/system.js';

/** One thing Nebula did. */
export type SystemAuditEntry = {
  readonly action: AuditAction;
  readonly resourceType: string;
  readonly resourceId: string | null;
  readonly result: 'success' | 'failure';

  /** Anything else worth keeping. Never secrets or personal data. */
  readonly details?: Readonly<Record<string, unknown>>;
};

/**
 * Writes an entry in Nebula's own name. Never throws: what was done is done, and a failure to
 * write it down is a line in the log.
 *
 * @param db - The database.
 * @param logger - Where a failed write is reported.
 * @param entry - What was done.
 */
export async function recordSystemAudit(
  db: Database,
  logger: PlatformLogger,
  entry: SystemAuditEntry,
): Promise<void> {
  try {
    await db.insert(auditLog).values({
      actorType: 'system',
      actorLabel: 'system',
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      result: entry.result,
      traceId: randomUUID(),
      details: entry.details ?? {},
    });
  } catch (error: unknown) {
    logger.error({ err: error, action: entry.action }, 'Audit entry could not be written');
  }
}
