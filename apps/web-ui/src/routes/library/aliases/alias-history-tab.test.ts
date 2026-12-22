/**
 * An alias's changes, one row each: told by the value, not by how it is rounded.
 */
import { describe, expect, it } from 'vitest';

import type { StateHistoryPoint } from '@nebulahome/contracts';

import { aliasDefs } from '@/library/alias-model';
import { valueRows } from '@/routes/library/aliases/alias-history-tab';

/**
 * The alias's state at a moment.
 *
 * @param value - Its number.
 * @param minute - When.
 * @returns The change.
 */
function point(value: number, minute: number): StateHistoryPoint {
  const change: Partial<StateHistoryPoint> = {
    time: new Date(Date.UTC(2026, 11, 22, 12, minute)),
    state: { sensor_numeric: { value } },
    isAvailable: true,
  };

  return change as StateHistoryPoint;
}

describe('valueRows', () => {
  it('keeps a change its reading would round away, and drops one of a thousandth', () => {
    const defs = aliasDefs('sensor').filter((def) => def.key === 'value');
    const rows = valueRows(
      [point(1234, 0), point(1249, 1), point(1249.001, 2)],
      defs,
      { deviceClass: 'power', unitOfMeasurement: 'W' },
      () => 'Someone',
    );

    expect(rows.map((row) => 'change' in row && row.change)).toEqual(['1.234 kW → 1.249 kW']);
  });
});
