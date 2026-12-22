/**
 * The devices something brought to the house, as the strip of its tile draws them: one glyph for
 * each kind, the commonest first.
 */
import type { DeviceView } from '@nebulahome/contracts';
import type { GroupTileMember } from '@nebulahome/ui';

import { deviceKindsOf } from '@/library/device-kinds';
import { DeviceIcon, useDeviceIcons, type DeviceIcons } from '@/routes/library/device-icon';

/**
 * Groups devices by whose tile they are on, and reads the icons those tiles draw - one for each
 * kind, so that a house of hundreds asks for a handful.
 *
 * @param devices - The devices; undefined while they are read, or for somebody who may not see them.
 * @param ownerOf - Whose tile a device is on; nothing for one on none.
 * @returns The devices by tile, and the icons.
 */
export function useDevicesByOwner(
  devices: readonly DeviceView[] | undefined,
  ownerOf: (device: DeviceView) => string | null | undefined,
): { readonly devicesBy: ReadonlyMap<string, readonly DeviceView[]>; readonly icons: DeviceIcons } {
  const devicesBy = new Map<string, DeviceView[]>();

  for (const device of devices ?? []) {
    const owner = ownerOf(device) ?? null;

    if (owner !== null) {
      const list = devicesBy.get(owner);

      if (list === undefined) {
        devicesBy.set(owner, [device]);
      } else {
        list.push(device);
      }
    }
  }

  const icons = useDeviceIcons(
    [...devicesBy.values()].flatMap((each) => deviceKindsOf(each).map((kind) => kind.device)),
  );

  return { devicesBy, icons };
}

/**
 * The chips of a tile's strip.
 *
 * @param devices - The devices on the tile.
 * @param icons - The icons read.
 * @returns One member for each kind.
 */
export function deviceMembersOf(
  devices: readonly DeviceView[],
  icons: DeviceIcons,
): GroupTileMember[] {
  return deviceKindsOf(devices).map(({ key, device }) => ({
    key,
    icon: (
      <DeviceIcon
        icon={device.icon === null ? undefined : icons.get(device.icon)}
        device={device}
        size={15}
      />
    ),
  }));
}
