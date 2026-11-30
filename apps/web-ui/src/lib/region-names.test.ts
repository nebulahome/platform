import { describe, expect, it } from 'vitest';

import { regionName } from './region-names';

describe('regionName', () => {
  it('names a country in the locale asked for', () => {
    expect(regionName('IT', 'en')).toBe('Italy');
    expect(regionName('IT', 'it')).toBe('Italia');
    expect(regionName('CH', 'en')).toBe('Switzerland');
  });

  it('falls back to the code for what is not a country', () => {
    expect(regionName('not a code', 'en')).toBe('not a code');
  });
});
