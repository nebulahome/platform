/**
 * Keys and indexes from names a device or an owner chose: always a key the rules take, an index
 * only where a name ends in a number, and never a key both alone and repeated.
 */
import { describe, expect, it } from 'vitest';

import { entityKeySchema } from '@nebulahome/contracts';

import { entityKeyOf, withPlaces } from './entity-places.js';

describe('entityKeyOf', () => {
  it('makes a key the rules take of any text', () => {
    const keys = ['Vol +', 'Channel 1', '1', '!!', 'Température', 'a_1_2', 'x'.repeat(40)].map(
      entityKeyOf,
    );

    expect(keys).toEqual(['vol', 'channel1', 'e1', 'entity', 'temperature', 'a12', 'x'.repeat(32)]);
    expect(keys.every((key) => entityKeySchema.safeParse(key).success)).toBe(true);
  });
});

describe('withPlaces', () => {
  it('reads a trailing number as the index, from 1', () => {
    const places = withPlaces(['rl_1', 'rl_2', 'power', 'relay_0', 'relay_1'], (name) => name);

    expect(places.map(([, place]) => place)).toEqual([
      { key: 'rl', index: 1 },
      { key: 'rl', index: 2 },
      { key: 'power' },
      { key: 'relay', index: 1 },
      { key: 'relay', index: 2 },
    ]);
  });

  it('keeps the number in the key when the key is also alone, or past 999', () => {
    const places = withPlaces(['power', 'power_1', 'co2_1000', '2nd_pump'], (name) => name);

    expect(places.map(([, place]) => place)).toEqual([
      { key: 'power' },
      { key: 'power1' },
      { key: 'co21000' },
      { key: 'e_2nd_pump' },
    ]);
  });
});
