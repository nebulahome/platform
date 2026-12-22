import { describe, expect, it } from 'vitest';

import { aliasType, aliasTypeParts } from '@nebulahome/contracts';

import { canFollow, partsFrom, sharedRoom, suggestedTypes, wouldBe } from '@/library/alias-new';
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
    expect(suggestedTypes('devices', [thermometer])[0]).toBe('sensor');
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

  it('says what it would be as the engine works it out, and follows only what fits', () => {
    const [on, brightness] = aliasTypeParts(aliasType('light'));
    const [value] = aliasTypeParts(aliasType('text'));

    if (on === undefined || brightness === undefined || value === undefined) {
      throw new Error('A type has lost a value');
    }

    expect(wouldBe(brightness, [lamp('a', 40), lamp('b', 80)], 'average')).toBe(60);
    expect(wouldBe(on, [lamp('a'), plug], 'all')).toBe(false);
    // A text says whatever its device reads.
    expect(canFollow(value, thermometer)).toBe(true);
    expect(wouldBe(value, [thermometer], undefined)).toBe('21');
    expect(canFollow(on, thermometer)).toBe(false);
    expect(partsFrom([value], [lamp('a'), thermometer])).toEqual({
      value: { from: 'entities', entities: ['light.a', 'sensor.hall'], rule: 'first' },
    });
  });

  it('is in their room when they share one', () => {
    expect(sharedRoom([lamp('a'), plug])).toBe('hall');
    expect(sharedRoom([lamp('a'), thermometer])).toBeNull();
  });
});
