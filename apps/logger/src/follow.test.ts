import { appendFileSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { dateOf, readNext, type Cursor } from './follow.js';

let folder: string;
let nanos = 0;

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'follow-'));
  nanos = 0;
});

afterEach(() => {
  rmSync(folder, { recursive: true });
});

/**
 * Writes lines as `s6-log` does, each with the time it came.
 *
 * @param file - Which file.
 * @param texts - The lines.
 */
function write(file: string, ...texts: string[]): void {
  for (const text of texts) {
    nanos += 1;
    appendFileSync(
      path.join(folder, file),
      `2026-12-22 10:00:00.${String(nanos).padStart(9, '0')}  ${text}\n`,
    );
  }
}

/**
 * Reads everything there is from a cursor.
 *
 * @param cursor - Where to start.
 * @returns The texts, the last cursor, and the holes found.
 */
function readAll(cursor?: Cursor): { texts: string[]; cursor: Cursor | undefined; holes: number } {
  const texts: string[] = [];
  let at = cursor;
  let holes = 0;

  for (;;) {
    const read = readNext(folder, at);

    if (read.lines.length === 0) {
      return { texts, cursor: at, holes };
    }

    holes += read.lost === undefined ? 0 : 1;
    texts.push(...read.lines.map((line) => line.text));
    at = read.cursor;
  }
}

describe('readNext', () => {
  it('goes on from where it was, and waits for the rest of a line', () => {
    write('current', 'one', 'two');

    const first = readAll();

    expect(first.texts).toEqual(['one', 'two']);
    appendFileSync(path.join(folder, 'current'), '2026-12-22 10:00:01.000000001  thr');
    expect(readAll(first.cursor).texts).toEqual([]);
    appendFileSync(path.join(folder, 'current'), 'ee\n');
    expect(readAll(first.cursor).texts).toEqual(['three']);
  });

  it('follows a file through its rename, `previous` included, saying each line once', () => {
    write('current', 'one');

    const { cursor } = readAll();

    write('current', 'two');
    renameSync(path.join(folder, 'current'), path.join(folder, 'previous'));
    expect(readAll(cursor).texts).toEqual(['two']);

    renameSync(path.join(folder, 'previous'), path.join(folder, '@400000006948.s'));
    write('current', 'three');
    expect(readAll(cursor)).toMatchObject({ texts: ['two', 'three'], holes: 0 });
  });

  it('goes on from the oldest line left when its file is gone, and says what is missing', () => {
    write('current', 'one');

    const { cursor } = readAll();

    rmSync(path.join(folder, 'current'));
    write('@a.s', 'five');
    write('current', 'six');

    const read = readNext(folder, cursor);

    expect(read.lost).toEqual({
      from: '2026-12-22 10:00:00.000000001',
      to: '2026-12-22 10:00:00.000000002',
    });
    expect(readAll(cursor)).toMatchObject({ texts: ['five', 'six'], holes: 1 });
  });

  it('goes on when the clock was set back, whichever of its files are left', () => {
    write('current', 'one');

    let { cursor } = readAll();

    // The machine started with a date in the future, and was put right.
    renameSync(path.join(folder, 'current'), path.join(folder, '@b.s'));
    appendFileSync(path.join(folder, 'current'), '2020-01-01 00:00:00.000000001  two\n');

    const next = readAll(cursor);

    expect(next).toMatchObject({ texts: ['two'], holes: 0 });
    ({ cursor } = next);
    rmSync(path.join(folder, '@b.s'));
    renameSync(path.join(folder, 'current'), path.join(folder, '@a.s'));
    appendFileSync(path.join(folder, 'current'), '2019-01-01 00:00:00.000000001  three\n');
    expect(readAll(cursor)).toMatchObject({ texts: ['three'], holes: 0 });
  });

  it('reads past what a power cut left blank', () => {
    appendFileSync(path.join(folder, 'current'), Buffer.alloc(5000));
    write('current', 'one');
    appendFileSync(path.join(folder, 'current'), `${'\0'.repeat(40)}half a line\n`);
    write('current', 'two');

    expect(readAll().texts).toEqual(['one', 'half a line', 'two']);
  });

  it('does not start over when its file is gone and nothing newer came', () => {
    write('current', 'one');

    const { cursor } = readAll();

    rmSync(path.join(folder, 'current'));
    writeFileSync(path.join(folder, 'current'), '');
    expect(readNext(folder, cursor)).toEqual({ lines: [], cursor });
  });

  it('reads a line longer than what it reads at once', () => {
    const long = 'é'.repeat(100_000);

    write('current', 'before', long, 'after');
    expect(readAll().texts).toEqual(['before', long, 'after']);
  });

  it('gives a line the same place however it is reached', () => {
    write('current', 'one', 'two');

    const all = readNext(folder, undefined).lines;
    const { cursor } = readNext(folder, undefined);

    write('current', 'three');
    expect(all.map((line) => line.offset)).toEqual([0, 35]);
    expect(readNext(folder, cursor).lines[0]?.offset).toBe(70);
  });
});

describe('dateOf', () => {
  it('reads the time to the millisecond, in UTC', () => {
    expect(dateOf('2026-12-22 10:00:00.123456789').toISOString()).toBe('2026-12-22T10:00:00.123Z');
  });
});
