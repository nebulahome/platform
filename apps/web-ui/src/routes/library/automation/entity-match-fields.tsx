/**
 * The Entity block's fields, for a trigger and for a condition alike: the entity first, then
 * what fits it.
 *
 * Two kinds each, as the boards draw them: Entity state matches the entity's states, in its own
 * words; Numeric threshold (Numeric, for a condition) compares its number - a temperature, a
 * light's level, a blind's position. Both are the format's `entity` block, the change or match
 * saying which.
 */

import { type EntityView } from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import {
  CELSIUS,
  formatReading,
  formatThreshold,
  type ReadingEntity,
} from '@/library/reading-format';

/** An entity's number: what it is called, and its unit. */
export type EntityReading = {
  readonly label: string;
  readonly unit: string | null;

  /** What the number is written from, where it is a reading and not a share or a setting. */
  readonly readAs?: ReadingEntity;
};

/**
 * The number an entity can be compared by, in the order the engine reads one
 * (`numericReadingOf` in the contracts).
 *
 * @param entity - The entity.
 * @returns What its number is called and its unit, or null when it has none.
 */
export function readingOf(entity: EntityView | undefined): EntityReading | null {
  /**
   * Whether the entity declares a capability.
   *
   * @param capability - The capability.
   * @returns True when it does.
   */
  const has = (capability: string): boolean =>
    entity?.capabilities.some((entry) => entry.capability === capability) ?? false;

  if (entity === undefined) {
    return null;
  }

  if (has('sensor_numeric') || has('number')) {
    return {
      label: translate('automation.entityMatchFields.value', 'Value'),
      unit: entity.unitOfMeasurement ?? null,
      ...(has('sensor_numeric') ? { readAs: entity } : {}),
    };
  }

  if (has('level')) {
    return { label: translate('automation.entityMatchFields.level', 'Level'), unit: '%' };
  }

  if (has('cover')) {
    return { label: translate('automation.entityMatchFields.position', 'Position'), unit: '%' };
  }

  if (has('thermostat')) {
    return {
      label: translate('automation.entityMatchFields.temperature', 'Temperature'),
      // Compared, and typed, in the degrees it is kept in, whatever the house reads in.
      unit: '°C',
      readAs: CELSIUS,
    };
  }

  return has('media_player')
    ? { label: translate('automation.entityMatchFields.volume', 'Volume'), unit: '%' }
    : null;
}

/**
 * Writes a number of an entity as the house reads it.
 *
 * @param value - The number, as the entity stores it.
 * @param entity - The entity.
 * @param unit - The unit to write a reading in, to keep several alike; its own by default.
 * @param write - How a reading is written.
 * @returns "1.3 kW", "21.5 °C", "60 %".
 */
function numberText(
  value: number,
  entity: EntityView | undefined,
  unit: string | null | undefined,
  write: typeof formatReading,
): string {
  const reading = readingOf(entity);

  return reading?.readAs === undefined
    ? `${String(Math.round(value * 1000) / 1000)} ${reading?.unit ?? ''}`.trim()
    : write(value, reading.readAs, unit).text;
}

/**
 * What an entity reads, as the house reads it.
 *
 * @param value - The number, as the entity stores it.
 * @param entity - The entity.
 * @param unit - The unit to write it in, to keep several alike; its own by default.
 * @returns "1.3 kW", "21.5 °C", "60 %".
 */
export function readingText(
  value: number,
  entity: EntityView | undefined,
  unit?: string | null,
): string {
  return numberText(value, entity, unit, formatReading);
}

/**
 * What an entity is compared with, as the house reads it and to the digit it was typed with.
 *
 * @param value - The number, as the entity stores it.
 * @param entity - The entity.
 * @param unit - The unit to write it in, to keep several alike; its own by default.
 * @returns "1.25 kW", "22 °C", "60 %".
 */
export function thresholdText(
  value: number,
  entity: EntityView | undefined,
  unit?: string | null,
): string {
  return numberText(value, entity, unit, formatThreshold);
}
