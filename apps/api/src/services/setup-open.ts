/**
 * Whether the installation still waits for its first account, and what only answers until then.
 *
 * What the first run needs before anybody can sign in - the map, the towns, bringing a house back
 * from a backup - is served without a credential while there is no account, and never after. It
 * gives nobody anything new: whoever reaches such a machine can already become its owner, and the
 * owner may do all of it.
 */
import { ConflictError } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

/**
 * The advisory lock taken by whatever makes the first account, or the restore that brings some.
 *
 * An arbitrary constant, and it only has to be one nothing else in the platform uses. A lock on
 * a row is not available here: the thing being guarded is the *absence* of rows, which is
 * exactly what row locks cannot express.
 */
export const SETUP_LOCK_KEY = 6_198_450_137;

/**
 * Says whether the installation still has no accounts.
 *
 * Soft-deleted users count as existing. An installation that once had an owner and had them
 * deleted must not fall back into offering an unauthenticated way to create a new one.
 *
 * @param db - The database, or a transaction on it.
 * @returns True when `auth.users` is empty.
 */
export async function isSetupRequired(db: Pick<Database, 'select'>): Promise<boolean> {
  const rows = await db.select({ id: schema.auth.users.id }).from(schema.auth.users).limit(1);

  return rows.length === 0;
}

/**
 * Refuses what only the first run may ask, once an account exists.
 *
 * @param db - The database, or a transaction on it.
 * @throws {ConflictError} When there is one.
 */
export async function requireSetupOpen(db: Pick<Database, 'select'>): Promise<void> {
  if (!(await isSetupRequired(db))) {
    throw new ConflictError('This installation has already been set up');
  }
}
