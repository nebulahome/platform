import { describe, expect, it } from 'vitest';

import { cardValue, fitParams, fitStepToEntity } from '@/routes/library/set-entity/cards';
import { isWorkedOut, numbersOf, withFormulas } from '@/routes/library/set-entity/formula-params';
import { anEntity } from '@/testing/fixtures';

const formula = { formula: 'value * 0.6' };

describe('a number worked out by a formula', () => {
  it('starts as the value set, by its own name where it has one', () => {
    expect(withFormulas({ command: 'set_level', level: 40 }, ['value', 'previous'])).toEqual({
      command: 'set_level',
      level: { formula: 'value' },
    });
    expect(
      withFormulas({ command: 'set_color', hue: 10, saturation: 90 }, [
        'value.hue',
        'value.saturation',
      ]),
    ).toEqual({
      command: 'set_color',
      hue: { formula: 'value.hue' },
      saturation: { formula: 'value.saturation' },
    });
    expect(withFormulas({ command: 'set_level', level: 40 }, [])).toMatchObject({
      level: { formula: '40' },
    });
    expect(numbersOf({ command: 'set_level', level: formula })).toEqual(['level']);
    expect(isWorkedOut({ command: 'turn_on' })).toBe(false);
  });

  it('comes out of what fits a command as it went in', () => {
    const volume = {
      capability: 'media_player',
      params: { command: 'set_volume', volume: formula },
    };
    const target = {
      capability: 'thermostat',
      params: { command: 'set_target', temperature: formula },
    };
    const room = anEntity({
      entityId: 'climate.room',
      domain: 'climate',
      capabilities: [
        {
          capability: 'thermostat',
          params: { supportedModes: ['heat'], minTemperature: 5, maxTemperature: 30 },
        },
      ],
    });

    expect(fitParams(volume).params).toEqual(volume.params);
    expect(fitStepToEntity(target, room).params).toEqual(target.params);
    expect(
      cardValue(
        'level',
        { command: 'set_level', level: formula },
        {
          entity: undefined,
          state: undefined,
          timeZone: 'UTC',
        },
      ),
    ).toBe('Value * 0.6');
  });
});
