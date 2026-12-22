/**
 * The log as Settings › System › Logs reads it: what went wrong, every line, and the lines as they
 * come.
 *
 * The lines are those of `history.logs`, which `logger` fills from what each service writes.
 */
import { z } from 'zod';

import { auditActorSchema } from './api-audit.js';
import { pageQuerySchema } from './api-http.js';
import { logPolicySchema } from './log-policy.js';
import { logSourceSchema } from './log-source.js';
import { containerLogLineSchema } from './supervisor.js';
import { timestampSchema } from './timestamp.js';

/** How grave a line is, as the page tells them apart; `debug` is what it calls "Every step". */
export const LOG_VIEW_LEVELS = ['error', 'warning', 'info', 'debug'] as const;

/** How grave a line is, as the page tells them apart. */
export type LogViewLevel = (typeof LOG_VIEW_LEVELS)[number];

/** How far back the page looks. */
export const LOG_PERIODS = ['1h', '24h', '7d', '14d'] as const;

/** How far back the page looks. */
export type LogPeriod = (typeof LOG_PERIODS)[number];

/** A source as an address holds it: `integration:shelly`. */
export const logSourceKeySchema = z
  .string()
  .max(220)
  .transform((key) => ({ kind: key.split(':', 1)[0], id: key.slice(key.indexOf(':') + 1) }))
  .pipe(logSourceSchema);

/**
 * A list as an address holds it, comma-separated.
 *
 * @param item - What each item must be.
 * @param maximum - The most items.
 * @returns The schema.
 */
function commaListSchema<TItem extends z.ZodType<unknown, string>>(item: TItem, maximum: number) {
  return z
    .string()
    .max(5_000)
    .transform((value) => value.split(',').filter((each) => each !== ''))
    .pipe(z.array(item).max(maximum));
}

/** What the log is narrowed to. */
export const logFilterSchema = z.object({
  period: z.enum(LOG_PERIODS).default('24h'),

  /** A stretch of the period: a bar that was pressed, the lines around one. */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  levels: commaListSchema(z.enum(LOG_VIEW_LEVELS), LOG_VIEW_LEVELS.length).optional(),
  sources: commaListSchema(logSourceKeySchema, 100).optional(),

  /** The slug of a device. */
  instance: z.string().max(200).optional(),

  /** The id of one piece of work, whoever wrote about it. */
  trace: z.string().max(200).optional(),

  /** Words to find in what was written. */
  q: z.string().trim().max(200).optional(),
});

/** What the log is narrowed to. */
export type LogFilter = z.output<typeof logFilterSchema>;

/** `GET /logs`. */
export const logsQuerySchema = pageQuerySchema.extend(logFilterSchema.shape);

/** `GET /logs`. */
export type LogsQuery = z.output<typeof logsQuerySchema>;

/** The device a line is about, as it is called now. */
export const logDeviceSchema = z.object({
  /** Its public id: its slug, which no rename changes. */
  id: z.string(),
  name: z.string(),

  /** Whether the house still has it. */
  exists: z.boolean(),
});

/** The device a line is about. */
export type LogDevice = z.output<typeof logDeviceSchema>;

/** One line. */
export const logLineViewSchema = z.object({
  id: z.uuid(),
  time: timestampSchema,
  level: z.enum(LOG_VIEW_LEVELS),
  source: logSourceSchema,
  device: logDeviceSchema.nullable(),
  message: z.string(),
  traceId: z.string().nullable(),
  context: z.record(z.string(), z.unknown()),
});

/** One line. */
export type LogLineView = z.output<typeof logLineViewSchema>;

/** One thing that went wrong, however many times. */
export const logProblemSchema = z.object({
  fingerprint: z.string(),
  level: z.enum(['error', 'warning']),
  source: logSourceSchema,
  device: logDeviceSchema.nullable(),

  /** What it said the last time. */
  message: z.string(),
  count: z.int().positive(),
  firstAt: timestampSchema,
  lastAt: timestampSchema,
});

/** One thing that went wrong. */
export type LogProblem = z.output<typeof logProblemSchema>;

/** The errors and warnings of one stretch of the period. */
export const logBarSchema = z.object({
  from: timestampSchema,
  to: timestampSchema,
  errors: z.int().nonnegative(),
  warnings: z.int().nonnegative(),
});

/** The errors and warnings of one stretch of the period. */
export type LogBar = z.output<typeof logBarSchema>;

/** The most problems a summary holds. */
export const LOG_PROBLEMS_MAXIMUM = 200;

/** `GET /logs/summary`: the chart, its legend, the sources and what went wrong. */
export const logSummarySchema = z.object({
  /** Newest first. */
  problems: z.array(logProblemSchema).max(LOG_PROBLEMS_MAXIMUM),
  bars: z.array(logBarSchema),

  /** How many lines of each level. */
  counts: z.record(z.enum(LOG_VIEW_LEVELS), z.int().nonnegative()),

  /** Everything that can write, with how many of its lines are problems. */
  sources: z.array(logSourceSchema.extend({ problems: z.int().nonnegative() })),
  recording: logPolicySchema.shape.recording,
});

/** `GET /logs/summary`. */
export type LogSummary = z.output<typeof logSummarySchema>;

/** `GET /logs/problems/:fingerprint`: the last time it happened. */
export const logProblemDetailSchema = z.object({
  line: logLineViewSchema,

  /** Why, in the words of what failed; null when the line says no more than its message. */
  reason: z.string().nullable(),

  /** What led to it, oldest first, itself included. */
  steps: z.array(logLineViewSchema),

  /** The steps of the same piece of work, or what the same source wrote just before. */
  stepsKind: z.enum(['trace', 'before']),

  /** Who asked for it; null when nobody did, or for a reader who may not read the audit trail. */
  startedBy: z.object({ actor: auditActorSchema, userAgent: z.string().nullable() }).nullable(),
});

/** `GET /logs/problems/:fingerprint`. */
export type LogProblemDetail = z.output<typeof logProblemDetailSchema>;

/** `GET /logs/tail`: what a page that follows the log asks for. */
export const logTailQuerySchema = logFilterSchema.pick({ sources: true }).extend({
  tail: z.coerce.number().int().min(1).max(2_000).default(200),

  /** Only the lines after the last read's cursor. */
  since: z.string().max(500).optional(),
});

/** `GET /logs/tail`. */
export type LogTailQuery = z.output<typeof logTailQuerySchema>;

/**
 * The reply to `GET /logs/tail`: a container's log (`containerLogsReplySchema`) with the source of
 * each line, so the same viewer shows both.
 */
export const logTailReplySchema = z.object({
  lines: z.array(containerLogLineSchema.extend({ source: logSourceSchema })),
  cursor: z.string().nullable(),
  isTruncated: z.boolean(),
});

/** The reply to `GET /logs/tail`. */
export type LogTailReply = z.output<typeof logTailReplySchema>;

/** `POST /logs/recording`: whose every step to write down. */
export const logRecordingRequestSchema = logPolicySchema.shape.recording
  .unwrap()
  .omit({ until: true })
  .strict();

/** `POST /logs/recording`. */
export type LogRecordingRequest = z.output<typeof logRecordingRequestSchema>;

/** The recording that runs, or null. */
export const logRecordingReplySchema = logPolicySchema.pick({ recording: true });

/** The recording that runs, or null. */
export type LogRecordingReply = z.output<typeof logRecordingReplySchema>;

/** `POST /logs/browser`: what went wrong in the interface, in somebody's browser. */
export const browserCrashSchema = z.strictObject({
  message: z.string().min(1).max(2_000),

  /** Where in the code. */
  stack: z.string().max(8_000).optional(),

  /** The page, without what follows its address: that can name a device or carry a secret. */
  path: z.string().max(500),
});

/** `POST /logs/browser`. */
export type BrowserCrash = z.output<typeof browserCrashSchema>;
