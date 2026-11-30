/**
 * The firewall in the gallery: the real page over samples (boards FW-Page, FW-Local, FW-Watch) and the location
 * data of its settings, so the page can be looked at without signing in.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';

import type { FirewallOverview, FirewallPeriod, FirewallSummary } from '@nebulahome/contracts';
import { Segmented } from '@nebulahome/ui';

import { FIREWALL_QUERY_KEYS } from '@/firewall/api';
import { FirewallView } from '@/routes/firewall/firewall-page';
import { FirewallLocationData } from '@/routes/settings/firewall-location-data';
import {
  SAMPLE_ACTIVITY,
  SAMPLE_GEOIP,
  SAMPLE_LOCAL_SUMMARY,
  SAMPLE_NOW,
  SAMPLE_OVERVIEW,
  SAMPLE_SUMMARY,
} from '@/testing/firewall-samples';

/** The variants the sample shows. */
type Variant = 'page' | 'local' | 'watch';

/** The location data's answer, already in the cache. */
const GEOIP_CACHE = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});
GEOIP_CACHE.setQueryData(FIREWALL_QUERY_KEYS.geoip, SAMPLE_GEOIP);

/**
 * The state of a variant.
 *
 * @param variant - The variant.
 * @returns Its state and its summary.
 */
function stateOf(variant: Variant): { overview: FirewallOverview; summary: FirewallSummary } {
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
  const { overview, summary } = stateOf(variant);

  return (
    <MemoryRouter initialEntries={['/firewall']}>
      <div className="flex w-full flex-col gap-4">
        <Segmented
          label="Variant"
          size="compact"
          value={variant}
          options={[
            { value: 'page', label: 'The page' },
            { value: 'local', label: 'Nothing from the internet' },
            { value: 'watch', label: 'Bridge, no sizes' },
          ]}
          onChange={setVariant}
        />
        <div id="firewall-sample" className="flex w-full flex-col">
          <FirewallView
            key={variant}
            overview={overview}
            summary={summary}
            period={period}
            onPeriod={setPeriod}
            activity={SAMPLE_ACTIVITY}
            now={() => SAMPLE_NOW + 2000}
          />
        </div>
        <QueryClientProvider client={GEOIP_CACHE}>
          <div className="max-w-180">
            <FirewallLocationData />
          </div>
        </QueryClientProvider>
      </div>
    </MemoryRouter>
  );
}
