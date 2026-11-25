/**
 * The owner rule on its own: nobody but an owner takes the role from an owner, and the house is
 * never left without an active one.
 */
import { describe, expect, it } from 'vitest';

import { ConflictError, PermissionError } from '@nebulahome/contracts';

import { refuseOwnerLoss, type OwnerRow } from './owners.js';

const ANNA = '00000000-0000-4000-8000-00000000000a';
const BRUNO = '00000000-0000-4000-8000-00000000000b';
const ADMIN = '00000000-0000-4000-8000-0000000000ad';

/** Anna alone owns the house. */
const ALONE: readonly OwnerRow[] = [{ id: ANNA, isActive: true }];

/** Anna and Bruno both own it. */
const BOTH: readonly OwnerRow[] = [...ALONE, { id: BRUNO, isActive: true }];

/** Anna owns it, and Bruno is an owner who has been deactivated. */
const ONE_ACTIVE: readonly OwnerRow[] = [...ALONE, { id: BRUNO, isActive: false }];

/**
 * Runs the rule and catches what it throws.
 *
 * @param owners - The owners.
 * @param callerId - Who makes the change.
 * @param targetId - Whose account it changes.
 * @returns The error, or undefined when the change may go on.
 */
function attempt(owners: readonly OwnerRow[], callerId: string, targetId: string): unknown {
  try {
    refuseOwnerLoss(owners, callerId, targetId);

    return undefined;
  } catch (error) {
    return error;
  }
}

describe('taking the owner role from someone', () => {
  it('leaves a change to somebody who is not an owner alone', () => {
    expect(attempt(ALONE, ADMIN, BRUNO)).toBeUndefined();
  });

  it('is refused to an admin, whatever they hold', () => {
    expect(attempt(BOTH, ADMIN, ANNA)).toBeInstanceOf(PermissionError);
  });

  it('is refused to an owner who has been deactivated', () => {
    expect(attempt(ONE_ACTIVE, BRUNO, ANNA)).toBeInstanceOf(PermissionError);
  });

  it('is refused for the last active owner, even by themselves', () => {
    expect(attempt(ALONE, ANNA, ANNA)).toBeInstanceOf(ConflictError);
  });

  it('does not count a deactivated owner as the one who remains', () => {
    expect(attempt(ONE_ACTIVE, ANNA, ANNA)).toBeInstanceOf(ConflictError);
  });

  it('goes on when another active owner remains', () => {
    expect(attempt(BOTH, ANNA, BRUNO)).toBeUndefined();
    expect(attempt(BOTH, ANNA, ANNA)).toBeUndefined();
  });
});
