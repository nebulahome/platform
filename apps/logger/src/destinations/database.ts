/**
 * Lines into `history.logs`.
 */
import { createHash } from 'node:crypto';

import { PINO_LEVEL_BY_NAME } from '@nebulahome/contracts';
import { isRefusedRowsError, schema, type Database } from '@nebulahome/db';
import type { PlatformLogger } from '@nebulahome/logging';

import type { LogRecord } from '../record.js';

/** The most rows in one insert: ten columns each, within what a statement may carry. */
const ROWS_PER_INSERT = 2000;

/** What changes from one time to the next in the message of the same problem. */
const CHANGING = [
  /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/giu,
  /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/giu,
  /\b0x[0-9a-f]+\b/giu,
  /\d+/gu,
];

/**
 * What makes two lines the same problem: who, about which device, how grave, and the message
 * without its numbers and addresses.
 *
 * @param record - The line.
 * @returns It, or null for a line that is no problem.
 */
export function fingerprintOf(record: LogRecord): string | null {
  if (record.level < PINO_LEVEL_BY_NAME.warn) {
    return null;
  }

  const message = CHANGING.reduce((text, each) => text.replace(each, '#'), record.message);

  return createHash('sha256')
    .update(
      [record.sourceKind, record.sourceId, record.instanceId, record.level, message].join('\n'),
    )
    .digest('hex')
    .slice(0, 32);
}

/**
 * Whether a line is saved.
 *
 * One under `info` always is. No service writes those by itself: such a line exists because
 * somebody asked for every step of a source, or of all of them.
 *
 * @param record - The line.
 * @param minLevel - What the owner chose to save from.
 * @returns True when it is.
 */
export function isSaved(record: LogRecord, minLevel: number): boolean {
  return record.level >= minLevel || record.level < PINO_LEVEL_BY_NAME.info;
}

/**
 * Writes rows, and leaves out the one the database refuses rather than stopping at it: halves
 * until it is alone.
 *
 * @param db - The database.
 * @param logger - Where a row left out is reported.
 * @param rows - The rows.
 */
async function insert(
  db: Database,
  logger: PlatformLogger,
  rows: readonly (typeof schema.history.logs.$inferInsert)[],
): Promise<void> {
  try {
    // A line read twice has the id it had: nothing is said twice.
    await db
      .insert(schema.history.logs)
      .values([...rows])
      .onConflictDoNothing();
  } catch (error: unknown) {
    if (!isRefusedRowsError(error)) {
      throw error;
    }

    if (rows.length === 1) {
      logger.warn(
        { source: rows[0]?.sourceId, time: rows[0]?.time },
        'The database refused a line',
      );

      return;
    }

    const half = Math.ceil(rows.length / 2);

    await insert(db, logger, rows.slice(0, half));
    await insert(db, logger, rows.slice(half));
  }
}

/**
 * Saves lines.
 *
 * @param db - The database.
 * @param logger - Where a row left out is reported.
 * @param records - The lines.
 * @param minLevel - What the owner chose to save from.
 * @returns Once they are saved.
 * @throws {Error} When the database is away: none may count as saved then.
 */
export async function saveLines(
  db: Database,
  logger: PlatformLogger,
  records: readonly LogRecord[],
  minLevel: number,
): Promise<void> {
  const rows = records
    .filter((record) => isSaved(record, minLevel))
    .map((record) => ({ ...record, fingerprint: fingerprintOf(record) }));

  for (let from = 0; from < rows.length; from += ROWS_PER_INSERT) {
    // eslint-disable-next-line no-await-in-loop -- in order: a failure must leave the rest unsaved
    await insert(db, logger, rows.slice(from, from + ROWS_PER_INSERT));
  }
}
