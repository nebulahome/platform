/**
 * What an integration asks of whoever looks at its tile: the account that ran out, and the one step
 * that is next - or none, when there is nothing they may do from there.
 */
import { describe, expect, it } from 'vitest';

import type { IntegrationAccountView } from '@nebulahome/contracts';

import { aConnection, aVendor } from '@/testing/fixtures';

import { nextStepOf, vendorStatusOf } from './vendor-status';

/** Somebody who may do everything. */
const ALL = { canConfigure: true, canWrite: true };

/**
 * An account of the vendor's, signed in unless said otherwise.
 *
 * @param overrides - What differs.
 * @returns The account.
 */
function account(overrides: Partial<IntegrationAccountView> = {}): IntegrationAccountView {
  return {
    vendorId: 'shelly',
    id: 'home',
    label: 'home@example.com',
    status: 'connected',
    lastError: null,
    connectedAt: null,
    updatedAt: new Date('2026-12-01T08:00:00.000Z'),
    ...overrides,
  };
}

/** The account that ran out. */
const EXPIRED = account({ id: 'garage', label: 'garage@example.com', status: 'needs-sign-in' });

describe('an account that ran out', () => {
  it('is something to do, though another works', () => {
    expect(
      vendorStatusOf(aVendor({ deviceCount: 4, accounts: [account(), EXPIRED] })),
    ).toMatchObject({ kind: 'needs-sign-in', detail: 'Sign in to garage@example.com again' });
  });

  it('is not one whose last attempt went wrong: the hub tries that again', () => {
    expect(
      vendorStatusOf(aVendor({ deviceCount: 4, accounts: [account({ status: 'failed' })] })).kind,
    ).toBe('running');
  });
});

describe('the next step', () => {
  it('is signing in, again to an account that is there', () => {
    expect(nextStepOf(aVendor({ needsAccount: true }), ALL)).toEqual({ kind: 'sign-in' });
    expect(nextStepOf(aVendor({ needsAccount: true, accounts: [EXPIRED] }), ALL)).toEqual({
      kind: 'sign-in',
      again: EXPIRED,
    });
    expect(nextStepOf(aVendor({ accounts: [account(), EXPIRED] }), ALL)).toEqual({
      kind: 'sign-in',
      again: EXPIRED,
    });
  });

  it('is the settings, before any device', () => {
    expect(nextStepOf(aVendor({ needsSetup: true }), ALL)).toEqual({ kind: 'set-up' });
  });

  it('is the first device, where one can be added from here', () => {
    expect(nextStepOf(aVendor(), ALL)).toEqual({ kind: 'add-device' });
    expect(
      nextStepOf(aVendor({ connections: [aConnection({ isAddable: false })] }), ALL),
    ).toBeNull();
  });

  it('is none for one that works, nor for one whose fault is elsewhere', () => {
    expect(nextStepOf(aVendor({ deviceCount: 2 }), ALL)).toBeNull();
    expect(nextStepOf(aVendor({ needsPackage: true }), ALL)).toBeNull();
  });

  it('is offered only to who may take it', () => {
    const canOnlyAdd = { canConfigure: false, canWrite: true };
    const canOnlyConfigure = { canConfigure: true, canWrite: false };

    expect(nextStepOf(aVendor({ needsAccount: true }), canOnlyAdd)).toBeNull();
    expect(nextStepOf(aVendor({ needsSetup: true }), canOnlyAdd)).toBeNull();
    expect(nextStepOf(aVendor(), canOnlyConfigure)).toBeNull();
  });
});
