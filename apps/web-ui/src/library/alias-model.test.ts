/**
 * What the alias pages work out: a part's value in a state and in words, the list's filter, groups
 * and order, and the type search.
 */
import { describe, expect, it } from 'vitest';

import { aliasType } from '@nebulahome/contracts';

import { NO_AREA } from '@/lib/area-tree';
import { NO_READING } from '@/library/entity-reading';
import { listItemOf, SAMPLE_ALIASES, THERMOSTAT, WASHER } from '@/testing/alias-samples';

import {
  ALIAS_LIST_CODEC,
  aliasDefs,
  aliasFacetCount,
  formatPartValue,
  groupAliases,
  pageOfGroups,
  pageOfRow,
  unfoldedCount,
  type AliasGroup,
  matchesAliasList,
  OPEN_ALIAS_LIST_FILTER,
  partValueOf,
  searchTypes,
  sortAliasLines,
} from './alias-model';

const items = SAMPLE_ALIASES.map(listItemOf);

/**
 * The names of sorted rows.
 *
 * @param lines - The rows.
 * @returns Their names, in order.
 */
function names(lines: readonly { readonly item: { readonly name: string } }[]): string[] {
  return lines.map((line) => line.item.name);
}

/**
 * A part of a type, by key.
 *
 * @param type - The type.
 * @param key - The part.
 * @returns The part.
 * @throws {Error} When the type has no such part.
 */
function defOf(type: Parameters<typeof aliasDefs>[0], key: string) {
  const def = aliasDefs(type).find((each) => each.key === key);

  if (def === undefined) {
    throw new Error(`No part ${key}`);
  }

  return def;
}

describe('a part in a state', () => {
  it('reads its field under its capability', () => {
    const state = { thermostat: { targetTemperature: 21, mode: 'heat' } };

    expect(partValueOf(defOf('thermostat', 'target_temperature'), state)).toBe(21);
    expect(partValueOf(defOf('thermostat', 'mode'), state)).toBe('heat');
    expect(partValueOf(defOf('thermostat', 'action'), state)).toBeUndefined();
  });

  it('reads a colour as hue and saturation together', () => {
    const color = defOf('light', 'color');

    expect(partValueOf(color, { color_hs: { hue: 30, saturation: 80 } })).toEqual({
      hue: 30,
      saturation: 80,
    });
    expect(partValueOf(color, { color_hs: { hue: 30 } })).toBeUndefined();
  });

  it('says it in words', () => {
    expect(formatPartValue(defOf('light', 'color_temp'), 370)).toBe('2,703 K');
    expect(formatPartValue(defOf('light', 'on'), true)).toBe('On');
    expect(formatPartValue(defOf('thermostat', 'mode'), 'fan_only')).toBe('Fan only');
    expect(
      formatPartValue(defOf('sensor', 'value'), 21.456, {
        deviceClass: 'temperature',
        unitOfMeasurement: '°C',
      }),
    ).toBe('21.5 °C');
    expect(
      formatPartValue(defOf('sensor', 'value'), 21.456, {
        deviceClass: 'temperature',
        unitOfMeasurement: '°C',
        displayDecimals: 2,
      }),
    ).toBe('21.46 °C');
    expect(formatPartValue(defOf('sensor', 'value'), null)).toBe('—');
  });
});

describe('the list', () => {
  it('keeps the aliases doing as ticked, any of them', () => {
    const shown = items.filter((item) =>
      matchesAliasList(item, { ...OPEN_ALIAS_LIST_FILTER, statuses: ['failing', 'unavailable'] }),
    );

    expect(shown.map((item) => item.name).sort()).toEqual(['Garage power', 'Washing done']);
  });

  it('counts each set facet once for the Filter badge, the search aside', () => {
    expect(aliasFacetCount(OPEN_ALIAS_LIST_FILTER)).toBe(0);
    expect(
      aliasFacetCount({
        ...OPEN_ALIAS_LIST_FILTER,
        search: 'garage',
        statuses: ['off', 'ok'],
        device: 'virtual',
      }),
    ).toBe(2);
  });

  it('narrows by type, device and search', () => {
    const byType = items.filter((item) =>
      matchesAliasList(item, { ...OPEN_ALIAS_LIST_FILTER, type: 'sensor' }),
    );
    const real = items.filter((item) =>
      matchesAliasList(item, { ...OPEN_ALIAS_LIST_FILTER, device: 'existing' }),
    );
    const searched = items.filter((item) =>
      matchesAliasList(item, { ...OPEN_ALIAS_LIST_FILTER, search: 'washing_machine' }),
    );

    expect(byType.map((item) => item.name).sort()).toEqual(['Garage power', 'House temperature']);
    expect(real.map((item) => item.name).sort()).toEqual([
      'Garage power',
      'Living room thermostat',
      'Washing done',
    ]);
    expect(searched.map((item) => item.name)).toEqual([WASHER.name]);
  });

  it('puts what needs a look first, then family by family, or room by room', () => {
    const lines = items.map((item) => ({ item, value: '' }));
    const byFamily = groupAliases(lines, 'family');
    const byRoom = groupAliases(lines, 'room');

    expect(byFamily.map((group) => group.key)).toEqual(['need', 'readings', 'controls', 'climate']);
    expect(names(byFamily[0]?.lines ?? []).sort()).toEqual(['Garage power', 'Washing done']);
    expect(names(byFamily[2]?.lines ?? []).sort()).toEqual(['Downstairs lights', 'Guest mode']);
    expect(byRoom.map((group) => group.label)).toEqual([
      'Need a look',
      'Downstairs',
      'Living room',
      'Whole house',
    ]);
    expect(groupAliases(lines, 'none')).toHaveLength(1);
    expect(groupAliases([], 'none')).toEqual([]);
  });

  it('cuts the groups into pages: one that goes on says so, a folded one takes no room', () => {
    const groupOf = (key: string, count: number): AliasGroup<number> => ({
      key,
      label: key,
      icon: 'sigma',
      lines: Array.from({ length: count }, (unused, index) => index),
    });
    const groups = [groupOf('a', 3), groupOf('b', 4), groupOf('c', 1)];
    const open = new Set<string>();
    const said = (folded: ReadonlySet<string>, page: number) =>
      pageOfGroups(groups, folded, page, 5).map(
        (group) => `${group.key}${String(group.shown.length)}${group.isContinued ? '+' : ''}`,
      );

    expect(said(open, 1)).toEqual(['a3', 'b2']);
    expect(said(open, 2)).toEqual(['b2+', 'c1']);
    expect(unfoldedCount(groups, new Set(['b']))).toBe(4);
    expect(said(new Set(['b']), 1)).toEqual(['a3', 'b0', 'c1']);
    // Folded after the last row, it is on the last page there is.
    expect(said(new Set(['c']), 2)).toEqual(['b2+', 'c0']);
    expect(pageOfGroups([groupOf('a', 5), groupOf('b', 2)], new Set(['b']), 1, 5)).toHaveLength(2);

    expect(pageOfRow(groups, open, 5, (line) => line === 3)).toEqual({ page: 2, group: 'b' });
    expect(pageOfRow(groups, open, 5, (line) => line === 9)).toBeNull();
  });

  it('sorts by name, either way', () => {
    const lines = items.map((item) => ({ item, value: '' }));

    expect(names(sortAliasLines(lines, 'name', 'asc'))).toEqual([
      'Downstairs lights',
      'Garage power',
      'Guest mode',
      'House temperature',
      'Living room thermostat',
      'Washing done',
    ]);
    expect(names(sortAliasLines(lines, 'name', 'desc'))).toEqual([
      'Washing done',
      'Living room thermostat',
      'House temperature',
      'Guest mode',
      'Garage power',
      'Downstairs lights',
    ]);
  });

  it('sorts by the device shown, ties by name', () => {
    const lines = items.map((item) => ({ item, value: '' }));

    // Three sit on the shared device, shown as Aliases.
    expect(names(sortAliasLines(lines, 'device', 'asc'))).toEqual([
      'Downstairs lights',
      'Guest mode',
      'House temperature',
      'Garage power',
      'Living room thermostat',
      'Washing done',
    ]);
    expect(names(sortAliasLines(lines, 'device', 'desc'))).toEqual([
      'Washing done',
      'Living room thermostat',
      'Garage power',
      'Downstairs lights',
      'Guest mode',
      'House temperature',
    ]);
  });

  it('sorts Now by health first, then by the value, a value not known last', () => {
    const values: Readonly<Record<string, string>> = {
      'House temperature': '9 °C',
      'Living room thermostat': '21 °C',
      'Downstairs lights': NO_READING,
    };
    const lines = items.map((item) => ({ item, value: values[item.name] ?? item.health }));

    expect(names(sortAliasLines(lines, 'now', 'asc'))).toEqual([
      'House temperature',
      'Living room thermostat',
      'Downstairs lights',
      'Washing done',
      'Garage power',
      'Guest mode',
    ]);
    expect(names(sortAliasLines(lines, 'now', 'desc'))).toEqual([
      'Guest mode',
      'Garage power',
      'Washing done',
      'Living room thermostat',
      'House temperature',
      'Downstairs lights',
    ]);
  });

  it('sorts the enabled ones first, then the other way', () => {
    const lines = items.map((item) => ({ item, value: '' }));

    expect(names(sortAliasLines(lines, 'enabled', 'asc')).at(-1)).toBe('Guest mode');
    expect(names(sortAliasLines(lines, 'enabled', 'desc'))).toEqual([
      'Guest mode',
      'Downstairs lights',
      'Garage power',
      'House temperature',
      'Living room thermostat',
      'Washing done',
    ]);
  });

  it('narrows by areas: either of two, or none for the aliases in no area', () => {
    const inEither = items.filter((item) =>
      matchesAliasList(item, { ...OPEN_ALIAS_LIST_FILTER, areas: ['garage', 'laundry'] }),
    );
    const nowhere = items.map((item) => ({ ...item, area: null }));
    const inNone = nowhere.filter((item) =>
      matchesAliasList(item, { ...OPEN_ALIAS_LIST_FILTER, areas: [NO_AREA] }),
    );

    expect(inEither.map((item) => item.area?.key).sort()).toEqual(['garage', 'laundry']);
    expect(inNone).toHaveLength(items.length);
    expect(
      items.some((item) => matchesAliasList(item, { ...OPEN_ALIAS_LIST_FILTER, areas: [NO_AREA] })),
    ).toBe(false);
    expect(aliasFacetCount({ ...OPEN_ALIAS_LIST_FILTER, areas: ['garage', 'laundry'] })).toBe(1);
    expect(ALIAS_LIST_CODEC.read(new URLSearchParams(`area=garage,${NO_AREA}`)).areas).toEqual([
      'garage',
      NO_AREA,
    ]);
  });

  it('keeps its filter in the address, leaving out what is open', () => {
    const filter = {
      ...OPEN_ALIAS_LIST_FILTER,
      statuses: ['failing', 'off'] as const,
      type: 'light',
    };
    const written = new URLSearchParams(ALIAS_LIST_CODEC.write(filter));

    expect(written.toString()).toBe('status=failing%2Coff&type=light');
    expect(ALIAS_LIST_CODEC.read(written)).toEqual(filter);
    expect(ALIAS_LIST_CODEC.read(new URLSearchParams('status=off,bogus')).statuses).toEqual([
      'off',
    ]);
  });
});

describe('the type search', () => {
  it('finds a type by its name, or by one of its words', () => {
    expect(searchTypes('therm').map((match) => match.type.id)).toContain('thermostat');

    const byWord = searchTypes('heating').find((match) => match.type.id === 'thermostat');

    expect(byWord?.word).toBe('heating');
    expect(searchTypes('').length).toBe(26);
  });

  it('lists the thermostat’s required parts first', () => {
    const keys = aliasDefs(THERMOSTAT.behavesAs).map((def) => def.key);

    expect(keys.slice(0, 3)).toEqual(['target_temperature', 'mode', 'action']);
    expect(aliasType('thermostat').display).toBeUndefined();
  });
});
