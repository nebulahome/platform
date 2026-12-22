/**
 * The firewall page's filters (boards FW2-Filtered, FW2-Variants), drawn as the rest of the app draws them: the
 * Filter sheet with Traffic, Country, Service and Who, and the chips under the header with "N of M" and Clear all.
 * Country and Service fold (`PickFacet`): there can be dozens. The facets count on the whole period, whatever is
 * picked, so a choice never hides the others.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallKind, FirewallSummary, FirewallWho } from '@nebulahome/contracts';
import {
  AppIcon,
  Checkbox,
  Facet,
  FilterChips,
  PickFacet,
  type ActiveFilter,
} from '@nebulahome/ui';

import { serviceName } from '@/firewall/firewall-text';
import { narrowCount, NO_FILTERS, toggled, type FirewallFilters } from '@/firewall/page-filters';
import { shortCount } from '@/lib/format-count';
import { regionName } from '@/lib/region-names';
import { FilterSheet } from '@/routes/library/filter-sheet';

import { CountryCode, ToneDot, type TrafficTone } from './firewall-ui';
import { lookOf } from './service-look';

/** The kinds, in the order the tiles show them, with their colours. */
const KINDS: readonly { readonly kind: FirewallKind; readonly tone: TrafficTone }[] = [
  { kind: 'lan', tone: 'lan' },
  { kind: 'in', tone: 'in' },
  { kind: 'out', tone: 'out' },
  { kind: 'stopped', tone: 'stop' },
];

/**
 * A kind's name.
 *
 * @param kind - The kind.
 * @param t - The translator.
 * @returns "Let in".
 */
export function kindName(kind: FirewallKind, t: ReturnType<typeof useTranslation>['t']): string {
  switch (kind) {
    case 'lan':
      return t('firewall.kind.lan', 'Your network');
    case 'in':
      return t('firewall.kind.in', 'Let in');
    case 'out':
      return t('firewall.kind.out', 'Going out');
    case 'stopped':
      return t('firewall.kind.stopped', 'Stopped');
  }
}

/**
 * Connections of a kind in a summary.
 *
 * @param summary - The summary.
 * @param kind - The kind.
 * @returns How many.
 */
function totalOf(summary: FirewallSummary, kind: FirewallKind): number {
  const { totals } = summary;
  return kind === 'lan'
    ? totals.lan
    : kind === 'in'
      ? totals.letIn
      : kind === 'out'
        ? totals.out
        : totals.stopped;
}

/**
 * Every connection of a summary.
 *
 * @param summary - The summary.
 * @returns The four kinds together.
 */
export function connectionsOf(summary: FirewallSummary): number {
  return KINDS.reduce((sum, { kind }) => sum + totalOf(summary, kind), 0);
}

/**
 * "367 of 48.2k connections".
 *
 * @param summary - The narrowed summary.
 * @param all - The whole period's.
 * @param t - The translator.
 * @returns The words.
 */
function ofAll(
  summary: FirewallSummary | undefined,
  all: FirewallSummary | undefined,
  t: ReturnType<typeof useTranslation>['t'],
): string | undefined {
  if (summary === undefined || all === undefined) return undefined;
  return t('firewall.filter.of', '{{n}} of {{all}} connections', {
    n: connectionsOf(summary).toLocaleString(),
    all: shortCount(connectionsOf(all)),
  });
}

/**
 * The Filter button and its sheet.
 *
 * @param props - The filters.
 * @param props.filters - What narrows the page.
 * @param props.onFilters - Changes them.
 * @param props.summary - The narrowed period, for "N of M".
 * @param props.all - The whole period: the facets and their counts. Countries and services are facets once it is read.
 * @returns The control.
 */
export function FirewallFilterSheet(props: {
  readonly filters: FirewallFilters;
  readonly onFilters: (changes: Partial<FirewallFilters>) => void;
  readonly summary: FirewallSummary | undefined;
  readonly all: FirewallSummary | undefined;
}) {
  const { t } = useTranslation();
  const { filters, onFilters, all } = props;
  const [isCountryOpen, setCountryOpen] = useState(false);
  const [isServiceOpen, setServiceOpen] = useState(false);

  const countries = [...(all?.countries ?? [])]
    .sort(
      (left, right) =>
        right.letIn + right.stopped + right.out - (left.letIn + left.stopped + left.out),
    )
    .map((row) => ({
      value: row.country,
      label: regionName(row.country),
      lead: <CountryCode code={row.country} isSmall />,
      count: shortCount(row.letIn + row.stopped + row.out),
    }));
  const services = (all?.services ?? [])
    .filter((row) => row.service !== 'other')
    .map((row) => {
      const look = lookOf(row.service);
      return {
        value: row.service,
        label: serviceName(row.service),
        lead: <AppIcon id={look.icon} size={14} className={look.text} />,
        count: shortCount(row.connections),
      };
    });
  const who: readonly { readonly value: FirewallWho; readonly label: string }[] = [
    { value: 'people', label: t('firewall.filter.people', 'People of the house') },
    { value: 'trusted', label: t('firewall.filter.trusted', 'Trusted sessions') },
  ];

  /**
   * "1 selected", or nothing.
   *
   * @param count - How many are ticked.
   * @returns The aside.
   */
  const selected = (count: number): string | undefined =>
    count === 0
      ? undefined
      : t('ui.statusFacet.selected', {
          count,
          defaultValue_one: '{{count}} selected',
          defaultValue_other: '{{count}} selected',
        });

  return (
    <FilterSheet
      label={t('firewall.filter.label', 'Narrow the page')}
      count={narrowCount(filters)}
      onClear={() => {
        onFilters({ kind: [], country: [], service: [], who: [] });
      }}
      summary={ofAll(props.summary, all, t)}
    >
      <Facet title={t('firewall.filter.traffic', 'Traffic')} aside={selected(filters.kind.length)}>
        <div className="flex flex-col gap-3">
          {KINDS.map(({ kind, tone }) => (
            <Checkbox
              key={kind}
              label={
                <span className="flex items-center gap-2">
                  <ToneDot tone={tone} size={6} />
                  {kindName(kind, t)}
                </span>
              }
              {...(all === undefined ? {} : { count: shortCount(totalOf(all, kind)) })}
              isChecked={filters.kind.includes(kind)}
              onChange={(isChecked) => {
                onFilters({ kind: toggled(filters.kind, kind, isChecked) });
              }}
            />
          ))}
        </div>
      </Facet>
      {all === undefined ? null : (
        <PickFacet
          title={t('firewall.filter.country', 'Country')}
          options={countries}
          chosen={filters.country}
          onToggle={(value, isChecked) => {
            onFilters({ country: toggled(filters.country, value, isChecked) });
          }}
          isOpen={isCountryOpen}
          onOpenChange={setCountryOpen}
          searchPlaceholder={t('firewall.filter.findCountry', 'Find a country')}
          manyLabel={(count) =>
            t('firewall.filter.countries', {
              count,
              defaultValue_one: '{{count}} country',
              defaultValue_other: '{{count}} countries',
            })
          }
          totalLabel={(count) =>
            t('firewall.filter.countriesTotal', {
              count,
              defaultValue_one: '{{count}} country · the ticked ones on top',
              defaultValue_other: '{{count}} countries · the ticked ones on top',
            })
          }
        />
      )}
      {all === undefined ? null : (
        <PickFacet
          title={t('firewall.filter.service', 'Service')}
          options={services}
          chosen={filters.service}
          onToggle={(value, isChecked) => {
            onFilters({ service: toggled(filters.service, value, isChecked) });
          }}
          isOpen={isServiceOpen}
          onOpenChange={setServiceOpen}
          searchPlaceholder={t('firewall.filter.findService', 'Find a service')}
          manyLabel={(count) =>
            t('firewall.filter.services', {
              count,
              defaultValue_one: '{{count}} service',
              defaultValue_other: '{{count}} services',
            })
          }
          totalLabel={(count) =>
            t('firewall.filter.servicesTotal', {
              count,
              defaultValue_one: '{{count}} service · the ticked ones on top',
              defaultValue_other: '{{count}} services · the ticked ones on top',
            })
          }
        />
      )}
      <Facet
        title={t('firewall.filter.who', 'Who')}
        aside={t('firewall.filter.whoNote', 'by the addresses they used')}
      >
        <div className="flex flex-col gap-3">
          {who.map((each) => (
            <Checkbox
              key={each.value}
              label={each.label}
              isChecked={filters.who.includes(each.value)}
              onChange={(isChecked) => {
                onFilters({ who: toggled(filters.who, each.value, isChecked) });
              }}
            />
          ))}
        </div>
      </Facet>
    </FilterSheet>
  );
}

/**
 * The chips of the filters in force, one per facet, with "N of M" and Clear all.
 *
 * @param props - The filters.
 * @param props.filters - What narrows the page.
 * @param props.onFilters - Changes them.
 * @param props.summary - The narrowed period.
 * @param props.all - The whole period.
 * @returns The chips, or nothing.
 */
export function FirewallFilterChips(props: {
  readonly filters: FirewallFilters;
  readonly onFilters: (changes: Partial<FirewallFilters>) => void;
  readonly summary: FirewallSummary | undefined;
  readonly all: FirewallSummary | undefined;
}) {
  const { t } = useTranslation();
  const { filters, onFilters } = props;
  const chips: ActiveFilter[] = [];

  if (filters.kind.length > 0)
    chips.push({
      id: 'kind',
      value: filters.kind.map((kind) => kindName(kind, t)).join(', '),
      /** Takes this filter off. */
      onRemove: () => {
        onFilters({ kind: [] });
      },
    });
  if (filters.country.length > 0)
    chips.push({
      id: 'country',
      key: t('firewall.filter.country', 'Country'),
      value: filters.country.map((code) => regionName(code)).join(', '),
      /** Takes this filter off. */
      onRemove: () => {
        onFilters({ country: [] });
      },
    });
  if (filters.service.length > 0)
    chips.push({
      id: 'service',
      key: t('firewall.filter.service', 'Service'),
      value: filters.service.map((service) => serviceName(service)).join(', '),
      /** Takes this filter off. */
      onRemove: () => {
        onFilters({ service: [] });
      },
    });
  if (filters.who.length > 0)
    chips.push({
      id: 'who',
      key: t('firewall.filter.who', 'Who'),
      value: filters.who
        .map((each) =>
          each === 'people'
            ? t('firewall.filter.people', 'People of the house')
            : t('firewall.filter.trusted', 'Trusted sessions'),
        )
        .join(', '),
      /** Takes this filter off. */
      onRemove: () => {
        onFilters({ who: [] });
      },
    });

  return (
    <FilterChips
      filters={chips}
      summary={ofAll(props.summary, props.all, t)}
      onClearAll={() => {
        onFilters({ ...NO_FILTERS, period: filters.period, q: filters.q });
      }}
    />
  );
}
