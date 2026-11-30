/**
 * The firewall's endpoints, as its page and its settings call them.
 */
import {
  firewallOverviewSchema,
  firewallSummarySchema,
  geoipStatusSchema,
  settingsResponseSchema,
  type FirewallOverview,
  type FirewallPeriod,
  type FirewallSummary,
  type GeoipStatus,
  type JsonValue,
  type SettingsResponse,
} from '@nebulahome/contracts';

import { apiRequest } from '@/lib/api-client';

/** Where TanStack Query keeps the firewall's answers. */
export const FIREWALL_QUERY_KEYS = {
  all: ['firewall'] as const,
  settings: ['firewall', 'settings'] as const,
  geoip: ['firewall', 'geoip'] as const,
  status: ['firewall', 'status'] as const,
  summary: ['firewall', 'summary'] as const,
};

/**
 * Reads the firewall's state: on or off, for whom, and what `netwatch` can do here.
 *
 * @param signal - Cancels the request.
 * @returns The state.
 */
export async function fetchFirewallStatus(signal?: AbortSignal): Promise<FirewallOverview> {
  return apiRequest('/firewall/status', firewallOverviewSchema, { signal });
}

/**
 * Reads what the firewall saw in a period.
 *
 * @param period - The period.
 * @param signal - Cancels the request.
 * @returns The tiles, the bars, the countries and the parts of Nebula.
 */
export async function fetchFirewallSummary(
  period: FirewallPeriod,
  signal?: AbortSignal,
): Promise<FirewallSummary> {
  return apiRequest(`/firewall/summary?period=${period}`, firewallSummarySchema, { signal });
}

/**
 * Reads the firewall's settings.
 *
 * @param signal - Cancels the request.
 * @returns Every `firewall.*` setting.
 */
export async function fetchFirewallSettings(signal?: AbortSignal): Promise<SettingsResponse> {
  return apiRequest('/firewall/settings', settingsResponseSchema, { signal });
}

/**
 * Changes some of the firewall's settings.
 *
 * @param changes - The new values, by key.
 * @returns Every `firewall.*` setting, as it now stands.
 */
export async function updateFirewallSettings(
  changes: Readonly<Record<string, JsonValue>>,
): Promise<SettingsResponse> {
  return apiRequest('/firewall/settings', settingsResponseSchema, {
    method: 'PATCH',
    body: { changes },
  });
}

/**
 * Reads where the location data stands.
 *
 * @param signal - Cancels the request.
 * @returns Its state, when it was downloaded and when it is next.
 */
export async function fetchGeoipStatus(signal?: AbortSignal): Promise<GeoipStatus> {
  return apiRequest('/firewall/geoip', geoipStatusSchema, { signal });
}

/**
 * Starts downloading the location data now.
 *
 * @returns Where it stands: `updating`.
 */
export async function updateGeoipNow(): Promise<GeoipStatus> {
  return apiRequest('/firewall/geoip/update', geoipStatusSchema, { method: 'POST' });
}
