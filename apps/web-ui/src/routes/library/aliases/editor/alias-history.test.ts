/**
 * What happened to an alias: told by the value, not by how it is rounded, and by who asked for it.
 */
import { describe, expect, it } from 'vitest';

import type { AliasActionRun, AliasChange, StateHistoryPoint } from '@nebulahome/contracts';

import { aliasDefs } from '@/library/alias-model';
import {
  setupWords,
  startWords,
  valueEntries,
} from '@/routes/library/aliases/editor/alias-history';

const WATTS = { deviceClass: 'power', unitOfMeasurement: 'W' };

/**
 * The alias's state at a moment.
 *
 * @param value - Its number.
 * @param minute - When.
 * @param type - What caused it.
 * @returns The change.
 */
function point(value: number, minute: number, type = 'device'): StateHistoryPoint {
  const change = {
    time: new Date(Date.UTC(2026, 11, 22, 12, minute)),
    state: { sensor_numeric: { value } },
    isAvailable: true,
    context: { type },
  };

  return change as unknown as StateHistoryPoint;
}

describe('the history of an alias', () => {
  it('keeps a change its reading would round away, and drops one of a thousandth', () => {
    const defs = aliasDefs('sensor').filter((def) => def.key === 'value');
    const entries = valueEntries(
      [point(1234, 0), point(1249, 1), point(1249.001, 2), point(1300, 3, 'user')],
      defs,
      WATTS,
      () => 'Someone',
    );

    expect(entries.map((entry) => [entry.change, entry.isAsked])).toEqual([
      ['1.234 kW → 1.249 kW', false],
      ['1.249 kW → 1.3 kW', true],
    ]);
  });

  it('says a change of the setup by what it touched', () => {
    const change = (path: string): AliasChange => ({ sign: '~', path, before: 1, after: 3 });

    expect(setupWords([], 'create')).toBe('Created');
    expect(setupWords([change('parts.on.rule')], 'update')).toBe('parts.on.rule');
    expect(setupWords([change('code')], 'update')).toBe('3 lines changed');
    expect(setupWords([change('name'), change('icon')], 'update')).toBe('2 changes');
  });

  it('says what started a run: what was asked, or how the value moved', () => {
    const [value] = aliasDefs('sensor');
    const run = (when: AliasActionRun['when']): AliasActionRun => ({
      id: '1',
      aliasId: '2',
      origin: { type: 'user', id: null, name: null },
      finishedAt: null,
      part: 'value',
      actionId: 'a',
      time: new Date(),
      when,
      result: 'success',
      durationMs: 1,
      trace: [],
      error: null,
    });

    expect(
      startWords(run({ kind: 'command', command: { command: 'turn_on' } }), value, WATTS),
    ).toBe('It is turned on');
    expect(startWords(run({ kind: 'change', from: 900, to: 1200 }), value, WATTS)).toBe(
      '900 W → 1.2 kW',
    );
  });
});
