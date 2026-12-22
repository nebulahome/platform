/**
 * What an automation says of a number: the threshold as it was set, the reading as it is read
 * everywhere, and both in one unit on the bar.
 */
import { afterEach, describe, expect, it } from 'vitest';

import type { EntityView, SessionUser } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  readingOf,
  readingText,
  thresholdText,
} from '@/routes/library/automation/entity-match-fields';
import { readingBarOf } from '@/routes/library/automation-tree/panel/now/reading-scale';
import { anEntity } from '@/testing/fixtures';

/**
 * A numeric sensor.
 *
 * @param deviceClass - Its class.
 * @param unitOfMeasurement - The unit it is stored in.
 * @returns The entity.
 */
function sensor(deviceClass: string, unitOfMeasurement: string): EntityView {
  return anEntity({
    entityId: 'sensor.lab',
    capabilities: [{ capability: 'sensor_numeric', params: {} }],
    deviceClass,
    unitOfMeasurement,
  });
}

const POWER = sensor('power', 'W');
const THERMOSTAT = anEntity({
  entityId: 'climate.hall',
  capabilities: [{ capability: 'thermostat', params: {} }],
});

/** A mower's cutting direction: degrees that are no temperature. */
const ANGLE = anEntity({
  entityId: 'number.cut_direction',
  capabilities: [{ capability: 'number', params: { min: 0, max: 180, step: 1 } }],
  unitOfMeasurement: '°',
});

afterEach(() => {
  useSession.setState({ user: undefined });
});

/** Signs somebody in, in a house that reads degrees Fahrenheit. */
function inFahrenheit(): void {
  const user: Partial<SessionUser> = {
    houseUnits: { temperature: 'fahrenheit', system: 'imperial' },
  };

  useSession.setState({ user: user as SessionUser });
}

describe('a threshold in words', () => {
  it('keeps every digit it was set with, where a reading is rounded', () => {
    expect(thresholdText(1250, POWER)).toBe('1.25 kW');
    expect(thresholdText(2000, POWER)).toBe('2 kW');
    expect(readingText(1260, POWER)).toBe('1.3 kW');
    expect(thresholdText(0.1342, sensor('monetary', '€/kWh'))).toBe('0.1342 €/kWh');
  });

  it('is in the degrees of the house, and typed in Celsius', () => {
    inFahrenheit();

    expect(thresholdText(22, THERMOSTAT)).toBe('71.6 °F');
    expect(readingText(21, THERMOSTAT)).toBe('69.8 °F');
    expect(readingOf(THERMOSTAT)?.unit).toBe('°C');
  });

  it('never takes an angle for a temperature', () => {
    inFahrenheit();

    expect(thresholdText(45, ANGLE)).toBe('45 °');
    expect(readingText(45, ANGLE)).toBe('45 °');
  });
});

describe('the bar of a threshold', () => {
  it('says the line, the reading and its ends in one unit', () => {
    const bar = readingBarOf(POWER, 'gt', 1250, 1260);

    expect(bar.label).toBe('Reads 1.3 kW; threshold is 1.25 kW');
    expect(bar.line).toEqual({ at: 1250, text: '1.25 kW' });
    expect(bar.ends).toEqual(['0 kW', '2 kW']);

    // The places on it stay in the stored number.
    expect([bar.min, bar.max, bar.reading]).toEqual([0, 2000, 1260]);
  });

  it('rounds nothing away before it converts', () => {
    expect(readingBarOf(sensor('water', 'm³'), 'gt', 0.0042, null).line?.text).toBe('4.2 L');
    expect(readingBarOf(sensor('monetary', '€/kWh'), 'gt', 0.1342, null).line?.text).toBe(
      '0.1342 €/kWh',
    );
  });
});
