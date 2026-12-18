import { describe, expect, it } from 'vitest';

import { cubicBezier, edgesBetween } from '@/routes/library/automation-tree/edges/edge-motion';
import type { TreeEdge } from '@/routes/library/automation-tree/layout';

/**
 * A straight line.
 *
 * @param key - Who it is.
 * @param m2 - Where it ends, down.
 * @param c - Across.
 * @returns The line.
 */
function line(key: string, m2: number, c = 0): TreeEdge {
  return { key, shape: { kind: 'straight', m1: 0, m2, c }, dep: key, isLoop: false };
}

describe('the lines moving with the blocks', () => {
  it('eases as CSS does: from 0 to 1, fast then settling', () => {
    const ease = cubicBezier(0.16, 1, 0.3, 1);

    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.25)).toBeGreaterThan(0.5);
    expect(ease(0.5)).toBeGreaterThan(ease(0.25));
    // A linear curve stays linear.
    expect(cubicBezier(1 / 3, 1 / 3, 2 / 3, 2 / 3)(0.3)).toBeCloseTo(0.3, 5);
  });

  it('moves a line that stays, puts a new one where it belongs and leaves a gone one out', () => {
    const from = new Map([
      ['kept', line('kept', 100)],
      ['gone', line('gone', 50)],
    ]);
    const to = [
      {
        ...line('kept', 200, 40),
        label: { text: { kind: 'then' } as const, x: 40, y: 20 },
      },
      line('new', 80),
    ];

    const halfway = edgesBetween(from, to, 0.5);

    expect(halfway.map((edge) => edge.key)).toEqual(['kept', 'new']);
    expect(halfway[0]?.shape).toEqual({ kind: 'straight', m1: 0, m2: 150, c: 20 });
    // What it did not have before - its label - is where it is now; what is not a number too.
    expect(halfway[0]?.label).toEqual({ text: { kind: 'then' }, x: 40, y: 20 });
    expect(halfway[1]).toBe(to[1]);
    expect(edgesBetween(from, to, 1)[0]?.shape).toEqual(to[0]?.shape);
  });

  it('draws a line that changed its kind of shape anew', () => {
    const from = new Map([['a', line('a', 100)]]);
    const elbow: TreeEdge = {
      key: 'a',
      shape: { kind: 'elbow', from: { m: 0, c: 0 }, to: { m: 100, c: 60 }, turn: 50 },
      dep: 'a',
      isLoop: false,
    };

    expect(edgesBetween(from, [elbow], 0.5)[0]).toBe(elbow);
  });
});
