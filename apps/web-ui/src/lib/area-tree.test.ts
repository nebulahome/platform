import { describe, expect, it } from 'vitest';

import type { AreaView } from '@nebulahome/contracts';

import {
  areaChoices,
  buildAreaTree,
  describeRemoval,
  recentRoomIds,
  removalImpact,
  roomChoices,
  roomSections,
  twinRoomNames,
} from '@/lib/area-tree';

/**
 * An area as the API serves it.
 *
 * @param id - Its id, and its key.
 * @param kind - House, floor or room.
 * @param parentId - What it is in.
 * @param deviceCount - How many devices are in it.
 * @returns The area.
 */
function area(
  id: string,
  kind: AreaView['kind'],
  parentId: string | null,
  deviceCount = 0,
): AreaView {
  return {
    id,
    key: id,
    name: id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' '),
    kind,
    parentId,
    icon: null,
    sortOrder: 100,
    level: kind === 'floor' ? 0 : null,
    latitude: null,
    longitude: null,
    color: null,
    radius: null,
    deviceCount,
    entityCount: 0,
  };
}

const HOUSE = area('home', 'house', null);
const GROUND = area('ground-floor', 'floor', 'home');
const FIRST = area('first-floor', 'floor', 'home');
const KITCHEN = area('kitchen', 'room', 'ground-floor', 2);
const HALL = area('hall', 'room', 'ground-floor');
const STUDY = area('study', 'room', 'first-floor', 1);

describe('buildAreaTree', () => {
  it('is nothing until there is a house', () => {
    expect(buildAreaTree([])).toBeNull();
    expect(buildAreaTree([GROUND, KITCHEN])).toBeNull();
  });

  it('hangs the floors on the house and the rooms on their floors, in the order given', () => {
    const tree = buildAreaTree([HOUSE, GROUND, FIRST, KITCHEN, HALL, STUDY]);

    expect(tree?.house).toBe(HOUSE);
    expect(tree?.floors.map((floor) => floor.floor.id)).toEqual(['ground-floor', 'first-floor']);
    expect(tree?.floors[0]?.rooms.map((room) => room.id)).toEqual(['kitchen', 'hall']);
    expect(tree?.floors[1]?.rooms.map((room) => room.id)).toEqual(['study']);
  });

  it('orders the floors by their number, whatever order they come in', () => {
    const cellar = { ...area('cellar', 'floor', 'home'), level: -1 };
    const upstairs = { ...area('upstairs', 'floor', 'home'), level: 1 };
    const ground = { ...GROUND, level: 0 };
    const unnumbered = { ...area('loft', 'floor', 'home'), level: null };
    const tree = buildAreaTree([HOUSE, unnumbered, upstairs, ground, cellar]);

    expect(tree?.floors.map((floor) => floor.floor.id)).toEqual([
      'cellar',
      'ground-floor',
      'upstairs',
      'loft',
    ]);
  });

  it('offers the rooms under their floors in the floors’ order', () => {
    const upstairs = { ...FIRST, level: 1 };
    const ground = { ...GROUND, level: 0 };
    const tree = buildAreaTree([HOUSE, upstairs, ground, STUDY, KITCHEN]);

    expect(roomChoices(tree).map((choice) => choice.group ?? null)).toEqual([
      null,
      'Ground floor',
      'First floor',
    ]);
  });

  it('leaves out a room whose floor is not there, rather than inventing a floor', () => {
    const tree = buildAreaTree([HOUSE, GROUND, area('attic-room', 'room', 'attic')]);

    expect(tree?.floors).toHaveLength(1);
    expect(tree?.floors[0]?.rooms).toEqual([]);
  });
});

describe('removalImpact', () => {
  const tree = buildAreaTree([HOUSE, GROUND, FIRST, KITCHEN, HALL, STUDY]);

  it('counts the devices a room would leave in no room', () => {
    expect(removalImpact(tree, KITCHEN)).toEqual({ floors: 0, rooms: 0, devices: 2 });
  });

  it('counts the rooms that go with a floor, and their devices', () => {
    expect(removalImpact(tree, GROUND)).toEqual({ floors: 0, rooms: 2, devices: 2 });
  });

  it('counts everything under the house', () => {
    expect(removalImpact(tree, HOUSE)).toEqual({ floors: 2, rooms: 3, devices: 3 });
  });
});

describe('describeRemoval', () => {
  it('says what goes and what is left, and nothing when nothing is', () => {
    expect(describeRemoval({ floors: 0, rooms: 0, devices: 0 })).toBe('Nothing is in it.');
    expect(describeRemoval({ floors: 0, rooms: 0, devices: 1 })).toBe(
      '1 device is left in no room.',
    );
    expect(describeRemoval({ floors: 0, rooms: 2, devices: 3 })).toBe(
      'Its 2 rooms go with it, and 3 devices are left in no room.',
    );
    expect(describeRemoval({ floors: 2, rooms: 1, devices: 0 })).toBe(
      'Its 2 floors and 1 room go with it.',
    );
  });
});

describe('roomChoices', () => {
  it('offers no room first, then every room by its floor', () => {
    const tree = buildAreaTree([HOUSE, GROUND, FIRST, KITCHEN, HALL, STUDY]);

    expect(roomChoices(tree)).toEqual([
      { value: '', label: 'No room' },
      { value: 'kitchen', label: 'Kitchen', group: 'Ground floor' },
      { value: 'hall', label: 'Hall', group: 'Ground floor' },
      { value: 'study', label: 'Study', group: 'First floor' },
    ]);
  });

  it('offers only no room when there is no house yet', () => {
    expect(roomChoices(null)).toEqual([{ value: '', label: 'No room' }]);
  });
});

describe('areaChoices', () => {
  it('offers the house, then each floor as a whole and its rooms, under the floor', () => {
    const tree = buildAreaTree([HOUSE, GROUND, FIRST, KITCHEN, HALL, STUDY]);

    expect(areaChoices(tree).map((choice) => [choice.label, choice.group ?? null])).toEqual([
      ['None', null],
      ['Whole house', null],
      ['Whole floor', 'Ground floor'],
      ['Kitchen', 'Ground floor'],
      ['Hall', 'Ground floor'],
      ['Whole floor', 'First floor'],
      ['Study', 'First floor'],
    ]);
  });
});

describe('roomSections', () => {
  const LOFT = { ...area('loft', 'floor', 'home'), level: 2 };
  const tree = buildAreaTree([HOUSE, GROUND, { ...FIRST, level: 1 }, LOFT, KITCHEN, HALL, STUDY]);

  /**
   * The sections as floor ids and room ids.
   *
   * @param query - The search.
   * @param canPickFloors - Whether floors are offered whole.
   * @returns What is listed.
   */
  const listed = (query: string, canPickFloors = false) =>
    roomSections(tree, { query, canPickFloors, locale: 'en' }).map((section) => [
      section.floor.id,
      section.isFloorPick,
      section.rooms.map((room) => room.id),
    ]);

  it('lists every floor by level, rooms by name, empty floors too', () => {
    expect(listed('')).toEqual([
      ['ground-floor', false, ['hall', 'kitchen']],
      ['first-floor', false, ['study']],
      ['loft', false, []],
    ]);
  });

  it('keeps the rooms whose names match, accents folded, and drops floors with none', () => {
    expect(listed('KÌT')).toEqual([['ground-floor', false, ['kitchen']]]);
  });

  it('keeps every room of a floor whose name matches', () => {
    expect(listed('ground')).toEqual([['ground-floor', false, ['hall', 'kitchen']]]);
  });

  it('offers a floor whole when asked, and a matching empty floor while searching', () => {
    expect(listed('', true).map(([id, isFloorPick]) => [id, isFloorPick])).toEqual([
      ['ground-floor', true],
      ['first-floor', true],
      ['loft', true],
    ]);
    expect(listed('loft', true)).toEqual([['loft', true, []]]);
    expect(listed('loft')).toEqual([]);
    expect(listed('kit', true)).toEqual([['ground-floor', false, ['kitchen']]]);
  });
});

describe('twinRoomNames', () => {
  it('finds the names on more than one floor', () => {
    const twin = { ...area('bagno-2', 'room', 'first-floor'), name: 'Bàgno' };
    const one = { ...area('bagno', 'room', 'ground-floor'), name: 'Bagno' };
    const tree = buildAreaTree([HOUSE, GROUND, FIRST, one, twin, KITCHEN]);

    expect([...twinRoomNames(tree)]).toEqual(['bagno']);
  });
});

describe('recentRoomIds', () => {
  it('takes the rooms of the newest devices, once each, without the chosen one', () => {
    const at = (day: number) => new Date(Date.UTC(2026, 0, day));
    const devices = [
      { areaId: 'a', createdAt: at(1) },
      { areaId: 'b', createdAt: at(5) },
      { areaId: null, createdAt: at(9) },
      { areaId: 'c', createdAt: at(4) },
      { areaId: 'b', createdAt: at(3) },
      { areaId: 'd', createdAt: at(2) },
      { areaId: 'e', createdAt: null },
    ];

    expect(recentRoomIds(devices, 3, null)).toEqual(['b', 'c', 'd']);
    expect(recentRoomIds(devices, 3, 'c')).toEqual(['b', 'd', 'a']);
  });
});
