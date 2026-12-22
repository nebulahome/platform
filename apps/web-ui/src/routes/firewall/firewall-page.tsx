/**
 * System › Firewall (boards FW-Page, FW2-Filtered, FW2-Variants; PLAN_FIREWALL_PAGE.md): every connection to and
 * from Nebula - its ports, the containers it installed and what it opens.
 *
 * One header row: the title and the status pill (on or off; who may connect and the notices in its popover), the
 * search, the Filter sheet and the period. Under it the chips of the filters in force, the blocking notices, the
 * four tiles (the kinds of traffic, which filter the page), the map, Traffic with the parts of Nebula, and the live
 * Activity. The filters live in the URL and narrow every part.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import type { FirewallOverview, FirewallPeriod, FirewallSummary } from '@nebulahome/contracts';
import { PageHeader, SearchField, Segmented } from '@nebulahome/ui';

import { Loaded } from '@/components/loaded';
import { FIREWALL_QUERY_KEYS, fetchFirewallStatus, fetchFirewallSummary } from '@/firewall/api';
import { periodLabel } from '@/firewall/firewall-text';
import type { ActivityState } from '@/firewall/live-activity';
import {
  narrowCount,
  readFilters,
  summaryQuery,
  writeFilters,
  type FirewallFilters,
} from '@/firewall/page-filters';
import { signalled } from '@/lib/signalled';

import { ActivityCard } from './activity-card';
import { AddressDialogHost } from './address-dialog';
import { FirewallFilterChips, FirewallFilterSheet } from './firewall-filters';
import { FirewallMap } from './firewall-map';
import { FirewallNotices } from './firewall-notices';
import { FirewallStatus } from './firewall-status';
import { FirewallTiles } from './firewall-tiles';
import { FirewallFrame } from './firewall-ui';
import { TrafficChart } from './traffic-chart';

/** The periods, in order. */
const PERIODS: readonly FirewallPeriod[] = ['1h', '24h', '7d', '30d'];

/**
 * The page, from what was read: the page reads it, the gallery hands it samples. The header and the
 * filters are there from the start; the rest once the state and the summary both are.
 *
 * @param props - What to show.
 * @param props.overview - The firewall's state, once read.
 * @param props.summary - The period narrowed by the filters, once read.
 * @param props.wait - What stands in the content's place until then: the wait, or why it failed.
 * @param props.all - The whole period: the facets' counts and "of M".
 * @param props.filters - What narrows the page.
 * @param props.onFilters - Changes it.
 * @param props.activity - A list for the Activity card to start from (the gallery).
 * @param props.now - The clock (the gallery).
 * @param props.isStatusOpen - Opens the status popover at once (the gallery).
 * @returns The page.
 */
export function FirewallView(props: {
  readonly overview: FirewallOverview | undefined;
  readonly summary: FirewallSummary | undefined;
  readonly wait?: ReactNode;
  readonly all: FirewallSummary | undefined;
  readonly filters: FirewallFilters;
  readonly onFilters: (changes: Partial<FirewallFilters>) => void;
  readonly activity?: ActivityState;
  readonly now?: () => number;
  readonly isStatusOpen?: boolean;
}) {
  const { t } = useTranslation();
  const { overview, summary, all, filters, onFilters } = props;

  return (
    <FirewallFrame
      gap={5}
      header={
        <PageHeader
          title={t('firewall.page.title', 'Firewall')}
          meta={
            overview === undefined ? undefined : (
              // The header lines its meta up on the title's baseline; the pill is a box, centred on the title.
              <span className="inline-flex -translate-y-1 font-sans">
                <FirewallStatus overview={overview} isInitiallyOpen={props.isStatusOpen === true} />
              </span>
            )
          }
          actions={
            <>
              <SearchField
                label={t('firewall.page.search', 'Search an address or a device')}
                placeholder={t('firewall.page.search', 'Search an address or a device')}
                value={filters.q}
                onChange={(q) => {
                  onFilters({ q });
                }}
              />
              <FirewallFilterSheet
                filters={filters}
                onFilters={onFilters}
                summary={summary}
                all={all}
              />
              <Segmented
                label={t('firewall.period.label', 'Period')}
                size="toolbar"
                value={filters.period}
                options={PERIODS.map((each) => ({ value: each, label: periodLabel(each) }))}
                onChange={(period) => {
                  onFilters({ period });
                }}
              />
            </>
          }
        />
      }
    >
      {narrowCount(filters) === 0 ? null : (
        <FirewallFilterChips filters={filters} onFilters={onFilters} summary={summary} all={all} />
      )}

      {overview === undefined || summary === undefined ? (
        props.wait
      ) : (
        <>
          <FirewallNotices overview={overview} />
          <FirewallTiles
            summary={summary}
            selected={filters.kind}
            onSelect={(kind) => {
              onFilters({ kind });
            }}
          />
          <FirewallMap
            summary={summary}
            overview={overview}
            picked={filters.country}
            onPick={(country) => {
              onFilters({ country });
            }}
          />
          <TrafficChart
            summary={summary}
            hasBytes={overview.netwatch?.hasBytes ?? false}
            filters={filters}
            onFilters={onFilters}
            all={all}
          />
          <ActivityCard
            filters={filters}
            whoAddresses={summary.whoAddresses}
            initial={props.activity}
            now={props.now}
          />
        </>
      )}

      <AddressDialogHost />
    </FirewallFrame>
  );
}

/**
 * The page's filters, in the URL next to `?address=`.
 *
 * @returns The filters and how to change them.
 */
function useFirewallFilters(): {
  readonly filters: FirewallFilters;
  readonly onFilters: (changes: Partial<FirewallFilters>) => void;
} {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params), [params]);
  const onFilters = useCallback(
    (changes: Partial<FirewallFilters>) => {
      setParams((current) => writeFilters(current, changes), { replace: true });
    },
    [setParams],
  );
  return { filters, onFilters };
}

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function FirewallPage() {
  const { filters, onFilters } = useFirewallFilters();
  const isNarrowed = narrowCount(filters) > 0;
  const status = useQuery({
    queryKey: FIREWALL_QUERY_KEYS.status,
    queryFn: signalled(fetchFirewallStatus),
    refetchInterval: 30_000,
  });
  const wholeQuery = summaryQuery(filters, false);
  const narrowQuery = summaryQuery(filters);
  const all = useQuery({
    queryKey: [...FIREWALL_QUERY_KEYS.summary, wholeQuery],
    /**
     * Reads the whole period.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The summary.
     */
    queryFn: ({ signal }) => fetchFirewallSummary(wholeQuery, signal),
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
  const narrowed = useQuery({
    queryKey: [...FIREWALL_QUERY_KEYS.summary, narrowQuery],
    /**
     * Reads the period, narrowed.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The summary.
     */
    queryFn: ({ signal }) => fetchFirewallSummary(narrowQuery, signal),
    refetchInterval: 60_000,
    // Unnarrowed it is the whole period's query: the first filter starts from the whole one.
    placeholderData: keepPreviousData,
    enabled: isNarrowed,
  });
  const shown = isNarrowed ? narrowed : all;

  return (
    <FirewallView
      overview={status.data}
      summary={shown.data}
      wait={
        <Loaded<unknown> query={status.data === undefined ? status : shown} size="page">
          {() => null}
        </Loaded>
      }
      all={all.data}
      filters={filters}
      onFilters={onFilters}
    />
  );
}
