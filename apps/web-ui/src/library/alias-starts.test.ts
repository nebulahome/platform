import { describe, expect, it } from 'vitest';

import {
  ALIAS_TYPES,
  aliasActionWhenSchema,
  aliasType,
  aliasTypeParts,
  defaultAliasPart,
  type AliasPartConfig,
  type AliasTypeId,
} from '@nebulahome/contracts';

import { startIdOf, startsOf, whenWords, withStart } from '@/library/alias-starts';

const display = { deviceClass: null };

/**
 * What can start an action of a value of a type.
 *
 * @param type - The type.
 * @param key - The value.
 * @param config - Where it comes from; the kind's own start when not given.
 * @param now - What it is now.
 * @param deviceClass - What a binary sensor is about.
 * @returns The value, its configuration and the starts.
 * @throws {Error} When the type has no such value.
 */
function starts(
  type: AliasTypeId,
  key: string,
  config?: AliasPartConfig,
  now?: unknown,
  deviceClass: string | null = null,
) {
  const defs = aliasTypeParts(aliasType(type));
  const def = defs.find((each) => each.key === key);

  if (def === undefined) {
    throw new Error(`A ${type} has no ${key}`);
  }

  const own = config ?? defaultAliasPart(def) ?? { from: 'stored' };

  return {
    def,
    config: own,
    list: startsOf({ defs, parts: { [key]: own }, def, now, display: { deviceClass } }),
  };
}

const words = (...args: Parameters<typeof starts>) =>
  starts(...args).list.map((start) => start.label);

describe('what starts an action', () => {
  it('says what each kind of value does, and asks From and To of names alone', () => {
    expect(words('light', 'on')).toEqual([
      'It is turned on',
      'It is turned off',
      'It turns on',
      'It turns off',
      'It changes in any way',
    ]);
    expect(words('light', 'brightness')).toEqual([
      'It is set',
      'It rises above a number',
      'It falls below a number',
      'It reaches an exact number',
      'It changes in any way',
    ]);
    expect(words('thermostat', 'mode')).toEqual([
      'It is set',
      'It becomes a certain one',
      'It changes in any way',
    ]);
    // A press has no value of its own.
    expect(words('button', 'press')).toEqual(['It is pressed']);
    expect(words('time_of_day', 'value')).toEqual(['It is set', 'It changes in any way']);
  });

  it('takes no command on a reading that follows a device, and speaks of what it is about', () => {
    const door: AliasPartConfig = { from: 'formula', formula: '1 > 0' };

    expect(words('binary_sensor', 'on', door, true, 'door')).toEqual([
      'It becomes open',
      'It becomes closed',
      'It changes in any way',
    ]);
    // Stored, it is set by hand as well.
    expect(words('sensor', 'value')[0]).toBe('It is set');
  });

  it('starts a threshold near the value, inside what it can be', () => {
    const { list } = starts('light', 'brightness', { from: 'stored' }, 90);
    const value = (id: string) => {
      const when = list.find((start) => start.id === id)?.when;

      return when?.kind === 'change' && when.change.kind === 'numeric' ? when.change.value : null;
    };

    expect([value('gt'), value('lt'), value('eq')]).toEqual([100, 72, 90]);
  });

  it('gives every type starts the platform accepts, each known by its own id', () => {
    const wrong: string[] = [];

    for (const type of ALIAS_TYPES) {
      const defs = aliasTypeParts(type);

      for (const def of defs) {
        const config = defaultAliasPart(def) ?? { from: 'stored' };
        const list = startsOf({
          defs,
          parts: { [def.key]: config },
          def,
          now: undefined,
          display,
        });

        for (const start of list) {
          if (!aliasActionWhenSchema.safeParse(start.when).success) {
            wrong.push(`${type.id}.${def.key} ${start.id}: refused`);
          }

          const id = startIdOf(def, start.when);

          if (id !== start.id && !(start.id === 'to' && id === 'any')) {
            wrong.push(`${type.id}.${def.key} ${start.id}: read back as ${id}`);
          }

          if (whenWords(start.when, { def, config, display }) === '') {
            wrong.push(`${type.id}.${def.key} ${start.id}: no words`);
          }
        }
      }
    }

    expect(wrong).toEqual([]);
  });

  it('keeps the number and the hold as one start becomes another', () => {
    const { list, def, config } = starts('light', 'brightness');
    const start = (id: string) => {
      const found = list.find((each) => each.id === id);

      if (found === undefined) {
        throw new Error(`No start ${id}`);
      }

      return found;
    };
    const above = {
      kind: 'change',
      change: { kind: 'numeric', operator: 'gt', value: 60 },
      forMs: 600_000,
    } as const;
    const below = withStart(above, start('lt'));

    expect(below).toEqual({ ...above, change: { ...above.change, operator: 'lt' } });
    expect(whenWords(below, { def, config, display })).toBe('It falls below 60 % for 10 min');
    // Any change has nothing that can last.
    expect(withStart(above, start('any'))).toEqual({ kind: 'change', change: { kind: 'state' } });
    expect(withStart(above, start('c:set_level'))).toEqual({
      kind: 'command',
      command: 'set_level',
      isInstead: false,
    });
  });

  it('reads a white tone in kelvin, though it is kept in mireds', () => {
    const { list, def, config } = starts('light', 'color_temp', { from: 'stored' }, 250);
    const rises = list.find((start) => start.id === 'gt');

    expect(rises?.when).toEqual({
      kind: 'change',
      change: { kind: 'numeric', operator: 'lt', value: 200 },
    });
    expect(
      whenWords(rises?.when ?? { kind: 'change', change: { kind: 'state' } }, {
        def,
        config,
        display,
      }),
    ).toBe('It rises above 5,000 K');
  });
});
