/**
 * What the sections of Settings › Network › Firewall read, and the one wait they share
 * (RULES.md 15.8): each draws nothing until all of it has answered, then its own data or why it
 * has none.
 */
import { useQuery } from '@tanstack/react-query';

import type {
  FirewallOverview,
  FirewallRule,
  FirewallTrusted,
  GeoipStatus,
  SettingsResponse,
} from '@nebulahome/contracts';

import {
  FIREWALL_QUERY_KEYS,
  fetchFirewallRules,
  fetchFirewallSettings,
  fetchFirewallStatus,
  fetchFirewallTrusted,
  fetchGeoipStatus,
  fetchProxySuggestion,
} from '@/firewall/api';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';

/**
 * Reads everything the page shows.
 *
 * @returns Each read, and whether any of them has its first answer to come.
 */
export function useFirewallReads() {
  const status = useQuery<FirewallOverview>({
    queryKey: FIREWALL_QUERY_KEYS.status,
    queryFn: signalled(fetchFirewallStatus),
    refetchInterval: 30_000,
  });
  const settings = useQuery<SettingsResponse>({
    queryKey: FIREWALL_QUERY_KEYS.settings,
    queryFn: signalled(fetchFirewallSettings),
  });
  const rules = useQuery<FirewallRule[]>({
    queryKey: FIREWALL_QUERY_KEYS.rules,
    queryFn: signalled(fetchFirewallRules),
    refetchInterval: 30_000,
  });
  const trusted = useQuery<FirewallTrusted[]>({
    queryKey: FIREWALL_QUERY_KEYS.trusted,
    queryFn: signalled(fetchFirewallTrusted),
  });
  const suggestion = useQuery({
    queryKey: FIREWALL_QUERY_KEYS.proxySuggestion,
    queryFn: signalled(fetchProxySuggestion),
    refetchInterval: 60_000,
  });
  const geoip = useQuery<GeoipStatus>({
    queryKey: FIREWALL_QUERY_KEYS.geoip,
    queryFn: signalled(fetchGeoipStatus),

    /**
     * How soon to ask again: often while downloading, rarely otherwise.
     *
     * @param current - The query, with what it last read.
     * @returns Milliseconds.
     */
    refetchInterval: (current) => (current.state.data?.state === 'updating' ? 2000 : 60_000),
  });

  return {
    isReading: isWaiting(status, settings, rules, trusted, suggestion, geoip),
    status,
    settings,
    rules,
    trusted,
    suggestion,
    geoip,
  };
}
