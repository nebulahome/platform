/**
 * The kinds of device something holds, for the few glyphs a tile has room for: one for each icon,
 * the commonest first, so that thirty lamps are a lamp and not thirty.
 */
import type { DeviceView } from '@nebulahome/contracts';

/** What a kind is read from. */
type KindInput = Pick<DeviceView, 'icon' | 'transport' | 'vendorId'>;

/** One kind: what tells it from the others, and a device of it to draw. */
export type DeviceKind<T extends KindInput> = { readonly key: string; readonly device: T };

/**
 * One device for each kind, the commonest first.
 *
 * A device without an icon is drawn by how it is reached (`DeviceIcon`), so those are told apart by
 * their transport.
 *
 * @param devices - The devices.
 * @returns The kinds; as many as there are different drawings.
 */
export function deviceKindsOf<T extends KindInput>(devices: readonly T[]): DeviceKind<T>[] {
  const kinds = new Map<string, { readonly device: T; count: number }>();

  for (const device of devices) {
    const key = device.icon ?? `:${device.transport}`;
    const kind = kinds.get(key);

    if (kind === undefined) {
      kinds.set(key, { device, count: 1 });
    } else {
      kind.count += 1;
    }
  }

  // Ties keep the order of the list, so the glyphs do not move between two reads.
  return [...kinds]
    .sort(([, one], [, other]) => other.count - one.count)
    .map(([key, { device }]) => ({ key, device }));
}
