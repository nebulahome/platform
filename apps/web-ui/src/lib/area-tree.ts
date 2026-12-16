/**
 * The areas as a tree: the house, its floors, their rooms.
 *
 * The API serves areas flat, each naming its parent, and every page that shows them wants the
 * tree - the areas page to draw it, the device dialog to offer the rooms by floor, a removal
 * to say what goes with what. Built here, once, from what the API said and nothing else: a
 * room whose floor is not in the list is left out rather than given a floor that is not there.
 */
import type { AreaView, DeviceView } from '@nebulahome/contracts';

import { listFormat } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import { foldForSearch, matchesQuery } from '@/lib/search-text';

/** "No room" inside a filter's value list: it cannot be an area key, which starts with a letter. */
export const NO_AREA = '-';

/** A floor and the rooms on it. */
export type FloorNode = {
  readonly floor: AreaView;
  readonly rooms: readonly AreaView[];
};

/** The house and the floors in it. */
export type HouseTree = {
  readonly house: AreaView;
  readonly floors: readonly FloorNode[];
};

/** What removing an area takes with it, or leaves in no room. */
export type RemovalImpact = {
  /** The floors that go with it. */
  readonly floors: number;

  /** The rooms that go with it. */
  readonly rooms: number;

  /** The devices left in no room. */
  readonly devices: number;
};

/** One option of a room dropdown. */
export type RoomChoice = {
  readonly value: string;
  readonly label: string;

  /** The floor it is listed under; none for "No room" and for the house itself. */
  readonly group?: string;
};

/**
 * Orders floors by the storey each is - the cellar, the ground, the one above - whatever they are
 * called. A floor with no number goes after the numbered ones; ties keep the order they came in.
 *
 * @param left - One floor.
 * @param right - The other.
 * @returns The comparison.
 */
export function byFloorLevel(left: AreaView, right: AreaView): number {
  if (left.level === right.level) {
    return 0;
  }

  if (left.level === null || right.level === null) {
    return left.level === null ? 1 : -1;
  }

  return left.level - right.level;
}

/**
 * Builds the tree from the flat list: floors by their number, rooms in the order the list reads.
 *
 * @param areas - Every area the API lists.
 * @returns The tree, or null while there is no house.
 */
export function buildAreaTree(areas: readonly AreaView[]): HouseTree | null {
  const house = areas.find((area) => area.kind === 'house');

  if (house === undefined) {
    return null;
  }

  const floors = areas
    .filter((area) => area.kind === 'floor' && area.parentId === house.id)
    .sort(byFloorLevel);

  return {
    house,
    floors: floors.map((floor) => ({
      floor,
      rooms: areas.filter((area) => area.kind === 'room' && area.parentId === floor.id),
    })),
  };
}

/**
 * Says what removing an area takes with it.
 *
 * @param tree - The tree the area is in.
 * @param area - What would be removed.
 * @returns The floors and rooms that go, and the devices left in no room.
 */
export function removalImpact(tree: HouseTree | null, area: AreaView): RemovalImpact {
  if (tree === null) {
    return { floors: 0, rooms: 0, devices: area.deviceCount };
  }

  const floors =
    area.kind === 'house' ? tree.floors : tree.floors.filter((floor) => floor.floor.id === area.id);
  const rooms = area.kind === 'room' ? [area] : floors.flatMap((floor) => floor.rooms);

  return {
    floors: area.kind === 'house' ? floors.length : 0,
    rooms: area.kind === 'room' ? 0 : rooms.length,
    devices: rooms.reduce((total, room) => total + room.deviceCount, 0),
  };
}

/**
 * Says what a removal takes with it, for the question that confirms it.
 *
 * @param impact - What goes, and what is left.
 * @returns A sentence, or that nothing is in it.
 */
export function describeRemoval(impact: RemovalImpact): string {
  const goes = [
    impact.floors === 0
      ? null
      : translate('areas.removal.floors', {
          count: impact.floors,
          defaultValue_one: '{{count}} floor',
          defaultValue_other: '{{count}} floors',
        }),
    impact.rooms === 0
      ? null
      : translate('areas.removal.rooms', {
          count: impact.rooms,
          defaultValue_one: '{{count}} room',
          defaultValue_other: '{{count}} rooms',
        }),
  ].filter((part) => part !== null);
  const left =
    impact.devices === 0
      ? null
      : translate('areas.removal.devicesLeft', {
          count: impact.devices,
          defaultValue_one: '{{count}} device is left in no room',
          defaultValue_other: '{{count}} devices are left in no room',
        });

  if (goes.length === 0 && left === null) {
    return translate('areas.removal.empty', 'Nothing is in it.');
  }

  if (goes.length === 0) {
    return translate('areas.removal.onlyLeft', '{{left}}.', { left });
  }

  const things = listFormat({ style: 'long', type: 'conjunction' }).format(goes);

  return left === null
    ? translate('areas.removal.goes', 'Its {{things}} go with it.', { things })
    : translate('areas.removal.goesAndLeft', 'Its {{things}} go with it, and {{left}}.', {
        things,
        left,
      });
}

/**
 * The rooms as a dropdown offers them: none first, then each listed under its floor.
 *
 * @param tree - The tree, or null while there is no house.
 * @returns The options.
 */
export function roomChoices(tree: HouseTree | null): RoomChoice[] {
  return [
    { value: '', label: translate('areas.choices.noRoom', 'No room') },
    ...(tree?.floors ?? []).flatMap((floor) =>
      floor.rooms.map((room) => ({ value: room.id, label: room.name, group: floor.floor.name })),
    ),
  ];
}

/**
 * Every area as a dropdown offers it, for what may be placed on a whole floor or the whole house:
 * none, the house, then each floor followed by its rooms, listed under the floor.
 *
 * @param tree - The tree, or null while there is no house.
 * @returns The options.
 */
export function areaChoices(tree: HouseTree | null): RoomChoice[] {
  const none = { value: '', label: translate('areas.choices.none', 'None') };

  if (tree === null) {
    return [none];
  }

  return [
    none,
    { value: tree.house.id, label: translate('areas.choices.wholeHouse', 'Whole house') },
    ...tree.floors.flatMap((floor) => [
      {
        value: floor.floor.id,
        label: translate('areas.choices.wholeFloor', 'Whole floor'),
        group: floor.floor.name,
      },
      ...floor.rooms.map((room) => ({ value: room.id, label: room.name, group: floor.floor.name })),
    ]),
  ];
}

/**
 * The areas some things are in, by key, as a filter offers them: in the house's own order - the
 * house, then each floor by its number with its rooms under it - so a filter reads like the
 * areas page rather than like an alphabet. A key the house no longer has is listed last, as it is.
 *
 * @param tree - The tree, or null while there is no house.
 * @param areas - Every area, flat, for the keys.
 * @param keys - The areas the things are in, by key, each with the name the things carry for
 * it - what a key the house does not list is called.
 * @returns The options, keyed by area key, in order.
 */
export function areaFacetChoices(
  tree: HouseTree | null,
  areas: readonly AreaView[],
  keys: ReadonlyMap<string, string | null>,
): RoomChoice[] {
  const keyById = new Map(areas.map((area) => [area.id, area.key]));
  const known = areaChoices(tree).flatMap((choice): RoomChoice[] => {
    const key = keyById.get(choice.value);

    return key === undefined || !keys.has(key) ? [] : [{ ...choice, value: key }];
  });
  const listed = new Set(known.map((choice) => choice.value));

  return [
    ...known,
    ...[...keys]
      .filter(([key]) => !listed.has(key))
      .map(([key, name]) => ({ value: key, label: name ?? key })),
  ];
}

/** How the pickers list the rooms. */
export type RoomListOptions = {
  /** As typed; folded inside. */
  readonly query: string;

  /** Whether each floor starts with a "Whole floor" entry. */
  readonly canPickFloors: boolean;

  /** The interface's language, for the rooms' order. */
  readonly locale: string;
};

/** One floor of a picker: its rooms, and whether it is offered whole. */
export type RoomSection = {
  readonly floor: AreaView;
  readonly isFloorPick: boolean;
  readonly rooms: readonly AreaView[];
};

/**
 * The picker's sections: one per floor by level, its rooms in name order. While searching, a floor
 * whose name matches keeps all its rooms, else only the rooms whose names match, and a floor with
 * nothing to show is left out. An empty floor shows nothing itself: the caller adds its own row.
 *
 * @param tree - The house, or null while there is none.
 * @param options - See {@link RoomListOptions}.
 * @returns The sections.
 */
export function roomSections(tree: HouseTree | null, options: RoomListOptions): RoomSection[] {
  const { query, canPickFloors, locale } = options;
  const collator = new Intl.Collator(locale, { sensitivity: 'base' });
  const isBlank = query.trim() === '';

  return (tree?.floors ?? []).flatMap((node) => {
    const isFloorFound = !isBlank && matchesQuery([node.floor.name], query);
    const rooms = [...node.rooms]
      .sort((one, other) => collator.compare(one.name, other.name))
      .filter((room) => isBlank || isFloorFound || matchesQuery([room.name], query));
    const isFloorPick = canPickFloors && (isBlank || isFloorFound);

    return isBlank || isFloorPick || rooms.length > 0
      ? [{ floor: node.floor, isFloorPick, rooms }]
      : [];
  });
}

/**
 * The room names found on more than one floor, folded: their rows say which floor they are on.
 *
 * @param tree - The house, or null.
 * @returns The folded names.
 */
export function twinRoomNames(tree: HouseTree | null): ReadonlySet<string> {
  const floorsOf = new Map<string, Set<string>>();

  for (const node of tree?.floors ?? []) {
    for (const room of node.rooms) {
      const name = foldForSearch(room.name);

      floorsOf.set(name, (floorsOf.get(name) ?? new Set()).add(node.floor.id));
    }
  }

  return new Set([...floorsOf].filter(([, floors]) => floors.size > 1).map(([name]) => name));
}

/**
 * The rooms of the latest-added devices: distinct, newest first.
 *
 * @param devices - Every device.
 * @param limit - How many at most.
 * @param exclude - A room to leave out (the chosen one), or null.
 * @returns The room ids.
 */
export function recentRoomIds(
  devices: readonly Pick<DeviceView, 'areaId' | 'createdAt'>[],
  limit: number,
  exclude: string | null,
): string[] {
  const newestFirst = devices
    .filter((device) => device.areaId !== null && device.areaId !== exclude)
    .sort((one, other) => (other.createdAt?.getTime() ?? 0) - (one.createdAt?.getTime() ?? 0));

  return [...new Set(newestFirst.map((device) => device.areaId ?? ''))].slice(0, limit);
}

/**
 * Whether a thing passes an Area filter: any area when none is chosen, else one of those chosen
 * exactly (a floor does not take in its rooms), {@link NO_AREA} taking the things in none.
 *
 * @param areaKey - The thing's area, or null.
 * @param keys - The chosen area keys.
 * @returns True when it passes.
 */
export function isInAreas(areaKey: string | null, keys: readonly string[]): boolean {
  return keys.length === 0 || keys.includes(areaKey ?? NO_AREA);
}
