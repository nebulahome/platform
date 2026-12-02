import { describe, expect, it } from 'vitest';

import { composeEntityId, ENTITY_ID_PATTERN, entityKeySchema } from './entity-id.js';

describe('composeEntityId', () => {
  it('names an entity after the device slug and its key', () => {
    expect(composeEntityId('sensor', 'bambu-lab-x1c', 'nozzle_temperature')).toBe(
      'sensor.bambu_lab_x1c_nozzle_temperature',
    );
  });

  it('adds the index after the key', () => {
    const first = composeEntityId('switch', 'pro4pm-aabbcc', 'outlet', 1);
    const second = composeEntityId('switch', 'pro4pm-aabbcc', 'outlet', 2);

    expect([first, second]).toEqual([
      'switch.pro4pm_aabbcc_outlet_1',
      'switch.pro4pm_aabbcc_outlet_2',
    ]);
  });

  it('leaves the key out for the main entity: key equal to the domain, no index', () => {
    expect(composeEntityId('light', 'lampada-studio', 'light')).toBe('light.lampada_studio');
    expect(composeEntityId('switch', 'presa', 'switch', 1)).toBe('switch.presa_switch_1');
  });

  it('produces the same identifier for the same entity every time', () => {
    expect(composeEntityId('switch', 'shellyplus1-aabbcc', 'switch')).toBe(
      composeEntityId('switch', 'shellyplus1-aabbcc', 'switch'),
    );
  });

  it('reduces a slug that begins with a digit', () => {
    expect(composeEntityId('switch', '192-168-1-40', 'switch')).toBe('switch.d_192_168_1_40');
  });

  it('keeps the key and index when the slug is long', () => {
    const long = `a${'b'.repeat(63)}`;
    const first = composeEntityId('switch', long, 'outlet', 1);
    const second = composeEntityId('switch', long, 'outlet', 2);

    expect(first).not.toBe(second);
    expect(first.endsWith('_outlet_1')).toBe(true);
    expect(ENTITY_ID_PATTERN.test(first)).toBe(true);
  });
});

describe('entityKeySchema', () => {
  it('takes a plain key', () => {
    expect(entityKeySchema.safeParse('total_power').success).toBe(true);
  });

  it('refuses a key that ends like an index', () => {
    expect(entityKeySchema.safeParse('switch_1').success).toBe(false);
  });

  it('refuses a key that does not begin with a letter', () => {
    expect(entityKeySchema.safeParse('1switch').success).toBe(false);
  });
});
