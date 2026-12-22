/**
 * Readings in the unit and the decimals a person reads them with.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { HouseUnits, SessionUser } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { applyLanguage } from '@/i18n/language';

import {
  formatChange,
  formatReading,
  formatThreshold,
  houseUnits,
  readingUnit,
  temperatureChange,
  temperatureText,
  type ReadingEntity,
} from './reading-format';

/**
 * A numeric sensor.
 *
 * @param deviceClass - Its class.
 * @param unitOfMeasurement - The unit it is stored in.
 * @param display - What its owner or its integration chose.
 * @returns What its reading is written from.
 */
function sensor(
  deviceClass: string | null,
  unitOfMeasurement: string | null,
  display: Partial<ReadingEntity> = {},
): ReadingEntity {
  return { deviceClass, unitOfMeasurement, ...display };
}

const DATA = sensor('data_size', 'B');
const POWER = sensor('power', 'W');
const CURRENT = sensor('current', 'A');
const TEMPERATURE = sensor('temperature', '°C');

describe('formatReading', () => {
  it.each<[value: number, entity: ReadingEntity, text: string]>([
    // The closest unit of the scale.
    [1_523_846_912, DATA, '1.5 GB'],
    [999_960_000, DATA, '1.0 GB'],
    [960_000_000, DATA, '960.0 MB'],
    [512, DATA, '512 B'],
    [0, DATA, '0 B'],
    [1234, POWER, '1.2 kW'],
    [-1234, POWER, '-1.2 kW'],
    [0.4, POWER, '400 mW'],
    [452, sensor('energy', 'Wh'), '452 Wh'],
    [2.35, CURRENT, '2.35 A'],
    [0.04, CURRENT, '40 mA'],
    [0.0004, CURRENT, '0.4 mA'],
    [0.004, sensor('water', 'm³'), '4.0 L'],
    [101_325, sensor('atmospheric_pressure', 'Pa'), '1,013 hPa'],
    [180_000, sensor('pressure', 'Pa'), '1.80 bar'],
    [10, sensor('wind_speed', 'm/s'), '36.0 km/h'],

    // A temperature always has its decimal, and may be nothing.
    [21, TEMPERATURE, '21.0 °C'],
    [0.04, TEMPERATURE, '0.0 °C'],
    [-0.04, TEMPERATURE, '0.0 °C'],

    // An alias stored in a unit that is not its class's own.
    [1.234, sensor('power', 'kW', { displayUnit: 'W' }), '1,234 W'],

    // What the owner chose, to the letter.
    [1_523_846_912, { ...DATA, displayUnit: 'GB', displayDecimals: 3 }, '1.524 GB'],
    [0.04, { ...CURRENT, displayUnit: 'A' }, '0.04 A'],
    [21, { ...TEMPERATURE, displayDecimals: 0 }, '21 °C'],
    [0.2, { ...TEMPERATURE, displayDecimals: 0 }, '0 °C'],

    // Prices, and readings of no class.
    [0.1342, sensor('monetary', '€/kWh'), '0.1342 €/kWh'],
    [3.5, sensor('monetary', '€'), '3.50 €'],
    [5, sensor(null, null), '5'],
    [42.256, sensor(null, 'lx'), '42.3 lx'],
    [62, sensor(null, '%'), '62%'],
    [850, sensor(null, 'g', { displayPrecision: 1 }), '850.0 g'],

    // The decimals an integration declares do not count where the class has its own.
    [21, { ...TEMPERATURE, displayPrecision: 0 }, '21.0 °C'],
  ])('writes %d as %#: %o', (value, entity, text) => {
    expect(formatReading(value, entity).text).toBe(text);
  });

  it('follows an integration that forces a unit, decimals or both, until the owner chooses', () => {
    const cell = sensor('voltage', 'V', { declaredDisplay: { unit: 'V', decimals: 3 } });

    expect(formatReading(3.3126, cell).text).toBe('3.313 V');
    expect(formatReading(3.3126, { ...cell, displayDecimals: 1 }).text).toBe('3.3 V');

    // Its decimals were said of its unit: in another, the usual ones.
    expect(formatReading(3.3126, { ...cell, displayUnit: 'mV' }).text).toBe('3,313 mV');

    expect(formatReading(1234, { ...POWER, declaredDisplay: { decimals: 2 } }).text).toBe(
      '1.23 kW',
    );
    expect(
      formatReading(100_000, sensor('pressure', 'Pa', { declaredDisplay: { unit: 'psi' } })).text,
    ).toBe('14.5 psi');
  });

  it('takes what is left of a subtraction for nothing', () => {
    expect(formatReading(5.55e-17, POWER).text).toBe('0 mW');
    expect(formatReading(5, { ...DATA, displayUnit: 'GB' }).text).toBe('0.0 GB');
  });

  it('goes back to the closest unit when the one chosen no longer means anything', () => {
    expect(formatReading(1234, { ...POWER, displayUnit: 'kWh' }).text).toBe('1.2 kW');
    expect(formatReading(5, sensor(null, 'W', { displayUnit: 'kW' })).text).toBe('5 W');
  });

  it('writes a stored unit its class does not know as it is', () => {
    expect(formatReading(3, sensor('power', 'hp')).text).toBe('3.0 hp');
  });

  it('keeps a chart in the unit of its largest value', () => {
    const unit = readingUnit(3400, POWER);

    expect([180, 1234, 3400].map((value) => formatReading(value, POWER, unit).text)).toEqual([
      '0.2 kW',
      '1.2 kW',
      '3.4 kW',
    ]);
  });
});

describe('formatThreshold', () => {
  it('converts a number a person set, and keeps its digits', () => {
    expect(formatThreshold(1250, POWER).text).toBe('1.25 kW');
    expect(formatThreshold(2_000_000_000, DATA).text).toBe('2 GB');
    expect(formatThreshold(22, TEMPERATURE).text).toBe('22 °C');
    expect(formatThreshold(1250, { ...POWER, displayDecimals: 0 }).text).toBe('1.25 kW');
  });
});

describe('formatChange', () => {
  it('writes a movement in its own unit, without its sign', () => {
    expect(formatChange(-204, POWER)?.text).toBe('204 W');
    expect(formatChange(0.2, TEMPERATURE)?.text).toBe('0.2 °C');
  });

  it('is nothing when it rounds to nothing', () => {
    expect(formatChange(0.04, TEMPERATURE)).toBeNull();
    expect(formatChange(0, POWER)).toBeNull();
    expect(formatChange(0.0004, CURRENT)).toBeNull();
  });
});

describe('temperatureText', () => {
  it('writes a temperature of the house', () => {
    expect(temperatureText(21.5)).toEqual({ figure: '21.5', unit: '°C', text: '21.5 °C' });
  });
});

/**
 * Signs somebody in, in a house that reads in some units.
 *
 * @param units - The units.
 */
function signInTo(units: HouseUnits | undefined): void {
  const user: Partial<SessionUser> = { houseUnits: units };

  useSession.setState({ user: user as SessionUser });
}

describe('in a house of other units', () => {
  afterEach(() => {
    useSession.setState({ user: undefined });
  });

  it('is metric until the session says otherwise', () => {
    expect(houseUnits()).toEqual({ temperature: 'celsius', system: 'metric' });
    signInTo(undefined);
    expect(houseUnits()).toEqual({ temperature: 'celsius', system: 'metric' });
  });

  it('reads degrees Fahrenheit, a difference apart from a temperature', () => {
    signInTo({ temperature: 'fahrenheit', system: 'metric' });

    expect(formatReading(21, TEMPERATURE).text).toBe('69.8 °F');
    expect(temperatureText(21.5).text).toBe('70.7 °F');
    expect(formatChange(0.5, TEMPERATURE)?.text).toBe('0.9 °F');
    expect(temperatureChange(-0.5)?.text).toBe('0.9 °F');

    // The two choices are apart: this house drives in kilometres.
    expect(formatReading(10, sensor('wind_speed', 'm/s')).text).toBe('36.0 km/h');
  });

  it('reads imperial measures, and what has none of its own as everywhere', () => {
    signInTo({ temperature: 'celsius', system: 'imperial' });

    expect(formatReading(100_000, sensor('atmospheric_pressure', 'Pa')).text).toBe('29.53 inHg');
    expect(formatReading(10, sensor('wind_speed', 'm/s')).text).toBe('22.4 mph');
    expect(formatReading(0.004, sensor('water', 'm³')).text).toBe('1.1 gal');
    expect(formatReading(1234, POWER).text).toBe('1.2 kW');
    expect(formatReading(21, TEMPERATURE).text).toBe('21.0 °C');
  });

  it('forgets a unit fixed under the other system, and keeps one an integration forces', () => {
    signInTo({ temperature: 'celsius', system: 'imperial' });

    const range = sensor('distance', 'm', { displayUnit: 'km' });

    expect(formatReading(1000, range).text).toBe('3,280.8 ft');
    expect(
      formatReading(1000, sensor('distance', 'm', { declaredDisplay: { unit: 'km' } })).text,
    ).toBe('1.0 km');
  });
});

describe('in Italian', () => {
  beforeEach(async () => {
    await applyLanguage('it');
  });

  afterEach(async () => {
    await applyLanguage('en');
  });

  it('uses the comma', () => {
    expect(formatReading(21.4, TEMPERATURE).text).toBe('21,4 °C');
  });
});
