/**
 * Telling which refusal a failed write was, whatever the driver wrapped it in.
 *
 * drizzle throws its own `DrizzleQueryError` with the driver's `PostgresError` as `cause`, so the
 * SQLSTATE a caller branches on is one level down rather than on what was caught.
 */
import { DrizzleQueryError } from 'drizzle-orm/errors';

/** PostgreSQL's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

/** How far down a chain of causes to look for the driver's error. Wrapping is one level deep. */
const MAXIMUM_CAUSE_DEPTH = 5;

/**
 * Says whether a failure is PostgreSQL refusing a duplicate, however deep the driver wrapped it.
 *
 * Bounded, because a cause chain is whatever somebody constructed and nothing stops it being a
 * cycle.
 *
 * @param error - Whatever was thrown.
 * @returns True when the code `23505` is anywhere in the chain.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;

  for (
    let depth = 0;
    depth < MAXIMUM_CAUSE_DEPTH && typeof current === 'object' && current !== null;
    depth += 1
  ) {
    if ('code' in current && current.code === UNIQUE_VIOLATION) {
      return true;
    }

    current = 'cause' in current ? current.cause : undefined;
  }

  return false;
}

/**
 * What to say of a failure where its owner reads it: for a failed query, the database's own reason
 * ("permission denied for table entities") rather than the query and its parameters, which is all
 * drizzle puts in its message.
 *
 * @param error - Whatever was thrown.
 * @returns The reason, in one line of text.
 */
export function failureReason(error: unknown): string {
  if (error instanceof DrizzleQueryError && error.cause !== undefined) {
    return error.cause.message;
  }

  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether an error is the database refusing the rows themselves rather than failing to take them.
 *
 * Only SQLSTATE classes 22 (data exception, such as a `\u0000` inside jsonb) and 23 (integrity
 * violation, such as a foreign key to a deleted entity) count: those fail the same way on every
 * retry. Anything else - a lost connection, a timeout, a full disk - is worth waiting out, so
 * its rows are never dropped. Drizzle wraps the driver's error, hence the walk down `cause`.
 *
 * @param error - What `write` rejected with.
 * @returns True when retrying the same rows cannot succeed.
 */
export function isRefusedRowsError(error: unknown): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
    const code: unknown = (current as { readonly code?: unknown }).code;

    if (typeof code === 'string' && /^2[23][0-9A-Z]{3}$/.test(code)) {
      return true;
    }

    current = (current as { readonly cause?: unknown }).cause;
  }

  return false;
}
