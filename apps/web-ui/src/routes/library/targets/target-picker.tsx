/**
 * The configurable target picker dialog: chooses one entity, several explicit entities, a room, a
 * floor, the whole house, or a tag according to the caller's `pick` list.
 *
 * One choice is active at a time across all tabs; choosing a group clears explicit entities and
 * vice versa, and a dot marks whichever tab currently holds the choice.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  MAX_TARGET_ENTITIES,
  membersOf,
  type AreaView,
  type EntityView,
  type Target,
  type TargetChoice,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Modal,
  ModalActions,
  SearchField,
  Segmented,
  SelectField,
  type SegmentedOption,
  type SelectOption,
} from '@nebulahome/ui';

import { text } from '@/i18n/messages';
import { keepFocus } from '@/lib/keep-focus';
import { capabilityStateOf } from '@/library/entity-control';
import {
  ENTITY_FAMILIES,
  entityFamilyOf,
  entityKindOf,
  FAMILY_LABELS,
  type EntityFamily,
} from '@/library/entity-kind';
import { readingOf } from '@/library/entity-reading';
import { isActiveState } from '@/library/history-series';
import { EntityTile } from '@/routes/library/entity-tile';
import { tabsOf, type PickerTab, type PickKind } from '@/routes/library/targets/pick';
import {
  entityMatches,
  TargetPickerEntities,
} from '@/routes/library/targets/target-picker-entities';
import { TargetPickerGroups } from '@/routes/library/targets/target-picker-groups';
import { countWords, FAMILY_ICONS } from '@/routes/library/targets/target-words';
import {
  useEntityOnlyDirectory,
  useTargetDirectory,
  type TargetDirectory,
} from '@/routes/library/targets/use-target-directory';

/** What the target picker dialog needs. */
export type TargetPickerProps = {
  readonly isOpen: boolean;
  readonly onClose: () => void;

  /** Dialog heading; defaults to `"Which one?"`. */
  readonly title?: string | undefined;

  /** Allowed target kinds. */
  readonly pick: readonly PickKind[];

  /** Currently chosen target, pre-selected on open. */
  readonly value: Target | TargetChoice | null;

  /** Optional entity filter limiting choosable entities and group counts. */
  readonly accept?: ((entity: EntityView) => boolean) | undefined;

  /** Custom primary button label for a confirmed choice of `count` entities. */
  readonly confirmLabel?: ((count: number) => string) | undefined;

  /** Maximum number of explicit entities allowed when picking multiple entities. */
  readonly maxEntities?: number;

  /** Element from which the dialog grows when opening. */
  readonly origin?: HTMLElement | null;

  /** Called when the user confirms a valid choice. */
  readonly onChoose: (choice: TargetChoice, members: readonly EntityView[]) => void;
};

/**
 * Strips block-only fields (`domain`, `exclude`) from an incoming target value.
 *
 * @param value - Incoming target or choice.
 * @returns Plain picker choice, or null.
 */
function toChoice(value: Target | TargetChoice | null): TargetChoice | null {
  if (value === null) {
    return null;
  }

  switch (value.kind) {
    case 'entity':
      return { kind: 'entity', entityId: value.entityId };
    case 'entities':
      return { kind: 'entities', entityIds: [...value.entityIds] };
    case 'area':
      return { kind: 'area', areaKey: value.areaKey };
    case 'tag':
      return { kind: 'tag', tagKey: value.tagKey };
  }
}

/**
 * Returns the tab that owns `choice`, falling back to `Room` for unknown area keys.
 *
 * @param choice - Current choice.
 * @param areas - All known areas.
 * @returns Owning tab id, or null when nothing is chosen.
 */
function tabOfChoice(choice: TargetChoice | null, areas: readonly AreaView[]): PickerTab | null {
  if (choice === null) {
    return null;
  }

  if (choice.kind === 'entity' || choice.kind === 'entities') {
    return 'entities';
  }

  if (choice.kind === 'tag') {
    return 'tag';
  }

  const area = areas.find((entry) => entry.key === choice.areaKey);
  return area?.kind === 'floor' || area?.kind === 'house' ? 'floor' : 'room';
}

/**
 * Extracts explicit entity ids currently held by `choice`.
 *
 * @param choice - Current choice.
 * @returns Ordered entity ids (empty for null or group choices).
 */
function selectedEntityIdsOf(choice: TargetChoice | null): readonly string[] {
  if (choice === null) {
    return [];
  }

  if (choice.kind === 'entity') {
    return [choice.entityId];
  }

  if (choice.kind === 'entities') {
    return choice.entityIds;
  }

  return [];
}

/**
 * Turns a list of explicit entity ids into a {@link TargetChoice} matching `pick`.
 *
 * @param ids - Explicit entity ids.
 * @param pick - Allowed target kinds.
 * @returns `null` when empty, `entity` for one when allowed, else `entities`.
 */
function choiceFromIds(ids: readonly string[], pick: readonly PickKind[]): TargetChoice | null {
  const [first] = ids;

  if (first === undefined) {
    return null;
  }

  if (ids.length === 1 && pick.includes('entity')) {
    return { kind: 'entity', entityId: first };
  }

  return { kind: 'entities', entityIds: ids };
}

/** Internal props for the open session with a loaded directory. */
type TargetPickerSessionViewProps = TargetPickerProps & {
  readonly directory: TargetDirectory;
};

/**
 * Renders an open target picker session. Mounted fresh on every open so search and tab overrides
 * start empty.
 *
 * @param props - See {@link TargetPickerSessionViewProps}.
 * @returns The modal dialog.
 */
function TargetPickerSessionView(props: TargetPickerSessionViewProps) {
  const { t } = useTranslation();
  const {
    onClose,
    title = t('entityPicker.entityPicker.whichOne', 'Which one?'),
    pick,
    value,
    accept,
    confirmLabel,
    maxEntities = MAX_TARGET_ENTITIES,
    origin,
    onChoose,
    directory,
  } = props;

  const tabs = tabsOf(pick);
  const [choice, setChoice] = useState<TargetChoice | null>(() => toChoice(value));
  const [tabOverride, setTabOverride] = useState<PickerTab | null>(null);
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState<EntityFamily | ''>('');

  // What opened it, which has the focus until it is drawn. It goes whole when it closes, and a
  // dialog taken off the page gives nothing back by itself.
  const [opener] = useState(() => document.activeElement);

  useEffect(
    () => () => {
      keepFocus(() => (opener instanceof HTMLElement ? opener : null));
    },
    [opener],
  );

  const markerTab = tabOfChoice(choice, directory.areas);
  const initialTab = tabOfChoice(toChoice(value), directory.areas);
  const activeTab: PickerTab =
    tabOverride !== null && tabs.includes(tabOverride)
      ? tabOverride
      : initialTab !== null && tabs.includes(initialTab)
        ? initialTab
        : (tabs[0] ?? 'entities');

  const hasBoxes = pick.includes('entities');
  const entityById = new Map<string, EntityView>(
    directory.entities.map((entity) => [entity.entityId, entity]),
  );
  const deviceNames = new Map(
    directory.devices.flatMap((device) => device.entityIds.map((id) => [id, device.name] as const)),
  );
  const choosable = directory.entities.filter(
    (entity) => entity.isEnabled && (accept?.(entity) ?? true),
  );
  const familyCounts = new Map<EntityFamily, number>();

  for (const entity of choosable) {
    const candidate = entityFamilyOf(entity);
    familyCounts.set(candidate, (familyCounts.get(candidate) ?? 0) + 1);
  }

  const families = ENTITY_FAMILIES.filter((candidate) => (familyCounts.get(candidate) ?? 0) > 0);
  const filteredEntities = choosable.filter(
    (entity) =>
      (family === '' || entityFamilyOf(entity) === family) &&
      entityMatches(entity, deviceNames.get(entity.entityId) ?? null, query),
  );
  const selectedIds = new Set(selectedEntityIdsOf(choice));

  /**
   * Resolves the confirmed entity views for a choice in the order required by P3.7.
   *
   * @param nextChoice - Choice being confirmed.
   * @returns Ordered entity views.
   */
  const resolveMembers = (nextChoice: TargetChoice): EntityView[] => {
    if (nextChoice.kind === 'entity') {
      const entity = entityById.get(nextChoice.entityId);
      return entity === undefined ? [] : [entity];
    }

    if (nextChoice.kind === 'entities') {
      return nextChoice.entityIds.flatMap((id) => {
        const entity = entityById.get(id);
        return entity === undefined ? [] : [entity];
      });
    }

    return membersOf({ ...nextChoice, exclude: [] }, directory.house).flatMap((id) => {
      const entity = entityById.get(id);
      return entity !== undefined && (accept?.(entity) ?? true) ? [entity] : [];
    });
  };

  /**
   * Determines whether `choice` satisfies `pick`, `maxEntities`, and existence checks.
   *
   * @returns True when the primary confirm button should be enabled.
   */
  const isChoiceValid = (): boolean => {
    if (choice === null) {
      return false;
    }

    if (choice.kind === 'entity') {
      return pick.includes('entity');
    }

    if (choice.kind === 'entities') {
      if (choice.entityIds.length === 1) {
        return pick.includes('entity');
      }

      return (
        pick.includes('entities') &&
        choice.entityIds.length >= 2 &&
        choice.entityIds.length <= maxEntities
      );
    }

    if (choice.kind === 'area') {
      const area = directory.areas.find((entry) => entry.key === choice.areaKey);
      if (area === undefined) {
        return false;
      }

      if (area.kind === 'house') {
        return pick.includes('house');
      }

      if (area.kind === 'floor') {
        return pick.includes('floor');
      }

      return pick.includes('room');
    }

    return pick.includes('tag') && directory.tags.some((entry) => entry.key === choice.tagKey);
  };

  const valid = isChoiceValid();
  const explicitIds = selectedEntityIdsOf(choice);
  const confirmCount =
    choice === null
      ? 0
      : choice.kind === 'entity' || choice.kind === 'entities'
        ? explicitIds.length
        : resolveMembers(choice).length;

  /**
   * Replaces the choice with one entity.
   *
   * @param entity - Entity whose body was pressed.
   */
  const pickOne = (entity: EntityView): void => {
    setChoice(
      pick.includes('entity')
        ? { kind: 'entity', entityId: entity.entityId }
        : { kind: 'entities', entityIds: [entity.entityId] },
    );
  };

  /**
   * Toggles one entity in the explicit selection set, clearing any prior group choice.
   *
   * @param entity - Entity whose checkbox was toggled.
   */
  const toggleOne = (entity: EntityView): void => {
    setChoice((current) => {
      const ids = selectedEntityIdsOf(current);

      if (ids.includes(entity.entityId)) {
        return choiceFromIds(
          ids.filter((id) => id !== entity.entityId),
          pick,
        );
      }

      if (ids.length >= maxEntities) {
        return current;
      }

      return choiceFromIds([...ids, entity.entityId], pick);
    });
  };

  /**
   * Toggles all choosable entities of one device: clears them when all are selected, otherwise
   * adds the missing ones up to `maxEntities`.
   *
   * @param deviceEntities - Choosable entities belonging to the device.
   */
  const toggleMany = (deviceEntities: readonly EntityView[]): void => {
    setChoice((current) => {
      const ids = selectedEntityIdsOf(current);
      const idSet = new Set(ids);
      const groupIds = deviceEntities.map((entity) => entity.entityId);
      const allSelected = groupIds.every((id) => idSet.has(id));

      if (allSelected) {
        const groupSet = new Set<string>(groupIds);
        return choiceFromIds(
          ids.filter((id) => !groupSet.has(id)),
          pick,
        );
      }

      const next = [...ids];
      for (const id of groupIds) {
        if (!idSet.has(id) && next.length < maxEntities) {
          idSet.add(id);
          next.push(id);
        }
      }

      return choiceFromIds(next, pick);
    });
  };

  /**
   * Confirms immediately on double press when one entity is a valid choice.
   *
   * @param entity - Entity that was double-pressed.
   */
  const confirmOne = (entity: EntityView): void => {
    if (!pick.includes('entity')) {
      return;
    }

    onChoose({ kind: 'entity', entityId: entity.entityId }, [entity]);
  };

  const tabOptions: SegmentedOption<PickerTab>[] = tabs.map((tab) => {
    const marker = markerTab === tab;
    const markerLabel = t('targets.picker.holdsChoice', 'Holds the choice');

    switch (tab) {
      case 'entities':
        return {
          value: 'entities',
          icon: 'box',
          label: hasBoxes
            ? t('targets.picker.tab.entities', 'Entities')
            : t('targets.picker.tab.entity', 'Entity'),
          marker,
          markerLabel,
        };
      case 'room':
        return {
          value: 'room',
          icon: 'door-open',
          label: t('targets.picker.tab.room', 'Room'),
          marker,
          markerLabel,
        };
      case 'floor':
        return {
          value: 'floor',
          icon: 'layers',
          label: t('targets.picker.tab.floor', 'Floor'),
          marker,
          markerLabel,
        };
      case 'tag':
        return {
          value: 'tag',
          icon: 'tag',
          label: t('targets.picker.tab.tag', 'Tag'),
          marker,
          markerLabel,
        };
    }
  });

  const kindOptions: SelectOption[] = [
    {
      value: '',
      label: t('targets.picker.allKinds', 'All kinds'),
      leading: <AppIcon id="box" size={14} />,
    },
    ...families.map((candidate) => ({
      value: candidate,
      label: text(FAMILY_LABELS[candidate]),
      leading: <AppIcon id={FAMILY_ICONS[candidate]} size={14} />,
      meta: String(familyCounts.get(candidate) ?? 0),
    })),
  ];

  const searchPlaceholder =
    activeTab === 'entities'
      ? t('entityPicker.entityPicker.searchByNameRoom', 'Search by name, room or device…')
      : activeTab === 'room'
        ? t('targets.picker.searchRooms', 'Search rooms…')
        : activeTab === 'floor'
          ? t('targets.picker.searchFloors', 'Search floors…')
          : t('targets.picker.searchTags', 'Search tags…');

  /**
   * Renders the footer summary for nothing, one entity, several entities, or a group.
   *
   * @returns Summary node for `ModalActions`.
   */
  const renderSummary = () => {
    if (choice === null) {
      return (
        <span className="truncate text-ui-sm text-foreground-subtle">
          {t('entityPicker.entityPicker.nothingChosenYet', 'Nothing chosen yet.')}
        </span>
      );
    }

    if (explicitIds.length === 1) {
      if (!pick.includes('entity')) {
        return (
          <span className="truncate text-ui-sm text-foreground-subtle">
            {t('targets.picker.atLeastTwo', 'Choose at least two')}
          </span>
        );
      }

      const entity = entityById.get(explicitIds[0] ?? '');
      if (entity === undefined) {
        return (
          <span className="truncate font-mono text-ui-sm text-foreground-muted">
            {explicitIds[0]}
          </span>
        );
      }

      const live = directory.readings[entity.entityId];
      const reading = readingOf(entity, live);

      return (
        <span className="flex min-w-0 items-center gap-2 text-ui-sm text-foreground-subtle">
          <EntityTile
            size="tiny"
            icon={entity.icon === null ? undefined : directory.icons.get(entity.icon)}
            kind={entityKindOf(entity)}
            isActive={isActiveState(capabilityStateOf(entity, live))}
            isAvailable={reading.isAvailable}
          />
          <span className="truncate font-medium text-foreground">{entity.name}</span>
          <span className="shrink-0 text-foreground-muted tabular-nums">{reading.text}</span>
        </span>
      );
    }

    if (explicitIds.length >= 2) {
      return (
        <span className="flex min-w-0 items-center gap-2 text-ui-sm text-foreground-subtle">
          <span className="font-medium text-foreground tabular-nums">
            {countWords(explicitIds.length)}
          </span>
          {explicitIds.length >= maxEntities ? (
            <span className="shrink-0 text-foreground-muted">
              {t('targets.picker.atMost', 'At most {{count}}', { count: maxEntities })}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setChoice(null);
            }}
            className="shrink-0 text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t('targets.picker.clear', 'Clear')}
          </button>
        </span>
      );
    }

    const groupName =
      choice.kind === 'area'
        ? (() => {
            const area = directory.areas.find((entry) => entry.key === choice.areaKey);
            return area?.kind === 'house'
              ? t('targets.field.wholeHouse', 'Whole house')
              : (area?.name ?? choice.areaKey);
          })()
        : choice.kind === 'tag'
          ? (directory.tags.find((entry) => entry.key === choice.tagKey)?.name ?? choice.tagKey)
          : '';
    const memberCount = resolveMembers(choice).length;

    return (
      <span className="flex min-w-0 items-center gap-1.5 text-ui-sm text-foreground-subtle">
        <span className="truncate font-medium text-foreground">{groupName}</span>
        <span aria-hidden="true">·</span>
        <span className="shrink-0 tabular-nums">{countWords(memberCount)}</span>
      </span>
    );
  };

  const primaryLabel =
    confirmLabel !== undefined
      ? confirmLabel(confirmCount)
      : choice?.kind === 'entities' && choice.entityIds.length >= 2
        ? t('targets.picker.useCount', 'Use {{count}}', { count: choice.entityIds.length })
        : t('entityPicker.entityPicker.useThisOne', 'Use this one');

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      size="large"
      layout="sections"
      isSheetOnPhone
      origin={origin ?? null}
      footer={
        <ModalActions start={renderSummary()}>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            disabled={!valid}
            onClick={() => {
              if (choice !== null && valid) {
                onChoose(choice, resolveMembers(choice));
              }
            }}
          >
            {primaryLabel}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col pt-3">
        {tabs.length > 1 ? (
          <div className="px-4.5">
            <Segmented
              label={title}
              size="medium"
              isFilled
              options={tabOptions}
              value={activeTab}
              onChange={(next) => {
                setTabOverride(next);
                setQuery('');
              }}
            />
          </div>
        ) : null}

        <div className="flex items-center gap-2.5 px-4.5 py-3">
          <SearchField
            look="box"
            size="medium"
            value={query}
            onChange={setQuery}
            placeholder={searchPlaceholder}
            className="min-w-0 flex-1"
          />
          {activeTab === 'entities' && families.length >= 2 ? (
            <SelectField
              label={t('entityPicker.entityPicker.kind', 'Kind')}
              isLabelHidden
              size="medium"
              options={kindOptions}
              value={family}
              onChange={(next) => {
                setFamily(next as EntityFamily | '');
              }}
              className="w-48 shrink-0"
            />
          ) : null}
        </div>

        {activeTab === 'entities' ? (
          <TargetPickerEntities
            entities={filteredEntities}
            totalChoosable={choosable.length}
            directory={directory}
            deviceNames={deviceNames}
            query={query}
            isNarrowed={query.trim() !== '' || family !== ''}
            hasBoxes={hasBoxes}
            selectedIds={selectedIds}
            maxEntities={maxEntities}
            onPickOne={pickOne}
            onToggleOne={toggleOne}
            onToggleMany={toggleMany}
            onConfirmOne={confirmOne}
          />
        ) : (
          <TargetPickerGroups
            tab={activeTab}
            pick={pick}
            directory={directory}
            accept={accept}
            query={query}
            choice={choice}
            onChoose={(next) => {
              setChoice(next);
            }}
          />
        )}
      </div>
    </Modal>
  );
}

/**
 * Loads tags alongside entities when the picker allows or holds tags.
 *
 * @param props - See {@link TargetPickerProps}.
 * @returns The picker session backed by {@link useTargetDirectory}.
 */
function TargetPickerWithTags(props: TargetPickerProps) {
  const directory = useTargetDirectory(true);
  return <TargetPickerSessionView {...props} directory={directory} />;
}

/**
 * Loads entities, devices, and areas without requesting tags.
 *
 * @param props - See {@link TargetPickerProps}.
 * @returns The picker session backed by {@link useEntityOnlyDirectory}.
 */
function TargetPickerWithoutTags(props: TargetPickerProps) {
  const tabs = tabsOf(props.pick);
  const directory = useEntityOnlyDirectory(
    true,
    tabs.includes('room') || props.value?.kind === 'area',
  );
  return <TargetPickerSessionView {...props} directory={directory} />;
}

/**
 * Renders the target picker dialog.
 *
 * @param props - See {@link TargetPickerProps}.
 * @returns The dialog when open, or nothing when closed.
 */
export function TargetPicker(props: TargetPickerProps) {
  if (!props.isOpen) {
    return null;
  }

  const needsTags = props.pick.includes('tag') || props.value?.kind === 'tag';

  return needsTags ? <TargetPickerWithTags {...props} /> : <TargetPickerWithoutTags {...props} />;
}
