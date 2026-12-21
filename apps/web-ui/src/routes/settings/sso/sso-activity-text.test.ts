import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import type { SsoActivityEntry, SsoHealthSample } from '@nebulahome/contracts';

import { describeActivity } from '@/routes/settings/sso/sso-activity-text';
import { FULL_SLOT_MS, placeBySlot } from '@/routes/settings/sso/uptime-strip';

/**
 * A translator that fills the English default with the values given.
 *
 * @param key - Ignored: the default is what is checked.
 * @param fallback - The English sentence.
 * @param values - What fills it.
 * @returns The sentence.
 */
function fillDefault(key: string, fallback: string, values: Record<string, unknown> = {}): string {
  return key.length === 0
    ? fallback
    : fallback.replaceAll(/\{\{(\w+)\}\}/gu, (placeholder, name: string) =>
        name in values ? String(values[name]) : placeholder,
      );
}

const t = fillDefault as unknown as TFunction;

/**
 * Builds an activity entry.
 *
 * @param action - Its action.
 * @param details - Its details.
 * @returns The entry.
 */
function entry(action: string, details: Record<string, unknown>): SsoActivityEntry {
  return {
    id: action,
    occurredAt: new Date('2026-12-21T10:00:00Z'),
    action,
    category: 'accounts',
    severity: 'info',
    summary: action,
    actorUsername: null,
    targetUsername: null,
    details,
  };
}

describe('describeActivity', () => {
  it('says in words who is waiting, and asks for a review', () => {
    expect(
      describeActivity(entry('sso.identity_queue', { username: 'sara' }), 'Authentik', t),
    ).toEqual({
      text: 'sara signed in for the first time and is waiting for approval.',
      needsReview: true,
    });
  });

  it('says what a check of the accounts changed', () => {
    expect(
      describeActivity(entry('sso.sync', { usersCreated: 2, usersPending: 1 }), 'Authentik', t)
        .text,
    ).toBe('Accounts checked with Authentik: new: 2, waiting: 1.');
    expect(describeActivity(entry('sso.sync', {}), 'Authentik', t).text).toBe(
      'Accounts checked with Authentik: nothing changed.',
    );
  });

  it('falls back to the server summary for an action it does not know', () => {
    expect(describeActivity(entry('sso.something_new', {}), 'Authentik', t).text).toBe(
      'sso.something_new',
    );
  });
});

describe('placeBySlot', () => {
  it('keeps a gap in the samples at its time instead of closing it up', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    const sample = (slotsAgo: number): SsoHealthSample => ({
      bucketAt: new Date(now.getTime() - slotsAgo * FULL_SLOT_MS),
      status: 'up',
      okCount: 20,
      failCount: 0,
      latencyMs: 10,
      lastError: null,
    });
    const slots = placeBySlot([sample(5), sample(0)], now, FULL_SLOT_MS, 72);

    expect(slots[71]).not.toBeNull();
    expect(slots[66]).not.toBeNull();
    expect(slots.slice(67, 71).every((slot) => slot === null)).toBe(true);
    expect(slots.filter((slot) => slot !== null)).toHaveLength(2);
  });
});
