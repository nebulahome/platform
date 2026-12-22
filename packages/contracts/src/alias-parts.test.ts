import { describe, expect, it } from 'vitest';

import {
  aliasCapabilityParams,
  aliasEnumValues,
  aliasPartIssues,
  aliasPartsSchema,
  aliasStoredValueIssues,
  aliasStoredValues,
  defaultAliasPart,
  defaultAliasParts,
  aliasValueProblem,
} from './alias-parts.js';
import { ALIAS_TYPES, aliasCapabilities, aliasPartDef, aliasType } from './alias-types.js';
import { CAPABILITY_DEFINITIONS } from './capabilities.js';

describe('alias parts', () => {
  it('starts every type with its required parts, Stored, and nothing wrong', () => {
    for (const type of ALIAS_TYPES) {
      if (type.id === 'custom') {
        continue;
      }

      const parts = defaultAliasParts(type);

      // An image's picture has nothing to store: it must name an entity before it is created.
      expect(Object.keys(parts), type.id).toEqual(
        type.id === 'image'
          ? []
          : type.parts.filter((part) => part.isRequired).map((part) => part.key),
      );
      expect(
        Object.values(parts).every((config) => config.from === 'stored'),
        type.id,
      ).toBe(true);

      const issues = aliasPartIssues(type, aliasPartsSchema.parse(parts));
      expect(issues, type.id).toEqual(
        type.id === 'image' ? [{ part: 'picture', message: 'Picture is required' }] : [],
      );

      // And every one that holds something starts with a value its part takes.
      const values = aliasStoredValues(type.parts, parts);
      expect(aliasStoredValueIssues(type.parts, parts, values), type.id).toEqual([]);
    }
  });

  it('works out params every capability schema accepts, for every type', () => {
    for (const type of ALIAS_TYPES) {
      if (type.id === 'custom') {
        continue;
      }

      const parts = Object.fromEntries(
        type.parts.map((part) => [
          part.key,
          defaultAliasPart(part) ?? { from: 'entity', entity: 'camera.hall' },
        ]),
      );
      const capabilities = aliasCapabilities(type, Object.keys(parts));
      const params = aliasCapabilityParams(capabilities, aliasPartsSchema.parse(parts), type.parts);

      for (const capability of capabilities) {
        expect(
          CAPABILITY_DEFINITIONS[capability].params.safeParse(params[capability]).success,
          `${type.id}.${capability}`,
        ).toBe(true);
      }
    }
  });

  it('takes the thermostat params from the parts', () => {
    const thermostat = aliasType('thermostat');
    const parts = aliasPartsSchema.parse({
      target_temperature: { from: 'stored', min: 10, max: 28, step: 0.5 },
      mode: { from: 'stored', offered: ['off', 'heat'] },
      action: { from: 'code', function: 'action' },
      preset: { from: 'stored', offered: ['comfort', 'eco'] },
    });
    const params = aliasCapabilityParams(['thermostat'], parts, thermostat.parts);

    expect(params['thermostat']).toMatchObject({
      supportedModes: ['off', 'heat'],
      minTemperature: 10,
      maxTemperature: 28,
      presets: ['comfort', 'eco'],
      hasTargetRange: false,
    });
  });

  it('borrows the params of the one entity a capability comes from', () => {
    const thermostat = aliasType('thermostat');
    const parts = aliasPartsSchema.parse({
      target_temperature: { from: 'entity', entity: 'climate.hall' },
      mode: { from: 'entity', entity: 'climate.hall' },
      action: { from: 'entity', entity: 'climate.hall' },
    });
    const params = aliasCapabilityParams(['thermostat'], parts, thermostat.parts, () => ({
      supportedModes: ['off', 'cool'],
      minTemperature: 16,
      maxTemperature: 30,
    }));

    expect(params['thermostat']).toMatchObject({
      supportedModes: ['off', 'cool'],
      minTemperature: 16,
    });
  });

  it('says what is wrong with parts for their type', () => {
    const thermostat = aliasType('thermostat');
    const issues = aliasPartIssues(
      thermostat,
      aliasPartsSchema.parse({
        target_temperature: { from: 'stored', min: 35, max: 5 },
        mode: { from: 'formula', formula: 'sensor.a >' },
        target_temperature_low: { from: 'stored' },
        humidity: { from: 'entities', entities: ['sensor.a', 'sensor.b'], rule: 'any' },
        wings: { from: 'stored' },
      }),
    );

    expect(issues.map((issue) => issue.part)).toEqual([
      'wings',
      'target_temperature',
      'mode',
      'action',
      'target_temperature_high',
      'humidity',
    ]);
  });

  it('keeps what a stored part holds while it fits, and brings it near when it no longer does', () => {
    const { parts: defs } = aliasType('thermostat');
    const parts = aliasPartsSchema.parse({
      target_temperature: { from: 'stored', min: 10, max: 20 },
      mode: { from: 'stored', offered: ['off', 'cool'] },
      action: { from: 'code', function: 'action' },
    });

    expect(aliasStoredValues(defs, parts, { target_temperature: 18.5, mode: 'cool' })).toEqual({
      target_temperature: 18.5,
      mode: 'cool',
    });
    // A narrower range, a mode no longer offered, and a part that is not stored any more.
    expect(
      aliasStoredValues(defs, parts, { target_temperature: 24, mode: 'heat', action: 'idle' }),
    ).toEqual({ target_temperature: 20, mode: 'off' });
    expect(
      aliasStoredValueIssues(defs, parts, { target_temperature: 24, action: 'idle' }).map(
        (issue) => issue.part,
      ),
    ).toEqual(['target_temperature', 'action']);
  });

  it('narrows a fixed list by what is offered', () => {
    const mode = aliasPartDef(aliasType('thermostat'), 'mode');

    expect(mode).toBeDefined();
    expect(aliasEnumValues(mode!, { from: 'stored', offered: ['heat', 'off'] })).toEqual([
      'off',
      'heat',
    ]);
  });

  it('takes a moment only as its capability writes it', () => {
    const problem = (type: 'time_of_day' | 'date' | 'datetime', value: unknown) => {
      const def = aliasPartDef(aliasType(type), 'value');

      return def === undefined ? 'no value' : aliasValueProblem(def, { from: 'stored' }, value);
    };

    expect(problem('date', '2026-12-24')).toBeNull();
    expect(problem('time_of_day', '07:30')).toBeNull();
    expect(problem('datetime', '2026-12-24T07:30:00+01:00')).toBeNull();
    expect(problem('date', 'abc')).toContain('a day, as 2026-12-24');
    expect(problem('time_of_day', '25:00')).toContain('a time of day');
    expect(problem('datetime', '2026-12-24')).toContain('a day and a time');
  });
});
