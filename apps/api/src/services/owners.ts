/**
 * The owner's place in the house: who may take it away, and the rule that it never runs out.
 *
 * Owner is a built-in role, not a flag, so three changes can take it from someone: another role,
 * deactivation and deletion. Each one needs an owner to make it - `user:manage` alone would let an
 * admin lock the owner out of their own house - and none of them may leave the house without an
 * active owner, the one account nothing else can stand in for.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { ConflictError, PermissionError } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

/** A transaction handed to `Database.transaction`'s callback. */
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** An owner as the check needs them. */
export type OwnerRow = {
  /** Their user id. */
  readonly id: string;

  /** Whether they can sign in. */
  readonly isActive: boolean;
};

/**
 * Reads every living owner and locks their rows until the transaction ends.
 *
 * The lock is what makes the check below hold: two owners demoting each other at the same moment
 * would otherwise each see the other still in place, and both changes would go through.
 *
 * @param tx - The transaction that makes the change.
 * @returns The owners, active or not.
 */
export async function lockOwners(tx: Transaction): Promise<OwnerRow[]> {
  // Postgres wants `FOR UPDATE OF` unqualified, and Drizzle names an aliased table bare.
  const users = alias(schema.auth.users, 'users');

  return tx
    .select({ id: users.id, isActive: users.isActive })
    .from(users)
    .innerJoin(schema.auth.roles, eq(schema.auth.roles.id, users.roleId))
    .where(and(eq(schema.auth.roles.key, 'owner'), isNull(users.deletedAt)))
    .for('update', { of: users });
}

/**
 * Refuses a change that would take the owner role from someone - another role, deactivation or
 * deletion - unless an active owner makes it and another active owner remains.
 *
 * The caller is looked up among the owners just read rather than trusted from their token, which
 * carries the role it was issued with for up to a quarter of an hour.
 *
 * @param owners - Every living owner, from {@link lockOwners}.
 * @param callerId - Who is making the change.
 * @param targetId - Whose account it changes.
 * @throws {PermissionError} When the target is an owner and the caller is not an active one.
 * @throws {ConflictError} When the target is the last active owner.
 */
export function refuseOwnerLoss(
  owners: readonly OwnerRow[],
  callerId: string,
  targetId: string,
): void {
  if (!owners.some((owner) => owner.id === targetId)) {
    return;
  }

  if (!owners.some((owner) => owner.id === callerId && owner.isActive)) {
    throw new PermissionError('Only an owner can change the role or account of another owner');
  }

  if (!owners.some((owner) => owner.id !== targetId && owner.isActive)) {
    throw new ConflictError('The house needs at least one active owner', {
      details: { userId: targetId },
    });
  }
}
