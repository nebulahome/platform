/**
 * An audit trail as the boards draw it, for the gallery.
 */
import { QueryClient } from '@tanstack/react-query';

import type { AuditActorOption, AuditEntryView } from '@nebulahome/contracts';

import { AUDIT_QUERY_KEYS } from '@/audit/api';
import { EVERY_ENTRY } from '@/audit/audit-filters';

/** People of the sample house. */
const PEOPLE = {
  Marta: '00000000-0000-4000-8000-0000000000a1',
  Anna: '00000000-0000-4000-8000-0000000000a2',
  Luca: '00000000-0000-4000-8000-0000000000a3',
} as const;

/** What the owner's computer sends. */
const WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

/**
 * A moment of the sample.
 *
 * @param daysAgo - How many days ago.
 * @param clock - The time of the day.
 * @returns The moment.
 */
function at(daysAgo: number, clock: string): Date {
  const [hours = 0, minutes = 0] = clock.split(':').map(Number);
  const when = new Date();

  when.setDate(when.getDate() - daysAgo);
  when.setHours(hours, minutes, 0, 0);

  return when;
}

/**
 * An entry of the sample.
 *
 * @param who - Who did it; nobody of the house for the system and for a stranger.
 * @param time - When.
 * @param rest - What it was.
 * @returns The entry.
 */
function entryOf(
  who: keyof typeof PEOPLE | null,
  time: Date,
  rest: Partial<AuditEntryView> & Pick<AuditEntryView, 'action'>,
): AuditEntryView {
  return {
    id: crypto.randomUUID(),
    time,
    actor: {
      type: 'user',
      userId: who === null ? null : PEOPLE[who],
      name: who ?? 'admin',
      avatarUrl: null,
    },
    result: 'success',
    resource: { type: null, id: null, name: null, exists: false },
    changes: [],
    details: {},
    ipAddress: '192.168.1.24',
    isLocal: true,
    userAgent: WINDOWS,
    traceId: null,
    ...rest,
  };
}

/** The entries, newest first. */
export const AUDIT_SAMPLES: readonly AuditEntryView[] = [
  entryOf('Marta', at(0, '16:41'), {
    action: 'user.update',
    resource: { type: 'user', id: PEOPLE.Anna, name: 'Anna', exists: true },
    changes: [{ field: 'role', from: 'Resident', to: 'Admin' }],
  }),
  entryOf(null, at(0, '15:20'), {
    action: 'package.update',
    actor: { type: 'system', userId: null, name: 'system', avatarUrl: null },
    resource: { type: 'package', id: 'music', name: 'Music', exists: true },
    changes: [{ field: 'version', from: '1.3.0', to: '1.4.0' }],
    details: { isAutomatic: true },
    ipAddress: null,
    userAgent: null,
  }),
  entryOf('Anna', at(0, '08:12'), {
    action: 'entity.command',
    resource: { type: 'entity', id: 'lock.front_door', name: 'Front door', exists: true },
    details: { capability: 'lock', command: 'lock' },
  }),
  entryOf('Luca', at(0, '07:58'), {
    action: 'backup.restore',
    result: 'denied',
    details: { message: 'You need the permission backup:restore' },
  }),
  entryOf('Marta', at(1, '22:10'), { action: 'firewall.on' }),
  entryOf('Marta', at(1, '21:45'), {
    action: 'automation.update',
    resource: { type: 'automation', id: PEOPLE.Luca, name: 'Evening lights', exists: true },
    changes: [
      { field: 'triggers', from: null, to: null },
      { field: 'mode', from: null, to: null },
    ],
  }),
  entryOf(null, at(1, '19:03'), {
    action: 'auth.login',
    result: 'failure',
    ipAddress: '203.0.113.24',
    isLocal: false,
  }),
  entryOf('Marta', at(1, '18:20'), {
    action: 'scene.apply',
    actor: { type: 'token', userId: PEOPLE.Marta, name: 'Marta', avatarUrl: null },
    resource: { type: 'scene', id: PEOPLE.Luca, name: 'Dinner', exists: true },
    userAgent: null,
  }),
  entryOf('Marta', at(3, '10:15'), {
    action: 'settings.update',
    resource: { type: 'settings', id: null, name: null, exists: false },
    changes: [{ field: 'history.logs.retention_days', from: '7', to: '14' }],
  }),
];

/** Who has an entry in it. */
const ACTORS: readonly AuditActorOption[] = [
  ...Object.entries(PEOPLE).map(([name, key]) => ({ key, name, avatarUrl: null })),
  { key: 'system', name: 'system', avatarUrl: null },
  { key: 'unknown', name: 'admin', avatarUrl: null },
];

/**
 * A cache that already holds the sample.
 *
 * @returns The cache.
 */
export function auditSampleCache(): QueryClient {
  const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });

  cache.setQueryData([...AUDIT_QUERY_KEYS.entries, EVERY_ENTRY], {
    pages: [{ items: AUDIT_SAMPLES, nextCursor: 'older' }],
    pageParams: [undefined],
  });
  cache.setQueryData([...AUDIT_QUERY_KEYS.actors, EVERY_ENTRY.period], ACTORS);

  return cache;
}
