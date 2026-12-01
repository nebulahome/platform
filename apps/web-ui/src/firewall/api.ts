/**
 * The firewall's endpoints, as its page and its settings call them.
 */
import type { z } from 'zod';

import {
  firewallAddressDetailSchema,
  firewallRuleCheckSchema,
  firewallRuleSchema,
  firewallRulesSchema,
  firewallTrustedListSchema,
  proxySuggestionSchema,
  firewallAddressesSchema,
  firewallOverviewSchema,
  firewallRequestsSchema,
  firewallSummarySchema,
  geoipStatusSchema,
  settingsResponseSchema,
  type FirewallAddressDetail,
  type FirewallRule,
  type FirewallRuleCheck,
  type FirewallTrusted,
  type FirewallAddresses,
  type FirewallOverview,
  type FirewallRequests,
  type FirewallSummary,
  type GeoipStatus,
  type JsonValue,
  type SettingsResponse,
} from '@nebulahome/contracts';

import { apiBlob, apiRequest } from '@/lib/api-client';
import { saveTextFile } from '@/lib/save-text-file';

/** Where TanStack Query keeps the firewall's answers. */
export const FIREWALL_QUERY_KEYS = {
  all: ['firewall'] as const,
  settings: ['firewall', 'settings'] as const,
  geoip: ['firewall', 'geoip'] as const,
  status: ['firewall', 'status'] as const,
  summary: ['firewall', 'summary'] as const,
  addresses: ['firewall', 'addresses'] as const,
  address: ['firewall', 'address'] as const,
  requests: ['firewall', 'requests'] as const,
  rules: ['firewall', 'rules'] as const,
  trusted: ['firewall', 'trusted'] as const,
  proxySuggestion: ['firewall', 'proxy-suggestion'] as const,
};

/**
 * A query string from the values given, leaving out the empty ones.
 *
 * @param values - The values.
 * @returns `?a=1&b=2`, or nothing.
 */
function queryOf(values: Readonly<Record<string, string | number | undefined>>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

/**
 * Reads the addresses of a period.
 *
 * @param query - The period, the filters and the page.
 * @param signal - Cancels the request.
 * @returns One page.
 */
export async function fetchFirewallAddresses(
  query: Readonly<Record<string, string | number | undefined>>,
  signal?: AbortSignal,
): Promise<FirewallAddresses> {
  return apiRequest(`/firewall/addresses${queryOf(query)}`, firewallAddressesSchema, { signal });
}

/**
 * Reads what the firewall knows of an address.
 *
 * @param ip - The address.
 * @param signal - Cancels the request.
 * @returns Its dialog.
 */
export async function fetchFirewallAddress(
  ip: string,
  signal?: AbortSignal,
): Promise<FirewallAddressDetail> {
  return apiRequest(`/firewall/addresses/${encodeURIComponent(ip)}`, firewallAddressDetailSchema, {
    signal,
  });
}

/**
 * Reads an address's requests.
 *
 * @param ip - The address.
 * @param query - The search, the chip and the page.
 * @param signal - Cancels the request.
 * @returns One page and the totals.
 */
export async function fetchFirewallRequests(
  ip: string,
  query: Readonly<Record<string, string | number | undefined>>,
  signal?: AbortSignal,
): Promise<FirewallRequests> {
  return apiRequest(
    `/firewall/addresses/${encodeURIComponent(ip)}/requests${queryOf(query)}`,
    firewallRequestsSchema,
    {
      signal,
    },
  );
}

/**
 * Downloads a CSV of the firewall's and saves it.
 *
 * @param path - The file's path under the API, its query included.
 * @param name - The name it is saved as.
 * @returns Once saved.
 */
export async function downloadFirewallCsv(path: string, name: string): Promise<void> {
  const blob = await apiBlob(path, { accept: 'text/csv' });
  saveTextFile(name, await blob.text(), 'text/csv');
}

/**
 * The path of the addresses CSV of a period.
 *
 * @param period - The period.
 * @returns The path.
 */
export function addressesCsvPath(period: string): string {
  return `/firewall/addresses.csv${queryOf({ period })}`;
}

/**
 * The path of an address's requests CSV.
 *
 * @param ip - The address.
 * @returns The path.
 */
export function requestsCsvPath(ip: string): string {
  return `/firewall/addresses/${encodeURIComponent(ip)}/requests.csv`;
}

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
 * Reads what the firewall saw in a period, narrowed by the page's filters.
 *
 * @param query - The query string: the period and the filters (`summaryQuery`).
 * @param signal - Cancels the request.
 * @returns The tiles, the bars, the countries and the parts of Nebula.
 */
export async function fetchFirewallSummary(
  query: string,
  signal?: AbortSignal,
): Promise<FirewallSummary> {
  return apiRequest(`/firewall/summary?${query}`, firewallSummarySchema, { signal });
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

/** A rule as the rule dialog and the block dialog make it. */
export type RuleDraft = {
  readonly kind: 'block' | 'allow';
  readonly target: string;
  readonly scope: 'nebula' | 'web';
  readonly duration: '1h' | '1d' | '1w' | 'always';
  readonly note: string;
  /** An exact end that wins over the duration: putting back a rule just deleted. */
  readonly until?: Date | null;
};

/**
 * Reads the rules in force.
 *
 * @param signal - Cancels the request.
 * @returns The rules, newest first.
 */
export async function fetchFirewallRules(signal?: AbortSignal): Promise<FirewallRule[]> {
  return (await apiRequest('/firewall/rules', firewallRulesSchema, { signal })).items;
}

/**
 * Checks a rule while it is typed.
 *
 * @param kind - Block or allow.
 * @param target - What was typed.
 * @param signal - Cancels the request.
 * @returns What the field says.
 */
export async function checkFirewallRule(
  kind: 'block' | 'allow',
  target: string,
  signal?: AbortSignal,
): Promise<FirewallRuleCheck> {
  return apiRequest('/firewall/rules/check', firewallRuleCheckSchema, {
    method: 'POST',
    body: { kind, target },
    signal,
  });
}

/**
 * Makes a rule.
 *
 * @param draft - The rule.
 * @returns The rule made.
 */
export async function createFirewallRule(draft: RuleDraft): Promise<FirewallRule> {
  const { until, ...rest } = draft;
  return apiRequest('/firewall/rules', firewallRuleSchema, {
    method: 'POST',
    body: until === undefined ? rest : { ...rest, until: until?.toISOString() ?? null },
  });
}

/**
 * Puts back a rule just deleted, with its end (Undo).
 *
 * @param rule - The rule as it was.
 * @returns The rule made again.
 */
export async function restoreFirewallRule(rule: FirewallRule): Promise<FirewallRule> {
  return createFirewallRule({
    kind: rule.kind === 'allow' ? 'allow' : 'block',
    target: rule.target ?? `AS${String(rule.asn)}`,
    scope: rule.scope,
    duration: 'always',
    note: rule.note,
    until: rule.until,
  });
}

/**
 * Changes where a rule applies, its note or its end.
 *
 * @param id - The rule.
 * @param changes - What changes; an end of null makes it permanent.
 * @param changes.scope - Where it applies.
 * @param changes.note - Its note.
 * @param changes.until - Its end.
 * @returns The rule.
 */
export async function updateFirewallRule(
  id: string,
  changes: { scope?: 'nebula' | 'web'; note?: string; until?: Date | null },
): Promise<FirewallRule> {
  const { until, ...rest } = changes;
  return apiRequest(`/firewall/rules/${id}`, firewallRuleSchema, {
    method: 'PATCH',
    body: until === undefined ? rest : { ...rest, until: until?.toISOString() ?? null },
  });
}

/**
 * Deletes a rule.
 *
 * @param id - The rule.
 * @returns The rule as it was, for an Undo.
 */
export async function deleteFirewallRule(id: string): Promise<FirewallRule> {
  return apiRequest(`/firewall/rules/${id}`, firewallRuleSchema, { method: 'DELETE' });
}

/**
 * Adds a day to a rule.
 *
 * @param id - The rule.
 * @returns The rule.
 */
export async function extendFirewallRule(id: string): Promise<FirewallRule> {
  return apiRequest(`/firewall/rules/${id}/extend`, firewallRuleSchema, { method: 'POST' });
}

/**
 * Makes a rule permanent: "Block for good".
 *
 * @param id - The rule.
 * @returns The rule.
 */
export async function makeFirewallRulePermanent(id: string): Promise<FirewallRule> {
  return apiRequest(`/firewall/rules/${id}/make-permanent`, firewallRuleSchema, {
    method: 'POST',
  });
}

/**
 * Unblocks an address: deletes the blocks naming exactly it.
 *
 * @param target - The address.
 * @returns The blocks deleted, for an Undo.
 */
export async function unblockFirewallAddress(target: string): Promise<FirewallRule[]> {
  return (
    await apiRequest('/firewall/unblock', firewallRulesSchema, {
      method: 'POST',
      body: { target },
    })
  ).items;
}

/**
 * Turns the firewall off for an hour or until turned on, or on again.
 *
 * @param off - For how long, or null to turn it on.
 * @returns Every firewall setting.
 */
export async function switchFirewall(off: '1h' | 'until-on' | null): Promise<SettingsResponse> {
  return off === null
    ? apiRequest('/firewall/on', settingsResponseSchema, { method: 'POST' })
    : apiRequest('/firewall/off', settingsResponseSchema, { method: 'POST', body: { for: off } });
}

/**
 * Reads the sessions and tokens that may be trusted.
 *
 * @param signal - Cancels the request.
 * @returns Every open one, trusted first.
 */
export async function fetchFirewallTrusted(signal?: AbortSignal): Promise<FirewallTrusted[]> {
  return (await apiRequest('/firewall/trusted', firewallTrustedListSchema, { signal })).items;
}

/**
 * Trusts a session or a token past the country rule, or stops.
 *
 * @param kind - A session or a token.
 * @param id - Its id.
 * @param isTrusted - Whether to trust it.
 * @returns Every open session and token.
 */
export async function setFirewallTrusted(
  kind: 'session' | 'token',
  id: string,
  isTrusted: boolean,
): Promise<FirewallTrusted[]> {
  return (
    await apiRequest(`/firewall/trusted/${kind}/${id}`, firewallTrustedListSchema, {
      method: 'PUT',
      body: { trusted: isTrusted },
    })
  ).items;
}

/** A machine of your network that looks like a proxy or tunnel nobody added. */
export type ProxySuggestion = z.output<typeof proxySuggestionSchema>['suggestion'];

/**
 * Asks which machine of your network looks like a proxy or tunnel nobody added.
 *
 * @param signal - Cancels the request.
 * @returns The machine, or null.
 */
export async function fetchProxySuggestion(signal?: AbortSignal): Promise<ProxySuggestion> {
  return (await apiRequest('/firewall/proxies/suggestion', proxySuggestionSchema, { signal }))
    .suggestion;
}
