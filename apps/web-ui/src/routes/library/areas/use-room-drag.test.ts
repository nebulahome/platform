/**
 * The maths of moving rooms: where a pointer drops among the tiles, the order a move makes, where
 * the keys take a room, and what is sent for an order.
 */
import { describe, expect, it } from 'vitest';

import { anArea } from '@/testing/fixtures';

import { insertionIndex, moveRoom, placesOf, stepRoom, type RoomOrder } from './use-room-drag';

/** Two rows of two tiles, 100 wide and 80 tall, 10 apart. */
const TILES = [
  { left: 0, top: 0, right: 100, bottom: 80 },
  { left: 110, top: 0, right: 210, bottom: 80 },
  { left: 0, top: 90, right: 100, bottom: 170 },
  { left: 110, top: 90, right: 210, bottom: 170 },
];

const ORDER: RoomOrder = new Map([
  ['ground', ['kitchen', 'hall', 'lounge']],
  ['first', ['study']],
]);

describe('insertionIndex', () => {
  it('goes before the tile whose middle is right of the pointer, on the pointer’s row', () => {
    expect(insertionIndex(TILES, 20, 40)).toBe(0);
    expect(insertionIndex(TILES, 80, 40)).toBe(1);
    expect(insertionIndex(TILES, 200, 40)).toBe(2);
    expect(insertionIndex(TILES, 140, 120)).toBe(3);
  });

  it('goes after them all past the last one', () => {
    expect(insertionIndex(TILES, 200, 120)).toBe(4);
    expect(insertionIndex(TILES, 0, 400)).toBe(4);
    expect(insertionIndex([], 0, 0)).toBe(0);
  });
});

describe('moveRoom', () => {
  it('moves a room within its floor and onto another', () => {
    expect([...moveRoom(ORDER, 'lounge', 'ground', 0)]).toEqual([
      ['ground', ['lounge', 'kitchen', 'hall']],
      ['first', ['study']],
    ]);
    expect([...moveRoom(ORDER, 'hall', 'first', 1)]).toEqual([
      ['ground', ['kitchen', 'lounge']],
      ['first', ['study', 'hall']],
    ]);
  });
});

describe('stepRoom', () => {
  it('moves one place, and past the ends onto the next floor', () => {
    expect(stepRoom(ORDER, 'hall', -1)).toEqual({ floorId: 'ground', index: 0 });
    expect(stepRoom(ORDER, 'lounge', 1)).toEqual({ floorId: 'first', index: 0 });
    expect(stepRoom(ORDER, 'study', -1)).toEqual({ floorId: 'ground', index: 3 });
    expect(stepRoom(ORDER, 'kitchen', -1)).toBeNull();
    expect(stepRoom(ORDER, 'study', 1)).toBeNull();
  });
});

describe('placesOf', () => {
  it('sends a new place to the rooms whose place or floor changed', () => {
    const rooms = new Map(
      [
        anArea('kitchen', 'room', 'ground', { sortOrder: 10 }),
        anArea('hall', 'room', 'ground', { sortOrder: 20 }),
        anArea('lounge', 'room', 'ground', { sortOrder: 30 }),
        anArea('study', 'room', 'first', { sortOrder: 10 }),
      ].map((room) => [room.id, room]),
    );

    expect(placesOf(moveRoom(ORDER, 'lounge', 'first', 0), rooms)).toEqual([
      { id: 'lounge', change: { sortOrder: 10, parentId: 'first' } },
      { id: 'study', change: { sortOrder: 20 } },
    ]);
    expect(placesOf(ORDER, rooms)).toEqual([]);
  });
});
