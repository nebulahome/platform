import { describe, expect, it } from 'vitest';

import { pickedSummary } from './picked-summary.js';

describe('pickedSummary', () => {
  it('returns the fallback text when nothing is picked', () => {
    expect(pickedSummary([], 'Any')).toEqual({ text: 'Any', more: 0, isEmpty: true });
  });

  it('joins one or two names with a comma', () => {
    expect(pickedSummary(['Kitchen'], 'Any')).toEqual({
      text: 'Kitchen',
      more: 0,
      isEmpty: false,
    });
    expect(pickedSummary(['Kitchen', 'Living room'], 'Any')).toEqual({
      text: 'Kitchen, Living room',
      more: 0,
      isEmpty: false,
    });
  });

  it('shows the first name and remaining count for three or more items', () => {
    expect(pickedSummary(['Kitchen', 'Living room', 'Hall', 'Bedroom'], 'Any')).toEqual({
      text: 'Kitchen',
      more: 3,
      isEmpty: false,
    });
  });
});
