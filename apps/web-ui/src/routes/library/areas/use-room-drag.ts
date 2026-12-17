/**
 * Moving rooms on the Areas page: dragged between tiles of a floor or onto another floor, or moved
 * with Alt+Up / Alt+Down from a tile. While a room is dragged the page shows the order it would
 * get (the tiles make room for it); on the drop it is told where the room went.
 *
 * The maths - where among the tiles a pointer drops, the order a move makes, which rooms then
 * need a new place - is pure and tested apart from the page.
 */
import { useState, type DragEvent } from 'react';

import type { AreaUpdate, AreaView } from '@nebulahome/contracts';

/** Each floor's rooms, by id, in the order shown; keyed by floor id. */
export type RoomOrder = ReadonlyMap<string, readonly string[]>;

/** Where a tile is drawn, as far as the insertion point cares. */
export type TileBox = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

/** A room's new place: its id and what to send. */
export type RoomPlace = { readonly id: string; readonly change: AreaUpdate };

/**
 * Where among a floor's tiles a dragged room goes: before the first tile on a row below the
 * pointer, or on the pointer's row with its middle right of the pointer; else after them all.
 *
 * @param tiles - The other tiles of the floor, in order.
 * @param x - The pointer, across.
 * @param y - The pointer, down.
 * @returns The index to insert at.
 */
export function insertionIndex(tiles: readonly TileBox[], x: number, y: number): number {
  const at = tiles.findIndex(
    (tile) => tile.top > y || (tile.bottom >= y && (tile.left + tile.right) / 2 > x),
  );

  return at < 0 ? tiles.length : at;
}

/**
 * The order a move makes.
 *
 * @param order - The order now.
 * @param roomId - The room moved.
 * @param floorId - The floor it goes to.
 * @param index - Its place there, among the floor's other rooms.
 * @returns The new order.
 */
export function moveRoom(
  order: RoomOrder,
  roomId: string,
  floorId: string,
  index: number,
): RoomOrder {
  const next = new Map<string, readonly string[]>();

  for (const [floor, rooms] of order) {
    next.set(
      floor,
      rooms.filter((id) => id !== roomId),
    );
  }

  const target = [...(next.get(floorId) ?? [])];

  target.splice(Math.max(0, Math.min(index, target.length)), 0, roomId);
  next.set(floorId, target);

  return next;
}

/**
 * Where Alt+Up / Alt+Down takes a room: one place earlier or later on its floor, past the start
 * to the end of the floor before, past the end to the start of the floor after.
 *
 * @param order - The order now, the floors in the order shown.
 * @param roomId - The room.
 * @param direction - -1 earlier, 1 later.
 * @returns The floor and index it goes to, or null when it is already at the very end.
 */
export function stepRoom(
  order: RoomOrder,
  roomId: string,
  direction: -1 | 1,
): { readonly floorId: string; readonly index: number } | null {
  const floors = [...order.keys()];
  const floorAt = floors.findIndex((floor) => order.get(floor)?.includes(roomId) === true);
  const floorId = floors[floorAt];

  if (floorId === undefined) {
    return null;
  }

  const rooms = (order.get(floorId) ?? []).filter((id) => id !== roomId);
  const index = (order.get(floorId) ?? []).indexOf(roomId) + direction;

  if (index >= 0 && index <= rooms.length) {
    return { floorId, index };
  }

  const other = floors[floorAt + direction];

  if (other === undefined) {
    return null;
  }

  return { floorId: other, index: direction === -1 ? (order.get(other)?.length ?? 0) : 0 };
}

/**
 * What to send so the rooms stand in an order: each room whose place or floor changes gets
 * `(index + 1) × 10`, and its new floor when it moved.
 *
 * @param order - The order wanted.
 * @param rooms - Every room, by id, as it stands.
 * @returns The changes.
 */
export function placesOf(order: RoomOrder, rooms: ReadonlyMap<string, AreaView>): RoomPlace[] {
  return [...order].flatMap(([floorId, ids]) =>
    ids.flatMap((id, index) => {
      const room = rooms.get(id);
      const sortOrder = (index + 1) * 10;

      if (room === undefined || (room.sortOrder === sortOrder && room.parentId === floorId)) {
        return [];
      }

      return [
        {
          id,
          change: {
            sortOrder,
            ...(room.parentId === floorId ? {} : { parentId: floorId }),
          },
        },
      ];
    }),
  );
}

/** What the page wires the drag with. */
export type RoomDrag = {
  /** The order to show: the dragged room where it would land, else the order as it is. */
  readonly shown: RoomOrder;

  /** The room being dragged, or null. */
  readonly draggedId: string | null;

  /**
   * What a tile takes.
   *
   * @param roomId - Its room.
   * @returns Its drag attributes and listeners.
   */
  readonly tileProps: (roomId: string) => {
    readonly draggable: boolean;
    readonly onDragStart: (event: DragEvent<HTMLElement>) => void;
    readonly onDragEnd: () => void;
  };

  /**
   * What a floor's grid of tiles takes.
   *
   * @param floorId - Its floor.
   * @returns Its drop listeners.
   */
  readonly gridProps: (floorId: string) => {
    readonly onDragOver: (event: DragEvent<HTMLElement>) => void;
    readonly onDrop: (event: DragEvent<HTMLElement>) => void;
  };
};

/**
 * Drags rooms.
 *
 * @param order - The order as it is.
 * @param isEnabled - Whether rooms can be dragged (not while searching, and only with the right).
 * @param onMove - Told where a dropped room went: the order it makes.
 * @returns See {@link RoomDrag}.
 */
export function useRoomDrag(
  order: RoomOrder,
  isEnabled: boolean,
  onMove: (roomId: string, next: RoomOrder) => void,
): RoomDrag {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<RoomOrder | null>(null);

  return {
    shown: preview ?? order,
    draggedId,

    /**
     * What a tile takes.
     *
     * @param roomId - Its room.
     * @returns Its drag attributes and listeners.
     */
    tileProps: (roomId) => ({
      draggable: isEnabled,

      /**
       * Starts dragging the room.
       *
       * @param event - The drag.
       */
      onDragStart: (event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', roomId);
        // The tile goes faint once the browser has taken its picture.
        globalThis.requestAnimationFrame(() => {
          setDraggedId(roomId);
        });
      },

      /** Ends a drag; dropped nowhere, everything goes back where it was. */
      onDragEnd: () => {
        setDraggedId(null);
        setPreview(null);
      },
    }),

    /**
     * What a floor's grid takes.
     *
     * @param floorId - Its floor.
     * @returns Its drop listeners.
     */
    gridProps: (floorId) => ({
      /**
       * Shows where the room would land.
       *
       * @param event - The drag over the grid.
       */
      onDragOver: (event) => {
        if (draggedId === null) {
          return;
        }

        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';

        const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-room]')]
          .filter((tile) => tile.dataset['room'] !== draggedId)
          .map((tile) => tile.getBoundingClientRect());
        const next = moveRoom(
          order,
          draggedId,
          floorId,
          insertionIndex(tiles, event.clientX, event.clientY),
        );
        const now = preview ?? order;

        // Drawn again only when the landing place changes, not at every move of the pointer.
        if ([...next].some(([floor, ids]) => ids.join() !== (now.get(floor) ?? []).join())) {
          setPreview(next);
        }
      },
      /**
       * Puts the room where it was shown.
       *
       * @param event - The drop.
       */
      onDrop: (event) => {
        if (draggedId === null) {
          return;
        }

        event.preventDefault();

        const next = preview ?? order;

        setDraggedId(null);
        setPreview(null);
        onMove(draggedId, next);
      },
    }),
  };
}
