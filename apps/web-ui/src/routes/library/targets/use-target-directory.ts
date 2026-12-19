/**
 * Everything the target field and target picker need to show entities, devices, rooms, floors,
 * tags, icons, live readings, and the resolved {@link TargetHouse} snapshot.
 *
 * Callers that allow tags use {@link useTargetDirectory}; callers restricted to entities or areas
 * use {@link useEntityOnlyDirectory} so they neither request tags nor wait on them.
 */
import { useMemo } from 'react';

import type { IconView, TagView, TargetHouse } from '@nebulahome/contracts';

import { targetHouseOfViews } from '@/library/target-house';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import {
  useEntityDirectory,
  type EntityDirectory,
} from '@/routes/library/entity-picker/use-entity-directory';
import { useTags } from '@/routes/library/use-tags';

const NO_TAGS: readonly TagView[] = [];
const NO_ICON_IDS: readonly (string | null)[] = [];

/** Directory returned to target field and picker components. */
export type TargetDirectory = EntityDirectory & {
  /** All house tags; empty when tags are not requested. */
  readonly tags: readonly TagView[];

  /** Memoised house snapshot for {@link membersOf}. */
  readonly house: TargetHouse;
};

/**
 * Merges two icon maps without allocating when the second map is empty.
 *
 * @param base - Entity and device icons.
 * @param extra - Area and tag icons.
 * @returns Combined icon map.
 */
function mergeIcons(
  base: ReadonlyMap<string, IconView>,
  extra: ReadonlyMap<string, IconView>,
): ReadonlyMap<string, IconView> {
  if (extra.size === 0) {
    return base;
  }

  return new Map([...base, ...extra]);
}

/**
 * Reads entities, devices, areas, tags, icons, live readings, and a memoised {@link TargetHouse}.
 *
 * @param isIconsWanted - Whether catalogue icons should be fetched (false for closed entity-only fields).
 * @returns See {@link TargetDirectory}.
 */
export function useTargetDirectory(isIconsWanted = true): TargetDirectory {
  const directory = useEntityDirectory(isIconsWanted);
  const tagQuery = useTags();

  const wantedExtraIcons = useMemo(
    () =>
      isIconsWanted
        ? [...directory.areas.map((area) => area.icon), ...tagQuery.tags.map((tag) => tag.icon)]
        : NO_ICON_IDS,
    [isIconsWanted, directory.areas, tagQuery.tags],
  );
  const extraIcons = useCatalogueIcons(wantedExtraIcons);
  const icons = useMemo(
    () => mergeIcons(directory.icons, extraIcons),
    [directory.icons, extraIcons],
  );
  const house = useMemo(
    () => targetHouseOfViews(directory.entities, directory.devices, directory.areas, tagQuery.tags),
    [directory.entities, directory.devices, directory.areas, tagQuery.tags],
  );

  return {
    ...directory,
    icons,
    tags: tagQuery.tags,
    house,
    isPending: directory.isPending || tagQuery.isPending,
    error: directory.error ?? tagQuery.error,
  };
}

/**
 * Reads entities, devices, areas, icons, and a {@link TargetHouse} without requesting tags.
 *
 * @param isIconsWanted - Whether entity, device, and area catalogue icons should be fetched.
 * @param isAreaIconsWanted - Whether room catalogue icons should also be fetched.
 * @returns See {@link TargetDirectory}.
 */
export function useEntityOnlyDirectory(
  isIconsWanted = true,
  isAreaIconsWanted = false,
): TargetDirectory {
  const directory = useEntityDirectory(isIconsWanted);

  const wantedAreaIcons = useMemo(
    () =>
      isIconsWanted && isAreaIconsWanted ? directory.areas.map((area) => area.icon) : NO_ICON_IDS,
    [isIconsWanted, isAreaIconsWanted, directory.areas],
  );
  const extraIcons = useCatalogueIcons(wantedAreaIcons);
  const icons = useMemo(
    () => mergeIcons(directory.icons, extraIcons),
    [directory.icons, extraIcons],
  );
  const house = useMemo(
    () => targetHouseOfViews(directory.entities, directory.devices, directory.areas, NO_TAGS),
    [directory.entities, directory.devices, directory.areas],
  );

  return {
    ...directory,
    icons,
    tags: NO_TAGS,
    house,
  };
}
