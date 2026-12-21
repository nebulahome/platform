/**
 * Dumping several tables at once, and one at a time when that is given up on: what `pg_dump` is
 * asked, with the process itself a fake.
 */
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dumpDatabase, dumpJobs } from './pg-tools.js';

/** Each run of the tool: its arguments, and how it ends. */
const tool = vi.hoisted(() => ({
  runs: [] as string[][],
  exits: [] as { code: number; says: string }[],
  closed: 0,
  /**
   * Called as each starts.
   *
   * @returns Nothing.
   */
  onStart: (): void => undefined,
}));

vi.mock('node:child_process', () => ({
  spawn: (...[, args, options]: [string, string[], { signal?: AbortSignal }]): unknown => {
    const child = Object.assign(new EventEmitter(), { stderr: new PassThrough() });
    const { code, says } = tool.exits[tool.runs.length] ?? { code: 0, says: '' };

    tool.runs.push(args);
    tool.onStart();

    if (options.signal?.aborted === true) {
      // As Node: the error at once, the end once the process is gone.
      setTimeout(() => child.emit('error', new Error('The operation was aborted')), 0);
    }

    child.stderr.end(says);
    child.stderr.on('end', () => {
      setTimeout(() => {
        tool.closed += 1;
        child.emit('close', code);
      }, 20);
    });

    return child;
  },
}));

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'nebula-pg-tools-'));
  tool.runs = [];
  tool.exits = [];
  tool.closed = 0;
  tool.onStart = (): void => undefined;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * A dump to take.
 *
 * @returns What to ask for.
 */
function dumpOf(): Parameters<typeof dumpDatabase>[1] {
  return {
    url: 'postgres://nebula:s3cret@localhost:5432/nebula',
    output: path.join(root, 'database'),
    jobs: 4,
    excludeTableData: ['_timescaledb_internal.compress_hyper_*'],
  };
}

describe('dumpDatabase', () => {
  it('dumps several tables at once, compressed, the password nowhere in the arguments', async () => {
    await dumpDatabase({}, dumpOf());

    expect(tool.runs).toHaveLength(1);
    expect(tool.runs[0]).toEqual(
      expect.arrayContaining([
        '--format=directory',
        '--jobs=4',
        '--compress=zstd:3',
        '--exclude-table-data=_timescaledb_internal.compress_hyper_*',
      ]),
    );
    expect(tool.runs[0]?.join(' ')).not.toContain('s3cret');
  });

  it('is taken again one table at a time when a table changed in the middle', async () => {
    const onRetry = vi.fn();
    let wasThere: boolean | null = null;

    tool.exits = [
      { code: 1, says: 'pg_dump: error: could not obtain lock on relation "history.logs"\n' },
    ];
    tool.onStart = (): void => {
      // The first leaves half a folder behind, which pg_dump would refuse to write into.
      if (tool.runs.length === 1) {
        mkdirSync(path.join(root, 'database'));
      } else {
        wasThere = existsSync(path.join(root, 'database'));
      }
    };

    await dumpDatabase({}, { ...dumpOf(), onRetry });

    expect(tool.runs.map((args) => args.find((arg) => arg.startsWith('--jobs')))).toEqual([
      '--jobs=4',
      '--jobs=1',
    ]);
    expect(wasThere).toBe(false);
    expect(onRetry).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('obtain lock') as string }),
    );
  });

  it('fails when that fails too, and is not taken again once stopped', async () => {
    tool.exits = [
      { code: 1, says: 'pg_dump: error: first\n' },
      { code: 1, says: 'pg_dump: error: second\n' },
    ];
    await expect(dumpDatabase({}, dumpOf())).rejects.toThrow(/second/u);

    const abort = new AbortController();

    tool.runs = [];
    tool.closed = 0;
    tool.onStart = (): void => {
      abort.abort();
    };
    await expect(dumpDatabase({}, { ...dumpOf(), signal: abort.signal })).rejects.toThrow(
      /aborted/u,
    );
    expect(tool.runs).toHaveLength(1);
    // Not before it is gone: its folder is removed next.
    expect(tool.closed).toBe(1);
  });
});

describe('dumpJobs', () => {
  it('leaves the house some of the processors', () => {
    expect(dumpJobs()).toBeGreaterThanOrEqual(1);
    expect(dumpJobs()).toBeLessThanOrEqual(4);
  });
});
