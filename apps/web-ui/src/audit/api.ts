/**
 * The audit trail's endpoints, as its page calls them.
 */
import type { z } from 'zod';

import {
  auditActorOptionSchema,
  auditEntryViewSchema,
  pageSchema,
  type AuditActorOption,
  type AuditEntryView,
  type AuditPeriod,
  type AuditView,
} from '@nebulahome/contracts';

import { apiBlob, apiRequest } from '@/lib/api-client';
import { queryOf } from '@/lib/query-of';
import { saveTextFile } from '@/lib/save-text-file';

/** Where TanStack Query keeps the audit trail's answers. */
export const AUDIT_QUERY_KEYS = {
  entries: ['audit', 'entries'] as const,
  actors: ['audit', 'actors'] as const,
};

/** How many entries a page has. */
const PAGE_SIZE = 50;

/** What the page narrows the entries to. */
export type AuditSelection = {
  readonly view: AuditView;
  readonly period: AuditPeriod;

  /** People's ids, Nebula itself or whoever never signed in; none is anyone. */
  readonly actors: readonly string[];
  readonly q: string;
};

/** A page of entries. */
const entriesSchema = pageSchema(auditEntryViewSchema);

/** Who can be chosen. */
const actorsSchema = pageSchema(auditActorOptionSchema).pick({ items: true });

/**
 * The selection as the API takes it.
 *
 * @param selection - What the page narrows to.
 * @returns The query's values.
 */
function valuesOf(selection: AuditSelection): Record<string, string> {
  return {
    view: selection.view,
    period: selection.period,
    actors: selection.actors.join(','),
    q: selection.q,
  };
}

/**
 * Reads one page of entries.
 *
 * @param selection - What to narrow to.
 * @param cursor - Where the page starts.
 * @param signal - Cancels the request.
 * @returns The page.
 */
export async function fetchAuditEntries(
  selection: AuditSelection,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<z.output<typeof entriesSchema>> {
  return apiRequest(
    `/audit${queryOf({ ...valuesOf(selection), cursor, limit: PAGE_SIZE })}`,
    entriesSchema,
    { signal },
  );
}

/**
 * Reads who has an entry in a period.
 *
 * @param period - The period.
 * @param signal - Cancels the request.
 * @returns Who.
 */
export async function fetchAuditActors(
  period: AuditPeriod,
  signal?: AbortSignal,
): Promise<readonly AuditActorOption[]> {
  const { items } = await apiRequest(`/audit/actors${queryOf({ period })}`, actorsSchema, {
    signal,
  });

  return items;
}

/**
 * Downloads the entries as CSV and saves them.
 *
 * @param selection - What to narrow to.
 * @returns Once saved.
 */
export async function downloadAuditCsv(selection: AuditSelection): Promise<void> {
  const blob = await apiBlob(`/audit.csv${queryOf(valuesOf(selection))}`, { accept: 'text/csv' });

  saveTextFile('audit-trail.csv', await blob.text(), 'text/csv');
}

/** An entry, for the page's parts. */
export type { AuditEntryView };
