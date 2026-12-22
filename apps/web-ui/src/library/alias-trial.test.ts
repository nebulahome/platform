import { describe, expect, it } from 'vitest';

import type { AliasCase } from '@nebulahome/contracts';

import { failingCases, pythonOf, readTyped, runCase, withSilentCheck } from '@/library/alias-trial';
import { THERMOSTAT, WASHER_CODE } from '@/testing/alias-samples';

describe('trying an alias’s code', () => {
  it('runs a case with only what it pretends', async () => {
    const [windowOpen, coldRoom] = THERMOSTAT.cases;

    if (windowOpen === undefined || coldRoom === undefined) {
      throw new Error('The sample has lost its cases');
    }

    expect((await runCase(THERMOSTAT.code, windowOpen, {})).isPassing).toBe(true);

    const wrong: AliasCase = { ...coldRoom, expected: 'idle' };

    expect(await failingCases(THERMOSTAT.code, [windowOpen, wrong], {})).toEqual([
      {
        id: coldRoom.id,
        name: coldRoom.name,
        isPassing: false,
        message: 'expected "idle", got "heating"',
      },
    ]);
    expect((await runCase('def action(:', windowOpen, {})).isPassing).toBe(false);
  });

  it('writes and reads values as Python does', () => {
    expect([true, null, 'heat', 21].map(pythonOf)).toEqual(['True', 'None', '"heat"', '21']);
    expect(['True', 'None', '21.5', 'heat'].map(readTyped)).toEqual([true, null, 21.5, 'heat']);
  });

  it('puts the check for a silent device under the line that reads it', () => {
    const code = withSilentCheck(WASHER_CODE, 'sensor.washing_machine_plug_power');

    expect(code).toContain(
      [
        '    power = sensor.washing_machine_plug_power',
        '    if power is None:',
        '        return None',
      ].join('\n'),
    );
    expect(withSilentCheck(WASHER_CODE, 'sensor.other')).toBeNull();
  });
});
