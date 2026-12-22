import { describe, expect, it } from 'vitest';

import { aliasType, aliasTypeParts } from '@nebulahome/contracts';

import { partsFrom, sharedRoom, suggestedTypes } from '@/library/alias-new';
import { anEntity } from '@/testing/fixtures';

/**
 * A lamp.
 *
 * @param name - Its name in its address.
 * @param level - Its brightness; none for one that only turns on.
 * @returns The lamp.
 */
const lamp = (name: string, level?: number) =>
  anEntity({
    entityId: `light.${name}`,
    domain: 'light',
    areaKey: 'hall',
    capabilities: [
      { capability: 'on_off', params: {} },
      ...(level === undefined ? [] : [{ capability: 'level' as const, params: {} }]),
    ],
    state: { on_off: { isOn: true }, ...(level === undefined ? {} : { level: { level } }) },
  });
const thermometer = anEntity({
  entityId: 'sensor.hall',
  domain: 'sensor',
  areaKey: 'kitchen',
  capabilities: [{ capability: 'sensor_numeric', params: {} }],
  state: { sensor_numeric: { value: 21 } },
});
const plug = anEntity({
  entityId: 'switch.plug',
  domain: 'switch',
  areaKey: 'hall',
  capabilities: [{ capability: 'on_off', params: {} }],
  state: { on_off: { isOn: false } },
});

describe('a new alias', () => {
  it('proposes what the devices are, or what they have in common', () => {
    expect(suggestedTypes('devices', [lamp('a', 40), lamp('b')])[0]).toBe('light');
    expect(suggestedTypes('devices', [thermometer])).toEqual(['sensor']);
    expect(suggestedTypes('devices', [lamp('a'), plug])).toEqual(['switch', 'binary_sensor']);
    expect(suggestedTypes('devices', [lamp('a'), thermometer])).toEqual(['text']);
    expect(suggestedTypes('devices', [])).toEqual([]);
    expect(suggestedTypes('stored', [])[0]).toBe('switch');
  });

  it('follows every device, with the values they all have', () => {
    const defs = aliasTypeParts(aliasType('light'));

    expect(partsFrom(defs, [lamp('a', 40), lamp('b', 80)])).toEqual({
      on: { from: 'entities', entities: ['light.a', 'light.b'], rule: 'any' },
      brightness: { from: 'entities', entities: ['light.a', 'light.b'], rule: 'average' },
    });
    // One that cannot be dimmed: the brightness is not theirs together.
    expect(Object.keys(partsFrom(defs, [lamp('a', 40), lamp('b')]))).toEqual(['on']);
    expect(partsFrom(defs, [lamp('a', 40), lamp('b')], 'all')['on']).toMatchObject({ rule: 'all' });
    expect(partsFrom(defs, [])['on']).toMatchObject({ from: 'stored' });
  });

  it('is in their room when they share one', () => {
    expect(sharedRoom([lamp('a'), plug])).toBe('hall');
    expect(sharedRoom([lamp('a'), thermometer])).toBeNull();
  });
});
