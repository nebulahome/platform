import { describe, expect, it } from 'vitest';

import {
  layoutFlow,
  wirePath,
  type FlowPart,
} from '@/routes/library/aliases/editor/flow/flow-layout';

/**
 * A value of the flow.
 *
 * @param key - Which.
 * @param rest - What differs.
 * @returns It.
 */
const part = (key: string, rest: Partial<FlowPart> = {}): FlowPart => ({
  key,
  source: null,
  hasIssue: false,
  isPicture: false,
  actions: [],
  ...rest,
});

describe('the flow of an alias', () => {
  it('gives each row the room its actions need, and aims at the middle of each', () => {
    const { rows } = layoutFlow([
      part('on'),
      part('level', {
        actions: [
          { id: 'a', lines: 2, hasIssue: false },
          { id: 'b', lines: 3, hasIssue: true },
        ],
      }),
      part('picture', { isPicture: true }),
    ]);

    // 70 + 12 + (96 + 38) + 20 around.
    expect(rows.map((row) => row.height)).toEqual([80, 236, 196]);
    expect(rows[0]?.ends).toEqual([]);
    expect(rows[1]?.ends).toEqual([
      { key: 'a', y: 45 },
      { key: 'b', y: 159 },
    ]);
  });

  it('shares one input between neighbours that follow the same thing, in their middle', () => {
    const { inputs, rows } = layoutFlow([
      part('on', { source: 'light.a' }),
      part('level', { source: 'light.a', actions: [{ id: 'a', lines: 5, hasIssue: false }] }),
      part('effect'),
      part('white', { source: 'light.a' }),
    ]);
    const [shared] = inputs;

    expect(inputs.map((input) => input.keys)).toEqual([['on', 'level'], ['effect'], ['white']]);
    expect(shared?.height).toBe((rows[0]?.height ?? 0) + (rows[1]?.height ?? 0));
    expect(shared?.from).toBe((shared?.height ?? 0) / 2);
    expect(shared?.ends).toEqual([
      { key: 'on', y: 40 },
      { key: 'level', y: 80 + (rows[1]?.height ?? 0) / 2 },
    ]);
  });

  it('makes room for what is wrong with an input', () => {
    const { inputs, rows } = layoutFlow([part('on', { hasIssue: true })]);

    expect(rows[0]?.height).toBe(114);
    // Its wire runs straight to the value.
    expect(inputs[0]?.from).toBe(57);
    expect(inputs[0]?.ends).toEqual([{ key: 'on', y: 57 }]);
  });

  it('draws a wire straight, or with elbows no larger than its drop', () => {
    expect(wirePath(40, 40)).toBe('M0 40H52');
    expect(wirePath(40, 100)).toBe('M0 40H16Q26 40 26 50V90Q26 100 36 100H52');
    expect(wirePath(40, 34)).toBe('M0 40H23Q26 40 26 37V37Q26 34 29 34H52');
  });
});
