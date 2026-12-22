/**
 * Following the files `s6-log` writes, across their rotation, without losing or repeating a line.
 *
 * A service's folder holds `current` and a few older files. `s6-log` renames `current` when it is
 * full, so a name says nothing about which file it is: a file is known by the time of its first
 * line, to the nanosecond, which no rename changes.
 *
 * That time says which file it is and never which comes next: a machine that starts with the wrong
 * date, or is set back, writes files whose times go backwards. So a cursor names the file it is in
 * and the ones it has finished; what is in neither is still to be read, `current` last.
 *
 * The files are the queue: a reader that was away goes on from its cursor, as far back as they
 * reach. When what it had not read is gone, it goes on from the oldest file it has not read and
 * says what is missing - never from the start, which would say everything twice.
 */
import { closeSync, fstatSync, openSync, readdirSync, readSync } from 'node:fs';
import path from 'node:path';

/** The time in front of each line, in UTC: `2026-12-21 22:44:00.123456789`. */
const STAMP = /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{9}/u;

/** How long it is. */
const STAMP_LENGTH = 29;

/** The two spaces after it. */
const GAP_LENGTH = 2;

/**
 * How much is read at once. It is also the most that is read again when the reader dies between
 * handing lines on and keeping its cursor.
 */
const CHUNK_BYTES = 64 * 1024;

/** The end of a line. */
const LINE_END = 0x0a;

/** What a file holds where nothing reached the disk. */
// eslint-disable-next-line no-control-regex -- the character is what is looked for
const BLANK = /^\u0000+/u;

/** Where a reader has got to. */
export type Cursor = {
  /** The time of the file's first line, which is the file. */
  readonly file: string;

  /** The first byte not read yet. */
  readonly offset: number;

  /** The time of the last line read. */
  readonly last: string;

  /** The files read to their end that are still in the folder. */
  readonly done: readonly string[];
};

/** One line as it stands in a file. */
export type RawLine = {
  /** When `s6-log` received it, as it wrote it. */
  readonly stamp: string;
  readonly text: string;
  readonly file: string;
  readonly offset: number;
};

/** What a read found. */
export type Read = {
  readonly lines: readonly RawLine[];

  /** Where the next read goes on from; undefined while the service has written nothing. */
  readonly cursor: Cursor | undefined;

  /** The hole before these lines, when some were deleted before they were read. */
  readonly lost?: { readonly from: string; readonly to: string };
};

/** A file of the folder, open. */
type OpenFile = {
  readonly descriptor: number;
  readonly file: string;

  /** Whether it is the one being written. */
  readonly isCurrent: boolean;
};

/**
 * The time of a line, as a date.
 *
 * @param stamp - As `s6-log` writes it, in UTC.
 * @returns The date.
 */
export function dateOf(stamp: string): Date {
  const date = new Date(`${stamp.slice(0, 10)}T${stamp.slice(11, 23)}Z`);

  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

/**
 * Opens a file and finds out which it is.
 *
 * @param file - Its path.
 * @returns It, open; null when it is gone or has no line yet.
 */
function openLog(file: string): OpenFile | null {
  let descriptor: number;

  try {
    descriptor = openSync(file, 'r');
  } catch {
    return null;
  }

  // A power cut can leave the start of a file blank: then the first time there is, is its own.
  for (const size of [STAMP_LENGTH, CHUNK_BYTES]) {
    const head = Buffer.alloc(size);
    const stamp = STAMP.exec(head.toString('latin1', 0, readSync(descriptor, head, 0, size, 0)));

    if (stamp !== null) {
      return { descriptor, file: stamp[0], isCurrent: path.basename(file) === 'current' };
    }
  }

  closeSync(descriptor);

  return null;
}

/**
 * Opens every file of a folder: the older ones by name, then the one being written.
 *
 * `current` is opened before the folder is listed: a rotation in between then shows a file twice,
 * which is told by its first line, and never leaves one out. `previous` is what `s6-log` calls a
 * file for the instant it takes to finish it.
 *
 * @param directory - The service's folder.
 * @returns The files. The caller closes them.
 */
function openFolder(directory: string): OpenFile[] {
  const current = openLog(path.join(directory, 'current'));
  const names = readdirSync(directory)
    .filter((name) => name.startsWith('@'))
    .sort();
  const files = new Map<string, OpenFile>();

  for (const each of [
    ...[...names, 'previous'].map((name) => openLog(path.join(directory, name))),
    current,
  ]) {
    if (each === null) {
      continue;
    }

    if (files.has(each.file)) {
      closeSync(each.descriptor);
    } else {
      files.set(each.file, each);
    }
  }

  return [...files.values()];
}

/**
 * Reads whole lines of a file from an offset.
 *
 * @param file - The file.
 * @param offset - Where to start.
 * @returns The bytes up to the last line end; empty when there is no whole line yet.
 */
function readWholeLines(file: OpenFile, offset: number): Buffer {
  // A line can be longer than a chunk: the chunk grows until it holds one.
  for (let size = CHUNK_BYTES; ; size *= 2) {
    const buffer = Buffer.alloc(
      Math.min(size, Math.max(fstatSync(file.descriptor).size - offset, 0)),
    );
    const read = readSync(file.descriptor, buffer, 0, buffer.length, offset);
    const end = buffer.subarray(0, read).lastIndexOf(LINE_END) + 1;

    if (end > 0 || read < size) {
      return buffer.subarray(0, end);
    }
  }
}

/**
 * Cuts bytes into lines, each with its offset.
 *
 * @param bytes - Whole lines.
 * @param file - The file they are of.
 * @param start - The offset of the first.
 * @returns The lines.
 */
function linesOf(bytes: Buffer, file: string, start: number): RawLine[] {
  const lines: RawLine[] = [];

  for (let from = 0; from < bytes.length;) {
    const end = bytes.indexOf(LINE_END, from);
    // What a power cut left blank in front of a line is not part of it.
    const line = bytes.toString('utf8', from, end).replace(BLANK, '');
    const hasStamp = STAMP.test(line.slice(0, STAMP_LENGTH));

    if (line !== '') {
      lines.push({
        stamp: hasStamp ? line.slice(0, STAMP_LENGTH) : (lines.at(-1)?.stamp ?? file),
        text: hasStamp ? line.slice(STAMP_LENGTH + GAP_LENGTH) : line,
        file,
        offset: start + from,
      });
    }

    from = end + 1;
  }

  return lines;
}

/**
 * Reads the next lines of a service.
 *
 * @param directory - Its folder.
 * @param cursor - Where the last read ended; undefined to start from the oldest line there is.
 * @returns The lines, at most a chunk of them, and where to go on from.
 */
export function readNext(directory: string, cursor: Cursor | undefined): Read {
  const files = openFolder(directory);

  try {
    const at = files.find(({ file }) => file === cursor?.file);
    const done = new Set(cursor?.done);
    // The one being written is never finished: nothing comes after it.
    const unread =
      at?.isCurrent === true ? [] : files.filter((each) => each !== at && !done.has(each.file));
    const queue = [
      ...(at === undefined ? [] : [{ each: at, offset: cursor?.offset ?? 0 }]),
      ...unread.map((each) => ({ each, offset: 0 })),
    ];
    const [next] = queue;
    const lost =
      cursor === undefined || at !== undefined || next === undefined
        ? undefined
        : { from: cursor.last, to: next.each.file };

    for (const { each, offset } of queue) {
      const bytes = readWholeLines(each, offset);

      if (bytes.length > 0) {
        const lines = linesOf(bytes, each.file, offset);

        return {
          lines,
          cursor: {
            file: each.file,
            offset: offset + bytes.length,
            last: lines.at(-1)?.stamp ?? each.file,
            done: files.map(({ file }) => file).filter((file) => done.has(file)),
          },
          ...(lost === undefined ? {} : { lost }),
        };
      }

      done.add(each.file);
    }

    return { lines: [], cursor };
  } finally {
    for (const { descriptor } of files) {
      closeSync(descriptor);
    }
  }
}
