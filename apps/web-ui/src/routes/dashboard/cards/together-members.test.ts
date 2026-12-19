import { describe, expect, it } from 'vitest';

import {
  entityIdSchema,
  membersOf,
  targetHouseOf,
  type StateHistoryPoint,
} from '@nebulahome/contracts';

import { groupDay, rowsOf, spreadOf } from '@/routes/dashboard/cards/together-members';

const HOUSE = targetHouseOf(
  [
    {
      entityId: 'light.island',
      domain: 'light',
      areaKey: 'kitchen',
      tagKeys: ['evening'],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: 'light.pantry',
      domain: 'light',
      areaKey: 'kitchen',
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: 'light.fridge',
      domain: 'light',
      areaKey: 'kitchen',
      tagKeys: [],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: 'light.hall',
      domain: 'light',
      areaKey: 'hallway',
      tagKeys: ['evening'],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: 'light.off',
      domain: 'light',
      areaKey: 'kitchen',
      tagKeys: [],
      isEnabled: false,
      isHidden: false,
      isLinked: false,
    },
    {
      entityId: 'light.secret',
      domain: 'light',
      areaKey: 'kitchen',
      tagKeys: [],
      isEnabled: true,
      isHidden: true,
      isLinked: false,
    },
    {
      entityId: 'switch.kettle',
      domain: 'switch',
      areaKey: 'kitchen',
      tagKeys: ['evening'],
      isEnabled: true,
      isHidden: false,
      isLinked: false,
    },
  ],
  [
    { key: 'home', parentKey: null },
    { key: 'ground_floor', parentKey: 'home' },
    { key: 'kitchen', parentKey: 'ground_floor' },
    { key: 'hallway', parentKey: 'ground_floor' },
  ],
  ['evening'],
);

describe('membersOf (together cards)', () => {
  it('takes every enabled visible light of an area except excluded ids', () => {
    expect(
      membersOf(
        {
          kind: 'area',
          areaKey: 'kitchen',
          domain: 'light',
          exclude: [entityIdSchema.parse('light.fridge')],
        },
        HOUSE,
      ),
    ).toEqual(['light.island', 'light.pantry']);
  });

  it('includes descendant rooms for floors and the whole house', () => {
    expect(
      membersOf({ kind: 'area', areaKey: 'ground_floor', domain: 'light', exclude: [] }, HOUSE),
    ).toEqual(['light.hall', 'light.island', 'light.pantry', 'light.fridge'].sort());
    expect(
      membersOf({ kind: 'area', areaKey: 'home', domain: 'light', exclude: [] }, HOUSE),
    ).toHaveLength(4);
  });

  it('resolves tag targets narrowed by domain', () => {
    expect(
      membersOf({ kind: 'tag', tagKey: 'evening', domain: 'light', exclude: [] }, HOUSE),
    ).toEqual(['light.hall', 'light.island']);
  });

  it('keeps explicit list order and drops missing or wrong-domain ids', () => {
    expect(
      membersOf(
        {
          kind: 'entities',
          domain: 'light',
          entityIds: ['light.hall', 'light.gone', 'light.island', 'switch.kettle'].map((id) =>
            entityIdSchema.parse(id),
          ),
        },
        HOUSE,
      ),
    ).toEqual(['light.hall', 'light.island']);
  });
});

describe('spreadOf', () => {
  it('gives the lowest, the highest and the average', () => {
    expect(spreadOf([20.1, 21.4, 20.9])).toEqual({ min: 20.1, max: 21.4, average: 20.8 });
    expect(spreadOf([])).toBeNull();
  });
});

describe('rowsOf', () => {
  it('turns the last row into the rest when there are more than rows', () => {
    expect(rowsOf([1, 2, 3], 5)).toEqual({ shown: [1, 2, 3], more: 0 });
    expect(rowsOf([1, 2, 3, 4, 5, 6, 7], 5)).toEqual({ shown: [1, 2, 3, 4], more: 3 });
  });
});

describe('groupDay', () => {
  const NOW = new Date(2026, 10, 17, 14, 0).getTime();
  const HOUR = 3_600_000;

  /**
   * A day with the entity on between two times.
   *
   * @param from - Hours ago it went on.
   * @param to - Hours ago it went off.
   * @returns The member's day.
   */
  function onBetween(from: number, to: number) {
    const point = (hoursAgo: number, isOn: boolean): StateHistoryPoint => ({
      time: new Date(NOW - hoursAgo * HOUR),
      entityId: entityIdSchema.parse('light.island'),
      state: { on_off: { isOn } },
      previousState: { on_off: { isOn: !isOn } },
      attributes: {},
      isAvailable: true,
      source: 'sample',
    });

    return {
      history: {
        window: { from: NOW - 24 * HOUR, to: NOW },
        points: [point(from, true), point(to, false)],
      },
      state: { on_off: { isOn: false } },
      isAvailable: true,
    };
  }

  it('counts the time any member was on once, and lights the hours of either', () => {
    const day = groupDay([onBetween(5, 3), onBetween(4, 2), onBetween(10, 9)]);

    expect(day?.onMs).toBe(4 * HOUR);
    expect(day?.hours.filter(Boolean)).toHaveLength(4);
    expect(groupDay([])).toBeUndefined();
  });
});
