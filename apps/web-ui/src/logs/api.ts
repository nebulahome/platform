/**
 * The log's endpoints, as its page calls them.
 */
import type { z } from 'zod';

import {
  logLineViewSchema,
  logProblemDetailSchema,
  logRecordingReplySchema,
  logSummarySchema,
  logTailReplySchema,
  pageSchema,
  type LogPeriod,
  type LogProblemDetail,
  type LogRecording,
  type LogRecordingRequest,
  type LogSource,
  type LogSummary,
  type LogTailReply,
  type LogViewLevel,
} from '@nebulahome/contracts';

import { apiBlob, apiRequest } from '@/lib/api-client';
import { queryOf } from '@/lib/query-of';
import { saveTextFile } from '@/lib/save-text-file';

/** Where TanStack Query keeps the log's answers. */
export const LOG_QUERY_KEYS = {
  all: ['logs'] as const,
  summary: ['logs', 'summary'] as const,
  problem: ['logs', 'problem'] as const,
  lines: ['logs', 'lines'] as const,
  tail: ['logs', 'tail'] as const,
};

/** How many lines a page has. */
const PAGE_SIZE = 100;

/** What the page narrows the log to; an empty list or word narrows nothing. */
export type LogSelection = {
  readonly period: LogPeriod;

  /** A stretch of the period, as ISO times: a bar pressed, the lines around one. */
  readonly from: string;
  readonly to: string;
  readonly levels: readonly LogViewLevel[];

  /** Sources as `kind:id`. */
  readonly sources: readonly string[];

  /** A device's slug. */
  readonly instance: string;

  /** The id of one piece of work. */
  readonly trace: string;
  readonly q: string;
};

/** A page of lines. */
const linesSchema = pageSchema(logLineViewSchema);

/**
 * A source as the address and the API hold it.
 *
 * @param source - The source.
 * @returns `integration:shelly`.
 */
export function sourceKey(source: Pick<LogSource, 'kind' | 'id'>): string {
  return `${source.kind}:${source.id}`;
}

/**
 * The selection as the API takes it.
 *
 * @param selection - What the page narrows to.
 * @returns The query's values.
 */
function valuesOf(selection: LogSelection): Record<string, string> {
  return {
    ...selection,
    levels: selection.levels.join(','),
    sources: selection.sources.join(','),
  };
}

/**
 * Reads the chart, its legend, the sources and what went wrong.
 *
 * @param selection - What to narrow to.
 * @param signal - Cancels the request.
 * @returns The summary.
 */
export async function fetchLogSummary(
  selection: LogSelection,
  signal?: AbortSignal,
): Promise<LogSummary> {
  return apiRequest(`/logs/summary${queryOf(valuesOf(selection))}`, logSummarySchema, { signal });
}

/**
 * Reads the last time a problem happened, and what led to it.
 *
 * @param fingerprint - The problem.
 * @param until - The last time it happened, as the list has it: later ones are not what is open.
 * @param signal - Cancels the request.
 * @returns The detail.
 */
export async function fetchLogProblem(
  fingerprint: string,
  until: Date,
  signal?: AbortSignal,
): Promise<LogProblemDetail> {
  return apiRequest(
    `/logs/problems/${fingerprint}${queryOf({ until: until.toISOString() })}`,
    logProblemDetailSchema,
    { signal },
  );
}

/**
 * Reads one page of lines, newest first.
 *
 * @param selection - What to narrow to.
 * @param cursor - Where the page starts.
 * @param signal - Cancels the request.
 * @returns The page.
 */
export async function fetchLogLines(
  selection: LogSelection,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<z.output<typeof linesSchema>> {
  return apiRequest(
    `/logs${queryOf({ ...valuesOf(selection), cursor, limit: PAGE_SIZE })}`,
    linesSchema,
    { signal },
  );
}

/**
 * Reads the newest lines, or those after a cursor.
 *
 * @param sources - Which sources, as `kind:id`; none is all of them.
 * @param tail - How many lines at most.
 * @param since - The last read's cursor.
 * @param signal - Cancels the request.
 * @returns The lines, oldest first.
 */
export async function fetchLogTail(
  sources: readonly string[],
  tail: number,
  since: string | undefined,
  signal?: AbortSignal,
): Promise<LogTailReply> {
  return apiRequest(
    `/logs/tail${queryOf({ sources: sources.join(','), tail, since })}`,
    logTailReplySchema,
    { signal },
  );
}

/**
 * Downloads the lines as text and saves them.
 *
 * @param selection - What to narrow to.
 * @returns Once saved.
 */
export async function downloadLogs(selection: LogSelection): Promise<void> {
  const blob = await apiBlob(`/logs.txt${queryOf(valuesOf(selection))}`, { accept: 'text/plain' });

  saveTextFile('nebula-logs.txt', await blob.text(), 'text/plain');
}

/**
 * Records every step of a source for half an hour.
 *
 * @param source - The source.
 * @returns The recording.
 */
export async function startLogRecording(source: LogRecordingRequest): Promise<LogRecording | null> {
  const { recording } = await apiRequest('/logs/recording', logRecordingReplySchema, {
    method: 'POST',
    body: source,
  });

  return recording;
}

/** Stops the recording that runs. */
export async function stopLogRecording(): Promise<void> {
  await apiRequest('/logs/recording', logRecordingReplySchema, { method: 'DELETE' });
}
