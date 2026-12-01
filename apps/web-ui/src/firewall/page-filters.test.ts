import { describe, expect, it } from 'vitest';

import type { FirewallLiveRow } from '@nebulahome/contracts';

import {
  narrowCount,
  NO_FILTERS,
  passesFilters,
  readFilters,
  summaryQuery,
  toggled,
  writeFilters,
} from './page-filters';

/**
 * A live row.
 *
 * @param extra - What differs.
 * @returns The row.
 */
function row(extra: Partial<FirewallLiveRow> = {}): FirewallLiveRow {
  return {
    remote: '151.38.112.7',
    direction: 'in',
    outcome: 'let_in',
    protocol: 'tcp',
    port: 8443,
    service: 'web',
    country: 'IT',
    asn: null,
    org: 'Vodafone Italia',
    device: null,
    person: null,
    connections: 1,
    buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    bytes: 0,
    lastAt: new Date(0),
    ...extra,
  };
}

describe('the page filters in the URL', () => {
  it('read back what they wrote and leave the address alone', () => {
    const params = writeFilters(new URLSearchParams('address=1.2.3.4'), {
      kind: ['stopped'],
      country: ['IT', 'DE'],
      period: '7d',
    });

    expect(params.get('address')).toBe('1.2.3.4');
    expect(params.toString()).toBe('address=1.2.3.4&period=7d&kind=stopped&country=IT%2CDE');
    expect(readFilters(params)).toEqual({
      ...NO_FILTERS,
      period: '7d',
      kind: ['stopped'],
      country: ['IT', 'DE'],
    });
  });

  it('drop what is unknown and leave out the usual period and empty lists', () => {
    expect(
      readFilters(new URLSearchParams('period=1y&kind=everything,in&country=Italy,IT&who=x')),
    ).toEqual({
      ...NO_FILTERS,
      kind: ['in'],
      country: ['IT'],
    });
    expect(writeFilters(new URLSearchParams('kind=in&period=24h'), { kind: [] }).toString()).toBe(
      '',
    );
  });

  it('count one per facet in use, and give the summary its query', () => {
    const filters = { ...NO_FILTERS, kind: ['stopped' as const], country: ['IT', 'DE'], q: 'x' };

    expect(narrowCount(filters)).toBe(2);
    expect(summaryQuery(filters)).toBe('period=24h&kind=stopped&country=IT%2CDE');
    expect(summaryQuery(filters, false)).toBe('period=24h');
  });

  it('toggle a value in a list', () => {
    expect(toggled(['IT'], 'DE', true)).toEqual(['IT', 'DE']);
    expect(toggled(['IT', 'DE'], 'IT', false)).toEqual(['DE']);
  });
});

describe('a live row against the filters', () => {
  it('passes the kinds, countries and services asked for', () => {
    const stopped = { ...NO_FILTERS, kind: ['stopped' as const] };

    expect(passesFilters(row({ outcome: 'stopped' }), stopped, null)).toBe(true);
    expect(passesFilters(row(), stopped, null)).toBe(false);
    expect(passesFilters(row(), { ...NO_FILTERS, country: ['DE'] }, null)).toBe(false);
    expect(
      passesFilters(
        row({ country: null, outcome: 'lan' }),
        { ...NO_FILTERS, country: ['IT'] },
        null,
      ),
    ).toBe(false);
    expect(passesFilters(row(), { ...NO_FILTERS, service: ['web'] }, null)).toBe(true);
  });

  it('passes who by the addresses the server gave, by a person until then', () => {
    const people = { ...NO_FILTERS, who: ['people' as const] };

    expect(passesFilters(row(), people, new Set(['151.38.112.7']))).toBe(true);
    expect(passesFilters(row(), people, new Set())).toBe(false);
    expect(passesFilters(row({ person: 'bobby' }), people, null)).toBe(true);
    expect(passesFilters(row(), people, null)).toBe(false);
  });

  it('passes the search on its address, its network and its service', () => {
    expect(passesFilters(row(), { ...NO_FILTERS, q: 'vodafone' }, null)).toBe(true);
    expect(passesFilters(row(), { ...NO_FILTERS, q: '151.38' }, null)).toBe(true);
    expect(passesFilters(row(), { ...NO_FILTERS, q: 'fastweb' }, null)).toBe(false);
  });
});
