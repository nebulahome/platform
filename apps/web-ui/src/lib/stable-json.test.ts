import { describe, expect, it } from 'vitest';

import { stableJson } from './stable-json';

describe('stableJson', () => {
  it('reads the same whatever order the keys are in, at any depth', () => {
    expect(stableJson([{ level: 40, command: { b: 1, a: [{ d: 1, c: 2 }] } }])).toBe(
      stableJson([{ command: { a: [{ c: 2, d: 1 }], b: 1 }, level: 40 }]),
    );
  });

  it('tells apart values, orders of a list, and a key that is missing from one that is null', () => {
    expect(stableJson({ a: 1 })).not.toBe(stableJson({ a: 2 }));
    expect(stableJson([1, 2])).not.toBe(stableJson([2, 1]));
    expect(stableJson({ a: null })).not.toBe(stableJson({}));
  });
});
