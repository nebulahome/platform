/**
 * A device as a card reads it through `useDevice` (ROOT PLAN_INTEGRATIONS_V2.md §5.11): what it
 * is, and its entities by the key and index its integration gives them.
 *
 * A device reached more than one way is listed once, by the way that holds it, with the entities
 * that lead across every way. Each entity is found where it sits: an entity linked to others sits
 * on every way its sources come from, by their keys (`switch#2`); one that is not sits on its own
 * device. A lookup asks first the ways of the vendor the card prefers - an integration's card, its
 * own vendor - then the holder, and always answers the entity that leads.
 */
import type {
  DeviceView as ApiDeviceView,
  EntityView as ApiEntityView,
} from '@nebulahome/contracts';
import type { DeviceView, EntityView } from '@nebulahome/ui-contract/hooks';

/** Where an entity sits: on which way into its device, as which key and repetition. */
type Place = {
  readonly way: string;
  readonly key: string;
  readonly index: number | null;
};

/** An entity of the device, with where it sits. */
type Placed = {
  readonly entity: ApiEntityView;
  readonly places: readonly Place[];
};

/**
 * A key as a linked entity's source writes it: `switch`, or `switch#2` with its repetition.
 *
 * @param written - The key, written.
 * @returns The key, and its repetition or null.
 */
function keyOf(written: string): { readonly key: string; readonly index: number | null } {
  const at = written.lastIndexOf('#');
  const index = at === -1 ? Number.NaN : Number(written.slice(at + 1));

  return Number.isInteger(index) && index > 0
    ? { key: written.slice(0, at), index }
    : { key: written, index: null };
}

/**
 * Where one of a device's entities sits.
 *
 * @param entity - The entity, as the API lists it: one that leads.
 * @param device - Its device.
 * @returns Its places, each once.
 */
function placesOf(entity: ApiEntityView, device: ApiDeviceView): Place[] {
  // A device reached one way: every entity it lists is its own, whoever reports it.
  const own = device.linked === null ? device.id : entity.source;
  const places = [
    ...(entity.key === null ? [] : [{ way: own, key: entity.key, index: entity.index }]),
    ...(entity.linked?.sources ?? []).flatMap((source) =>
      source.key === null ? [] : [{ way: source.deviceId, ...keyOf(source.key) }],
    ),
  ];
  const seen = new Set<string>();

  return places.filter((place) => {
    const id = `${place.way}\n${place.key}\n${String(place.index)}`;
    const isNew = !seen.has(id);

    seen.add(id);

    return isNew;
  });
}

/**
 * A device as a card reads it.
 *
 * @param device - The device, as the API lists it.
 * @param entities - The house's entities, as the API lists them: those of the device are picked.
 * @param preferVendor - The vendor whose ways are asked first; null to ask the holder only.
 * @param viewOf - An entity as a card sees it, its newest reading laid over.
 * @returns The device.
 */
export function deviceViewOf(
  device: ApiDeviceView,
  entities: readonly ApiEntityView[],
  preferVendor: string | null,
  viewOf: (entity: ApiEntityView) => EntityView,
): DeviceView {
  const listed = new Set<string>(device.entityIds);
  const placed: Placed[] = entities
    .filter((entity) => listed.has(entity.entityId))
    .map((entity) => ({ entity, places: placesOf(entity, device) }));
  const ways = [
    ...(device.linked?.ways ?? [])
      .filter((way) => preferVendor !== null && way.vendorId === preferVendor)
      .map((way) => way.deviceId),
    device.id,
  ];

  /**
   * The entities of one key on one way, by repetition.
   *
   * @param way - The way.
   * @param key - The key.
   * @returns Each, with its repetition, ordered by it.
   */
  const on = (way: string, key: string) =>
    placed
      .flatMap(({ entity, places }) =>
        places
          .filter((place) => place.way === way && place.key === key)
          .map((place) => ({ entity, index: place.index })),
      )
      .sort((left, right) => (left.index ?? 0) - (right.index ?? 0));

  return {
    id: device.id,
    name: device.name,
    icon: device.icon,
    areaId: device.areaKey,
    vendorId: device.vendorId,
    driverId: device.driverId,
    model: device.model,
    // The platform's own devices and a package's are there while the platform is.
    isAvailable: device.origin === 'integration' ? device.state === 'running' : true,

    /**
     * One entity of the device, by key and repetition.
     *
     * @param key - The key.
     * @param index - The repetition; none for a key the device has once.
     * @returns The entity that leads, or undefined.
     */
    entity: (key, index) => {
      for (const way of ways) {
        const found = on(way, key).find((each) => each.index === (index ?? null));

        if (found !== undefined) {
          return viewOf(found.entity);
        }
      }

      return undefined;
    },

    /**
     * Every entity of one key, from the first way that has any.
     *
     * @param key - The key.
     * @returns The entities that lead, by repetition.
     */
    entities: (key) => {
      for (const way of ways) {
        const found = on(way, key);

        if (found.length > 0) {
          return found.map((each) => viewOf(each.entity));
        }
      }

      return [];
    },
  };
}
