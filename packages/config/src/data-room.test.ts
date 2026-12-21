import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { DATA_ROOM_KEPT_BYTES, roomIn } from './data-room.js';

describe('roomIn', () => {
  it('leaves the database its share', async () => {
    const all = await roomIn(tmpdir(), 0);
    const room = await roomIn(tmpdir());

    expect(all).toBeGreaterThan(0);
    // The disk is in use while this runs: near enough, and never more than what is free.
    expect(Math.abs((all ?? 0) - (room ?? 0) - DATA_ROOM_KEPT_BYTES)).toBeLessThan(2 ** 28);
  });

  it('is nothing, never less, on a disk nearly full', async () => {
    expect(await roomIn(tmpdir(), Number.MAX_SAFE_INTEGER)).toBe(0);
  });

  it('does not say when the folder is not there', async () => {
    expect(await roomIn(path.join(tmpdir(), 'nebula-nowhere-at-all'))).toBeNull();
  });
});
