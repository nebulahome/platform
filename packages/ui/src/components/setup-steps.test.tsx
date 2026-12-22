import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SetupSteps } from './setup-steps.js';

const STEPS = [{ name: 'Account' }, { name: 'House' }, { name: 'Cloud', isDisabled: true }];

describe('SetupSteps', () => {
  it('says where one is, among the steps that can be reached', () => {
    render(<SetupSteps steps={STEPS} current={1} />);

    expect(screen.getByRole('navigation', { name: 'Step 2 of 2: House' })).toBeTruthy();
    expect(screen.getAllByText('Step 2 of 2 · House')).toHaveLength(1);
  });

  it('shows one that does not exist yet where they are spread, and says so', () => {
    render(<SetupSteps steps={STEPS} current={0} />);

    const names = screen.getAllByRole('listitem').map((item) => item.textContent);

    // Three spread across the card, two where they close up into a row of stars.
    expect(names).toEqual(['Account', 'House', 'Cloud, not available yet', '', '']);
  });

  it('counts an optional step like any other', () => {
    render(<SetupSteps steps={[{ name: 'One' }, { name: 'Two', isOptional: true }]} current={0} />);

    expect(screen.getByRole('navigation', { name: 'Step 1 of 2: One' })).toBeTruthy();
    expect(screen.getByText('optional')).toBeTruthy();
  });
});
