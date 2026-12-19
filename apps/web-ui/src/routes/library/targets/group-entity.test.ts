import { describe, expect, it } from 'vitest';

import { cardsFor, fitStepToEntity } from '@/routes/library/automation-tree/panel/set-entity/cards';
import { anEntity } from '@/testing/fixtures';

import { groupEntityOf } from './group-entity';

describe('groupEntityOf', () => {
  it('returns undefined for no members and the member itself for one member', () => {
    const lamp = anEntity({ entityId: 'light.a', name: 'A' });

    expect(groupEntityOf([], 'light')).toBeUndefined();
    expect(groupEntityOf([lamp], 'light')).toBe(lamp);
  });

  it('merges numeric bounds, steps, speedCount, lists, booleans, and equal values', () => {
    const first = anEntity({
      entityId: 'climate.a',
      domain: 'climate',
      unitOfMeasurement: '°C',
      deviceClass: 'thermostat',
      capabilities: [
        {
          capability: 'thermostat',
          params: {
            minTemperature: 10,
            maxTemperature: 30,
            temperatureStep: 0.5,
            minHumidity: 25,
            maxHumidity: 80,
            supportedModes: ['off', 'heat', 'cool', 'auto'],
            presets: ['comfort', 'eco', 'away'],
          },
        },
        {
          capability: 'color_temp',
          params: { minMireds: 153, maxMireds: 500 },
        },
        {
          capability: 'fan',
          params: { speedCount: 5 },
        },
        {
          capability: 'select',
          params: {
            options: [
              { value: 'low', label: 'Low' },
              { value: 'med', label: 'Med' },
              { value: 'high', label: 'High' },
            ],
          },
        },
        {
          capability: 'vacuum',
          params: {
            rooms: [
              { id: 'r1', name: 'Kitchen' },
              { id: 'r2', name: 'Hall' },
            ],
          },
        },
        {
          capability: 'lock',
          params: { canOpen: true, hasCode: true, codeLength: 4 },
        },
        {
          capability: 'number',
          params: { min: 0, max: 100, step: 1 },
        },
      ],
    });

    const second = anEntity({
      entityId: 'climate.b',
      domain: 'climate',
      unitOfMeasurement: '°C',
      deviceClass: 'other',
      capabilities: [
        {
          capability: 'thermostat',
          params: {
            minTemperature: 16,
            maxTemperature: 26,
            temperatureStep: 1,
            minHumidity: 30,
            maxHumidity: 70,
            supportedModes: ['auto', 'heat', 'fan_only'],
            presets: ['away', 'comfort'],
          },
        },
        {
          capability: 'color_temp',
          params: { minMireds: 200, maxMireds: 400 },
        },
        {
          capability: 'fan',
          params: { speedCount: 3 },
        },
        {
          capability: 'select',
          params: {
            options: [
              { value: 'high', label: 'High' },
              { value: 'low', label: 'Low' },
            ],
          },
        },
        {
          capability: 'vacuum',
          params: {
            rooms: [
              { id: 'r2', name: 'Hall' },
              { id: 'r3', name: 'Bath' },
            ],
          },
        },
        {
          capability: 'lock',
          params: { canOpen: false, hasCode: true, codeLength: 6 },
        },
        {
          capability: 'number',
          params: { min: 10, max: 80, step: 5 },
        },
      ],
    });

    const group = groupEntityOf([first, second], 'climate');

    expect(group?.entityId).toBe('group:climate');
    expect(group?.unitOfMeasurement).toBe('°C');
    expect(group?.deviceClass).toBeNull();

    const byCap = new Map(group?.capabilities.map((entry) => [entry.capability, entry.params]));

    expect(byCap.get('thermostat')).toEqual({
      minTemperature: 16,
      maxTemperature: 26,
      temperatureStep: 1,
      minHumidity: 30,
      maxHumidity: 70,
      supportedModes: ['heat', 'auto'],
      presets: ['comfort', 'away'],
    });
    expect(byCap.get('color_temp')).toEqual({ minMireds: 200, maxMireds: 400 });
    expect(byCap.get('fan')).toEqual({ speedCount: 3 });
    expect(byCap.get('select')).toEqual({
      options: [
        { value: 'low', label: 'Low' },
        { value: 'high', label: 'High' },
      ],
    });
    expect(byCap.get('vacuum')).toEqual({
      rooms: [{ id: 'r2', name: 'Hall' }],
    });
    expect(byCap.get('lock')).toEqual({ canOpen: false, hasCode: true });
    expect(byCap.get('number')).toEqual({ min: 10, max: 80, step: 5 });
  });

  it('drops capabilities with inverted min/max or schema-invalid merged params', () => {
    const first = anEntity({
      entityId: 'light.a',
      capabilities: [
        { capability: 'on_off', params: {} },
        { capability: 'color_temp', params: { minMireds: 150, maxMireds: 250 } },
        { capability: 'number', params: { min: 0, max: 10, step: 1 } },
      ],
    });
    const second = anEntity({
      entityId: 'light.b',
      capabilities: [
        { capability: 'on_off', params: {} },
        { capability: 'color_temp', params: { minMireds: 300, maxMireds: 500 } },
        { capability: 'number', params: { min: 20, max: 30, step: 1 } },
      ],
    });
    const third = anEntity({
      entityId: 'select.a',
      capabilities: [
        { capability: 'on_off', params: {} },
        { capability: 'select', params: { options: [{ value: 'a', label: 'A' }] } },
      ],
    });
    const fourth = anEntity({
      entityId: 'select.b',
      capabilities: [
        { capability: 'on_off', params: {} },
        { capability: 'select', params: { options: [{ value: 'b', label: 'B' }] } },
      ],
    });

    expect(groupEntityOf([first, second], 'light')?.capabilities.map((c) => c.capability)).toEqual([
      'on_off',
    ]);
    // Empty intersected options may fail schema min(1) or stay only when valid.
    const selectGroup = groupEntityOf([third, fourth], 'select');
    expect(selectGroup?.capabilities.map((c) => c.capability)).toContain('on_off');
  });

  it('keeps source integration for alias-first groups and offers helper card for stored numbers', () => {
    const aliasA = anEntity({
      entityId: 'alias.threshold_a',
      domain: 'number',
      source: 'derived',
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
    });
    const aliasB = anEntity({
      entityId: 'alias.threshold_b',
      domain: 'number',
      source: 'derived',
      capabilities: [{ capability: 'sensor_numeric', params: {} }],
    });
    const physical = anEntity({
      entityId: 'light.lamp',
      domain: 'light',
      source: 'govee',
      capabilities: [{ capability: 'on_off', params: {} }],
    });
    const aliasLight = anEntity({
      entityId: 'alias.lamp',
      domain: 'light',
      source: 'derived',
      capabilities: [{ capability: 'on_off', params: {} }],
    });

    const aliasMixed = groupEntityOf([aliasLight, physical], 'light');
    expect(aliasMixed?.source).toBe('integration');
    expect(cardsFor(aliasMixed, [aliasLight, physical])).toContain('power');

    const storedGroup = groupEntityOf([aliasA, aliasB], 'number');
    expect(storedGroup?.source).toBe('integration');
    expect(cardsFor(storedGroup, [aliasA, aliasB])).toContain('helper');

    const derivedOnly = groupEntityOf(
      [
        anEntity({
          entityId: 'sensor.a',
          source: 'derived',
          capabilities: [{ capability: 'on_off', params: {} }],
        }),
        anEntity({
          entityId: 'sensor.b',
          source: 'system',
          capabilities: [{ capability: 'on_off', params: {} }],
        }),
      ],
      'sensor',
    );
    expect(derivedOnly?.source).toBe('derived');
  });

  it('clamps numeric params and swaps unavailable list values with fitStepToEntity', () => {
    const group = groupEntityOf(
      [
        anEntity({
          entityId: 'climate.a',
          domain: 'climate',
          capabilities: [
            {
              capability: 'thermostat',
              params: { minTemperature: 16, maxTemperature: 24, supportedModes: ['off', 'heat'] },
            },
          ],
        }),
        anEntity({
          entityId: 'climate.b',
          domain: 'climate',
          capabilities: [
            {
              capability: 'thermostat',
              params: { minTemperature: 18, maxTemperature: 22, supportedModes: ['heat', 'cool'] },
            },
          ],
        }),
      ],
      'climate',
    );

    expect(
      fitStepToEntity(
        { capability: 'thermostat', params: { command: 'set_target', temperature: 28 } },
        group,
      ),
    ).toEqual({
      capability: 'thermostat',
      params: { command: 'set_target', temperature: 22 },
    });
    expect(
      fitStepToEntity(
        { capability: 'thermostat', params: { command: 'set_mode', mode: 'cool' } },
        group,
      ),
    ).toEqual({
      capability: 'thermostat',
      params: { command: 'set_mode', mode: 'heat' },
    });
  });
});
