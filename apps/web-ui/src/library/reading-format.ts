/**
 * How a numeric reading is written: in which unit, with how many decimals.
 *
 * What is stored stays as it is - 1523846912 B - and what a person reads is the closest unit of its
 * scale: 1.5 GB. Everything that shows a reading asks here, so an entity reads the same on a card,
 * in a row, under a chart and in an automation's title. Three things decide, the first that has
 * a word winning: the owner, on the entity; its integration or package, where the usual way would
 * mislead; the catalogue of classes (`sensor-classes.json`), for everything else.
 *
 * What a person types or sends is not a reading, and is never converted.
 */
import {
  displayUnitsOf,
  findSensorUnit,
  fromCanonical,
  getSensorClass,
  shownUnitsOf,
  toCanonical,
  type EntityView,
  type HouseUnits,
  type SensorClass,
} from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { numberFormat } from '@/i18n/formatters';

/** What the way a reading is written depends on. */
export type ReadingEntity = Pick<EntityView, 'unitOfMeasurement' | 'deviceClass'> &
  Partial<
    Pick<EntityView, 'displayPrecision' | 'displayUnit' | 'displayDecimals' | 'declaredDisplay'>
  >;

/** A reading, written. */
export type ReadingText = {
  /** The number, in the reader's language: "1.5". */
  readonly figure: string;

  /** Its unit: "GB"; null when it has none. */
  readonly unit: string | null;

  /** Both: "1.5 GB", "62%". */
  readonly text: string;
};

/** How many decimals a unit is written with. */
type Decimals = {
  readonly count: number;

  /** Whether someone asked for just that many: a small value may then read 0. */
  readonly isChosen: boolean;

  /** Whether zeros fill them: "21.0", but a plain count reads "5". */
  readonly isPadded: boolean;
};

/** The most decimals a reading is written with. */
const MOST_DECIMALS = 6;

/** A price of a kilowatt-hour, which two decimals would flatten. */
const PRICE_PER_KWH = /\/\s*k?Wh$/u;

/** A temperature kept in the unit the platform keeps temperatures in: a thermostat's. */
export const CELSIUS: ReadingEntity = { deviceClass: 'temperature', unitOfMeasurement: '°C' };

/** The units of a house that has not said, or before anybody is signed in. */
const METRIC: HouseUnits = { temperature: 'celsius', system: 'metric' };

/**
 * The units the house reads in, which come with whoever is signed in: the settings themselves are
 * not everyone's to read.
 *
 * @returns Its temperature unit and its system of units.
 */
export function houseUnits(): HouseUnits {
  return useSession.getState().user?.houseUnits ?? METRIC;
}

/**
 * The unit a reading is stored in.
 *
 * @param entity - The entity.
 * @returns The unit, or null when it has none.
 */
export function storedUnitOf(entity: ReadingEntity): string | null {
  const unit = entity.unitOfMeasurement ?? getSensorClass(entity.deviceClass)?.canonicalUnit;

  return unit === undefined || unit === '' ? null : unit;
}

/**
 * Converts a stored reading into another unit of its class.
 *
 * Through the class's canonical unit: an alias may be stored in kW.
 *
 * @param value - The stored number.
 * @param entity - The entity.
 * @param unit - The unit wanted.
 * @returns The number in that unit, or undefined when it does not convert.
 */
function converted(value: number, entity: ReadingEntity, unit: string | null): number | undefined {
  const stored = storedUnitOf(entity);

  if (unit === stored) {
    return value;
  }

  if (unit === null || entity.deviceClass === null) {
    return undefined;
  }

  const canonical = toCanonical(entity.deviceClass, value, stored ?? '');

  return canonical === undefined ? undefined : fromCanonical(entity.deviceClass, canonical, unit);
}

/**
 * How many decimals a reading is written with in a unit.
 *
 * @param entity - The entity.
 * @param unit - The unit it is written in.
 * @returns The decimals, and how strictly.
 */
function decimalsOf(entity: ReadingEntity, unit: string | null): Decimals {
  const declared = entity.declaredDisplay;
  const isDeclaredUnit = declared?.unit === undefined || declared.unit === unit;
  const chosen = entity.displayDecimals ?? (isDeclaredUnit ? declared?.decimals : undefined);

  if (chosen !== undefined) {
    return { count: chosen, isChosen: true, isPadded: true };
  }

  const entry = getSensorClass(entity.deviceClass);

  if (entry?.id === 'monetary') {
    return {
      count: PRICE_PER_KWH.test(unit ?? '') ? 4 : 2,
      isChosen: false,
      isPadded: true,
    };
  }

  const usual =
    (entry === undefined ? undefined : findSensorUnit(entry, unit ?? '')?.decimals) ??
    entry?.decimals ??
    entity.displayPrecision ??
    undefined;

  return { count: usual ?? 1, isChosen: false, isPadded: usual !== undefined };
}

/**
 * The unit of a scale closest to a value: the largest it fills at least one of.
 *
 * @param value - The stored number.
 * @param entity - The entity.
 * @param entry - Its class.
 * @param units - The units to choose among, smallest first.
 * @returns The unit.
 */
function closestUnit(
  value: number,
  entity: ReadingEntity,
  entry: SensorClass,
  units: readonly [string, ...string[]],
): string {
  const magnitude = Math.abs(toCanonical(entry.id, value, storedUnitOf(entity) ?? '') ?? 0);

  if (magnitude === 0) {
    return units.find((unit) => unit === entry.canonicalUnit) ?? units[0];
  }

  /**
   * How much of the class's canonical unit one of a unit is.
   *
   * @param unit - The unit.
   * @returns Its scale.
   */
  const scaleOf = (unit: string): number => findSensorUnit(entry, unit)?.scale ?? 1;
  const at = Math.max(
    0,
    units.findLastIndex((unit) => magnitude >= scaleOf(unit)),
  );
  const unit = units[at] ?? units[0];
  const next = units[at + 1];

  // Rounded first, so 999.96 MB reads 1.0 GB rather than 1,000.0 MB.
  const rounded = Number((magnitude / scaleOf(unit)).toFixed(decimalsOf(entity, unit).count));

  return next !== undefined && rounded * scaleOf(unit) >= scaleOf(next) ? next : unit;
}

/**
 * The unit a reading is written in.
 *
 * Asked once for the largest value of a chart or a list, and handed to {@link formatReading} for
 * each of the others, it keeps them all in one unit.
 *
 * @param value - The stored number.
 * @param entity - The entity.
 * @returns The unit, or null when it has none.
 */
export function readingUnit(value: number, entity: ReadingEntity): string | null {
  const stored = storedUnitOf(entity);
  const entry = getSensorClass(entity.deviceClass);

  if (entry === undefined || toCanonical(entry.id, 1, stored ?? '') === undefined) {
    return stored;
  }

  const house = houseUnits();

  // A unit fixed under another system, or another class, is no longer one of the choices.
  if (
    entity.displayUnit != null &&
    displayUnitsOf(entry.id, stored, house.system).includes(entity.displayUnit)
  ) {
    return entity.displayUnit;
  }

  const declared = entity.declaredDisplay?.unit;

  if (declared !== undefined && fromCanonical(entry.id, 1, declared) !== undefined) {
    return declared;
  }

  if (entry.id === 'temperature' || entry.id === 'temperature_delta') {
    return house.temperature === 'fahrenheit' ? '°F' : '°C';
  }

  const [first, ...others] = shownUnitsOf(entry, house.system);

  if (first === undefined) {
    return stored;
  }

  return others.length === 0 ? first : closestUnit(value, entity, entry, [first, ...others]);
}

/**
 * Puts a figure and its unit together, close up for a percentage.
 *
 * @param figure - The figure, written.
 * @param unit - Its unit, or null.
 * @returns The reading.
 */
function withUnit(figure: string, unit: string | null): ReadingText {
  return {
    figure,
    unit,
    text: unit === null ? figure : unit === '%' ? `${figure}%` : `${figure} ${unit}`,
  };
}

/**
 * Writes a number already in its unit.
 *
 * @param value - The number.
 * @param entity - The entity.
 * @param unit - The unit it is in.
 * @returns The reading.
 */
function written(value: number, entity: ReadingEntity, unit: string | null): ReadingText {
  const { count, isChosen, isPadded } = decimalsOf(entity, unit);
  const entry = getSensorClass(entity.deviceClass);

  // Something never reads as nothing: 0.0004 A is 0.4 mA. A temperature has no such floor - its
  // zero is a point on the scale - so 0.04 °C is 0.0 °C.
  const hasFloor = entry === undefined || findSensorUnit(entry, unit ?? '')?.convert === undefined;
  const isLost = !isChosen && hasFloor && value !== 0 && Number(value.toFixed(count)) === 0;
  const needed = isLost ? Math.ceil(-Math.log10(Math.abs(value))) : count;
  // Past the sixth place it is nothing after all: what is left of 0.3 - 0.2 - 0.1.
  const decimals = needed > MOST_DECIMALS ? count : needed;
  const figure = numberFormat({
    minimumFractionDigits: isPadded ? decimals : 0,
    maximumFractionDigits: decimals,
    // -0.04 °C is "0.0", not "-0.0".
    signDisplay: 'negative',
  }).format(value);

  return withUnit(figure, unit);
}

/**
 * Writes a reading.
 *
 * @param value - The stored number.
 * @param entity - The entity.
 * @param unit - The unit to write it in; the one it reads best in by default.
 * @returns "1.5", "GB" and "1.5 GB".
 */
export function formatReading(
  value: number,
  entity: ReadingEntity,
  unit: string | null = readingUnit(value, entity),
): ReadingText {
  const shown = converted(value, entity, unit);

  return shown === undefined
    ? written(value, entity, storedUnitOf(entity))
    : written(shown, entity, unit);
}

/**
 * Writes a number a person sets: as the entity takes it, never converted.
 *
 * @param value - The number.
 * @param entity - The entity.
 * @returns "16 A", "87%".
 */
export function formatSetting(value: number, entity: ReadingEntity): ReadingText {
  const figure = numberFormat({ maximumFractionDigits: 2 }).format(value);

  return withUnit(figure, storedUnitOf(entity));
}

/**
 * Writes a number a person set to compare a reading with: in the unit the reading is read in, and
 * to the digit, because a threshold of 1250 W is 1.25 kW and not 1.3.
 *
 * @param value - The number, as the entity stores it.
 * @param entity - The entity.
 * @param unit - The unit to write it in; the one it reads best in by default.
 * @returns "1.25 kW", "2 GB".
 */
export function formatThreshold(
  value: number,
  entity: ReadingEntity,
  unit: string | null = readingUnit(value, entity),
): ReadingText {
  const shown = converted(value, entity, unit);

  return withUnit(
    numberFormat({ maximumFractionDigits: MOST_DECIMALS }).format(shown ?? value),
    shown === undefined ? storedUnitOf(entity) : unit,
  );
}

/**
 * Writes how far a number a person sets moved: in its own unit, as the number is.
 *
 * @param change - The difference, whatever its sign.
 * @param entity - The entity.
 * @returns It without its sign; null when it rounds to nothing.
 */
export function settingChange(change: number, entity: ReadingEntity): ReadingText | null {
  const size = Math.abs(change);

  return Number(size.toFixed(2)) === 0 ? null : formatSetting(size, entity);
}

/**
 * Writes how far a reading moved.
 *
 * @param change - The difference between two stored numbers, whatever its sign.
 * @param entity - The entity.
 * @returns The movement without its sign, in the unit it reads best in; null when it rounds to
 * nothing.
 */
export function formatChange(change: number, entity: ReadingEntity): ReadingText | null {
  const moved: ReadingEntity =
    entity.deviceClass === 'temperature' ? { ...entity, deviceClass: 'temperature_delta' } : entity;
  const size = Math.abs(change);
  const unit = readingUnit(size, moved);
  const shown = converted(size, moved, unit) ?? size;

  return Number(shown.toFixed(decimalsOf(moved, unit).count)) === 0
    ? null
    : written(shown, moved, unit);
}

/**
 * Writes a temperature kept in °C that is not an entity's own reading: a thermostat's room and
 * target, a room's average, the end of a dial.
 *
 * Only what is written: a control that moves a target still moves it, and sends it, in °C and in
 * the device's own steps.
 *
 * @param celsius - The temperature.
 * @returns "21.5" and "°C", or "70.7" and "°F".
 */
export function temperatureText(celsius: number): ReadingText {
  return formatReading(celsius, CELSIUS);
}

/**
 * Writes how far a temperature moved, or the step a target moves by: 0.5 °C is 0.9 °F, not 32.9.
 *
 * @param celsius - The difference, whatever its sign.
 * @returns It without its sign; null when it rounds to nothing.
 */
export function temperatureChange(celsius: number): ReadingText | null {
  return formatChange(celsius, CELSIUS);
}
