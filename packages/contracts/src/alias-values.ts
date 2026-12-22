/**
 * What a value of an alias is, read from the entities it follows: worked out here so the engine and
 * the interface, which says what a new alias would be, cannot disagree.
 */
import { aliasScalarFromState } from './alias-expression.js';
import type { AliasPartDef, AliasRule } from './alias-types.js';
import type { CapabilityState } from './capabilities.js';
import type { JsonObject } from './json.js';

/** A part's value while it is worked out. */
export type AliasValue =
  | number
  | boolean
  | string
  | null
  | { readonly hue: number; readonly saturation: number }
  | readonly unknown[]
  | JsonObject;

/**
 * What a part reads from one entity: the same field when the entity has the part's capability, or
 * its one reading (a sensor's value) when the part's kind can take it.
 *
 * @param def - The part.
 * @param state - The entity's capability states.
 * @returns The value, or undefined when the entity says nothing that fits.
 */
export function readAliasPart(
  def: AliasPartDef,
  state: CapabilityState | undefined,
): AliasValue | undefined {
  if (state === undefined) {
    return undefined;
  }

  const own = (state as Record<string, unknown>)[def.capability] as
    Record<string, unknown> | undefined;

  if (own !== undefined) {
    if (def.kind === 'color') {
      return typeof own['hue'] === 'number' && typeof own['saturation'] === 'number'
        ? { hue: own['hue'], saturation: own['saturation'] }
        : undefined;
    }

    if (def.kind === 'picture' && def.fields.length === 0) {
      return own as JsonObject;
    }

    if (def.fields.length === 0) {
      return null;
    }

    const value = own[def.fields[0] ?? ''];

    return value === undefined ? undefined : (value as AliasValue);
  }

  // Another kind of entity: its one reading, when it is what the part takes.
  const scalar = aliasScalarFromState(state);

  switch (def.kind) {
    case 'number':
      return typeof scalar === 'number' ? scalar : undefined;
    case 'boolean':
      return typeof scalar === 'boolean' ? scalar : undefined;
    case 'text':
      return scalar === undefined ? undefined : String(scalar);
    case 'enum':
      return typeof scalar === 'string' ? scalar : undefined;
    default:
      return undefined;
  }
}

/**
 * Several entities' values made one by a rule.
 *
 * @param rule - How.
 * @param values - The values that are there (missing ones already left out).
 * @returns The value, or undefined when there is none to make it from.
 */
export function combineAliasValues(
  rule: AliasRule,
  values: readonly AliasValue[],
): AliasValue | undefined {
  if (values.length === 0) {
    return undefined;
  }

  const numbers = values.filter((value): value is number => typeof value === 'number');
  const booleans = values.filter((value): value is boolean => typeof value === 'boolean');

  switch (rule) {
    case 'any':
      return booleans.some(Boolean);
    case 'all':
      return booleans.length > 0 && booleans.every(Boolean);
    case 'average':
      return numbers.length === 0 ? undefined : numbers.reduce((a, b) => a + b, 0) / numbers.length;
    case 'min':
      return numbers.length === 0 ? undefined : Math.min(...numbers);
    case 'max':
      return numbers.length === 0 ? undefined : Math.max(...numbers);
    case 'sum':
      return numbers.length === 0 ? undefined : numbers.reduce((a, b) => a + b, 0);
    case 'first':
      return values[0];
  }
}
