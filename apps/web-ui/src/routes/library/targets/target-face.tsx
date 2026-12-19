/**
 * Computes the closed-field presentation of any {@link Target} value (empty, single entity,
 * explicit list, room, floor, whole house, tag, or missing / partially missing).
 */
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';

import {
  membersOf,
  type AreaView,
  type DeviceView,
  type EntityView,
  type Target,
} from '@nebulahome/contracts';
import { AppIcon, IconWell } from '@nebulahome/ui';

import { ROOM_ICON_FALLBACK, roomColorOf } from '@/lib/room-icons';
import { TAG_ICON_FALLBACK } from '@/lib/tag-icons';
import { capabilityStateOf } from '@/library/entity-control';
import { entityKindOf } from '@/library/entity-kind';
import { readingOf } from '@/library/entity-reading';
import { isActiveState } from '@/library/history-series';
import { DeviceIcon } from '@/routes/library/device-icon';
import { EntityTile } from '@/routes/library/entity-tile';
import { isEntityOnlyPick, type PickKind } from '@/routes/library/targets/pick';
import { countWords } from '@/routes/library/targets/target-words';
import { TileStack } from '@/routes/library/targets/tile-stack';
import type { TargetDirectory } from '@/routes/library/targets/use-target-directory';

/** Inputs needed to compute a {@link TargetFaceModel}. */
export type TargetFaceInput = {
  readonly value: Target | null;
  readonly pick: readonly PickKind[];
  readonly directory: TargetDirectory;
  readonly accept?: ((entity: EntityView) => boolean) | undefined;
  readonly emptyLabel?: string | undefined;
  readonly size: 'compact' | 'medium';
  readonly t: TFunction;
};

/** Rendered slots and flags consumed by `TargetField`. */
export type TargetFaceModel = {
  readonly lead: ReactNode;
  readonly value: ReactNode;
  readonly valueKey: string;
  readonly note: ReactNode;
  readonly trailing: ReactNode;
  readonly title: string | undefined;
  readonly isPlaceholder: boolean;
  readonly isInvalid: boolean;
  readonly isValueKept: boolean;
  readonly isValueMono: boolean;
};

/**
 * Maps each entity id to its owning device's display name (matching `source` or `entityIds`).
 *
 * @param entities - All entities in the directory.
 * @param devices - All devices in the directory.
 * @returns Map of entity id to device name.
 */
function deviceNamesOf(
  entities: readonly EntityView[],
  devices: readonly DeviceView[],
): Map<string, string> {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const byEntityId = new Map(
    devices.flatMap((device) => device.entityIds.map((id) => [id, device] as const)),
  );
  const names = new Map<string, string>();

  for (const entity of entities) {
    const device = byId.get(entity.source) ?? byEntityId.get(entity.entityId);
    if (device !== undefined) {
      names.set(entity.entityId, device.name);
    }
  }

  return names;
}

/**
 * Builds the danger face shared by missing entity, area, and tag targets.
 *
 * @param keyOrId - Deleted entity address or area/tag key.
 * @param isCompact - Whether compact layout hides the leading icon well.
 * @param t - Translation function.
 * @returns The missing face model.
 */
function missingFace(keyOrId: string, isCompact: boolean, t: TFunction): TargetFaceModel {
  return {
    lead: isCompact ? undefined : (
      <IconWell size={26} tone="danger">
        <AppIcon id="unlink-2" size={15} />
      </IconWell>
    ),
    value: keyOrId,
    valueKey: `missing:${keyOrId}`,
    note: undefined,
    trailing: <span className="text-danger">{t('targets.field.missing', 'Missing')}</span>,
    title: t('targets.field.gone', '{{name}} no longer exists. Choose another.', {
      name: keyOrId,
    }),
    isPlaceholder: false,
    isInvalid: true,
    isValueKept: false,
    isValueMono: true,
  };
}

/**
 * Computes the room, floor, or whole-house icon well and tooltip title.
 *
 * @param area - Resolved area view.
 * @param areaById - Area lookup map for the room's parent floor name.
 * @param directory - Directory providing catalogue icons.
 * @param isCompact - Whether compact layout hides the leading well.
 * @param t - Translation function.
 * @returns Lead node, label, and tooltip title.
 */
function areaVisuals(
  area: AreaView,
  areaById: ReadonlyMap<string, AreaView>,
  directory: TargetDirectory,
  isCompact: boolean,
  t: TFunction,
): { readonly lead: ReactNode; readonly label: string; readonly title: string } {
  if (area.kind === 'house') {
    const label = t('targets.field.wholeHouse', 'Whole house');
    return {
      lead: isCompact ? undefined : (
        <IconWell size={26} tone="neutral">
          <AppIcon id="house" size={15} />
        </IconWell>
      ),
      label,
      title: label,
    };
  }

  if (area.kind === 'floor') {
    return { lead: undefined, label: area.name, title: area.name };
  }

  const floor = area.parentId === null ? undefined : areaById.get(area.parentId);
  const color = roomColorOf(area) ?? undefined;

  return {
    lead: isCompact ? undefined : (
      <IconWell size={26} tagColor={color}>
        <DeviceIcon
          icon={area.icon === null ? undefined : directory.icons.get(area.icon)}
          size={15}
          fallback={ROOM_ICON_FALLBACK}
        />
      </IconWell>
    ),
    label: area.name,
    title: [area.name, floor?.name].filter(Boolean).join(' · '),
  };
}

/**
 * Computes the face displayed on a closed `TargetField`.
 *
 * @param input - See {@link TargetFaceInput}.
 * @returns See {@link TargetFaceModel}.
 */
export function buildTargetFace(input: TargetFaceInput): TargetFaceModel {
  const { value, pick, directory, accept, emptyLabel, size, t } = input;
  const isCompact = size === 'compact';

  if (value === null) {
    const placeholder =
      emptyLabel ??
      (isEntityOnlyPick(pick)
        ? t('library.entityField.chooseAnEntity', 'Choose an entity…')
        : t('targets.field.chooseAny', 'Choose an entity or a group…'));

    return {
      lead: isCompact ? undefined : emptyLabel === undefined ? (
        <IconWell size={26} look="dashed">
          <AppIcon id="box" size={14} />
        </IconWell>
      ) : (
        <AppIcon id="radio-tower" size={15} className="shrink-0 text-foreground-muted" />
      ),
      value: placeholder,
      valueKey: 'none',
      note: undefined,
      trailing: undefined,
      title: undefined,
      isPlaceholder: true,
      isInvalid: false,
      isValueKept: false,
      isValueMono: false,
    };
  }

  const entityById = new Map<string, EntityView>(
    directory.entities.map((entity) => [entity.entityId, entity]),
  );

  if (value.kind === 'entity') {
    const entity = entityById.get(value.entityId);

    if (entity === undefined) {
      return missingFace(value.entityId, isCompact, t);
    }

    const live = directory.readings[entity.entityId];
    const reading = readingOf(entity, live);
    const deviceName = deviceNamesOf(directory.entities, directory.devices).get(entity.entityId);

    return {
      lead: (
        <EntityTile
          size={isCompact ? 'tiny' : 'field'}
          icon={entity.icon === null ? undefined : directory.icons.get(entity.icon)}
          kind={entityKindOf(entity)}
          isActive={isActiveState(capabilityStateOf(entity, live))}
          isAvailable={reading.isAvailable}
        />
      ),
      value: entity.name,
      valueKey: `entity:${entity.entityId}`,
      note: isCompact ? undefined : deviceName,
      trailing: reading.text,
      title: [entity.name, deviceName, entity.entityId].filter(Boolean).join(' · '),
      isPlaceholder: false,
      isInvalid: false,
      isValueKept: false,
      isValueMono: false,
    };
  }

  const acceptedMembers = membersOf(value, directory.house).flatMap((id) => {
    const view = entityById.get(id);
    return view !== undefined && (accept?.(view) ?? true) ? [view] : [];
  });

  if (value.kind === 'entities') {
    const missingIds = value.entityIds.filter((id) => !entityById.has(id));
    const names = acceptedMembers.map((member) => member.name);
    const tooltipParts = [...names, ...missingIds];

    return {
      lead:
        isCompact || acceptedMembers.length === 0 ? undefined : (
          <TileStack entities={acceptedMembers} directory={directory} />
        ),
      value: countWords(acceptedMembers.length, value.domain),
      valueKey: `entities:${value.entityIds.join(',')}:${value.domain ?? ''}`,
      note: isCompact || names.length === 0 ? undefined : names.join(', '),
      trailing:
        missingIds.length === 0 ? undefined : (
          <span className="text-danger">
            {t('targets.field.missingCount', {
              count: missingIds.length,
              defaultValue_one: '{{count}} missing',
              defaultValue_other: '{{count}} missing',
            })}
          </span>
        ),
      title: tooltipParts.length === 0 ? undefined : tooltipParts.join(', '),
      isPlaceholder: false,
      isInvalid: missingIds.length > 0,
      isValueKept: true,
      isValueMono: false,
    };
  }

  if (value.kind === 'area') {
    const areaByKey = new Map(directory.areas.map((area) => [area.key, area]));
    const area = areaByKey.get(value.areaKey);

    if (area === undefined) {
      return missingFace(value.areaKey, isCompact, t);
    }

    const areaById = new Map(directory.areas.map((entry) => [entry.id, entry]));
    const visuals = areaVisuals(area, areaById, directory, isCompact, t);

    return {
      lead: visuals.lead,
      value: visuals.label,
      valueKey: `area:${value.areaKey}:${value.domain ?? ''}`,
      note: undefined,
      trailing: countWords(acceptedMembers.length, value.domain),
      title: visuals.title,
      isPlaceholder: false,
      isInvalid: false,
      isValueKept: false,
      isValueMono: false,
    };
  }

  const tag = directory.tags.find((entry) => entry.key === value.tagKey);

  if (tag === undefined) {
    return missingFace(value.tagKey, isCompact, t);
  }

  return {
    lead: isCompact ? undefined : (
      <IconWell size={26} tagColor={tag.color}>
        <DeviceIcon
          icon={tag.icon === null ? undefined : directory.icons.get(tag.icon)}
          size={15}
          fallback={TAG_ICON_FALLBACK}
        />
      </IconWell>
    ),
    value: tag.name,
    valueKey: `tag:${value.tagKey}:${value.domain ?? ''}`,
    note: undefined,
    trailing: countWords(acceptedMembers.length, value.domain),
    title: tag.name,
    isPlaceholder: false,
    isInvalid: false,
    isValueKept: false,
    isValueMono: false,
  };
}
