/**
 * What the Tags page and its dialogs read: every device and entity as a tag shows it - its name,
 * its line ("Light · Shelly", or an entity's device), its room - the rooms in the house's order,
 * the roles that grant something by a tag, and the words a tag is described by.
 *
 * A tag's carriers are worked out here from the devices and entities the library already reads,
 * the way the devices page groups entities under devices, so a tag opens to what carries it
 * without a request per tag.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import type { AreaView, DeviceView, EntityView, RoleView, TagView } from '@nebulahome/contracts';
import { matchesQuery } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { collator, listFormat } from '@/i18n/formatters';
import { text, translate } from '@/i18n/messages';
import { buildAreaTree } from '@/lib/area-tree';
import { deviceGroupOf, DEVICE_KIND_NAMES } from '@/lib/device-kind';
import { signalled } from '@/lib/signalled';
import { fetchVendors, LIBRARY_QUERY_KEYS } from '@/library/api';
import { bySource, vendorNamesOf } from '@/library/device-entities';
import { entityScopesOf } from '@/library/entity-control';
import { useEntityDirectory } from '@/routes/library/entity-picker/use-entity-directory';
import { fetchRoles, SETTINGS_QUERY_KEYS } from '@/settings/api';

/** A device or an entity, as a tag shows it. */
export type TagThing = {
  readonly kind: 'device' | 'entity';

  /** The device's id, or the entity's address. */
  readonly id: string;
  readonly name: string;
  readonly icon: string | null;

  /** A device's "Light · Shelly"; an entity's device's name, or nothing. */
  readonly subtitle: string;

  /** What a toast and the page's search call it: a device's name, an entity's "Device · Entity". */
  readonly label: string;

  /** The area it is in (an entity's own, else its device's), or null. */
  readonly roomId: string | null;
  readonly tagIds: readonly string[];

  /** An entity's device; a device's own id. */
  readonly deviceId: string | null;

  /** Whether the viewer may change its tags. */
  readonly canWrite: boolean;

  /** The device as read, for its icon's fallback (a Matter device's maker); entities have none. */
  readonly device?: DeviceView;
};

/** A section of the dialogs: a room, or "No room". */
export type TagRoom = {
  /** The area's id; null for "No room". */
  readonly id: string | null;
  readonly name: string;

  /** A room's floor. */
  readonly floor: string | null;
};

/** Everything a tag can carry, and how it is laid out. */
export type TagHouse = {
  /** Every device, by room in house order, then by name. */
  readonly devices: readonly TagThing[];

  /** Every entity, by its device in that order, then by name. */
  readonly entities: readonly TagThing[];

  /** Every area that can hold something, in house order, "No room" last. */
  readonly rooms: readonly TagRoom[];

  /** The entities of each device, by device id. */
  readonly entitiesOf: ReadonlyMap<string, readonly TagThing[]>;
};

/** What a tag is on. */
export type TagCarriers = {
  readonly devices: readonly TagThing[];
  readonly entities: readonly TagThing[];
  readonly total: number;
};

/** What the house is built from. */
export type TagHouseInput = {
  readonly devices: readonly DeviceView[];
  readonly entities: readonly EntityView[];
  readonly areas: readonly AreaView[];

  /** The vendors' names, by id. */
  readonly vendorNames: ReadonlyMap<string, string>;

  /** Whether the viewer may write a device. */
  readonly canWriteDevice: boolean;

  /**
   * Whether the viewer may write an entity.
   *
   * @param entity - The entity.
   * @param deviceTagIds - The tags on its device.
   * @returns True when they may.
   */
  readonly canWriteEntity: (entity: EntityView, deviceTagIds: readonly string[]) => boolean;
};

/**
 * The areas in house order: each floor's rooms (floors by level, rooms by their order), then any
 * other area that holds something directly (a floor, the house), then "No room".
 *
 * @param areas - Every area.
 * @returns The sections.
 */
function roomsInOrder(areas: readonly AreaView[]): TagRoom[] {
  const tree = buildAreaTree(areas);
  const rooms = (tree?.floors ?? []).flatMap((node) =>
    [...node.rooms]
      .sort((one, other) => one.sortOrder - other.sortOrder)
      .map((room) => ({ id: room.id, name: room.name, floor: node.floor.name })),
  );
  const placed = new Set(rooms.map((room) => room.id));

  return [
    ...rooms,
    ...areas
      .filter((area) => !placed.has(area.id) && area.kind !== 'room')
      .map((area) => ({ id: area.id, name: area.name, floor: null })),
    ...areas
      .filter((area) => !placed.has(area.id) && area.kind === 'room')
      .map((area) => ({ id: area.id, name: area.name, floor: null })),
    { id: null, name: translate('library.tags.noRoom', 'No room'), floor: null },
  ];
}

/**
 * Lays the house out as a tag shows it.
 *
 * @param input - See {@link TagHouseInput}.
 * @returns See {@link TagHouse}.
 */
export function buildTagHouse(input: TagHouseInput): TagHouse {
  const { devices, entities, areas, vendorNames, canWriteDevice, canWriteEntity } = input;
  const byName = collator({ sensitivity: 'base' });
  const rooms = roomsInOrder(areas);
  const roomOrder = new Map(rooms.map((room, index) => [room.id, index]));
  const areaIdByKey = new Map(areas.map((area) => [area.key, area.id]));
  const grouped = bySource(entities, devices);

  // An entity's device: the one whose group holds it.
  const deviceOfEntity = new Map<string, DeviceView>();

  for (const device of devices) {
    for (const entity of grouped.get(device.id) ?? []) {
      deviceOfEntity.set(entity.entityId, device);
    }
  }

  /**
   * Where something is in the house's order.
   *
   * @param roomId - Its area.
   * @returns Its section's place; an area not listed goes with "No room".
   */
  const placeOf = (roomId: string | null): number =>
    roomOrder.get(roomId) ?? roomOrder.get(null) ?? 0;

  const shownDevices = devices
    .map((device): TagThing => {
      const kind = text(DEVICE_KIND_NAMES[deviceGroupOf(grouped.get(device.id) ?? [])]);
      const integration = vendorNames.get(device.vendorId) ?? device.vendorId;

      return {
        kind: 'device',
        id: device.id,
        name: device.name,
        icon: device.icon,
        subtitle: `${kind} · ${integration}`,
        label: device.name,
        roomId: device.areaId,
        tagIds: device.tagIds,
        deviceId: device.id,
        canWrite: canWriteDevice,
        device,
      };
    })
    .sort(
      (one, other) =>
        placeOf(one.roomId) - placeOf(other.roomId) || byName.compare(one.name, other.name),
    );
  const deviceOrder = new Map(shownDevices.map((device, index) => [device.id, index]));

  const shownEntities = entities
    .map((entity): TagThing => {
      const device = deviceOfEntity.get(entity.entityId);
      const name = entity.name;

      return {
        kind: 'entity',
        id: entity.entityId,
        name,
        icon: entity.icon,
        subtitle: device?.name ?? '',
        label: device === undefined ? name : `${device.name} · ${name}`,
        roomId:
          entity.areaKey === null
            ? (device?.areaId ?? null)
            : (areaIdByKey.get(entity.areaKey) ?? null),
        tagIds: entity.tagIds,
        deviceId: device?.id ?? null,
        canWrite: canWriteEntity(entity, device?.tagIds ?? []),
      };
    })
    .sort(
      (one, other) =>
        (deviceOrder.get(one.deviceId ?? '') ?? Number.MAX_SAFE_INTEGER) -
          (deviceOrder.get(other.deviceId ?? '') ?? Number.MAX_SAFE_INTEGER) ||
        byName.compare(one.name, other.name),
    );

  const entitiesOf = new Map<string, TagThing[]>();

  for (const entity of shownEntities) {
    if (entity.deviceId !== null) {
      entitiesOf.set(entity.deviceId, [...(entitiesOf.get(entity.deviceId) ?? []), entity]);
    }
  }

  return { devices: shownDevices, entities: shownEntities, rooms, entitiesOf };
}

/**
 * What a tag is on.
 *
 * @param tag - The tag.
 * @param house - The house.
 * @returns Its devices and entities, in house order.
 */
export function carriersOf(tag: Pick<TagView, 'id'>, house: TagHouse): TagCarriers {
  const devices = house.devices.filter((device) => device.tagIds.includes(tag.id));
  const entities = house.entities.filter((entity) => entity.tagIds.includes(tag.id));

  return { devices, entities, total: devices.length + entities.length };
}

/**
 * The carriers whose label a search finds, when the tag's own name does not match.
 *
 * @param tag - The tag.
 * @param carriers - What it is on.
 * @param query - What was typed.
 * @returns The carriers it was found by; none when the name matches or nothing does.
 */
export function tagHits(
  tag: Pick<TagView, 'name'>,
  carriers: TagCarriers,
  query: string,
): TagThing[] {
  if (query.trim() === '' || matchesQuery([tag.name], query)) {
    return [];
  }

  return [...carriers.devices, ...carriers.entities].filter((thing) =>
    matchesQuery([thing.label], query),
  );
}

/**
 * Whether a tag is shown for a search: its name, or something it is on.
 *
 * @param tag - The tag.
 * @param carriers - What it is on.
 * @param query - What was typed.
 * @returns True when it shows.
 */
export function isTagShown(
  tag: Pick<TagView, 'name'>,
  carriers: TagCarriers,
  query: string,
): boolean {
  return matchesQuery([tag.name], query) || tagHits(tag, carriers, query).length > 0;
}

/**
 * The roles that grant something by a tag: one of their permissions is scoped to it.
 *
 * @param tag - The tag.
 * @param roles - The roles, as far as the viewer may read them.
 * @returns Those roles.
 */
export function rolesCarrying(
  tag: Pick<TagView, 'key'>,
  roles: readonly RoleView[],
): readonly RoleView[] {
  const scope = `tag.${tag.key}`;

  return roles.filter((role) => role.permissions.some((grant) => grant.scope === scope));
}

/**
 * The parts of a count: "3 devices", "1 entity", leaving out what is none.
 *
 * @param counts - How many devices and entities.
 * @param counts.deviceCount - Devices.
 * @param counts.entityCount - Entities.
 * @returns The parts.
 */
function countParts(counts: {
  readonly deviceCount: number;
  readonly entityCount: number;
}): string[] {
  return [
    counts.deviceCount === 0
      ? null
      : translate('library.tags.devices', {
          count: counts.deviceCount,
          defaultValue_one: '{{count}} device',
          defaultValue_other: '{{count}} devices',
        }),
    counts.entityCount === 0
      ? null
      : translate('library.tags.entities', {
          count: counts.entityCount,
          defaultValue_one: '{{count}} entity',
          defaultValue_other: '{{count}} entities',
        }),
  ].filter((part) => part !== null);
}

/**
 * A tag's line: "3 devices · 1 entity", or "Nothing yet".
 *
 * @param counts - How many devices and entities.
 * @param counts.deviceCount - Devices.
 * @param counts.entityCount - Entities.
 * @returns The line.
 */
export function describeTag(counts: {
  readonly deviceCount: number;
  readonly entityCount: number;
}): string {
  const parts = countParts(counts);

  return parts.length === 0
    ? translate('library.tags.nothingYet', 'Nothing yet')
    : parts.join(' · ');
}

/**
 * A tag's use in a sentence: "3 devices and 1 entity", or "nothing yet".
 *
 * @param counts - How many devices and entities.
 * @param counts.deviceCount - Devices.
 * @param counts.entityCount - Entities.
 * @returns The words.
 */
export function describeTagLong(counts: {
  readonly deviceCount: number;
  readonly entityCount: number;
}): string {
  const parts = countParts(counts);

  return parts.length === 0
    ? translate('library.tags.nothingYetLower', 'nothing yet')
    : listFormat({ style: 'long', type: 'conjunction' }).format(parts);
}

// The same empty list each time: a new one per render would undo the memos built on it.
const NO_ROLES: readonly RoleView[] = [];

/** What the page reads. */
export type TagData = {
  readonly house: TagHouse;

  /** The icons of the devices and entities, by id. */
  readonly icons: ReturnType<typeof useEntityDirectory>['icons'];

  /** The roles, when the viewer may read them; none otherwise. */
  readonly roles: readonly RoleView[];

  /** Whether the devices or the entities have a first answer to come: what carries a tag is not known. */
  readonly isWaiting: boolean;
};

/**
 * Reads the house as the tags show it, and the roles when the viewer may list them.
 *
 * @param tags - Every tag, for the scopes an entity's write is judged by.
 * @returns See {@link TagData}.
 */
export function useTagCarriers(tags: readonly TagView[]): TagData {
  const can = useSession((state) => state.can);
  // Who may list roles is who may list people: `GET /roles` asks for `user:read`.
  const canReadRoles = can('user:read');
  const canWriteDevice = can('device:write');
  const directory = useEntityDirectory();

  const vendors = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.vendors,
    /**
     * Reads the vendors, for their names: a device carries the vendor's id.
     *
     * @param context - What TanStack Query provides, including the cancellation signal.
     * @param context.signal - Cancels the request when the component goes away.
     * @returns Every vendor the hub has loaded, or none while it is away.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      try {
        return await fetchVendors(signal);
      } catch {
        // The names are a nicety: the ids stand in for them.
        return [];
      }
    },
  });

  const roles = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.roles,
    queryFn: signalled(fetchRoles),
    enabled: canReadRoles,
  });

  const house = useMemo(
    () =>
      buildTagHouse({
        devices: directory.devices,
        entities: directory.entities,
        areas: directory.areas,
        vendorNames: vendorNamesOf(vendors.data ?? []),
        canWriteDevice,
        /**
         * Whether the viewer may change an entity, by the scopes the API judges it by.
         *
         * @param entity - The entity.
         * @param deviceTagIds - The tags on its device.
         * @returns True when they may.
         */
        canWriteEntity: (entity, deviceTagIds) =>
          can('entity:write', entityScopesOf(entity, tags, deviceTagIds)),
      }),
    [
      directory.devices,
      directory.entities,
      directory.areas,
      vendors.data,
      canWriteDevice,
      can,
      tags,
    ],
  );

  return {
    house,
    icons: directory.icons,
    isWaiting: directory.isWaiting,
    roles: canReadRoles ? (roles.data ?? NO_ROLES) : NO_ROLES,
  };
}
