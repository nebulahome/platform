/**
 * Picks entities to exclude from a dynamic `area` or `tag` target.
 *
 * Up to four members render inline as dashed strike-through chips; five or more open a searchable
 * dropdown grouped by room in house-tree order, with "Not in a room" last and no heading when all
 * members share one room. Ids no longer among the current members are dropped on the next change.
 *
 * Each is named by its device, which is what a person knows it by, with the entity's own name
 * under it when it says something else.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { AreaView, CapabilityState, DeviceView, EntityView } from '@nebulahome/contracts';
import { pickedSummary } from '@nebulahome/ui';

import { capabilityStateOf } from '@/library/entity-control';
import { entityKindOf } from '@/library/entity-kind';
import { readingOf } from '@/library/entity-reading';
import { buildEntityTree, type DeviceGroup } from '@/library/entity-tree';
import { isActiveState } from '@/library/history-series';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { ManyOf, type ChoiceOption } from '@/routes/library/automation-tree/panel/fields/one-of';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { EntityTile } from '@/routes/library/entity-tile';
import { domainNoun } from '@/routes/library/targets/target-words';

/** Ordered group of entities under an optional room heading. */
type RoomBucket = {
  readonly heading: string | undefined;
  readonly entries: readonly {
    readonly entity: EntityView;
    readonly deviceName: string | undefined;
  }[];
};

/**
 * Flattens device groups while attaching each entity's device name.
 *
 * @param groups - Device groups produced by {@link buildEntityTree}.
 * @returns Flat list of entities with their owning device name.
 */
function flattenDevices(
  groups: readonly DeviceGroup[],
): { readonly entity: EntityView; readonly deviceName: string | undefined }[] {
  return groups.flatMap((group) =>
    group.entities.map((entity) => ({ entity, deviceName: group.device?.name })),
  );
}

/**
 * Places member entities into room buckets in house-tree order ("Not in a room" last).
 *
 * @param members - Accepted members of the selected domain, before exclusion.
 * @param areas - All areas in the house.
 * @param devices - All devices in the house.
 * @param unplacedLabel - Label used when unplaced entities appear alongside room buckets.
 * @returns Ordered room buckets, omitting headings when only one room is present.
 */
function roomBucketsOf(
  members: readonly EntityView[],
  areas: readonly AreaView[],
  devices: readonly DeviceView[],
  unplacedLabel: string,
): RoomBucket[] {
  const tree = buildEntityTree({ areas, devices, entities: members });
  const raw: RoomBucket[] = [];

  for (const floor of tree.floors) {
    if (floor.onFloor.length > 0) {
      raw.push({ heading: floor.floor.name, entries: flattenDevices(floor.onFloor) });
    }

    for (const room of floor.rooms) {
      raw.push({ heading: room.room.name, entries: flattenDevices(room.devices) });
    }
  }

  if (tree.unplaced.length > 0) {
    raw.push({ heading: unplacedLabel, entries: flattenDevices(tree.unplaced) });
  }

  if (raw.length <= 1) {
    return raw.map((bucket) => ({ heading: undefined, entries: bucket.entries }));
  }

  return raw;
}

/** Props for {@link ExcludeField}. */
export type ExcludeFieldProps = {
  /** Accepted member entities of the target's domain, before exclusion. */
  readonly members: readonly EntityView[];

  /** Currently excluded entity ids. */
  readonly value: readonly string[];

  /** Called with the updated list of excluded entity ids (stale ids dropped). */
  readonly onChange: (exclude: string[]) => void;

  /** Effective domain of the target, used to word the dropdown search placeholder. */
  readonly domain?: string | undefined;

  /** Hides the visual label when rendered inside a titled panel section. */
  readonly isLabelHidden?: boolean;

  /** Areas for room grouping when rendered outside {@link EditorHouseProvider}. */
  readonly areas?: readonly AreaView[];

  /** Devices for subline naming when rendered outside {@link EditorHouseProvider}. */
  readonly devices?: readonly DeviceView[];

  /** Live state lookup when rendered outside {@link EditorHouseProvider}. */
  readonly stateOf?: (entityId: string) => CapabilityState | undefined;
};

/**
 * Renders the Exclude control for an `area` or `tag` target.
 *
 * @param props - See {@link ExcludeFieldProps}.
 * @returns The field, or null when the target has no members.
 */
export function ExcludeField(props: ExcludeFieldProps) {
  const { t } = useTranslation();
  const {
    members,
    value,
    onChange,
    domain,
    isLabelHidden = false,
    areas,
    devices,
    stateOf,
  } = props;
  const house = useEditorHouse();
  const isDropdown = members.length > 4;

  const iconIds = useMemo(() => members.map((member) => member.icon), [members]);
  const icons = useCatalogueIcons(iconIds);

  if (members.length === 0) {
    return null;
  }

  const memberIds = new Set(members.map((member) => String(member.entityId)));
  const currentExcluded = value.filter((id) => memberIds.has(id));
  const buckets = roomBucketsOf(
    members,
    areas ?? house.areas,
    devices ?? house.devices,
    t('entityPicker.entityPickerTree.notInARoom', 'Not in a room'),
  );
  const readState = stateOf ?? house.stateOf;

  const options: ChoiceOption[] = buckets.flatMap((bucket) =>
    bucket.entries.map(({ entity, deviceName }) => {
      const entityId = String(entity.entityId);
      const isExcluded = currentExcluded.includes(entityId);
      const reading = isDropdown ? readingOf(entity, undefined) : undefined;
      const state = readState(entityId) ?? capabilityStateOf(entity, undefined);

      return {
        value: entityId,
        label: deviceName ?? entity.name,
        leading: (
          <EntityTile
            icon={entity.icon === null ? undefined : icons.get(entity.icon)}
            kind={entityKindOf(entity)}
            isActive={isActiveState(state)}
            isAvailable={entity.isAvailable}
            size={isDropdown ? 'small' : 'tiny'}
          />
        ),
        title: isExcluded
          ? t('automationPanels.exclude.excluded', 'Excluded. Press to put it back.')
          : t('automationPanels.exclude.press', 'Press to exclude'),
        ...(deviceName === undefined || deviceName === entity.name ? {} : { note: entity.name }),
        ...(reading === undefined ? {} : { meta: reading.text }),
        ...(bucket.heading === undefined ? {} : { group: bucket.heading }),
      };
    }),
  );

  const nouns =
    domain === undefined
      ? t('targets.picker.tab.entities', 'Entities').toLocaleLowerCase()
      : domainNoun(domain, members.length);

  return (
    <ManyOf
      label={t('automationPanels.exclude.title', 'Exclude')}
      isLabelHidden={isLabelHidden}
      options={options}
      value={currentExcluded}
      tone="exclude"
      hasSearch
      searchPlaceholder={t('automationPanels.exclude.search', 'Search {{nouns}}…', { nouns })}
      hasClear
      isGrouped
      noteLayout="subline"
      summary={(chosen) =>
        pickedSummary(
          chosen.map((option) => option.label),
          t('automationPanels.exclude.none', 'None'),
        ).text
      }
      onChange={(next) => {
        onChange(next.filter((id) => memberIds.has(id)));
      }}
    />
  );
}
