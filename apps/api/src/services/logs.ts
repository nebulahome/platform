/**
 * Reading the log: what went wrong, every line, and the lines as they come.
 *
 * `logger` fills `history.logs`. A line names its device by the slug the hub knows it by, so the
 * name it has now is read here.
 */
import { sql, type SQL } from 'drizzle-orm';

import {
  LOG_PROBLEMS_MAXIMUM,
  LOG_VIEW_LEVELS,
  logLineViewSchema,
  logProblemSchema,
  logTailReplySchema,
  NotFoundError,
  type AuditEntryView,
  type LogBar,
  type LogDevice,
  type LogFilter,
  type LogLineView,
  type LogPeriod,
  type LogProblem,
  type LogProblemDetail,
  type LogsQuery,
  type LogSource,
  type LogSummary,
  type LogTailQuery,
  type LogTailReply,
  type LogViewLevel,
} from '@nebulahome/contracts';
import type { Database } from '@nebulahome/db';
import { formatLogRecord } from '@nebulahome/logging';

import { decodeTimeCursor, encodeCursor, type PageResult } from '../http/pagination.js';

import { readAuditTrail } from './audit-trail.js';

/** The most lines a download carries. */
export const LOG_EXPORT_MAXIMUM = 50_000;

/** How many lines a download reads at a time, and the most characters it carries. */
const EXPORT_BATCH = 5_000;
const EXPORT_CHARACTERS = 32_000_000;

/** The most steps shown before the last line of a problem, and after it. */
const STEPS_BEFORE = 40;
const STEPS_AFTER = 10;

/** How far back "just before" goes, without a trace to follow, in seconds. */
const BEFORE_SECONDS = 10;

/**
 * How old a line must be to go to a page that follows the log, in seconds. Services reach the
 * database out of order, and one that landed behind the page's cursor would never be shown.
 */
const TAIL_DELAY_SECONDS = 2;

/** The longest line the viewer takes, in characters. */
const TAIL_LINE_MAXIMUM = 16_384;

/** How each period is cut into bars. */
const BARS: Readonly<
  Record<LogPeriod, { readonly unit: '5 minutes' | 'hour' | 'day'; readonly count: number }>
> = {
  '1h': { unit: '5 minutes', count: 12 },
  '24h': { unit: 'hour', count: 24 },
  '7d': { unit: 'day', count: 7 },
  '14d': { unit: 'day', count: 14 },
};

/** The pino levels each level of the page stands for: from, up to but not including. */
const LEVELS: Readonly<Record<LogViewLevel, readonly [number, number]>> = {
  error: [50, 70],
  warning: [40, 50],
  info: [30, 40],
  debug: [0, 30],
};

/** A pino level as the page tells them apart. */
const VIEW_LEVEL = sql`CASE WHEN l.level >= 50 THEN 'error' WHEN l.level >= 40 THEN 'warning' WHEN l.level >= 30 THEN 'info' ELSE 'debug' END`;

/** What a line can carry about who asked, which is the audit trail's to tell. */
const WHO_FIELDS = new Set(['userId', 'userAgent']);

/** The columns of a line. The time as Postgres wrote it: two lines can share a millisecond. */
const LINE = sql`
  l.time::text AS at, l.id, ${VIEW_LEVEL} AS level, l.source_kind, l.source_id, l.instance_id,
  l.message, l.trace_id, l.context, d.name AS device_name
`;

/** The lines, each with the device it names. */
const FROM_LINES = sql`history.logs l LEFT JOIN registry.devices d ON d.slug = l.instance_id`;

/** The device a row names. */
type DeviceColumns = {
  readonly instance_id: string | null;
  readonly device_name: string | null;
};

/** One row of a query for lines. */
type LineRow = {
  readonly [key: string]: unknown;
  readonly at: string;
  readonly id: string;
  readonly level: string;
  readonly source_kind: string;
  readonly source_id: string;
  readonly instance_id: string | null;
  readonly message: string;
  readonly trace_id: string | null;
  readonly context: unknown;
  readonly device_name: string | null;
};

/**
 * Joins conditions that must all hold.
 *
 * @param conditions - The conditions.
 * @returns Them as one; true when there is none.
 */
function all(conditions: readonly SQL[]): SQL {
  return conditions.length === 0 ? sql`true` : sql`(${sql.join([...conditions], sql` AND `)})`;
}

/**
 * Joins conditions of which one must hold.
 *
 * @param conditions - The conditions.
 * @returns Them as one.
 */
function any(conditions: readonly SQL[]): SQL {
  return sql`(${sql.join([...conditions], sql` OR `)})`;
}

/**
 * What a choice of sources leaves in.
 *
 * @param sources - The sources; none is all of them.
 * @returns The conditions.
 */
function ofSources(sources: readonly LogSource[] | undefined): SQL[] {
  return sources === undefined || sources.length === 0
    ? []
    : [any(sources.map(({ kind, id }) => sql`(l.source_kind = ${kind} AND l.source_id = ${id})`))];
}

/**
 * What a choice of levels leaves in.
 *
 * @param levels - The levels; none is all of them.
 * @returns The conditions.
 */
function ofLevels(levels: readonly LogViewLevel[] | undefined): SQL[] {
  return levels === undefined || levels.length === 0
    ? []
    : [
        any(
          levels.map((level) => {
            const [from, to] = LEVELS[level];

            return sql`(l.level >= ${from} AND l.level < ${to})`;
          }),
        ),
      ];
}

/**
 * What the stretch chosen inside the period leaves in.
 *
 * @param filter - The filter.
 * @returns The conditions.
 */
function ofStretch(filter: LogFilter): SQL[] {
  return [
    ...(filter.from === undefined
      ? []
      : [sql`l.time >= ${filter.from.toISOString()}::timestamptz`]),
    ...(filter.to === undefined ? [] : [sql`l.time < ${filter.to.toISOString()}::timestamptz`]),
  ];
}

/**
 * What a device, a piece of work and a search leave in. A search wants every word, in the message
 * or in what it carried.
 *
 * @param filter - The filter.
 * @returns The conditions.
 */
function ofWords(filter: LogFilter): SQL[] {
  const words = (filter.q ?? '').split(/\s+/u).filter((word) => word !== '');

  return [
    ...(filter.instance === undefined ? [] : [sql`l.instance_id = ${filter.instance}`]),
    ...(filter.trace === undefined ? [] : [sql`l.trace_id = ${filter.trace}`]),
    ...words.map((word) => {
      const like = `%${word.replaceAll(/[\\%_]/gu, String.raw`\$&`)}%`;

      return sql`(l.message ILIKE ${like} OR l.source_id ILIKE ${like} OR l.instance_id ILIKE ${like} OR l.context::text ILIKE ${like})`;
    }),
  ];
}

/**
 * Where each bar of a period starts, in the house's time: an hour starts on the hour, a day at its
 * midnight. The first is where the period starts.
 *
 * @param db - The database.
 * @param period - The period.
 * @returns The starts, oldest first.
 */
async function readBarStarts(db: Database, period: LogPeriod): Promise<Date[]> {
  const { unit, count } = BARS[period];
  const start =
    unit === '5 minutes'
      ? sql`date_bin('5 minutes', now(), 'epoch') - n * interval '5 minutes'`
      : unit === 'hour'
        ? sql`date_trunc('hour', now(), zone) - n * interval '1 hour'`
        : sql`(date_trunc('day', now() AT TIME ZONE zone) - n * interval '1 day') AT TIME ZONE zone`;
  const rows = await db.execute<{ readonly [key: string]: unknown; readonly at: string }>(sql`
    SELECT (${start})::text AS at
    FROM (SELECT coalesce((SELECT value #>> '{}' FROM system.settings WHERE key = 'house.timezone'), 'UTC') AS zone) house,
      generate_series(${count - 1}::int, 0, -1) AS n
  `);

  return rows.map((row) => new Date(row.at));
}

/**
 * A moment, for a query.
 *
 * @param date - The moment.
 * @returns It.
 */
function moment(date: Date): SQL {
  return sql`${date.toISOString()}::timestamptz`;
}

/**
 * The device a row names.
 *
 * @param row - The row.
 * @returns The device; null when it names none.
 */
function deviceOf(row: DeviceColumns): LogDevice | null {
  return row.instance_id === null
    ? null
    : {
        id: row.instance_id,
        name: row.device_name ?? row.instance_id,
        exists: row.device_name !== null,
      };
}

/**
 * Turns a row into a line.
 *
 * @param row - The row.
 * @param canReadAudit - Whether the reader may know who asked for something.
 * @returns The line.
 */
function toLine(row: LineRow, canReadAudit: boolean): LogLineView {
  const context = (
    typeof row.context === 'string' ? (JSON.parse(row.context) as unknown) : row.context
  ) as Readonly<Record<string, unknown>>;

  return logLineViewSchema.parse({
    id: row.id,
    time: new Date(row.at),
    level: row.level,
    source: { kind: row.source_kind, id: row.source_id },
    device: deviceOf(row),
    message: row.message,
    traceId: row.trace_id,
    context: canReadAudit
      ? context
      : Object.fromEntries(Object.entries(context).filter(([key]) => !WHO_FIELDS.has(key))),
  });
}

/**
 * Reads lines, newest first.
 *
 * @param db - The database.
 * @param conditions - What to leave in.
 * @param limit - How many at most.
 * @returns The rows.
 */
async function readRows(
  db: Database,
  conditions: readonly SQL[],
  limit: number,
): Promise<LineRow[]> {
  return [
    ...(await db.execute<LineRow>(sql`
      SELECT ${LINE} FROM ${FROM_LINES} WHERE ${all(conditions)}
      ORDER BY l.time DESC, l.id DESC LIMIT ${limit}
    `)),
  ];
}

/**
 * Everything a filter leaves in.
 *
 * @param db - The database.
 * @param filter - The filter.
 * @returns The conditions.
 */
async function conditionsOf(db: Database, filter: LogFilter): Promise<SQL[]> {
  const [start] = await readBarStarts(db, filter.period);

  return [
    ...(start === undefined ? [] : [sql`l.time >= ${moment(start)}`]),
    ...ofStretch(filter),
    ...ofLevels(filter.levels),
    ...ofSources(filter.sources),
    ...ofWords(filter),
  ];
}

/**
 * Reads one page of lines, newest first.
 *
 * @param db - The database.
 * @param query - What to leave in, how many, and where the page before ended.
 * @param canReadAudit - Whether the reader may know who asked for something.
 * @returns The page.
 */
export async function readLogLines(
  db: Database,
  query: LogsQuery,
  canReadAudit: boolean,
): Promise<PageResult<LogLineView>> {
  const from = query.cursor === undefined ? undefined : decodeTimeCursor(query.cursor);
  const rows = await readRows(
    db,
    [
      ...(await conditionsOf(db, query)),
      ...(from === undefined
        ? []
        : [sql`(l.time, l.id) < (${from.key}::timestamptz, ${from.id}::uuid)`]),
    ],
    query.limit + 1,
  );
  const kept = rows.slice(0, query.limit);
  const last = rows.length > query.limit ? kept.at(-1) : undefined;

  return {
    items: kept.map((row) => toLine(row, canReadAudit)),
    ...(last === undefined ? {} : { nextCursor: encodeCursor({ key: last.at, id: last.id }) }),
  };
}

/**
 * What a line carried beside its message, as it was written.
 *
 * @param line - The line.
 * @returns The fields.
 */
function carriedBy(line: LogLineView): Record<string, unknown> {
  return {
    ...(line.device === null ? {} : { instanceId: line.device.id }),
    ...line.context,
    ...(line.traceId === null ? {} : { traceId: line.traceId }),
  };
}

/**
 * The lines a filter leaves in as text, oldest first, for a file. Read a batch at a time from the
 * newest, and as many as fit: a line can carry thousands of characters.
 *
 * @param db - The database.
 * @param filter - What to leave in.
 * @param canReadAudit - Whether the reader may know who asked for something.
 * @returns The text; its first line says when older ones were left out.
 */
export async function readLogExport(
  db: Database,
  filter: LogFilter,
  canReadAudit: boolean,
): Promise<string> {
  const lines: string[] = [];
  const conditions = await conditionsOf(db, filter);
  let characters = 0;
  let before: SQL[] = [];
  let isCut = false;

  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- each batch starts where the last one ended
    const rows = await readRows(db, [...conditions, ...before], EXPORT_BATCH);

    for (const row of rows) {
      const line = toLine(row, canReadAudit);
      const text = formatLogRecord({
        ...carriedBy(line),
        time: line.time,
        level: line.level === 'warning' ? 'warn' : line.level,
        service: line.source.id,
        msg: line.message,
      });

      characters += text.length;
      isCut = lines.length === LOG_EXPORT_MAXIMUM || characters > EXPORT_CHARACTERS;

      if (isCut) {
        break;
      }

      lines.push(text);
    }

    const last = rows.at(-1);

    if (isCut || last === undefined || rows.length < EXPORT_BATCH) {
      break;
    }

    before = [sql`(l.time, l.id) < (${last.at}::timestamptz, ${last.id}::uuid)`];
  }

  return [
    ...(isCut ? [`Only the newest ${String(lines.length)} lines are here.`] : []),
    ...lines.reverse(),
    '',
  ].join('\n');
}

/**
 * Reads what a page that follows the log is owed: the newest lines, or those after its cursor.
 *
 * @param db - The database.
 * @param query - Which sources, how many lines, and after which.
 * @param canReadAudit - Whether the reader may know who asked for something.
 * @returns The lines, oldest first.
 */
export async function readLogTail(
  db: Database,
  query: LogTailQuery,
  canReadAudit: boolean,
): Promise<LogTailReply> {
  const since = query.since === undefined ? undefined : decodeTimeCursor(query.since);
  const conditions = all([
    ...ofSources(query.sources),
    sql`l.time <= now() - make_interval(secs => ${TAIL_DELAY_SECONDS})`,
    ...(since === undefined
      ? []
      : [sql`(l.time, l.id) > (${since.key}::timestamptz, ${since.id}::uuid)`]),
  ]);
  // After a cursor, the oldest first: a page that fell behind reads on without a hole.
  const order = since === undefined ? sql`l.time DESC, l.id DESC` : sql`l.time ASC, l.id ASC`;
  const rows = [
    ...(await db.execute<LineRow>(sql`
      SELECT ${LINE} FROM ${FROM_LINES} WHERE ${conditions} ORDER BY ${order} LIMIT ${query.tail}
    `)),
  ];

  if (since === undefined) {
    rows.reverse();
  }

  const last = rows.at(-1);

  return logTailReplySchema.parse({
    lines: rows.map((row) => {
      const line = toLine(row, canReadAudit);
      const said = { level: line.level, msg: line.message };
      const text = JSON.stringify({ ...said, ...carriedBy(line) });

      return {
        at: line.time,
        stream: 'stdout',
        text: text.length > TAIL_LINE_MAXIMUM ? JSON.stringify(said) : text,
        source: line.source,
      };
    }),
    cursor:
      last === undefined ? (query.since ?? null) : encodeCursor({ key: last.at, id: last.id }),
    isTruncated: false,
  });
}

/**
 * Reads what went wrong, each thing once, newest first.
 *
 * @param db - The database.
 * @param conditions - What to leave in.
 * @returns The problems.
 */
async function readProblems(db: Database, conditions: readonly SQL[]): Promise<LogProblem[]> {
  const rows = await db.execute<
    LineRow & {
      readonly fingerprint: string;
      readonly count: number;
      readonly first_at: string;
      readonly last_at: string;
    }
  >(sql`
    SELECT p.*, d.name AS device_name
    FROM (
      SELECT l.fingerprint, ${VIEW_LEVEL} AS level, l.source_kind, l.source_id, l.instance_id,
        last(l.message, l.time) AS message, count(*)::int AS count,
        min(l.time)::text AS first_at, max(l.time)::text AS last_at
      FROM history.logs l
      WHERE l.fingerprint IS NOT NULL AND ${all(conditions)}
      GROUP BY l.fingerprint, ${VIEW_LEVEL}, l.source_kind, l.source_id, l.instance_id
      ORDER BY max(l.time) DESC
      LIMIT ${LOG_PROBLEMS_MAXIMUM}
    ) p
    LEFT JOIN registry.devices d ON d.slug = p.instance_id
    ORDER BY p.last_at::timestamptz DESC
  `);

  return rows.map((row) =>
    logProblemSchema.parse({
      fingerprint: row.fingerprint,
      level: row.level,
      source: { kind: row.source_kind, id: row.source_id },
      device: deviceOf(row),
      message: row.message,
      count: row.count,
      firstAt: new Date(row.first_at),
      lastAt: new Date(row.last_at),
    }),
  );
}

/** How many lines of one level one source wrote in one bar. */
type CountRow = {
  readonly [key: string]: unknown;

  /** Its place, from 1. */
  readonly bar: number;
  readonly source_kind: string;
  readonly source_id: string;
  readonly level: LogViewLevel;
  readonly lines: number;

  /** Whether they are in the stretch chosen. */
  readonly is_inside: boolean;
};

/**
 * Counts the period's lines once, for the chart, its legend and the sources.
 *
 * @param db - The database.
 * @param filter - The filter.
 * @param starts - Where each bar starts.
 * @returns The counts.
 */
async function readCounts(
  db: Database,
  filter: LogFilter,
  starts: readonly Date[],
): Promise<CountRow[]> {
  const [first] = starts;
  const bars = sql.join(
    starts.map((start) => moment(start)),
    sql`, `,
  );

  return first === undefined
    ? []
    : [
        ...(await db.execute<CountRow>(sql`
          SELECT width_bucket(l.time, ARRAY[${bars}]) AS bar, l.source_kind, l.source_id,
            ${VIEW_LEVEL} AS level, ${all(ofStretch(filter))} AS is_inside, count(*)::int AS lines
          FROM history.logs l
          WHERE ${all([sql`l.time >= ${moment(first)}`, ...ofWords(filter)])}
          GROUP BY 1, 2, 3, 4, 5
        `)),
      ];
}

/**
 * Everything installed that can write a line, whether it did or not.
 *
 * @param db - The database.
 * @returns The integrations and the packages.
 */
async function readInstalledSources(db: Database): Promise<LogSource[]> {
  const rows = await db.execute<{
    readonly [key: string]: unknown;
    readonly kind: LogSource['kind'];
    readonly id: string;
  }>(sql`
    SELECT 'integration' AS kind, split_part(kind, '/', 1) AS id FROM registry.devices
      WHERE source = 'adapter' AND package_id IS NULL AND kind IS NOT NULL
    UNION SELECT 'package', id FROM system.packages
  `);

  return rows.map(({ kind, id }) => ({ kind, id }));
}

/**
 * Reads the page's top half and what went wrong.
 *
 * The chart keeps the whole period whatever stretch or level is chosen, or pressing a bar would
 * empty the chart it is in; the legend counts every level, or there would be nothing to press back.
 *
 * @param db - The database.
 * @param filter - The filter.
 * @returns The summary, without the recording.
 */
export async function readLogSummary(
  db: Database,
  filter: LogFilter,
): Promise<Omit<LogSummary, 'recording'>> {
  const starts = await readBarStarts(db, filter.period);
  const [first] = starts;
  const [rows, problems, installed] = await Promise.all([
    readCounts(db, filter, starts),
    readProblems(db, [
      ...(first === undefined ? [] : [sql`l.time >= ${moment(first)}`]),
      ...ofStretch(filter),
      ...ofLevels(filter.levels),
      ...ofSources(filter.sources),
      ...ofWords(filter),
    ]),
    readInstalledSources(db),
  ]);
  const chosen = new Set(filter.sources?.map(({ kind, id }) => `${kind}:${id}`));
  const shown = rows.filter(
    (row) => chosen.size === 0 || chosen.has(`${row.source_kind}:${row.source_id}`),
  );
  const sources = new Map<string, LogSummary['sources'][number]>(
    installed.map((source) => [`${source.kind}:${source.id}`, { ...source, problems: 0 }]),
  );

  for (const row of rows) {
    const key = `${row.source_kind}:${row.source_id}`;
    const isProblem = row.level === 'error' || row.level === 'warning';

    sources.set(key, {
      kind: row.source_kind as LogSource['kind'],
      id: row.source_id,
      problems: (sources.get(key)?.problems ?? 0) + (isProblem ? row.lines : 0),
    });
  }

  /**
   * Adds up the lines of some rows.
   *
   * @param some - Which rows.
   * @returns How many lines.
   */
  const sum = (some: (row: CountRow) => boolean): number =>
    shown.reduce((total, row) => total + (some(row) ? row.lines : 0), 0);

  return {
    problems,
    bars: starts.map((from, index): LogBar => ({
      from,
      to: starts[index + 1] ?? new Date(),
      errors: sum((row) => row.bar === index + 1 && row.level === 'error'),
      warnings: sum((row) => row.bar === index + 1 && row.level === 'warning'),
    })),
    counts: Object.fromEntries(
      LOG_VIEW_LEVELS.map((level) => [level, sum((row) => row.is_inside && row.level === level)]),
    ) as LogSummary['counts'],
    sources: [...sources.values()],
  };
}

/**
 * Why a line failed, in the words of what failed.
 *
 * @param line - The line.
 * @returns The reason; null when it says no more than its message.
 */
function reasonOf(line: LogLineView): string | null {
  const { err, error, reason } = line.context;
  const said =
    typeof err === 'object' && err !== null ? (err as { readonly message?: unknown }).message : err;

  return (
    [said, reason, error].find(
      (each): each is string => typeof each === 'string' && each !== '' && each !== line.message,
    ) ?? null
  );
}

/**
 * Reads what led to a line: the other lines of the same piece of work, or, when it belongs to none
 * or nobody else wrote about it, what the same source wrote just before.
 *
 * @param db - The database.
 * @param row - The line.
 * @param canReadAudit - Whether the reader may know who asked for something.
 * @returns The steps, oldest first, the line included.
 */
async function readSteps(
  db: Database,
  row: LineRow,
  canReadAudit: boolean,
): Promise<Pick<LogProblemDetail, 'steps' | 'stepsKind'>> {
  const place = sql`(${row.at}::timestamptz, ${row.id}::uuid)`;

  if (row.trace_id !== null) {
    const traced = await db.execute<LineRow>(sql`
      SELECT * FROM (
        (SELECT ${LINE}, l.time AS moment FROM ${FROM_LINES}
          WHERE l.trace_id = ${row.trace_id} AND (l.time, l.id) <= ${place}
            AND l.time > ${row.at}::timestamptz - interval '1 day'
          ORDER BY l.time DESC, l.id DESC LIMIT ${STEPS_BEFORE})
        UNION ALL
        (SELECT ${LINE}, l.time AS moment FROM ${FROM_LINES}
          WHERE l.trace_id = ${row.trace_id} AND (l.time, l.id) > ${place}
            AND l.time < ${row.at}::timestamptz + interval '1 day'
          ORDER BY l.time, l.id LIMIT ${STEPS_AFTER})
      ) steps ORDER BY moment, id
    `);

    if (traced.length > 1) {
      return { steps: traced.map((step) => toLine(step, canReadAudit)), stepsKind: 'trace' };
    }
  }

  const before = await readRows(
    db,
    [
      ...ofSources([{ kind: row.source_kind as LogSource['kind'], id: row.source_id }]),
      sql`(l.time, l.id) <= ${place}`,
      sql`l.time > ${row.at}::timestamptz - make_interval(secs => ${BEFORE_SECONDS})`,
    ],
    STEPS_BEFORE,
  );

  return { steps: before.reverse().map((step) => toLine(step, canReadAudit)), stepsKind: 'before' };
}

/**
 * Reads the last time a problem happened, and what led to it.
 *
 * @param db - The database.
 * @param fingerprint - The problem.
 * @param until - The last time the reader knows of, when they look at a stretch of the past.
 * @param canReadAudit - Whether the reader may know who asked for it.
 * @returns The detail.
 * @throws {NotFoundError} When no line of it is kept any more.
 */
export async function readLogProblem(
  db: Database,
  fingerprint: string,
  until: Date | undefined,
  canReadAudit: boolean,
): Promise<LogProblemDetail> {
  const [row] = await readRows(
    db,
    [
      sql`l.fingerprint = ${fingerprint}`,
      // To the millisecond, as the page knows the time: the line may be a few microseconds later.
      ...(until === undefined ? [] : [sql`l.time < ${moment(until)} + interval '1 millisecond'`]),
    ],
    1,
  );

  if (row === undefined) {
    throw new NotFoundError('No line of that problem is kept', { details: { fingerprint } });
  }

  const line = toLine(row, canReadAudit);
  const { steps, stepsKind } = await readSteps(db, row, canReadAudit);
  let entry: AuditEntryView | undefined;

  if (canReadAudit && line.traceId !== null) {
    const { items } = await readAuditTrail(db, {
      view: 'all',
      period: 'all',
      trace: line.traceId,
      limit: 1,
    });

    [entry] = items;
  }

  return {
    line,
    reason: reasonOf(line),
    steps,
    stepsKind,
    startedBy: entry === undefined ? null : { actor: entry.actor, userAgent: entry.userAgent },
  };
}
