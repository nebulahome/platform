/**
 * The Area facet of a filter: a trigger that says what is ticked ("Any", "Cucina, Sala",
 * "Cucina +2") and the room picker's panel with a tick per room, the floors' headings ticking all
 * their rooms, "No room" for things in none, and Clear. Several areas mean any of them; the choice
 * applies as it is ticked.
 *
 * It lists the areas the caller counts (those in use where it filters) in the house's order -
 * floors by level, rooms by name - and last, under "Other", keys the house no longer has.
 */
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AreaView } from '@nebulahome/contracts';
import {
  AppIcon,
  IconWell,
  PickerFooterClear,
  PickerPanel,
  PickerTrigger,
  type PickerOption,
  type PickerSection,
} from '@nebulahome/ui';

import { NO_AREA, roomSections } from '@/lib/area-tree';
import { ROOM_ICON_FALLBACK, roomColorOf } from '@/lib/room-icons';
import { matchesQuery } from '@/lib/search-text';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { useAreas } from '@/routes/library/use-areas';

/** What the facet needs. */
export type RoomFilterProps = {
  /** The facet's name: "Area". */
  readonly label: string;

  /** The chosen area keys; {@link NO_AREA} for "No room". */
  readonly values: readonly string[];

  /** Called with the choice as it should now be. */
  readonly onChange: (values: string[]) => void;

  /** How many things are in each area key, where this filters; {@link NO_AREA}: in none. */
  readonly counts: ReadonlyMap<string, number>;

  /** Says a count: "3 devices". */
  readonly countWord: (count: number) => string;

  /** The "No room" row's name; null for no such row. "No room" when not said. */
  readonly none?: string | null;

  /** A "Whole house" row, when things are on the house. */
  readonly canPickHouse?: boolean;

  /** A "Whole floor" row at the head of each floor, when things are on the floor. */
  readonly canPickFloors?: boolean;
};

/** The section of keys the house does not have. */
const OTHER_SECTION = 'other';

/**
 * Renders the facet.
 *
 * @param props - See {@link RoomFilterProps}.
 * @returns The trigger, and its panel when open.
 */
export function RoomFilter(props: RoomFilterProps) {
  const { t, i18n } = useTranslation();
  const {
    label,
    values,
    onChange,
    counts,
    countWord,
    canPickHouse = false,
    canPickFloors = false,
  } = props;
  const noneLabel =
    props.none === undefined ? t('library.roomFilter.noRoom', 'No room') : props.none;

  const { areas, tree } = useAreas();
  const icons = useCatalogueIcons(areas.map((area) => area.icon));
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const chosen = new Set(values);
  const byKey = new Map(areas.map((area) => [area.key, area]));

  /**
   * Whether an area is listed: something is in it, or it is ticked.
   *
   * @param key - Its key.
   * @returns True when listed.
   */
  const isListed = (key: string): boolean => counts.has(key) || chosen.has(key);

  /**
   * A row of a whole floor or the whole house.
   *
   * @param area - The floor or the house.
   * @returns The option.
   */
  const wholeOption = (area: AreaView): PickerOption => ({
    value: area.key,
    label:
      area.kind === 'house'
        ? t('library.roomFilter.wholeHouse', 'Whole house')
        : t('library.roomFilter.wholeFloor', 'Whole floor'),
    lead: (
      <IconWell size={28}>
        <AppIcon id={area.kind === 'house' ? 'house' : 'layers'} size={15} />
      </IconWell>
    ),
    meta: countWord(counts.get(area.key) ?? 0),
  });

  /**
   * A room's row.
   *
   * @param room - The room.
   * @returns The option.
   */
  const roomOption = (room: AreaView): PickerOption => ({
    value: room.key,
    label: room.name,
    lead: (
      <IconWell size={28} tagColor={roomColorOf(room) ?? undefined}>
        <DeviceIcon
          icon={room.icon === null ? undefined : icons.get(room.icon)}
          fallback={ROOM_ICON_FALLBACK}
          size={15}
        />
      </IconWell>
    ),
    meta: countWord(counts.get(room.key) ?? 0),
  });

  const floorSections: PickerSection[] = roomSections(tree, {
    query,
    canPickFloors,
    locale: i18n.language,
  }).flatMap((section) => {
    const options = [
      ...(section.isFloorPick && isListed(section.floor.key) ? [wholeOption(section.floor)] : []),
      ...section.rooms.filter((room) => isListed(room.key)).map(roomOption),
    ];

    return options.length === 0
      ? []
      : [{ id: section.floor.id, heading: section.floor.name, options }];
  });

  const gone = [...new Set([...counts.keys(), ...values])].filter(
    (key) => key !== NO_AREA && !byKey.has(key),
  );
  const goneOptions: PickerOption[] = gone
    .map((key) => ({
      value: key,
      label: t('library.roomFilter.gone', '{{key}} (gone)', { key }),
      lead: (
        <IconWell size={28} look="dashed">
          <AppIcon id="map-pin-off" size={15} />
        </IconWell>
      ),
      meta: countWord(counts.get(key) ?? 0),
    }))
    .filter((option) => matchesQuery([option.label], query));
  const sections: PickerSection[] = [
    ...floorSections,
    ...(goneOptions.length === 0
      ? []
      : [
          {
            id: OTHER_SECTION,
            heading: t('library.roomFilter.other', 'Other'),
            options: goneOptions,
          },
        ]),
  ];

  const leading: PickerOption[] = [
    ...(noneLabel !== null && isListed(NO_AREA)
      ? [
          {
            value: NO_AREA,
            label: noneLabel,
            lead: (
              <IconWell size={28} look="dashed">
                <AppIcon id="map-pin-off" size={15} />
              </IconWell>
            ),
            meta: countWord(counts.get(NO_AREA) ?? 0),
          },
        ]
      : []),
    ...(canPickHouse && tree !== null && isListed(tree.house.key) ? [wholeOption(tree.house)] : []),
  ];

  /**
   * The rooms a heading ticks: every row of its section but the whole floor.
   *
   * @param section - The section.
   * @returns Their keys.
   */
  const ticksOf = (section: PickerSection): string[] =>
    section.options
      .filter((option) => byKey.get(option.value)?.kind !== 'floor')
      .map((option) => option.value);

  /**
   * The name a key is summed up by.
   *
   * @param key - The key.
   * @returns Its name.
   */
  const nameOf = (key: string): string => {
    const area = byKey.get(key);

    if (key === NO_AREA) {
      return noneLabel ?? key;
    }

    return area === undefined
      ? key
      : area.kind === 'house'
        ? t('library.roomFilter.wholeHouse', 'Whole house')
        : area.name;
  };

  const names = values.map(nameOf);
  const summary =
    names.length === 0
      ? { text: t('library.roomFilter.any', 'Any'), more: 0, isEmpty: true }
      : names.length <= 2
        ? { text: names.join(', '), more: 0, isEmpty: false }
        : { text: names[0] ?? '', more: names.length - 1, isEmpty: false };

  return (
    <>
      <PickerTrigger
        ref={trigger}
        look="facet"
        listId={listId}
        isOpen={isOpen}
        onToggle={() => {
          setQuery('');
          setOpen(!isOpen);
        }}
        label={label}
        summary={summary}
      />
      <PickerPanel
        anchor={trigger}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        listId={listId}
        label={label}
        query={query}
        onQueryChange={setQuery}
        searchLabel={t('library.roomFilter.searchPlaceholder', 'Search rooms or floors')}
        searchPlaceholder={t('library.roomFilter.searchPlaceholder', 'Search rooms or floors')}
        leading={leading}
        sections={sections}
        emptyText={t('library.roomFilter.noMatch', 'No room or floor called “{{query}}”.', {
          query: query.trim(),
        })}
        selection={{ mode: 'multiple', values: chosen }}
        groupState={(section) => {
          const keys = ticksOf(section);
          const ticked = keys.filter((key) => chosen.has(key)).length;

          return ticked === 0 ? false : ticked === keys.length ? true : 'mixed';
        }}
        onGroupToggle={(section) => {
          const keys = ticksOf(section);

          onChange(
            keys.every((key) => chosen.has(key))
              ? values.filter((value) => !keys.includes(value))
              : [...values, ...keys.filter((key) => !chosen.has(key))],
          );
        }}
        onActivate={(option) => {
          onChange(
            chosen.has(option.value)
              ? values.filter((value) => value !== option.value)
              : [...values, option.value],
          );
        }}
        footer={
          <PickerFooterClear
            count={values.length}
            onClear={() => {
              onChange([]);
            }}
          />
        }
        width={340}
      />
    </>
  );
}
