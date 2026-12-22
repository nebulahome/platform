/**
 * The house as the scene editor reads it: its entities, devices, areas and tags, and what a
 * block stands for in it.
 *
 * Not the automations' `EditorHouseProvider`, which also reads automations, packages and
 * calendars: somebody may be let edit scenes and none of those. It changes when the house does,
 * not with every reading, so a grid of two hundred blocks is not drawn again whenever a sensor
 * speaks; what an entity is now is asked for (`stateOf`), or followed by the one part that shows
 * it (`useStatesOf`).
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';

import {
  membersOf,
  type AreaView,
  type CapabilityState,
  type DeviceView,
  type EntityView,
  type SceneTarget,
  type TagView,
} from '@nebulahome/contracts';

import { capabilityStateOf } from '@/library/entity-control';
import { useLive } from '@/live/live-store';
import {
  useTargetDirectory,
  type TargetDirectory,
} from '@/routes/library/targets/use-target-directory';
import { useAreas } from '@/routes/library/use-areas';

/** The house, and what is asked of it. */
export type SceneHouse = Omit<TargetDirectory, 'readings' | 'isWaiting'> & {
  readonly entityOf: (entityId: string) => EntityView | undefined;
  readonly deviceOf: (entity: EntityView) => DeviceView | undefined;
  readonly areaOf: (areaKey: string) => AreaView | undefined;
  readonly tagOf: (tagKey: string) => TagView | undefined;

  /** The entities a block stands for; none for one that is missing. */
  readonly entitiesOf: (target: SceneTarget) => readonly EntityView[];

  /** Whether what a block names is in the house; true too while that cannot be told. */
  readonly has: (target: SceneTarget) => boolean;

  /** An entity's state now. */
  readonly stateOf: (entity: EntityView) => CapabilityState;
};

/**
 * Answers what the editor asks of a directory.
 *
 * @param directory - What was read.
 * @param isUnread - Whether some of it is not read yet, or could not be: nothing is missing then.
 * @returns The house.
 */
export function sceneHouseOf(
  directory: Omit<TargetDirectory, 'readings' | 'isWaiting'>,
  isUnread = directory.isPending,
): SceneHouse {
  const { entities, devices, areas, tags, house } = directory;
  const entityById = new Map<string, EntityView>(entities.map((each) => [each.entityId, each]));
  // A device by its id, and by each entity it holds: one of a package's or a derived one names no
  // device as its source.
  const deviceById = new Map(devices.map((each) => [each.id, each]));
  const deviceByEntity = new Map<string, DeviceView>(
    devices.flatMap((each) => each.entityIds.map((entityId) => [entityId, each] as const)),
  );
  const areaByKey = new Map(areas.map((each) => [each.key, each]));
  const tagByKey = new Map(tags.map((each) => [each.key, each]));

  return {
    ...directory,

    /**
     * Finds an entity.
     *
     * @param entityId - Its address.
     * @returns The entity.
     */
    entityOf: (entityId) => entityById.get(entityId),

    /**
     * Finds an entity's device.
     *
     * @param entity - The entity.
     * @returns The device; undefined for one that has none.
     */
    deviceOf: (entity) => deviceById.get(entity.source) ?? deviceByEntity.get(entity.entityId),

    /**
     * Finds an area.
     *
     * @param areaKey - Its key.
     * @returns The area.
     */
    areaOf: (areaKey) => areaByKey.get(areaKey),

    /**
     * Finds a tag.
     *
     * @param tagKey - Its key.
     * @returns The tag.
     */
    tagOf: (tagKey) => tagByKey.get(tagKey),

    /**
     * Resolves a target.
     *
     * @param target - The target.
     * @returns Its entities.
     */
    entitiesOf: (target) =>
      membersOf(target, house).flatMap((entityId) => entityById.get(entityId) ?? []),

    /**
     * Says whether what a target names is there.
     *
     * @param target - The target.
     * @returns False for something gone.
     */
    has: (target) =>
      isUnread ||
      (target.kind === 'entity'
        ? entityById.has(target.entityId)
        : target.kind === 'area'
          ? areaByKey.has(target.areaKey)
          : tagByKey.has(target.tagKey)),

    /**
     * Reads an entity's state now.
     *
     * @param entity - The entity.
     * @returns Its state.
     */
    stateOf: (entity) => capabilityStateOf(entity, useLive.getState().readings[entity.entityId]),
  };
}

/** The house, for what is drawn inside the editor. */
const SceneHouseContext = createContext<SceneHouse | null>(null);

/**
 * Reads the house for what is drawn inside.
 *
 * @param props - The editor.
 * @param props.children - The editor.
 * @returns The provider.
 */
export function SceneHouseProvider(props: { readonly children: ReactNode }) {
  const { entities, devices, areas, tags, icons, house, isPending, error } = useTargetDirectory();
  const rooms = useAreas();
  const isUnread = isPending || error !== null || rooms.isPending || rooms.isError;

  // The readings are left out: they change several times a second.
  const value = useMemo(
    () =>
      sceneHouseOf({ entities, devices, areas, tags, icons, house, isPending, error }, isUnread),
    [entities, devices, areas, tags, icons, house, isPending, error, isUnread],
  );

  return <SceneHouseContext value={value}>{props.children}</SceneHouseContext>;
}

/**
 * The house, inside the editor.
 *
 * @returns The house.
 * @throws {Error} Outside the editor.
 */
export function useSceneHouse(): SceneHouse {
  const house = useContext(SceneHouseContext);

  if (house === null) {
    throw new Error('useSceneHouse is used outside a SceneHouseProvider');
  }

  return house;
}

/**
 * The states of some entities, followed as they change.
 *
 * @param entities - Which.
 * @returns Their states, in the same order.
 */
export function useStatesOf(entities: readonly EntityView[]): readonly CapabilityState[] {
  const readings = useLive(
    useShallow((state) => entities.map((entity) => state.readings[entity.entityId])),
  );

  return entities.map((entity, index) => capabilityStateOf(entity, readings[index]));
}

/**
 * Whether an entity can be reached now, followed as it changes.
 *
 * @param entity - The entity; undefined for a block that stands for none, or for many.
 * @returns False when it cannot.
 */
export function useIsReachable(entity: EntityView | undefined): boolean {
  return useLive(
    (state) =>
      entity === undefined || (state.readings[entity.entityId]?.isAvailable ?? entity.isAvailable),
  );
}
