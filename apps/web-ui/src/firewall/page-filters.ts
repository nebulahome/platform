/**
 * The filters of System › Firewall (PLAN_FIREWALL_PAGE.md P3): the period, the kinds of traffic, countries,
 * services, who, and the search. They live in the URL next to `?address=`, narrow the summary on the server and
 * the live Activity here, the same way.
 */
import {
  FIREWALL_KINDS,
  FIREWALL_PERIODS,
  FIREWALL_WHO,
  type FirewallKind,
  type FirewallLiveRow,
  type FirewallPeriod,
  type FirewallWho,
} from '@nebulahome/contracts';

import { regionName } from '@/lib/region-names';

import { serviceName } from './firewall-text';

/** What narrows the page. */
export type FirewallFilters = {
  readonly period: FirewallPeriod;
  readonly kind: readonly FirewallKind[];
  readonly country: readonly string[];
  readonly service: readonly string[];
  readonly who: readonly FirewallWho[];

  /** The search: only the Activity list, the summary has no addresses to match. */
  readonly q: string;
};

/** The page as it opens. */
export const NO_FILTERS: FirewallFilters = {
  period: '24h',
  kind: [],
  country: [],
  service: [],
  who: [],
  q: '',
};

/** The parameters the filters own; every other one (`address`) is left alone. */
const KEYS = ['period', 'kind', 'country', 'service', 'who', 'q'] as const;

/**
 * Whether a value is one of a list.
 *
 * @param list - The values allowed.
 * @param value - The value.
 * @returns True when it is.
 */
function isOneOf<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value);
}

/**
 * A comma-separated parameter, each value checked; what does not pass is dropped.
 *
 * @param params - The URL's parameters.
 * @param key - The parameter.
 * @param isValid - Whether a value may stay.
 * @returns The values, without repeats.
 */
function listOf<T extends string>(
  params: URLSearchParams,
  key: string,
  isValid: (value: string) => value is T,
): T[] {
  const raw = params.get(key) ?? '';
  return [...new Set(raw.split(',').filter((value): value is T => value !== '' && isValid(value)))];
}

/**
 * Reads the filters from the URL.
 *
 * @param params - The URL's parameters.
 * @returns The filters; anything unknown is ignored.
 */
export function readFilters(params: URLSearchParams): FirewallFilters {
  const period = params.get('period') ?? '';
  return {
    period: isOneOf(FIREWALL_PERIODS, period) ? period : NO_FILTERS.period,
    kind: listOf(params, 'kind', (value) => isOneOf(FIREWALL_KINDS, value)),
    country: listOf(params, 'country', (value): value is string => /^[A-Z]{2}$/u.test(value)),
    service: listOf(params, 'service', (value): value is string => value.length <= 170),
    who: listOf(params, 'who', (value) => isOneOf(FIREWALL_WHO, value)),
    q: (params.get('q') ?? '').slice(0, 200),
  };
}

/**
 * Writes changed filters into the URL's parameters; an empty list, an empty search and the usual period are left
 * out, and every parameter the filters don't own stays.
 *
 * @param params - The URL's parameters now.
 * @param changes - What changes.
 * @returns The new parameters.
 */
export function writeFilters(
  params: URLSearchParams,
  changes: Partial<FirewallFilters>,
): URLSearchParams {
  const next = new URLSearchParams(params);
  const filters = { ...readFilters(params), ...changes };
  for (const key of KEYS) next.delete(key);
  if (filters.period !== NO_FILTERS.period) next.set('period', filters.period);
  for (const key of ['kind', 'country', 'service', 'who'] as const)
    if (filters[key].length > 0) next.set(key, filters[key].join(','));
  if (filters.q.trim() !== '') next.set('q', filters.q);
  return next;
}

/**
 * How many filters narrow the summary: one per facet in use, as the chips show them.
 *
 * @param filters - The filters.
 * @returns The count; the search and the period don't count.
 */
export function narrowCount(filters: FirewallFilters): number {
  return [filters.kind, filters.country, filters.service, filters.who].filter(
    (list) => list.length > 0,
  ).length;
}

/**
 * The query string of the summary.
 *
 * @param filters - The filters.
 * @param isNarrowed - False for the whole period (the facets' counts, "of M").
 * @returns `period=24h&kind=stopped&country=IT`.
 */
export function summaryQuery(filters: FirewallFilters, isNarrowed = true): string {
  const params = new URLSearchParams({ period: filters.period });
  if (isNarrowed)
    for (const key of ['kind', 'country', 'service', 'who'] as const)
      if (filters[key].length > 0) params.set(key, filters[key].join(','));
  return params.toString();
}

/** Each live row's outcome, as the page's kinds. */
export const KIND_OF_OUTCOME: Readonly<Record<FirewallLiveRow['outcome'], FirewallKind>> = {
  lan: 'lan',
  let_in: 'in',
  out: 'out',
  stopped: 'stopped',
};

/**
 * A list with a value added or taken out.
 *
 * @param list - The list.
 * @param value - The value.
 * @param isIn - Whether it should be in.
 * @returns The new list.
 */
export function toggled<T>(list: readonly T[], value: T, isIn: boolean): T[] {
  const without = list.filter((each) => each !== value);
  return isIn ? [...without, value] : without;
}

/**
 * Whether a live row matches the search.
 *
 * @param row - The row.
 * @param query - The search.
 * @returns True when one of its words does.
 */
export function matchesSearch(row: FirewallLiveRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return [
    row.remote,
    row.device,
    row.person,
    row.org,
    row.country,
    row.country === null ? null : regionName(row.country),
    serviceName(row.service),
    String(row.port),
  ]
    .filter((text): text is string => text !== null)
    .some((text) => text.toLowerCase().includes(needle));
}

/**
 * Whether a live row passes the filters, as the server narrows the summary.
 *
 * @param row - The row.
 * @param filters - The filters.
 * @param whoAddresses - The addresses the Who filter stands for (from the summary); null until known, when a
 *   person's name on the row stands in for "people".
 * @returns True when shown.
 */
export function passesFilters(
  row: FirewallLiveRow,
  filters: FirewallFilters,
  whoAddresses: ReadonlySet<string> | null,
): boolean {
  if (filters.kind.length > 0 && !filters.kind.includes(KIND_OF_OUTCOME[row.outcome])) return false;
  if (
    filters.country.length > 0 &&
    (row.country === null || !filters.country.includes(row.country))
  )
    return false;
  if (filters.service.length > 0 && !filters.service.includes(row.service)) return false;
  if (filters.who.length > 0) {
    const isWho =
      whoAddresses === null
        ? filters.who.includes('people') && row.person !== null
        : whoAddresses.has(row.remote);
    if (!isWho) return false;
  }
  return matchesSearch(row, filters.q);
}
