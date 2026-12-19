/**
 * The Entities tab of {@link TargetPicker}: floor, room, and device tree when browsing, or a flat
 * highlighted list while searching.
 *
 * Pressing a row's body replaces the choice with that entity; pressing a row's checkbox toggles it
 * inside the explicit set; pressing a device's checkbox ticks or clears all choosable entities on
 * that device.
 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { EntityView, TagColor } from '@nebulahome/contracts';
import {
  AppIcon,
  CheckMark,
  cn,
  Collapse,
  GroupLabel,
  markMatch,
  matchesQuery,
  queryWords,
  TAG_TINT_CLASSES,
} from '@nebulahome/ui';

import { collator } from '@/i18n/formatters';
import { ROOM_ICON_FALLBACK, roomColorOf } from '@/lib/room-icons';
import { capabilityStateOf } from '@/library/entity-control';
import { entityKindOf } from '@/library/entity-kind';
import { readingOf } from '@/library/entity-reading';
import { buildEntityTree, type DeviceGroup } from '@/library/entity-tree';
import { isActiveState } from '@/library/history-series';
import { DeviceIcon } from '@/routes/library/device-icon';
import { EntityTile } from '@/routes/library/entity-tile';
import type { TargetDirectory } from '@/routes/library/targets/use-target-directory';

/** A device with more entities than this starts folded unless narrowed or pre-selected. */
const OPEN_UP_TO = 4;

/** Maximum interval between two body presses on the same row to confirm immediately. */
const DOUBLE_PRESS_MS = 400;

/**
 * Reports whether an entity matches a search query across its name, id, room, device, kind, and
 * search aliases.
 *
 * @param entity - The entity candidate.
 * @param deviceName - Its device's display name, when it has one.
 * @param query - Raw query text.
 * @returns True when every query word matches.
 */
export function entityMatches(
  entity: EntityView,
  deviceName: string | null,
  query: string,
): boolean {
  return matchesQuery(
    [
      entity.name,
      entity.entityId,
      entity.areaName,
      deviceName,
      entityKindOf(entity).label,
      ...entity.searchAliases,
    ],
    query,
  );
}

/**
 * Moves focus between picker rows and device headers using Up, Down, Home, and End.
 *
 * @param event - Keydown event on the list container.
 */
export function moveBetweenRows(event: KeyboardEvent<HTMLDivElement>): void {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];

  if (!keys.includes(event.key)) {
    return;
  }

  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-picker-row]')];
  const at = rows.findIndex((row) => row === document.activeElement);
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? rows.length - 1
        : Math.min(rows.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)));

  event.preventDefault();
  rows[next]?.focus();
}

/**
 * Extracts the foreground text class for a room icon colour from {@link TAG_TINT_CLASSES}.
 *
 * @param color - Room colour or null.
 * @returns A Tailwind text color class.
 */
function roomIconColorClass(color: TagColor | null): string {
  if (color === null) {
    return 'text-foreground-subtle';
  }

  return (
    TAG_TINT_CLASSES[color].split(' ').find((part) => part.startsWith('text-')) ??
    'text-foreground-subtle'
  );
}

/** Props for {@link TargetPickerEntities}. */
export type TargetPickerEntitiesProps = {
  /** Choosable entities after family and search filtering. */
  readonly entities: readonly EntityView[];

  /** Total choosable entities before family/search filtering. */
  readonly totalChoosable: number;

  /** Loaded target directory providing areas, devices, icons, and live readings. */
  readonly directory: TargetDirectory;

  /** Lookup map from entity id to owning device display name. */
  readonly deviceNames: ReadonlyMap<string, string>;

  /** Raw search string. */
  readonly query: string;

  /** Whether a search query or kind filter is currently active. */
  readonly isNarrowed: boolean;

  /** Whether checkboxes are offered (`pick` contains `entities`). */
  readonly hasBoxes: boolean;

  /** Currently chosen entity ids. */
  readonly selectedIds: ReadonlySet<string>;

  /** Maximum number of entities allowed in a multi-entity choice. */
  readonly maxEntities: number;

  /** Called when a row body is pressed once. */
  readonly onPickOne: (entity: EntityView) => void;

  /** Called when a row checkbox or Space key toggles one entity. */
  readonly onToggleOne: (entity: EntityView) => void;

  /** Called when a device header checkbox toggles all entities of that device. */
  readonly onToggleMany: (entities: readonly EntityView[]) => void;

  /** Called when the same row body is pressed twice within 400 ms. */
  readonly onConfirmOne: (entity: EntityView) => void;
};

/**
 * Renders the Entities tab list.
 *
 * @param props - See {@link TargetPickerEntitiesProps}.
 * @returns The scrollable entity list.
 */
export function TargetPickerEntities(props: TargetPickerEntitiesProps) {
  const { t } = useTranslation();
  const {
    entities,
    totalChoosable,
    directory,
    deviceNames,
    query,
    isNarrowed,
    hasBoxes,
    selectedIds,
    maxEntities,
    onPickOne,
    onToggleOne,
    onToggleMany,
    onConfirmOne,
  } = props;

  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [initiallySelected] = useState<ReadonlySet<string>>(() => new Set(selectedIds));
  const lastPress = useRef<{ readonly id: string; readonly at: number } | null>(null);
  const isAtMax = selectedIds.size >= maxEntities;
  const trimmedQuery = query.trim();
  const words = trimmedQuery === '' ? [] : queryWords(trimmedQuery);

  if (directory.isPending) {
    return (
      <div className="h-113 overflow-y-auto px-2.5 pb-2.5">
        <p role="status" className="py-6 text-center text-ui text-foreground-muted">
          {t('entityPicker.entityPicker.reading', 'Reading…')}
        </p>
      </div>
    );
  }

  if (entities.length === 0) {
    return (
      <div className="h-113 overflow-y-auto px-2.5 pb-2.5">
        <p role="status" className="py-6 text-center text-ui text-foreground-muted">
          {totalChoosable === 0
            ? t(
                'entityPicker.entityPicker.thereIsNothingHere',
                'There is nothing here to choose yet.',
              )
            : t(
                'entityPicker.entityPicker.nothingMatchesTryFewer',
                'Nothing matches. Try fewer words, or another kind.',
              )}
        </p>
      </div>
    );
  }

  /**
   * Handles a press on a row body, detecting a double press within 400 ms.
   *
   * @param entity - Entity whose body was pressed.
   */
  const handleBodyPress = (entity: EntityView): void => {
    const now = Date.now();
    const prev = lastPress.current;

    if (prev !== null && prev.id === entity.entityId && now - prev.at <= DOUBLE_PRESS_MS) {
      lastPress.current = null;
      onConfirmOne(entity);
      return;
    }

    lastPress.current = { id: entity.entityId, at: now };
    onPickOne(entity);
  };

  /**
   * Renders one entity row.
   *
   * @param entity - The entity to draw.
   * @param subline - Secondary line under the entity name.
   * @returns The list item.
   */
  const renderEntityRow = (entity: EntityView, subline: string): ReactNode => {
    const live = directory.readings[entity.entityId];
    const state = capabilityStateOf(entity, live);
    const reading = readingOf(entity, live);
    const isChosen = selectedIds.has(entity.entityId);
    const isBoxDisabled = !isChosen && isAtMax;

    return (
      <li key={entity.entityId}>
        <div
          className={cn(
            'row-lit flex min-h-11.5 items-center rounded-field border transition-colors',
            isChosen ? 'border-primary/40 bg-primary/12' : 'border-transparent',
          )}
        >
          {hasBoxes ? (
            <button
              type="button"
              role="checkbox"
              aria-checked={isChosen}
              aria-label={t('targets.picker.addToChoice', 'Add {{name}} to the choice', {
                name: entity.name,
              })}
              disabled={isBoxDisabled}
              onClick={() => {
                onToggleOne(entity);
              }}
              className="flex min-h-11.5 w-9 shrink-0 items-center justify-center rounded-l-field focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CheckMark state={isChosen} />
            </button>
          ) : null}

          <button
            type="button"
            data-picker-row
            aria-pressed={isChosen}
            title={entity.entityId}
            onClick={() => {
              handleBodyPress(entity);
            }}
            onKeyDown={(event) => {
              if (event.key === ' ' && hasBoxes) {
                event.preventDefault();
                if (!isBoxDisabled) {
                  onToggleOne(entity);
                }
              }
            }}
            className={cn(
              'flex min-h-11.5 min-w-0 flex-1 items-center gap-2.75 rounded-field py-1.5 pr-3 text-left focus-visible:shadow-focus focus-visible:outline-none',
              hasBoxes ? 'pl-0' : 'pl-3',
            )}
          >
            <EntityTile
              size="small"
              icon={entity.icon === null ? undefined : directory.icons.get(entity.icon)}
              kind={entityKindOf(entity)}
              isActive={isActiveState(state)}
              isAvailable={reading.isAvailable}
            />
            <span className="flex min-w-0 grow flex-col">
              <span className="truncate text-ui font-medium text-foreground">
                {words.length === 0
                  ? entity.name
                  : markMatch(entity.name, words, 'rounded-xs bg-primary/20 text-foreground')}
              </span>
              <span className="truncate text-caption text-foreground-subtle">{subline}</span>
            </span>
            <span className="shrink-0 text-ui-sm text-foreground-muted tabular-nums">
              {reading.text}
            </span>
          </button>
        </div>
      </li>
    );
  };

  if (trimmedQuery !== '') {
    const compare = collator({ sensitivity: 'base' });
    const sorted = [...entities].sort((left, right) => compare.compare(left.name, right.name));

    return (
      // Arrow keys navigate between real button rows, as in a listbox.
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- see above
      <div
        className="h-113 animate-fade-in overflow-y-auto px-2.5 pb-2.5"
        onKeyDown={moveBetweenRows}
      >
        <ul className="flex flex-col gap-0.5">
          {sorted.map((entity) => {
            const subline =
              [entity.areaName, deviceNames.get(entity.entityId)].filter(Boolean).join(' · ') ||
              entityKindOf(entity).label;

            return renderEntityRow(entity, subline);
          })}
        </ul>
      </div>
    );
  }

  const tree = buildEntityTree({
    areas: directory.areas,
    devices: directory.devices,
    entities,
  });

  /**
   * Renders a device group: folded away when it holds a single entity, or a collapsible header when
   * it holds two or more entities.
   *
   * @param group - Device and its entities in this place.
   * @param place - Floor, room, or unplaced identifier.
   * @returns The rendered device rows or collapsible group.
   */
  const renderGroup = (group: DeviceGroup, place: string): ReactNode => {
    const key = `${place}:${group.device?.id ?? 'none'}`;

    if (group.device === null) {
      return (
        <ul key={key} className="flex flex-col gap-0.5">
          {group.entities.map((entity) => renderEntityRow(entity, entityKindOf(entity).label))}
        </ul>
      );
    }

    if (group.entities.length === 1) {
      const only = group.entities[0];
      return only === undefined ? null : (
        <ul key={key} className="flex flex-col gap-0.5">
          {renderEntityRow(only, group.device.name)}
        </ul>
      );
    }

    const isOpenAtFirst =
      isNarrowed ||
      group.entities.length <= OPEN_UP_TO ||
      group.entities.some((entity) => initiallySelected.has(entity.entityId));
    const isOpen = toggled.has(key) ? !isOpenAtFirst : isOpenAtFirst;
    const chosenCount = group.entities.filter((entity) => selectedIds.has(entity.entityId)).length;
    const allChosen = chosenCount === group.entities.length;
    const someChosen = chosenCount > 0 && !allChosen;
    const checkState: boolean | 'mixed' = allChosen ? true : someChosen ? 'mixed' : false;
    const isDeviceBoxDisabled = !allChosen && !someChosen && isAtMax;

    return (
      <div key={key} className="flex flex-col gap-0.5">
        <div className="row-lit flex h-8 items-center rounded-chip">
          {hasBoxes ? (
            <button
              type="button"
              role="checkbox"
              aria-checked={checkState}
              aria-label={t('targets.picker.everyOf', 'Every entity of {{name}}', {
                name: group.device.name,
              })}
              disabled={isDeviceBoxDisabled}
              onClick={() => {
                onToggleMany(group.entities);
              }}
              className="flex h-8 w-9 shrink-0 items-center justify-center rounded-l-chip focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CheckMark state={checkState} />
            </button>
          ) : null}

          <button
            type="button"
            data-picker-row
            aria-expanded={isOpen}
            onClick={() => {
              setToggled((current) => {
                const next = new Set(current);

                if (next.has(key)) {
                  next.delete(key);
                } else {
                  next.add(key);
                }

                return next;
              });
            }}
            className={cn(
              'flex h-8 min-w-0 flex-1 items-center gap-2 rounded-chip pr-2 text-left text-ui-sm text-foreground-muted transition-colors hover:text-foreground focus-visible:shadow-focus focus-visible:outline-none',
              hasBoxes ? 'pl-0' : 'pl-2',
            )}
          >
            <AppIcon
              id="chevron-right"
              size={14}
              className={cn(
                'shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
                isOpen && 'rotate-90',
              )}
            />
            <DeviceIcon
              icon={group.device.icon === null ? undefined : directory.icons.get(group.device.icon)}
              device={group.device}
              size={14}
              className="shrink-0"
            />
            <span className="truncate font-medium">{group.device.name}</span>
            <span className="ml-auto shrink-0 text-foreground-subtle tabular-nums">
              {group.entities.length}
            </span>
          </button>
        </div>

        <Collapse isOpen={isOpen} pace="calm">
          <ul className="flex flex-col gap-0.5 pl-5.5">
            {group.entities.map((entity) => renderEntityRow(entity, entityKindOf(entity).label))}
          </ul>
        </Collapse>
      </div>
    );
  };

  return (
    // Arrow keys navigate between real button rows, as in a listbox.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- see above
    <div
      className="flex h-113 animate-fade-in flex-col gap-2 overflow-y-auto px-2.5 pb-2.5"
      onKeyDown={moveBetweenRows}
    >
      {tree.floors.map((floor) => (
        <section key={floor.floor.id} aria-label={floor.floor.name} className="flex flex-col gap-1">
          <GroupLabel as="h3" className="sticky top-0 z-10 bg-surface px-2 pt-3.5 pb-1.5">
            {floor.floor.name}
          </GroupLabel>
          {floor.onFloor.map((group) => renderGroup(group, floor.floor.id))}
          {floor.rooms.map((room) => (
            <section
              key={room.room.id}
              aria-label={room.room.name}
              className="flex flex-col gap-0.5"
            >
              <h4 className="flex items-center gap-2 px-2 pt-2.5 pb-1 text-ui-sm font-medium text-foreground">
                <DeviceIcon
                  icon={room.room.icon === null ? undefined : directory.icons.get(room.room.icon)}
                  size={14}
                  fallback={ROOM_ICON_FALLBACK}
                  className={roomIconColorClass(roomColorOf(room.room))}
                />
                {room.room.name}
              </h4>
              {room.devices.map((group) => renderGroup(group, room.room.id))}
            </section>
          ))}
        </section>
      ))}
      {tree.unplaced.length === 0 ? null : (
        <section
          aria-label={t('entityPicker.entityPickerTree.notInARoom', 'Not in a room')}
          className="flex flex-col gap-1"
        >
          <GroupLabel as="h3" className="sticky top-0 z-10 bg-surface px-2 pt-3.5 pb-1.5">
            {t('entityPicker.entityPickerTree.notInARoom', 'Not in a room')}
          </GroupLabel>
          {tree.unplaced.map((group) => renderGroup(group, 'unplaced'))}
        </section>
      )}
    </div>
  );
}
