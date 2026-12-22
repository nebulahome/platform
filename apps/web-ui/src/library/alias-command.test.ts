import { describe, expect, it } from 'vitest';

import {
  ALIAS_TYPES,
  aliasTypeParts,
  CAPABILITY_DEFINITIONS,
  partCommands,
  type AliasParts,
  type JsonValue,
} from '@nebulahome/contracts';

import { canSet, commandFor, hasCommand } from '@/library/alias-command';

/** A value of each kind a command takes. */
const SAMPLE: Readonly<Record<string, JsonValue>> = {
  number: 40,
  boolean: true,
  text: '21:30',
  color: { hue: 20, saturation: 80 },
  press: null,
};

const READINGS = new Set(['sensor_numeric', 'sensor_binary', 'sensor_text', 'location']);

describe('the command that sets a part', () => {
  it('is one its capability takes and that reaches the part, for every type', () => {
    const wrong: string[] = [];

    for (const type of ALIAS_TYPES) {
      const defs = aliasTypeParts(type);
      const parts = Object.fromEntries(
        defs.map((def) => [def.key, { from: 'stored' }]),
      ) as unknown as AliasParts;

      for (const def of defs) {
        const values = def.kind === 'enum' ? (def.values ?? ['quiet']) : [SAMPLE[def.kind] ?? null];
        const sent = values.flatMap((value) => {
          const command = commandFor(def, value);

          return command === null ? [] : [command];
        });
        const commands = partCommands(defs, parts, def.key);

        if (!hasCommand(def)) {
          continue;
        }

        if (sent.length === 0) {
          wrong.push(`${type.id}.${def.key}: none`);
        }

        for (const { capability, command } of sent) {
          const schema = CAPABILITY_DEFINITIONS[capability].commands;

          // A time and a day have their own form, which one sample cannot be.
          const isMoment = ['date', 'datetime'].includes(capability);

          if (!commands.some((name) => name === command['command'])) {
            wrong.push(`${type.id}.${def.key}: ${JSON.stringify(command['command'])}`);
          } else if (
            !READINGS.has(capability) &&
            !isMoment &&
            schema?.safeParse(command).success !== true
          ) {
            wrong.push(`${type.id}.${def.key}: ${JSON.stringify(command)}`);
          }
        }
      }
    }

    expect(wrong).toEqual([]);
  });

  it('is there only where somebody can set the value', () => {
    const [on, brightness] = aliasTypeParts(
      ALIAS_TYPES.find((type) => type.id === 'light') as never,
    );
    const [reading] = aliasTypeParts(ALIAS_TYPES.find((type) => type.id === 'sensor') as never);

    if (on === undefined || brightness === undefined || reading === undefined) {
      throw new Error('The types have lost their parts');
    }

    expect(canSet(on, { from: 'entity', entity: 'light.a' as never })).toBe(true);
    expect(canSet(on, { from: 'formula', formula: 'true' })).toBe(false);
    expect(canSet(reading, { from: 'entity', entity: 'sensor.a' as never })).toBe(false);
    expect(canSet(reading, { from: 'stored' })).toBe(true);
  });
});
