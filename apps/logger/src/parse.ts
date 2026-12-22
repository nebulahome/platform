/**
 * Reading lines: who wrote each, how grave it is, what it says, and no secrets.
 *
 * Our own services write JSON, one object a line. Postgres, NATS, a library's print and a crash
 * write text, sometimes over several lines; those are put back together, so a stack trace is one
 * thing that happened and not thirty.
 */
import { createHash } from 'node:crypto';

import {
  logLevelInLine,
  logLevelOfWord,
  PINO_LEVEL_BY_NAME,
  type LogLevel,
} from '@nebulahome/contracts';
import { maskText, maskValue } from '@nebulahome/logging';

import { dateOf, type RawLine } from './follow.js';
import { isNoise } from './noise.js';
import type { LogRecord } from './record.js';

/** The longest message kept, in characters. */
const MESSAGE_LIMIT = 8_192;

/** The longest context kept, in characters of JSON. */
const CONTEXT_LIMIT = 32_768;

/** The longest name of a source, a device or a trace. */
const NAME_LIMIT = 200;

/** The most lines put together into one. */
const JOIN_LIMIT = 200;

/** How far a line's own time may be from when it came, in milliseconds. */
const CLOCK_LIMIT_MS = 60 * 60 * 1000;

/** What Postgres writes in front of each line: the time, its process, how grave it is. */
const POSTGRES = /^\.*\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)? \S+ \[\d+\] ([A-Z]+): {2}/u;

/** What NATS writes in front of each line. */
const NATS = /^\[\d+\] \d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d(?:\.\d+)? \[([A-Z]{3})\] /u;

/**
 * Postgres's and NATS's own levels. FATAL is only an error here: Postgres ends one connection with
 * it, not itself.
 */
const FOREIGN_LEVELS: Readonly<Record<string, LogLevel>> = {
  PANIC: 'fatal',
  FATAL: 'error',
  ERROR: 'error',
  WARNING: 'warn',
  LOG: 'info',
  NOTICE: 'info',
  INFO: 'info',
  FTL: 'fatal',
  ERR: 'error',
  WRN: 'warn',
  INF: 'info',
  DBG: 'debug',
  TRC: 'trace',
};

/** What Postgres says more about the line before. */
const POSTGRES_MORE = new Set(['DETAIL', 'HINT', 'CONTEXT', 'STATEMENT', 'QUERY', 'LOCATION']);

/**
 * A line that goes on from the one before: a stack's frame, an indented block, its end, and what
 * Node adds under a warning.
 */
const CONTINUES = /^(?:\s|[})\]^]|\(Use `node )/u;

/** Colours and the like, which some libraries write whatever they write to. */
// eslint-disable-next-line no-control-regex -- the escape character is what is looked for
const ESCAPES = /\u001B\[[\d;?]*[A-Za-z]/gu;

/** The fields of a record that are columns, or that say nothing about what happened. */
const TAKEN = new Set([
  'level',
  'time',
  'msg',
  'service',
  'version',
  'packageId',
  'vendorId',
  'instanceId',
  'traceId',
  'source',
  'pid',
  'hostname',
  'v',
]);

/** A line of text, being put together. */
type Text = { line: RawLine; level: LogLevel; message: string; more: string[] };

/**
 * An id that is the same each time a line is read, and that keeps the order lines were written in:
 * it starts with the offset, so two of the same millisecond sort as they stand in the file.
 *
 * @param service - The service.
 * @param file - The file.
 * @param offset - The offset in it.
 * @returns A UUID.
 */
export function idOf(service: string, file: string, offset: number): string {
  const place = offset.toString(16).padStart(12, '0');
  const hash = createHash('sha256').update(`${service}\n${file}`).digest('hex');

  // Version 8, "made by the application", and the variant every UUID has.
  return `${place.slice(0, 8)}-${place.slice(8)}-8${hash.slice(0, 3)}-a${hash.slice(3, 6)}-${hash.slice(6, 18)}`;
}

/**
 * Cuts a text to a length. Postgres stores no NUL, which a broken print can hold.
 *
 * @param text - The text.
 * @param limit - The length.
 * @returns It, no longer than that.
 */
function bounded(text: string, limit: number): string {
  const clean = text.replaceAll('\u0000', '');

  // Half of a character cut in two is no text to the database.
  return clean.length > limit
    ? `${clean.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, '')}…`
    : clean;
}

/**
 * Reads a field that names something. The names are indexed, and an index refuses a long value.
 *
 * @param value - The field.
 * @returns It, or null when it is no text.
 */
function nameOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? bounded(value, NAME_LIMIT) : null;
}

/**
 * A context without secrets, small enough to keep.
 *
 * @param context - What the line carried.
 * @returns It, or a note that it was too large.
 */
function contextOf(context: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const masked = maskValue(context) as Record<string, unknown>;
  const json = JSON.stringify(masked);

  if (json.length > CONTEXT_LIMIT) {
    return { cut: bounded(json, CONTEXT_LIMIT) };
  }

  return json.includes(String.raw`\u0000`)
    ? (JSON.parse(json.replaceAll(String.raw`\u0000`, '')) as Record<string, unknown>)
    : masked;
}

/**
 * Who wrote a record.
 *
 * @param service - The service whose file it was in.
 * @param record - The record.
 * @returns The kind and the id.
 */
function sourceOf(
  service: string,
  record: Readonly<Record<string, unknown>>,
): Pick<LogRecord, 'sourceKind' | 'sourceId'> {
  const packageId = nameOf(record['packageId']);
  const vendorId = nameOf(record['vendorId']);

  if (record['source'] === 'browser') {
    return { sourceKind: 'browser', sourceId: 'web-ui' };
  }

  if (packageId !== null && service === 'packet-manager' && record['service'] !== service) {
    return { sourceKind: 'package', sourceId: packageId };
  }

  return vendorId === null
    ? { sourceKind: 'service', sourceId: service }
    : { sourceKind: 'integration', sourceId: vendorId };
}

/**
 * How grave a record is.
 *
 * @param level - Its level: a pino number, or a word.
 * @returns The pino number; the one of `info` when it says none.
 */
function levelOf(level: unknown): number {
  if (typeof level === 'number' && level >= 10 && level <= 60) {
    return Math.trunc(level);
  }

  return PINO_LEVEL_BY_NAME[logLevelOfWord(typeof level === 'string' ? level : '') ?? 'info'];
}

/**
 * When a line was written: its own time, unless it is too far from when it came to be believed.
 *
 * @param own - The time it gives.
 * @param stamp - When it came.
 * @returns The time.
 */
function timeOf(own: unknown, stamp: string): Date {
  const came = dateOf(stamp);
  const said = typeof own === 'string' || typeof own === 'number' ? new Date(own) : null;

  return said !== null && Math.abs(said.getTime() - came.getTime()) < CLOCK_LIMIT_MS ? said : came;
}

/**
 * Reads a line that is a JSON object.
 *
 * @param text - The line.
 * @returns The object, or null.
 */
function jsonOf(text: string): Record<string, unknown> | null {
  if (!text.startsWith('{')) {
    return null;
  }

  try {
    const value: unknown = JSON.parse(text);

    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Turns a JSON line into a record.
 *
 * @param service - The service.
 * @param line - The line.
 * @param json - The object it is.
 * @returns The record.
 */
function fromJson(service: string, line: RawLine, json: Record<string, unknown>): LogRecord {
  const source = sourceOf(service, json);
  const message = bounded(
    maskText((typeof json['msg'] === 'string' ? json['msg'] : line.text).replace(ESCAPES, '')),
    MESSAGE_LIMIT,
  );
  const level = levelOf(json['level']);
  // What names the source is a column; under another source it is still worth keeping.
  const kept = Object.entries(json).filter(
    ([key]) =>
      !TAKEN.has(key) ||
      (key === 'packageId' && source.sourceKind !== 'package') ||
      (key === 'vendorId' && source.sourceKind !== 'integration'),
  );

  return {
    time: timeOf(json['time'], line.stamp),
    id: idOf(service, line.file, line.offset),
    level: isNoise(service, message) ? Math.min(level, PINO_LEVEL_BY_NAME.info) : level,
    ...source,
    instanceId: nameOf(json['instanceId']),
    message,
    traceId: nameOf(json['traceId']),
    context: contextOf(Object.fromEntries(kept)),
  };
}

/**
 * Turns lines of text put together into a record.
 *
 * @param service - The service.
 * @param text - The lines.
 * @returns The record.
 */
function fromText(service: string, text: Text): LogRecord {
  const message = bounded(maskText(text.message), MESSAGE_LIMIT);
  const level = isNoise(service, message) ? 'info' : text.level;

  return {
    time: dateOf(text.line.stamp),
    id: idOf(service, text.line.file, text.line.offset),
    level: PINO_LEVEL_BY_NAME[level],
    sourceKind: 'service',
    sourceId: service,
    instanceId: null,
    message,
    traceId: null,
    context: text.more.length === 0 ? {} : contextOf({ detail: text.more.join('\n') }),
  };
}

/**
 * Reads a line of text.
 *
 * @param line - The line.
 * @returns The word Postgres or NATS gave it, what it says, and whether it goes on from another.
 */
function readText(line: string): { word: string; said: string; isMore: boolean } {
  const text = line.replace(ESCAPES, '');
  const foreign = POSTGRES.exec(text) ?? NATS.exec(text);
  const word = foreign?.[1] ?? '';

  return {
    word,
    said: foreign === null ? text : text.slice(foreign[0].length),
    isMore: POSTGRES_MORE.has(word) || (foreign === null && CONTINUES.test(text)),
  };
}

/**
 * Where the last thing said begins, when it is text that may go on in lines not read yet.
 *
 * @param lines - The lines.
 * @returns Its place among them; the end when nothing is left open.
 */
export function openTextStart(lines: readonly RawLine[]): number {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const text = lines[index]?.text ?? '';

    if (jsonOf(text) !== null) {
      return index === lines.length - 1 ? lines.length : index + 1;
    }

    if (!readText(text).isMore) {
      return index;
    }
  }

  return 0;
}

/**
 * Reads lines of one service, in order.
 *
 * @param service - The service.
 * @param lines - The lines.
 * @returns What they say, one record for each thing said.
 */
export function parseLines(service: string, lines: readonly RawLine[]): LogRecord[] {
  const records: LogRecord[] = [];
  let open: Text | null = null;

  /** Ends the text being put together. */
  const close = (): void => {
    if (open !== null) {
      records.push(fromText(service, open));
      open = null;
    }
  };

  for (const line of lines) {
    const json = jsonOf(line.text);

    if (json !== null) {
      close();
      records.push(fromJson(service, line, json));
      continue;
    }

    const { word, said, isMore } = readText(line.text);

    if (isMore && open !== null && open.more.length < JOIN_LIMIT) {
      open.more.push(POSTGRES_MORE.has(word) ? `${word}: ${said}` : said);
    } else if (said.trim() !== '') {
      close();
      open = {
        line,
        level: FOREIGN_LEVELS[word] ?? logLevelInLine(said) ?? 'info',
        message: said,
        more: [],
      };
    }
  }

  close();

  return records;
}
