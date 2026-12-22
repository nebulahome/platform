/**
 * What the alias pages work out from an alias: its type and parts in words, a part's value in
 * the alias's state, where a part takes its value from, how the alias is doing, and how the list
 * narrows, groups and sorts.
 *
 * Pure, so the pages' behaviour is testable without a page. Types and parts come in English from
 * contracts (`alias-types.ts`); their names are translated here by key.
 */
import {
  ALIAS_HEALTHS,
  ALIAS_TYPE_GROUPS,
  ALIAS_TYPES,
  aliasType,
  aliasTypeParts,
  checkCode,
  type AliasCustomField,
  type AliasHealth,
  type AliasListItem,
  type AliasPartDef,
  type AliasSource,
  type AliasTypeDef,
  type AliasTypeGroup,
  type AliasTypeId,
  type AliasDisplay,
  type EntityView,
} from '@nebulahome/contracts';
import { UI_ICON_IDS, type UiIconId } from '@nebulahome/ui';

import { collator, numberFormat } from '@/i18n/formatters';
import { defineMessage, type Message, text, translate } from '@/i18n/messages';
import { isInAreas } from '@/lib/area-tree';
import { matchesQuery } from '@/lib/search-text';
import { nonDefault, readChoice, type ListCodec } from '@/lib/use-list-state';
import type { SortDirection } from '@/lib/use-paging';
import {
  GROUP_LABELS,
  PART_GROUP_LABELS,
  PART_LABELS,
  SOURCE_LABELS,
  TYPE_LABELS,
} from '@/library/alias-words';
import { NO_READING, stateWord } from '@/library/entity-reading';
import { formatReading, type ReadingEntity } from '@/library/reading-format';

/** The interface's own icons, by id. */
const UI_ICONS: ReadonlySet<string> = new Set(UI_ICON_IDS);

/**
 * An icon the interface can draw: the one asked for when it has it, else a fallback.
 *
 * @param id - The icon a type or a part names.
 * @param fallback - What to draw instead.
 * @returns The icon.
 */
export function uiIcon(id: string | null | undefined, fallback: UiIconId = 'circle'): UiIconId {
  return id !== null && id !== undefined && UI_ICONS.has(id) ? (id as UiIconId) : fallback;
}

/**
 * The entity ids a code reads, whatever the house has.
 *
 * @param code - The code.
 * @param partKeys - The alias's parts.
 * @returns The ids.
 */
export function codeEntityReads(code: string, partKeys: readonly string[]): readonly string[] {
  if (code.trim() === '') {
    return [];
  }

  return checkCode(code, {
    parts: [],
    /**
     * Takes every entity as known: only the ids are wanted.
     *
     * @returns True.
     */
    knownEntity: () => true,
    partKeys,
  }).reads.entityIds;
}

/**
 * A type's name, translated.
 *
 * @param type - The type.
 * @returns Its name.
 */
export function typeLabel(type: AliasTypeDef): string {
  return text(TYPE_LABELS[type.id]);
}

/**
 * A group of the type picker, translated.
 *
 * @param group - The group.
 * @returns Its name.
 */
export function groupLabel(group: AliasTypeGroup): string {
  return text(GROUP_LABELS[group]);
}

/**
 * A part's name, translated; a custom type's fields keep the package's own names.
 *
 * @param def - The part.
 * @returns Its name.
 */
export function partLabel(def: AliasPartDef): string {
  const message = def.capability === 'custom' ? undefined : PART_LABELS[def.key];

  return message === undefined ? def.label : text(message);
}

/**
 * The name of parts added together, or of a part on its own.
 *
 * @param def - The part.
 * @returns The group's name, or the part's.
 */
export function partGroupLabel(def: AliasPartDef): string {
  const message = def.group === undefined ? undefined : PART_GROUP_LABELS[def.group];

  return message === undefined ? partLabel(def) : text(message);
}

/**
 * The type of an alias.
 *
 * @param behavesAs - What it behaves as.
 * @returns The type.
 */
export function typeOf(behavesAs: AliasTypeId): AliasTypeDef {
  return aliasType(behavesAs);
}

/**
 * The parts an alias's type has.
 *
 * @param behavesAs - What it behaves as.
 * @param customFields - For a custom type, its package entity type's fields.
 * @returns The parts, required first.
 */
export function aliasDefs(
  behavesAs: AliasTypeId,
  customFields?: readonly AliasCustomField[],
): readonly AliasPartDef[] {
  return aliasTypeParts(aliasType(behavesAs), customFields);
}

/**
 * Whether a value is a plain object.
 *
 * @param value - The value.
 * @returns True for an object that is not an array.
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A part's value in an entity's state, the way `core` writes it.
 *
 * @param def - The part.
 * @param state - The alias entity's state, by capability.
 * @returns The value, or undefined when the state has none.
 */
export function partValueOf(def: AliasPartDef, state: unknown): unknown {
  const capability = isRecord(state) ? state[def.capability] : undefined;

  if (!isRecord(capability)) {
    return undefined;
  }

  // A package entity type keeps its fields under `values`.
  const holder = def.capability === 'custom' ? capability['values'] : capability;

  if (!isRecord(holder)) {
    return undefined;
  }

  if (def.kind === 'color') {
    const [hueField = 'hue', saturationField = 'saturation'] = def.fields;
    const hue = holder[hueField];
    const saturation = holder[saturationField];

    return typeof hue === 'number' && typeof saturation === 'number'
      ? { hue, saturation }
      : undefined;
  }

  const [field] = def.fields;

  return field === undefined ? undefined : holder[field];
}

/** A number of no class and no unit. */
const NO_CLASS: ReadingEntity = { deviceClass: null, unitOfMeasurement: null };

/**
 * What an alias's number is written from: its Display section, and the unit chosen in the settings
 * of the entity it is.
 *
 * @param display - How the alias is shown.
 * @param entity - Its entity, once read.
 * @returns Its class, its unit and what its owner chose.
 */
export function aliasReading(display: AliasDisplay, entity: EntityView | undefined): ReadingEntity {
  return {
    deviceClass: display.deviceClass,
    unitOfMeasurement: display.unit,
    displayDecimals: display.precision,
    displayUnit: entity?.displayUnit ?? null,
  };
}

/**
 * A part's value in words.
 *
 * @param def - The part.
 * @param value - Its value.
 * @param reading - What the alias's own number is written from, for a part without a unit.
 * @param write - How that number is written.
 * @returns The words, or a dash for none.
 */
export function formatPartValue(
  def: AliasPartDef,
  value: unknown,
  reading: ReadingEntity = NO_CLASS,
  write: typeof formatReading = formatReading,
): string {
  if (value === undefined || value === null) {
    return NO_READING;
  }

  switch (def.kind) {
    case 'number': {
      if (typeof value !== 'number') {
        return JSON.stringify(value);
      }

      // Colour temperature is kept in mireds and read in kelvin.
      if (def.key === 'color_temp') {
        return `${numberFormat({ maximumFractionDigits: 0 }).format(1_000_000 / value)} K`;
      }

      if (def.unit !== undefined) {
        return `${numberFormat({ maximumFractionDigits: 2 }).format(value)} ${def.unit}`;
      }

      return write(value, reading).text;
    }
    case 'boolean': {
      if (def.key === 'on') {
        return value === true ? translate('common.on', 'On') : translate('common.off', 'Off');
      }

      return value === true ? translate('common.yes', 'Yes') : translate('common.no', 'No');
    }
    case 'color': {
      return isRecord(value)
        ? `${String(value['hue'])}° · ${String(value['saturation'])} %`
        : NO_READING;
    }
    case 'picture': {
      return translate('library.aliases.picture', 'Picture');
    }
    case 'rooms': {
      return Array.isArray(value)
        ? translate('library.aliases.rooms', {
            count: value.length,
            defaultValue_one: '{{count}} room',
            defaultValue_other: '{{count}} rooms',
          })
        : NO_READING;
    }
    case 'press': {
      return translate('library.aliases.ready', 'Ready');
    }
    case 'enum': {
      return typeof value === 'string' ? stateWord(value) : NO_READING;
    }
    case 'text': {
      return typeof value === 'string' ? value : JSON.stringify(value);
    }
  }
}

/**
 * A source's name.
 *
 * @param source - The source.
 * @returns Its name.
 */
export function sourceLabel(source: AliasSource): string {
  return text(SOURCE_LABELS[source]);
}

/** What each health is called, in the list's value column and its Status facet. */
export const HEALTH_LABELS: Readonly<Record<AliasHealth, Message>> = {
  ok: defineMessage('library.aliases.ok', 'OK'),
  failing: defineMessage('library.aliases.failing', 'Failing'),
  unavailable: defineMessage('library.aliases.unavailable', 'Unavailable'),
  off: defineMessage('automationTree.identity.off', 'Disabled'),
};

/**
 * Whether an alias has a problem worth a warning under its name.
 *
 * @param item - The alias.
 * @returns True when it is failing or unavailable.
 */
export function hasProblem(item: Pick<AliasListItem, 'health'>): boolean {
  return item.health === 'failing' || item.health === 'unavailable';
}

/** Which devices: any, virtual ones, or real ones. */
export const ALIAS_DEVICE_KINDS = ['any', 'virtual', 'existing'] as const;

/** Which devices. */
export type AliasDeviceKind = (typeof ALIAS_DEVICE_KINDS)[number];

/** What the rows are gathered under: their family, their room, or nothing. */
export const ALIAS_GROUPINGS = ['family', 'room', 'none'] as const;

/** What the rows are gathered under. */
export type AliasGrouping = (typeof ALIAS_GROUPINGS)[number];

/** What the list has been narrowed to, and how its rows are gathered. */
export type AliasListFilter = {
  /** What was typed: every word must be found in the alias's name, id, area or what it reads. */
  readonly search: string;

  /** Only aliases doing so: any of them. None means any health. */
  readonly statuses: readonly AliasHealth[];

  /** One type, or blank for any. */
  readonly type: string;

  readonly device: AliasDeviceKind;

  /** Only aliases in any of these areas, by key; `NO_AREA` for none; empty for any. */
  readonly areas: readonly string[];

  readonly grouping: AliasGrouping;
};

/** Nothing set: every alias shows. */
export const OPEN_ALIAS_LIST_FILTER: AliasListFilter = {
  search: '',
  statuses: [],
  type: '',
  device: 'any',
  areas: [],
  grouping: 'family',
};

/** How the list's filter lives in the address. */
export const ALIAS_LIST_CODEC: ListCodec<AliasListFilter> = {
  keys: ['q', 'status', 'type', 'device', 'area', 'group'],

  /**
   * Reads the filter from the query.
   *
   * @param params - The query.
   * @returns The filter.
   */
  read: (params) => ({
    search: params.get('q') ?? '',
    statuses: (params.get('status') ?? '')
      .split(',')
      .flatMap((value) => ALIAS_HEALTHS.filter((health) => health === value)),
    type: params.get('type') ?? '',
    device: readChoice(params, 'device', ALIAS_DEVICE_KINDS, 'any'),
    areas: (params.get('area') ?? '').split(',').filter((value) => value !== ''),
    grouping: readChoice(params, 'group', ALIAS_GROUPINGS, 'family'),
  }),

  /**
   * Writes what differs from an open filter.
   *
   * @param filter - The filter.
   * @returns The query entries.
   */
  write: (filter) =>
    nonDefault({
      q: [filter.search, ''],
      status: [filter.statuses.join(','), ''],
      type: [filter.type, ''],
      device: [filter.device, 'any'],
      area: [filter.areas.join(','), ''],
      group: [filter.grouping, 'family'],
    }),
};

/**
 * How many facets of the filter sheet are set, for its badge.
 *
 * @param filter - The filter.
 * @returns The count; the search has its own field.
 */
export function aliasFacetCount(filter: AliasListFilter): number {
  return (
    Number(filter.statuses.length > 0) +
    Number(filter.type !== '') +
    Number(filter.device !== 'any') +
    Number(filter.areas.length > 0)
  );
}

/**
 * Whether one alias belongs in the list.
 *
 * @param item - The alias.
 * @param filter - The filter.
 * @returns True when the search and every facet admit it.
 */
export function matchesAliasList(item: AliasListItem, filter: AliasListFilter): boolean {
  if (filter.statuses.length > 0 && !filter.statuses.includes(item.health)) {
    return false;
  }

  if (filter.type !== '' && item.behavesAs !== filter.type) {
    return false;
  }

  if (filter.device === 'virtual' && !item.device.isVirtual) {
    return false;
  }

  if (filter.device === 'existing' && item.device.isVirtual) {
    return false;
  }

  if (!isInAreas(item.area?.key ?? null, filter.areas)) {
    return false;
  }

  return matchesQuery(
    [item.name, item.entityId, item.area?.name, item.device.name, ...item.reads],
    filter.search,
  );
}

/** Some rows of the list under one heading. */
export type AliasGroup<TLine> = {
  /** `need`, a family, a room's key; blank for rows under no heading. */
  readonly key: string;
  readonly label: string;
  readonly icon: UiIconId;
  readonly lines: readonly TLine[];
};

/** The icon of each family. */
const FAMILY_ICONS: Readonly<Record<AliasTypeGroup, UiIconId>> = {
  readings: 'gauge',
  controls: 'toggle-right',
  climate: 'thermometer',
  dates: 'calendar',
  media: 'tv',
  robots: 'bot',
};

/** The key of what needs a look, which comes first whatever the rows are gathered under. */
export const NEED_A_LOOK = 'need';

/**
 * The rows under their headings: what needs a look first, then by family in the families' order,
 * or by room in the rooms' own.
 *
 * @param lines - The rows, already sorted.
 * @param grouping - What they are gathered under.
 * @returns The groups that have any, each in the order given.
 */
export function groupAliases<TLine extends Pick<AliasLine, 'item'>>(
  lines: readonly TLine[],
  grouping: AliasGrouping,
): AliasGroup<TLine>[] {
  if (grouping === 'none') {
    return lines.length === 0 ? [] : [{ key: '', label: '', icon: 'sigma', lines }];
  }

  const need = lines.filter((line) => hasProblem(line.item));
  const rest = lines.filter((line) => !hasProblem(line.item));
  const groups: AliasGroup<TLine>[] =
    grouping === 'family'
      ? ALIAS_TYPE_GROUPS.map((family) => ({
          key: family,
          label: groupLabel(family),
          icon: FAMILY_ICONS[family],
          lines: rest.filter((line) => aliasType(line.item.behavesAs).group === family),
        }))
      : [...new Map(rest.map((line) => [line.item.area?.key ?? '', line.item.area]))]
          .toSorted(
            ([one, area], [other, otherArea]) =>
              Number(one === '') - Number(other === '') ||
              collator({ numeric: true }).compare(area?.name ?? '', otherArea?.name ?? ''),
          )
          .map(([key, area]) => ({
            key: `room:${key}`,
            label: area?.name ?? translate('aliasEditor.list.noRoom', 'No room'),
            icon: 'map-pin',
            lines: rest.filter((line) => (line.item.area?.key ?? '') === key),
          }));

  return [
    {
      key: NEED_A_LOOK,
      label: translate('aliasEditor.list.need', 'Need a look'),
      icon: 'triangle-alert' as const,
      lines: need,
    },
    ...groups,
  ].filter((group) => group.lines.length > 0);
}

/** A group on a page: the rows of it that page holds. */
export type PagedGroup<TLine> = AliasGroup<TLine> & {
  readonly shown: readonly TLine[];

  /** Whether it goes on from the page before. */
  readonly isContinued: boolean;
};

/**
 * How many rows the pages are cut from: those of a folded group take no room.
 *
 * @param groups - The groups.
 * @param folded - The folded ones, by key.
 * @returns The count.
 */
export function unfoldedCount(
  groups: readonly AliasGroup<unknown>[],
  folded: ReadonlySet<string>,
): number {
  return groups.reduce(
    (count, group) => count + (folded.has(group.key) ? 0 : group.lines.length),
    0,
  );
}

/**
 * One page of the list. The groups are laid one after the other and then cut: one that goes on
 * repeats its heading, and a folded one keeps its heading on the page it falls on.
 *
 * @param groups - The groups.
 * @param folded - The folded ones, by key.
 * @param page - The page, from 1.
 * @param size - How many rows it holds.
 * @returns The groups on it.
 */
export function pageOfGroups<TLine>(
  groups: readonly AliasGroup<TLine>[],
  folded: ReadonlySet<string>,
  page: number,
  size: number,
): PagedGroup<TLine>[] {
  const from = (page - 1) * size;
  const pages = Math.max(1, Math.ceil(unfoldedCount(groups, folded) / size));
  const paged: PagedGroup<TLine>[] = [];
  let at = 0;

  for (const group of groups) {
    if (folded.has(group.key)) {
      // The last one may stand after the last row: it is on the last page, not on one of its own.
      if (Math.min(pages, Math.floor(at / size) + 1) === page) {
        paged.push({ ...group, shown: [], isContinued: false });
      }

      continue;
    }

    const shown = group.lines.slice(Math.max(0, from - at), Math.max(0, from + size - at));

    if (shown.length > 0) {
      paged.push({ ...group, shown, isContinued: at < from });
    }

    at += group.lines.length;
  }

  return paged;
}

/**
 * The page an alias's row is on, with its group unfolded.
 *
 * @param groups - The groups.
 * @param folded - The folded ones, by key.
 * @param size - How many rows a page holds.
 * @param isIt - Whether a row is the one.
 * @returns The page and the row's group, or null when the list does not have it.
 */
export function pageOfRow<TLine>(
  groups: readonly AliasGroup<TLine>[],
  folded: ReadonlySet<string>,
  size: number,
  isIt: (line: TLine) => boolean,
): { readonly page: number; readonly group: string } | null {
  let before = 0;

  for (const group of groups) {
    const index = group.lines.findIndex((line) => isIt(line));

    if (index >= 0) {
      return { page: Math.floor((before + index) / size) + 1, group: group.key };
    }

    before += folded.has(group.key) ? 0 : group.lines.length;
  }

  return null;
}

/** The columns the list sorts by; the first is the order it opens in. */
export const ALIAS_SORTS = ['name', 'device', 'now', 'enabled'] as const;

/** One column to sort by. */
export type AliasSort = (typeof ALIAS_SORTS)[number];

/** A row of the list: the alias and its value now, as the Now column shows it. */
export type AliasLine = {
  readonly item: AliasListItem;
  readonly value: string;
};

/**
 * The name the Device column shows: the shared virtual device as Aliases.
 *
 * @param item - The alias.
 * @returns The device's name.
 */
function aliasDeviceName(item: Pick<AliasListItem, 'device'>): string {
  return item.device.isShared
    ? translate('library.aliases.aliasesDevice', 'Aliases')
    : item.device.name;
}

/**
 * Puts the rows in the order of a column. Now goes by health first, the healthiest first (the order
 * of `ALIAS_HEALTHS`), then by the value shown; Enabled puts the enabled ones first. A device with
 * no name or a value not known puts the row last, whichever way the column sorts; ties go by name.
 *
 * @param lines - The rows.
 * @param sort - The column.
 * @param direction - Which way.
 * @returns A sorted copy.
 */
export function sortAliasLines<TLine extends AliasLine>(
  lines: readonly TLine[],
  sort: AliasSort,
  direction: SortDirection,
): TLine[] {
  const names = collator({ numeric: true });
  const sign = direction === 'asc' ? 1 : -1;

  /**
   * Puts the one lacking a value after the one that has it.
   *
   * @param left - One value.
   * @param right - The other.
   * @returns The comparison; 0 when both or neither lack it.
   */
  const lackingLast = (left: string, right: string): number =>
    Number(left === '' || left === NO_READING) - Number(right === '' || right === NO_READING);

  return lines.toSorted(({ item: left, value: leftValue }, { item: right, value: rightValue }) => {
    const byName = names.compare(left.name, right.name);

    switch (sort) {
      case 'name':
        return sign * byName;
      case 'device': {
        const leftDevice = aliasDeviceName(left);
        const rightDevice = aliasDeviceName(right);

        return (
          lackingLast(leftDevice, rightDevice) ||
          sign * names.compare(leftDevice, rightDevice) ||
          byName
        );
      }
      case 'now':
        return (
          sign * (ALIAS_HEALTHS.indexOf(left.health) - ALIAS_HEALTHS.indexOf(right.health)) ||
          lackingLast(leftValue, rightValue) ||
          sign * names.compare(leftValue, rightValue) ||
          byName
        );
      case 'enabled':
        return sign * (Number(right.isEnabled) - Number(left.isEnabled)) || byName;
    }
  });
}

/**
 * The types that match a search in the type picker: by name, or by one of their words.
 *
 * @param query - What was typed.
 * @returns The types, with the word that matched when the name did not.
 */
export function searchTypes(
  query: string,
): { readonly type: AliasTypeDef; readonly word: string | null }[] {
  const wanted = query.trim().toLowerCase();

  return ALIAS_TYPES.flatMap(
    (type): { readonly type: AliasTypeDef; readonly word: string | null }[] => {
      if (wanted === '' || typeLabel(type).toLowerCase().includes(wanted)) {
        return [{ type, word: null }];
      }

      const word = type.words.split(' ').find((candidate) => candidate.includes(wanted));

      return word === undefined ? [] : [{ type, word }];
    },
  );
}
