import { describe, expect, it } from 'vitest';

import { readColour, writeColour } from '@/library/colour-text';

/** Orange, as every form below writes it. */
const ORANGE = { hue: 32, saturation: 100 };

describe('reading a colour from text', () => {
  it.each([
    '#ff8800',
    'FF8800',
    '#f80',
    'f80',
    '#ff8800cc',
    '#f80c',
    'rgb(255, 136, 0)',
    'rgb(255 136 0)',
    'rgba(255, 136, 0, 0.5)',
    'rgb(255 136 0 / 50%)',
    'RGB(100%, 53.3%, 0%)',
    '255, 136, 0',
    '255,136,0',
    '255 136 0',
    '  255, 136, 0;  ',
    'hsl(32, 100%, 50%)',
    'hsla(32deg 100% 50% / 0.4)',
  ])('reads %s as orange', (typed) => {
    expect(readColour(typed)).toEqual(ORANGE);
  });

  it('leaves brightness out: a dark red is red', () => {
    expect(readColour('rgb(128, 0, 0)')).toEqual({ hue: 0, saturation: 100 });
  });

  it.each([
    '',
    '#ff888',
    '#ggg',
    '256, 0, 0',
    '255, 136',
    'rgb(1, 2)',
    'hsl(10%, 50%, 50%)',
    'red',
  ])('refuses %j', (typed) => {
    expect(readColour(typed)).toBeNull();
  });
});

describe('writing a colour', () => {
  it('writes hex in capitals and RGB as three numbers, both read back alike', () => {
    expect(writeColour(ORANGE, 'hex')).toBe('#FF8800');
    expect(writeColour(ORANGE, 'rgb')).toBe('255, 136, 0');
    expect(readColour(writeColour(ORANGE, 'rgb'))).toEqual(ORANGE);
  });
});
