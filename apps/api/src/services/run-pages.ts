/**
 * Paging through runs - an automation's, a scene's - newest first: the cursor is the last run's
 * start and id, compared as a pair down the table's `(…, time DESC)` index.
 */
import { and, eq, lt, or, type AnyColumn, type SQL } from 'drizzle-orm';

import { decodeIsoCursor } from '../http/pagination.js';

/**
 * The runs after the page a cursor ended.
 *
 * @param runs - The table's start and id.
 * @param runs.time - When a run started.
 * @param runs.id - Its id.
 * @param cursor - Where the previous page ended; none for the first.
 * @returns The condition, or undefined for the first page.
 * @throws {ValidationError} When the cursor is not one this API produced.
 */
export function olderThan(
  runs: { readonly time: AnyColumn; readonly id: AnyColumn },
  cursor: string | undefined,
): SQL | undefined {
  if (cursor === undefined) {
    return undefined;
  }

  const { time, id } = decodeIsoCursor(cursor);

  return or(lt(runs.time, time), and(eq(runs.time, time), lt(runs.id, id)));
}
