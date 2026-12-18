import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { OneOf } from '@/routes/library/automation-tree/panel/fields/one-of';

/**
 * Options named A, B, C…
 *
 * @param count - How many.
 * @returns The options.
 */
function options(count: number) {
  return [...Array.from({ length: count }).keys()].map((index) => {
    const letter = String.fromCodePoint(65 + index);

    return { value: letter, label: letter };
  });
}

describe('the choice rule', () => {
  it('lays four options out as a row of buttons', () => {
    render(<OneOf label="Pick" options={options(4)} value="A" onChange={() => undefined} />);

    expect(screen.getAllByRole('radio')).toHaveLength(4);
  });

  it('puts five or more in a menu', () => {
    render(<OneOf label="Pick" options={options(5)} value="A" onChange={() => undefined} />);

    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByRole('combobox', { name: /Pick/u })).toBeTruthy();
  });
});
