/**
 * Turns the registry views the web UI already holds into a {@link TargetHouse} snapshot.
 *
 * Each {@link EntityView} already carries its effective `domain` and `areaKey`. Tag keys are
 * merged from the entity's own `tagIds` and its device's `tagIds` (matched by `device.id` against
 * `entity.source`, or through `device.entityIds` for packaged and derived entities). The API never
 * returns linked entities, so `isLinked` is always `false`.
 */
import {
  targetHouseOf,
  type AreaView,
  type DeviceView,
  type EntityView,
  type TagView,
  type TargetHouse,
} from '@nebulahome/contracts';

/**
 * Builds a {@link TargetHouse} snapshot from the web UI's API views.
 *
 * @param entities - All entity views.
 * @param devices - All device views.
 * @param areas - All area views (house, floors, and rooms).
 * @param tags - All tag views.
 * @returns The indexed house snapshot.
 */
export function targetHouseOfViews(
  entities: readonly EntityView[],
  devices: readonly DeviceView[],
  areas: readonly AreaView[],
  tags: readonly TagView[],
): TargetHouse {
  const tagKeyById = new Map(tags.map((tag) => [tag.id, tag.key]));
  const deviceById = new Map(devices.map((device) => [device.id, device]));
  const deviceByEntityId = new Map(
    devices.flatMap((device) => device.entityIds.map((id) => [id, device] as const)),
  );
  const areaKeyById = new Map(areas.map((area) => [area.id, area.key]));

  return targetHouseOf(
    entities.map((entity) => {
      const device = deviceById.get(entity.source) ?? deviceByEntityId.get(entity.entityId);
      const tagKeySet = new Set<string>();

      for (const tagId of entity.tagIds) {
        const key = tagKeyById.get(tagId);
        if (key !== undefined) {
          tagKeySet.add(key);
        }
      }

      if (device !== undefined) {
        for (const tagId of device.tagIds) {
          const key = tagKeyById.get(tagId);
          if (key !== undefined) {
            tagKeySet.add(key);
          }
        }
      }

      return {
        entityId: entity.entityId,
        domain: entity.domain,
        areaKey: entity.areaKey,
        tagKeys: [...tagKeySet],
        isEnabled: entity.isEnabled,
        isHidden: entity.isHidden,
        isLinked: false,
      };
    }),
    areas.map((area) => ({
      key: area.key,
      parentKey: area.parentId === null ? null : (areaKeyById.get(area.parentId) ?? null),
    })),
    tags.map((tag) => tag.key),
  );
}
