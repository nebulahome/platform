/**
 * The firewall in the gallery: the real page over samples (boards FW-Page, FW-Local, FW-Watch) and the location
 * data of its settings, so the page can be looked at without signing in.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';

import type { FirewallOverview, FirewallPeriod, FirewallSummary } from '@nebulahome/contracts';
import { Segmented } from '@nebulahome/ui';

import { FIREWALL_QUERY_KEYS } from '@/firewall/api';
import { AddressesPage } from '@/routes/firewall/addresses-page';
import { FirewallView } from '@/routes/firewall/firewall-page';
import { FirewallTiles } from '@/routes/firewall/firewall-tiles';
import { RequestsPage } from '@/routes/firewall/requests-page';
import {
  FirewallAuto,
  FirewallInternet,
  FirewallProxies,
  FirewallStatusCard,
  FirewallTrustedSessions,
} from '@/routes/settings/firewall-controls';
import { FirewallLocationData } from '@/routes/settings/firewall-location-data';
import { FirewallRules } from '@/routes/settings/firewall-rules';
import {
  SAMPLE_ACTIVITY,
  SAMPLE_ADDRESS,
  SAMPLE_ADDRESSES,
  SAMPLE_FIREWALL_SETTINGS,
  SAMPLE_GEOIP,
  SAMPLE_LOCAL_SUMMARY,
  SAMPLE_NOW,
  SAMPLE_OVERVIEW,
  SAMPLE_RULES,
  SAMPLE_SUMMARY,
  SAMPLE_TRUSTED,
} from '@/testing/firewall-samples';

/** The variants the sample shows. */
type Variant = 'page' | 'local' | 'watch' | 'address' | 'addresses' | 'requests' | 'settings';

/** The location data's answer, already in the cache. */
const GEOIP_CACHE = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});
GEOIP_CACHE.setQueryData(FIREWALL_QUERY_KEYS.geoip, SAMPLE_GEOIP);
GEOIP_CACHE.setQueryData(FIREWALL_QUERY_KEYS.status, SAMPLE_OVERVIEW);
GEOIP_CACHE.setQueryData(FIREWALL_QUERY_KEYS.settings, SAMPLE_FIREWALL_SETTINGS);
GEOIP_CACHE.setQueryData(FIREWALL_QUERY_KEYS.rules, SAMPLE_RULES);
GEOIP_CACHE.setQueryData(FIREWALL_QUERY_KEYS.trusted, SAMPLE_TRUSTED);
GEOIP_CACHE.setQueryData(FIREWALL_QUERY_KEYS.proxySuggestion, {
  address: '192.168.1.5',
  header: 'x-forwarded-for',
  requests: 214,
  share: 0.98,
});
GEOIP_CACHE.setQueryData([...FIREWALL_QUERY_KEYS.address, SAMPLE_ADDRESS.remote], SAMPLE_ADDRESS);
GEOIP_CACHE.setQueryData(
  [...FIREWALL_QUERY_KEYS.addresses, '24h', '', undefined, undefined, undefined, 0],
  SAMPLE_ADDRESSES,
);
GEOIP_CACHE.setQueryData([...FIREWALL_QUERY_KEYS.requests, SAMPLE_ADDRESS.remote, '', 'all'], {
  pages: [
    {
      items: [
        ...SAMPLE_ADDRESS.latest,
        ...['root', 'nebula', 'admin'].map((username, index) => ({
          kind: 'request' as const,
          time: new Date(SAMPLE_NOW - (44 + index) * 60_000),
          lastAt: new Date(SAMPLE_NOW - (44 + index) * 60_000 + 6000),
          method: 'POST',
          path: '/api/v1/auth/login',
          status: 401,
          repeats: 1,
          bytes: 200,
          durationMs: 318 + index * 9,
          userAgent: 'python-requests/2.31',
          username,
        })),
      ],
      totals: { all: 285, answered: 1, refused: 253, stopped: 31 },
      nextCursor: null,
    },
  ],
  pageParams: [undefined],
});

/**
 * The state of a variant.
 *
 * @param variant - The variant.
 * @returns Its state and its summary.
 */
function stateOf(variant: 'page' | 'local' | 'watch'): {
  overview: FirewallOverview;
  summary: FirewallSummary;
} {
  if (variant === 'local')
    return {
      overview: { ...SAMPLE_OVERVIEW, internet: 'everyone', countries: [] },
      summary: SAMPLE_LOCAL_SUMMARY,
    };
  if (variant === 'watch') {
    return {
      overview: {
        ...SAMPLE_OVERVIEW,
        netwatch:
          SAMPLE_OVERVIEW.netwatch === null
            ? null
            : { ...SAMPLE_OVERVIEW.netwatch, hasBytes: false, network: 'bridge' },
      },
      summary: SAMPLE_SUMMARY,
    };
  }
  return { overview: SAMPLE_OVERVIEW, summary: SAMPLE_SUMMARY };
}

/**
 * Renders the sample.
 *
 * @returns The sample.
 */
export function FirewallSample() {
  const [variant, setVariant] = useState<Variant>('page');
  const [period, setPeriod] = useState<FirewallPeriod>('24h');
  const isPage = variant === 'page' || variant === 'local' || variant === 'watch';
  const { overview, summary } = stateOf(isPage ? variant : 'page');
  const entry =
    variant === 'address'
      ? `/firewall?address=${SAMPLE_ADDRESS.remote}`
      : variant === 'addresses'
        ? '/firewall/addresses'
        : variant === 'requests'
          ? `/firewall/addresses/${SAMPLE_ADDRESS.remote}`
          : '/firewall';

  return (
    <QueryClientProvider client={GEOIP_CACHE}>
      <MemoryRouter key={variant} initialEntries={[entry]}>
        <div className="flex w-full flex-col gap-4">
          <Segmented
            label="Variant"
            size="compact"
            value={variant}
            options={[
              { value: 'page', label: 'The page' },
              { value: 'local', label: 'Nothing from the internet' },
              { value: 'watch', label: 'Bridge, no sizes' },
              { value: 'address', label: 'An address' },
              { value: 'addresses', label: 'Addresses' },
              { value: 'requests', label: 'Requests' },
              { value: 'settings', label: 'Settings' },
            ]}
            onChange={setVariant}
          />
          <div id="firewall-sample" className="flex w-full flex-col">
            {variant === 'addresses' ? (
              <AddressesPage />
            ) : variant === 'requests' ? (
              <Routes>
                <Route path="/firewall/addresses/:ip" element={<RequestsPage />} />
              </Routes>
            ) : variant === 'settings' ? (
              <div className="flex max-w-215 flex-col gap-7">
                <FirewallStatusCard rules={SAMPLE_RULES.length} />
                <FirewallInternet />
                <FirewallRules />
                <FirewallAuto />
                <FirewallTrustedSessions />
                <FirewallProxies />
                <FirewallLocationData />
              </div>
            ) : (
              <FirewallView
                key={variant}
                overview={overview}
                summary={summary}
                period={period}
                onPeriod={setPeriod}
                activity={SAMPLE_ACTIVITY}
                now={() => SAMPLE_NOW + 2000}
              />
            )}
          </div>
        </div>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** A period in which nothing happened at all, before or now. */
const EMPTY_SUMMARY: FirewallSummary = {
  ...SAMPLE_SUMMARY,
  totals: {
    ...SAMPLE_SUMMARY.totals,
    lan: 0,
    letIn: 0,
    stopped: 0,
    out: 0,
    bytesIn: 0,
    bytesOut: 0,
    previousConnections: 0,
    previousLetIn: 0,
    previousStopped: 0,
    previousBytesIn: 0,
  },
  series: SAMPLE_SUMMARY.series.map((bar) => ({
    ...bar,
    lan: 0,
    letIn: 0,
    stopped: 0,
    out: 0,
    bytesIn: 0,
    bytesOut: 0,
  })),
};

/**
 * The four tiles in their four states: a full day, nothing from the internet, sizes not measured,
 * and nothing at all.
 *
 * @returns The sample.
 */
export function FirewallTilesSample() {
  return (
    <div className="flex w-full flex-col gap-6">
      <FirewallTiles summary={SAMPLE_SUMMARY} hasBytes />
      <FirewallTiles summary={SAMPLE_LOCAL_SUMMARY} hasBytes />
      <FirewallTiles summary={SAMPLE_SUMMARY} hasBytes={false} />
      <FirewallTiles summary={EMPTY_SUMMARY} hasBytes />
    </div>
  );
}
