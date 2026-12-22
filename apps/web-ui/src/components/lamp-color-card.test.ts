import { describe, expect, it } from 'vitest';

import { colourName } from './lamp-color-card';

describe('colourName', () => {
  it('names a common colour as the card does, else its hue, pale ones and white', () => {
    expect(colourName({ hue: 45, saturation: 88 })).toBe('Amber');
    expect(colourName({ hue: 230, saturation: 99 })).toBe('Blue');
    expect(colourName({ hue: 355, saturation: 99 })).toBe('Red');
    expect(colourName({ hue: 230, saturation: 30 })).toBe('Pale blue');
    expect(colourName({ hue: 230, saturation: 5 })).toBe('White');
  });
});
