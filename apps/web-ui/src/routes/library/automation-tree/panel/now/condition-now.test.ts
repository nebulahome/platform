import { describe, expect, it } from 'vitest';

import { entityIdSchema, type CapabilityState, type ConditionNode } from '@nebulahome/contracts';

import {
  allHold,
  clockOf,
  conditionHolds,
  type HouseNow,
} from '@/routes/library/automation-tree/panel/now/condition-now';

/** Thursday 17 December 2026, 18:42 in Rome. */
const NOW = new Date('2026-12-17T17:42:00Z');

/** What each entity reads. */
const STATES: Readonly<Record<string, CapabilityState>> = {
  'binary_sensor.door': { sensor_binary: { value: true } } as unknown as CapabilityState,
  'sensor.lux': { sensor_numeric: { value: 32 } },
  'sensor.lux_high': { sensor_numeric: { value: 80 } },
};

/** The house, at NOW. */
const HOUSE: HouseNow = {
  stateOf: (entityId) => STATES[entityId],
  membersOf: (target) => {
    if (target.kind === 'entity') {
      return [{ entityId: target.entityId }];
    }

    if (target.kind === 'entities') {
      return target.entityIds.map((entityId) => ({ entityId }));
    }

    return [];
  },
  now: NOW,
  timeZone: 'Europe/Rome',
  position: null,
};

/**
 * Checks a condition against the house.
 *
 * @param condition - The condition.
 * @returns Its answer.
 */
const holds = (condition: object): boolean | null =>
  conditionHolds(condition as ConditionNode, HOUSE);

describe('whether a condition holds now', () => {
  it('reads the clock in the house zone', () => {
    expect(clockOf(NOW, 'Europe/Rome')).toEqual({ day: 'thursday', minutes: 18 * 60 + 42 });
  });

  it('checks numbers, and turns the answer round for NOT', () => {
    const below = {
      type: 'entity',
      target: { kind: 'entity', entityId: entityIdSchema.parse('sensor.lux') },
      members: 'all',
      match: { kind: 'numeric', operator: 'lt', value: 50 },
    };

    expect(holds(below)).toBe(true);
    expect(holds({ ...below, isNot: true })).toBe(false);
  });

  it('cannot tell without a reading', () => {
    expect(
      holds({
        type: 'entity',
        target: { kind: 'entity', entityId: entityIdSchema.parse('sensor.none') },
        members: 'all',
        match: { kind: 'numeric', operator: 'lt', value: 1 },
      }),
    ).toBeNull();
  });

  it('evaluates group targets with all and any semantics', () => {
    const target = {
      kind: 'entities',
      entityIds: [entityIdSchema.parse('sensor.lux'), entityIdSchema.parse('sensor.lux_high')],
      domain: 'sensor',
    };

    expect(
      holds({
        type: 'entity',
        target,
        members: 'all',
        match: { kind: 'numeric', operator: 'lt', value: 50 },
      }),
    ).toBe(false);
    expect(
      holds({
        type: 'entity',
        target,
        members: 'any',
        match: { kind: 'numeric', operator: 'lt', value: 50 },
      }),
    ).toBe(true);
    expect(
      holds({
        type: 'entity',
        target: { kind: 'area', areaKey: 'empty_room', domain: 'sensor', exclude: [] },
        members: 'all',
        match: { kind: 'numeric', operator: 'lt', value: 50 },
      }),
    ).toBe(false);
  });

  it('checks a window that crosses midnight and the days', () => {
    expect(holds({ type: 'time', from: '17:00', to: '23:30' })).toBe(true);
    expect(holds({ type: 'time', from: '22:00', to: '06:00' })).toBe(false);
    expect(holds({ type: 'time', days: ['monday'] })).toBe(false);
    expect(holds({ type: 'time', from: '17:00', days: ['thursday'] })).toBe(true);
  });

  it('cannot tell the sun without the house position', () => {
    expect(holds({ type: 'sun', phase: 'night' })).toBeNull();
  });

  it('evaluates an expression over the readings', () => {
    expect(
      holds({ type: 'expression', expression: 'lux < 50', variables: { lux: 'sensor.lux' } }),
    ).toBe(true);
  });

  it('combines a group: one false is enough for All of, one true for Any of', () => {
    const unknown = { type: 'sun', phase: 'night' };
    const no = { type: 'time', days: ['monday'] };
    const yes = { type: 'time', days: ['thursday'] };

    expect(holds({ type: 'and', conditions: [unknown, no] })).toBe(false);
    expect(holds({ type: 'and', conditions: [unknown, yes] })).toBeNull();
    expect(holds({ type: 'or', conditions: [unknown, yes] })).toBe(true);
    expect(allHold([], HOUSE)).toBe(true);
  });
});
