/**
 * What the audit trail is narrowed to, as its address keeps it.
 */
import {
  AUDIT_ACTOR_SYSTEM,
  AUDIT_ACTOR_UNKNOWN,
  AUDIT_PERIODS,
  AUDIT_VIEWS,
} from '@nebulahome/contracts';

import type { AuditSelection } from '@/audit/api';
import { readChoice, type ListCodec } from '@/lib/use-list-state';

/** The audit trail as it opens. */
export const EVERY_ENTRY: AuditSelection = { view: 'all', period: '30d', actors: [], q: '' };

/** A person's id. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

/** How the filter lives in the address. */
export const AUDIT_CODEC: ListCodec<AuditSelection> = {
  keys: ['view', 'period', 'who', 'q'],

  /**
   * Reads the filter.
   *
   * @param params - The query as it stands.
   * @returns The filter; anything unknown is left out.
   */
  read: (params) => ({
    view: readChoice(params, 'view', AUDIT_VIEWS, EVERY_ENTRY.view),
    period: readChoice(params, 'period', AUDIT_PERIODS, EVERY_ENTRY.period),
    actors: [...new Set((params.get('who') ?? '').split(','))].filter(
      (key) => key === AUDIT_ACTOR_SYSTEM || key === AUDIT_ACTOR_UNKNOWN || UUID.test(key),
    ),
    q: (params.get('q') ?? '').slice(0, 200),
  }),

  /**
   * Writes the filter, leaving out what is as the page opens.
   *
   * @param filter - The filter.
   * @returns The entries.
   */
  write: (filter) => ({
    ...(filter.view === EVERY_ENTRY.view ? {} : { view: filter.view }),
    ...(filter.period === EVERY_ENTRY.period ? {} : { period: filter.period }),
    ...(filter.actors.length === 0 ? {} : { who: filter.actors.join(',') }),
    ...(filter.q.trim() === '' ? {} : { q: filter.q }),
  }),
};

/**
 * Whether anything is left out besides what the view leaves out.
 *
 * @param filter - The filter.
 * @returns True when "Show everything" has something to do.
 */
export function isNarrowed(filter: AuditSelection): boolean {
  return Object.keys(AUDIT_CODEC.write(filter)).length > 0;
}
