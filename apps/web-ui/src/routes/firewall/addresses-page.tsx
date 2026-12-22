/**
 * System › Firewall › Addresses (HANDOFF_FIREWALL.md §10.3, board FW-Addresses): everyone who connected to Nebula
 * and everyone it reached, in a period; search, a filter by state, the country and network chips a link brought,
 * pages of 50, and the whole list as CSV. A row opens the address's dialog.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import {
  ADDRESS_STATES,
  FIREWALL_PERIODS,
  type AddressState,
  type FirewallAddresses,
  type FirewallPeriod,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  Checkbox,
  cn,
  Facet,
  FilterChips,
  PageHeader,
  SearchField,
  Segmented,
  toast,
} from '@nebulahome/ui';

import { Loaded } from '@/components/loaded';
import {
  FIREWALL_QUERY_KEYS,
  addressesCsvPath,
  downloadFirewallCsv,
  fetchFirewallAddresses,
} from '@/firewall/api';
import { periodLabel, serviceName, shortAddress } from '@/firewall/firewall-text';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { relativeTime } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';
import { useDebounced } from '@/lib/use-debounced';
import { FilterSheet } from '@/routes/library/filter-sheet';

import { AddressDialogHost, useAddressParam } from './address-dialog';
import { stateLabel, stateTextClass } from './address-parts';
import { CountryCode, Crumb, FirewallFrame } from './firewall-ui';

/** Rows a page holds. */
const PAGE_SIZE = 50;

/** The table's columns. */
const COLUMNS =
  'grid-cols-[minmax(220px,1.6fr)_minmax(150px,1fr)_minmax(140px,1fr)_96px_80px_96px_32px]';

/**
 * Whether a text is a period.
 *
 * @param value - The text.
 * @returns True when it is.
 */
function isPeriod(value: string | null): value is FirewallPeriod {
  return FIREWALL_PERIODS.some((period) => period === value);
}

/**
 * Whether a text is an address state.
 *
 * @param value - The text.
 * @returns True when it is.
 */
function isState(value: string | null): value is AddressState {
  return ADDRESS_STATES.some((state) => state === value);
}

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function AddressesPage() {
  const { t } = useTranslation();
  const { open } = useAddressParam();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebounced(search.trim(), 300);
  const periodParam = params.get('period');
  const period: FirewallPeriod = isPeriod(periodParam) ? periodParam : '24h';
  const stateParam = params.get('state');
  const state = isState(stateParam) ? stateParam : undefined;
  const country = params.get('country') ?? undefined;
  const asn = params.get('asn') ?? undefined;
  const page = Math.max(0, Number(params.get('page') ?? 0) || 0);

  /**
   * Changes some of the page's parameters; any change but the page goes back to the first page.
   *
   * @param changes - The new values; undefined removes one.
   */
  const set = (changes: Record<string, string | undefined>): void => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined) next.delete(key);
        else next.set(key, value);
      }
      if (!('page' in changes)) next.delete('page');
      return next;
    });
  };

  const query = useQuery<FirewallAddresses>({
    queryKey: [...FIREWALL_QUERY_KEYS.addresses, period, q, country, asn, state, page],
    /**
     * Reads it.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns What it read.
     */
    queryFn: async ({ signal }) =>
      fetchFirewallAddresses(
        { period, q, country, asn, state, cursor: page * PAGE_SIZE, limit: PAGE_SIZE },
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const data = query.data;

  const filters = [
    ...(country === undefined
      ? []
      : [
          {
            id: 'country',
            key: t('firewall.addresses.country', 'Country'),
            value: `${country} ${regionName(country)}`,
            /**
             * Removes the filter.
             */
            onRemove: () => {
              set({ country: undefined });
            },
          },
        ]),
    ...(asn === undefined
      ? []
      : [
          {
            id: 'asn',
            key: t('firewall.addresses.network', 'Network'),
            value: `AS${asn}`,
            /**
             * Removes the filter.
             */
            onRemove: () => {
              set({ asn: undefined });
            },
          },
        ]),
    ...(state === undefined
      ? []
      : [
          {
            id: 'state',
            key: t('firewall.addresses.state', 'Status'),
            value: stateLabel(state, t),
            /**
             * Removes the filter.
             */
            onRemove: () => {
              set({ state: undefined });
            },
          },
        ]),
  ];

  /** Downloads the period's addresses. */
  const download = (): void => {
    downloadFirewallCsv(addressesCsvPath(period), `firewall-addresses-${period}.csv`).catch(
      (error: unknown) => {
        toast.error({
          title: t('firewall.addresses.csvFailed', 'Could not download the list'),
          message: toMessage(error),
        });
      },
    );
  };

  return (
    <FirewallFrame gap={4}>
      <PageHeader
        crumb={<Crumb to="/firewall" label={t('nav.firewall', 'Firewall')} />}
        title={
          <span className="flex items-baseline gap-2.5">
            {t('firewall.addresses.title', 'Addresses')}
            {data === undefined ? null : (
              <span className="font-mono text-ui-sm text-foreground-subtle">{data.all}</span>
            )}
          </span>
        }
        meta={t(
          'firewall.addresses.sub',
          'Everyone who connected to Nebula, and everyone it reached.',
        )}
        actions={
          <>
            <Segmented
              label={t('firewall.addresses.period', 'Period')}
              value={period}
              onChange={(value) => {
                set({ period: value });
              }}
              options={FIREWALL_PERIODS.map((value) => ({ value, label: periodLabel(value) }))}
            />
            <Button variant="ghost" onClick={download}>
              <AppIcon id="download" className="size-4" />
              {t('firewall.addresses.csv', 'Download CSV')}
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2.5">
        <SearchField
          className="min-w-0 flex-1"
          placeholder={t(
            'firewall.addresses.search',
            'Search an address, a network, a device or a person',
          )}
          value={search}
          onChange={(value) => {
            setSearch(value);
            set({ q: value.trim() === '' ? undefined : value.trim() });
          }}
        />
        <FilterSheet
          label={t('firewall.addresses.filter', 'Narrow the addresses')}
          count={filters.length}
          onClear={() => {
            set({ state: undefined, country: undefined, asn: undefined });
          }}
        >
          <Facet title={t('firewall.addresses.state', 'Status')}>
            <div className="flex flex-col gap-3">
              {ADDRESS_STATES.map((each) => (
                <Checkbox
                  key={each}
                  label={stateLabel(each, t)}
                  isChecked={state === each}
                  onChange={(isChecked) => {
                    set({ state: isChecked ? each : undefined });
                  }}
                />
              ))}
            </div>
          </Facet>
        </FilterSheet>
      </div>

      {filters.length === 0 ? null : (
        <FilterChips
          filters={filters}
          onClearAll={() => {
            set({ state: undefined, country: undefined, asn: undefined });
          }}
          summary={
            data === undefined
              ? undefined
              : t('firewall.addresses.matching', '{{n}} of {{all}}', {
                  n: data.total,
                  all: data.all,
                })
          }
        />
      )}

      <Loaded query={query} size="page">
        {({ items, total, nextCursor }) => (
          <Card edge="lit" className="overflow-x-auto">
            <div className="min-w-215">
              <div
                className={cn(
                  'grid items-center gap-3 px-5 py-3 font-mono text-label text-foreground-subtle uppercase',
                  COLUMNS,
                )}
              >
                <span>{t('firewall.addresses.address', 'Address')}</span>
                <span>{t('firewall.addresses.state', 'Status')}</span>
                <span>{t('firewall.addresses.services', 'Services')}</span>
                <span className="text-right">
                  {t('firewall.addresses.connections', 'Connections')}
                </span>
                <span className="text-right">{t('firewall.addresses.data', 'Data')}</span>
                <span className="text-right">{t('firewall.addresses.lastSeen', 'Last seen')}</span>
                <span />
              </div>
              {items.length === 0 ? (
                <p className="m-0 border-t border-border px-5 py-8 text-center text-ui-sm text-foreground-subtle">
                  {filters.length > 0 || q !== ''
                    ? t('firewall.addresses.noMatch', 'No address matches.')
                    : t('firewall.addresses.empty', 'No address in this period.')}
                </p>
              ) : null}
              {items.map((row) => (
                <div
                  key={row.remote}
                  className={cn(
                    'grid items-center gap-3 border-t border-border px-5 py-3',
                    COLUMNS,
                  )}
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="truncate font-mono text-ui text-foreground"
                        title={row.remote}
                      >
                        {shortAddress(row.remote)}
                      </span>
                      {row.person === null ? null : (
                        <span className="rounded-pill bg-primary/12 px-2 text-caption text-primary">
                          {row.person}
                        </span>
                      )}
                    </span>
                    <span className="flex min-w-0 items-center gap-1.5 text-caption text-foreground-subtle">
                      {row.country === null ? null : <CountryCode code={row.country} />}
                      <span className="truncate">{row.org ?? ''}</span>
                    </span>
                  </span>
                  <span
                    className={cn(
                      'inline-flex w-fit items-center gap-1.5 rounded-pill bg-foreground/4 px-2 py-0.5 text-caption',
                      stateTextClass(row.state),
                    )}
                  >
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                    {stateLabel(row.state, t)}
                  </span>
                  <span className="truncate text-ui-sm text-foreground-muted">
                    {row.services.map((service) => serviceName(service)).join(', ')}
                  </span>
                  <span className="text-right font-mono text-ui-sm text-foreground">
                    {row.connections.toLocaleString()}
                  </span>
                  <span className="text-right font-mono text-caption text-foreground-muted">
                    {formatBytes(row.bytes)}
                  </span>
                  <span className="text-right text-caption text-foreground-subtle">
                    {relativeTime(row.lastAt)}
                  </span>
                  <button
                    type="button"
                    aria-label={t('firewall.activity.open', 'Open {{address}}', {
                      address: row.remote,
                    })}
                    onClick={() => {
                      open(row.remote);
                    }}
                    className="inline-flex size-7 items-center justify-center rounded-full text-foreground-subtle hover:bg-surface-raised hover:text-foreground"
                  >
                    <AppIcon id="chevron-right" className="size-4" />
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-border px-5 py-3 text-caption text-foreground-subtle">
                <span>
                  {t(
                    'firewall.addresses.footer',
                    '{{from}}–{{to}} of {{total}} · sorted by last seen',
                    {
                      from: total === 0 ? 0 : page * PAGE_SIZE + 1,
                      to: Math.min(total, (page + 1) * PAGE_SIZE),
                      total,
                    },
                  )}
                </span>
                <span className="flex gap-1">
                  <Button
                    variant="bare"
                    size="compact"
                    disabled={page === 0}
                    onClick={() => {
                      set({ page: String(page - 1) });
                    }}
                  >
                    {t('firewall.addresses.previous', 'Previous')}
                  </Button>
                  <Button
                    variant="bare"
                    size="compact"
                    disabled={nextCursor === null}
                    onClick={() => {
                      set({ page: String(page + 1) });
                    }}
                  >
                    {t('firewall.addresses.next', 'Next')}
                  </Button>
                </span>
              </div>
            </div>
          </Card>
        )}
      </Loaded>

      <AddressDialogHost />
    </FirewallFrame>
  );
}
