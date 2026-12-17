/**
 * What the Areas page shows of each room: its devices - each with its kind, whether it is on and a
 * short state ("21.4 °C · 48%", "On") - how many are on, and the room's temperature and humidity;
 * and the devices in no room.
 *
 * Worked out from the devices, entities and live readings the library already reads
 * (`useEntityDirectory`): pure in {@link summariseRooms}, so it is tested without the page.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import type { AreaView, DeviceView, EntityView } from '@nebulahome/contracts';

import { numberFormat } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import type { HouseTree } from '@/lib/area-tree';
import { deviceGroupOf, type DeviceGroup } from '@/lib/device-kind';
import { signalled } from '@/lib/signalled';
import { fetchVendors, LIBRARY_QUERY_KEYS } from '@/library/api';
import { bySource, vendorNamesOf } from '@/library/device-entities';
import type { LiveReading } from '@/live/live-store';
import { isActiveOf, roomOf, seenIn } from '@/routes/dashboard/cards/overview-counts';
import type { DeviceIcons } from '@/routes/library/device-icon';
import { useEntityDirectory } from '@/routes/library/entity-picker/use-entity-directory';
import { useAreas } from '@/routes/library/use-areas';

/** A device as the Areas page shows it. */
export type RoomDevice = {
  readonly device: DeviceView;

  /** What kind of thing it is: its group in the room dialog. */
  readonly group: DeviceGroup;

  /** Whether any of its entities is on, open or at work. */
  readonly isOn: boolean;

  /** Its state in a word: the climate it reads, else On or Off, else nothing. */
  readonly stateText: string;

  /** The name of its integration. */
  readonly vendorName: string;
};

/** A room as the Areas page shows it. */
export type RoomSummary = {
  readonly room: AreaView;
  readonly devices: readonly RoomDevice[];

  /** How many of its devices are on. */
  readonly onCount: number;

  /** Its temperature now, from a thermometer or a thermostat in it. */
  readonly temperature: number | undefined;

  /** Its humidity now. */
  readonly humidity: number | undefined;
};

/** What the page reads. */
export type RoomSummaries = {
  readonly tree: HouseTree | null;
  readonly areas: readonly AreaView[];

  /** Each room by id. */
  readonly rooms: ReadonlyMap<string, RoomSummary>;

  /** The devices in no room. */
  readonly loose: readonly RoomDevice[];
  readonly icons: DeviceIcons;
  readonly isPending: boolean;

  /** Whether the areas could not be read. */
  readonly isError: boolean;
};

/**
 * Says a temperature and a humidity: "21.4 °C · 48%".
 *
 * @param temperature - In °C.
 * @param humidity - In percent, or undefined.
 * @returns The words.
 */
export function climateText(temperature: number, humidity: number | undefined): string {
  const degrees = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    temperature,
  );

  return humidity === undefined
    ? translate('library.areas.temperature', '{{degrees}} °C', { degrees })
    : translate('library.areas.climate', '{{degrees}} °C · {{humidity}}%', {
        degrees,
        humidity: numberFormat({ maximumFractionDigits: 0 }).format(humidity),
      });
}

/**
 * Works out the rooms and the devices in none.
 *
 * @param input - What the library read.
 * @param input.tree - The house.
 * @param input.devices - Every device.
 * @param input.entities - Every entity.
 * @param input.readings - The live readings.
 * @param input.vendorNames - The integrations' names, by id.
 * @returns Each room by id, and the devices in no room.
 */
export function summariseRooms(input: {
  readonly tree: HouseTree | null;
  readonly devices: readonly DeviceView[];
  readonly entities: readonly EntityView[];
  readonly readings: Readonly<Record<string, LiveReading>>;
  readonly vendorNames: ReadonlyMap<string, string>;
}): { readonly rooms: Map<string, RoomSummary>; readonly loose: RoomDevice[] } {
  const { tree, devices, entities, readings, vendorNames } = input;
  const groups = bySource(entities, devices);

  /**
   * A device as the page shows it.
   *
   * @param device - The device.
   * @returns It, with its kind and state.
   */
  const shown = (device: DeviceView): RoomDevice => {
    const own = groups.get(device.id) ?? [];
    const seen = seenIn(own, readings, null);
    const climate = roomOf(seen);
    const group = deviceGroupOf(own);
    const onOff = seen.find((each) => each.state.on_off !== undefined);

    return {
      device,
      group,
      isOn: seen.some((each) => isActiveOf(each.state) === true),
      stateText:
        group === 'climate' && climate.temperature !== undefined
          ? climateText(climate.temperature, climate.humidity)
          : onOff === undefined
            ? ''
            : onOff.state.on_off?.isOn === true
              ? translate('library.areas.on', 'On')
              : translate('library.areas.off', 'Off'),
      vendorName: vendorNames.get(device.vendorId) ?? device.vendorId,
    };
  };

  const rooms = new Map<string, RoomSummary>();

  for (const node of tree?.floors ?? []) {
    for (const room of node.rooms) {
      const inRoom = devices.filter((device) => device.areaId === room.id).map(shown);
      const climate = roomOf(seenIn(entities, readings, room.key));

      rooms.set(room.id, {
        room,
        devices: inRoom,
        onCount: inRoom.filter((each) => each.isOn).length,
        temperature: climate.temperature,
        humidity: climate.humidity,
      });
    }
  }

  return { rooms, loose: devices.filter((device) => device.areaId === null).map(shown) };
}

/**
 * Reads the rooms as the Areas page shows them.
 *
 * @returns See {@link RoomSummaries}.
 */
export function useRoomSummaries(): RoomSummaries {
  const { tree, areas, isPending, isError } = useAreas();
  const directory = useEntityDirectory();
  const vendors = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.vendors,
    queryFn: signalled(fetchVendors),
  });
  const vendorNames = useMemo(() => vendorNamesOf(vendors.data ?? []), [vendors.data]);
  const { devices, entities, readings, icons } = directory;
  const { rooms, loose } = useMemo(
    () => summariseRooms({ tree, devices, entities, readings, vendorNames }),
    [tree, devices, entities, readings, vendorNames],
  );

  return {
    tree,
    areas,
    rooms,
    loose,
    icons,
    isPending: isPending || directory.isPending,
    isError,
  };
}
