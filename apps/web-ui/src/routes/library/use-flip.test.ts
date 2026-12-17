/**
 * Where a tile slides from: where it was, plus where a slide still running had it, less where it
 * is now and less the share of the floor it sits in.
 */
import { describe, expect, it } from 'vitest';

import { slideFrom } from './use-flip';

describe('slideFrom', () => {
  it('slides a tile from where it was laid out', () => {
    expect(slideFrom({ left: 0, top: 0 }, { left: 280, top: 180 }, [0, 0], [0, 0])).toEqual([
      -280, -180,
    ]);
  });

  it('takes a slide still running up from where it has got to', () => {
    // Laid out at 0, sliding in from 40 px and a quarter of the way: 30 px off when drawn again.
    expect(slideFrom({ left: 0, top: 0 }, { left: 0, top: 0 }, [30, 0], [0, 0])).toEqual([30, 0]);
  });

  it('leaves to the floor the share it slides already', () => {
    // The floor below the new row moves down 180 px, and the tile in it with it: nothing more.
    expect(slideFrom({ left: 0, top: 812 }, { left: 0, top: 992 }, [0, 0], [0, -180])).toEqual([
      0, 0,
    ]);
  });
});
