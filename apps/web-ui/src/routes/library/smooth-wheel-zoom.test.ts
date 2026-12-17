/**
 * Zooming with the wheel: how far a turn of the wheel asks the zoom to go.
 */
import { describe, expect, it } from 'vitest';

import { wheelGoal } from './smooth-wheel-zoom';

describe('wheelGoal', () => {
  it('asks half a level for a notch of the wheel, in and out', () => {
    expect(wheelGoal(15, 100, [2, 19])).toBe(15.5);
    expect(wheelGoal(15, -100, [2, 19])).toBe(14.5);
  });

  it('keeps within the zooms the map has', () => {
    expect(wheelGoal(18.8, 400, [2, 19])).toBe(19);
    expect(wheelGoal(2.2, -400, [2, 19])).toBe(2);
  });
});
