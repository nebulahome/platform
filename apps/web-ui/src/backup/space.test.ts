import { describe, expect, it } from 'vitest';

import { spaceOf } from '@/backup/space';

const GB = 1_000_000_000;
const DAILY = { mode: 'daily' } as const;

/**
 * A location as the card reads it.
 *
 * @param change - What differs from a 100 GB disk, 60 GB free, 20 GB of backups.
 * @returns The location.
 */
function location(
  change: Partial<Parameters<typeof spaceOf>[0]> = {},
): Parameters<typeof spaceOf>[0] {
  return {
    freeBytes: 60 * GB,
    totalBytes: 100 * GB,
    archiveBytes: 20 * GB,
    keptBytes: 0,
    retention: { mode: 'count', value: 7 },
    ...change,
  };
}

describe('spaceOf', () => {
  it('splits the disk into backups, other files and free, and counts what fits', () => {
    expect(spaceOf(location(), 4 * GB, DAILY)).toMatchObject({
      backups: 20 * GB,
      other: 20 * GB,
      free: 60 * GB,
      fits: 15,
      isShort: false,
      suggestion: null,
    });
  });

  it('warns when the retention and the backup being written do not fit, and offers one that does', () => {
    // 80 GB for backups, 10 GB each: 8 slots; keeping 9 needs 10.
    const space = spaceOf(location({ retention: { mode: 'count', value: 9 } }), 10 * GB, DAILY);

    expect(space?.isShort).toBe(true);
    expect(space?.suggestion).toEqual({ mode: 'count', value: 7 });
  });

  it('leaves the kept backups out of the room retention has', () => {
    const space = spaceOf(location({ keptBytes: 40 * GB }), 10 * GB, DAILY);

    // 100 - 20 other - 40 kept = 40 GB: 4 slots for keeping 7.
    expect(space?.suggestion).toEqual({ mode: 'count', value: 3 });
  });

  it('suggests fewer days in days mode', () => {
    const space = spaceOf(location({ retention: { mode: 'days', value: 30 } }), 10 * GB, DAILY);

    // 8 slots, one for the backup being written: 7 days of daily backups.
    expect(space?.suggestion).toEqual({ mode: 'days', value: 7 });
  });

  it('never suggests keeping none', () => {
    expect(spaceOf(location({ freeBytes: 0 }), 90 * GB, DAILY)?.suggestion).toEqual({
      mode: 'count',
      value: 1,
    });
  });

  it('has nothing to suggest when the least is what it keeps', () => {
    const space = spaceOf(
      location({ freeBytes: 0, retention: { mode: 'count', value: 1 } }),
      90 * GB,
      DAILY,
    );

    expect(space).toMatchObject({ isShort: true, suggestion: null });
  });

  it('has no bar for a location that cannot say its size', () => {
    expect(spaceOf(location({ freeBytes: null, totalBytes: null }), 4 * GB, DAILY)).toBeNull();
  });

  it('counts nothing that fits before the size of a backup is known', () => {
    expect(spaceOf(location(), null, DAILY)).toMatchObject({ fits: null, isShort: false });
  });
});
