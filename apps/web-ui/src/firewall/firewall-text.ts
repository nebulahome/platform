/**
 * How the firewall page says things: the parts of Nebula by name, a long IPv6 address shortened, the line next to
 * the title. Outside React, through `translate`, so lists and tests use them too.
 */
import type { FirewallOverview, FirewallPeriod } from '@nebulahome/contracts';

import { listFormat } from '@/i18n/formatters';
import { translate } from '@/i18n/messages';
import { clockText } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';

/**
 * The name of a part of Nebula, as `core` keys it.
 *
 * @param service - `web`, `mqtt`, `integrations`, `container:<name>`, `package:<id>`…
 * @returns Its name.
 */
export function serviceName(service: string): string {
  if (service.startsWith('container:')) return service.slice('container:'.length);
  if (service.startsWith('package:')) {
    return translate('firewall.service.package', '{{name}} package', {
      name: service.slice('package:'.length),
    });
  }
  switch (service) {
    case 'web':
      return translate('firewall.service.web', 'Web interface');
    case 'mqtt':
      return translate('firewall.service.mqtt', 'MQTT broker');
    case 'hub':
      return translate('firewall.service.hub', 'Hub');
    case 'integrations':
      return translate('firewall.service.integrations', 'Integrations, to devices');
    case 'updates':
      return translate('firewall.service.updates', 'Update check');
    case 'cloud':
      return translate('firewall.service.cloud', 'Cloud services');
    case 'certificates':
      return translate('firewall.service.certificates', 'Certificates');
    case 'backup':
      return translate('firewall.service.backup', 'Backups');
    case 'other':
      return translate('firewall.service.other', 'Other programs on this computer');
    case 'nebula':
      return translate('firewall.service.nebula', 'Nebula');
    default:
      return service;
  }
}

/**
 * Whether a part of Nebula is a container it installed.
 *
 * @param service - The service key.
 * @returns True for `container:<name>`.
 */
export function isContainer(service: string): boolean {
  return service.startsWith('container:');
}

/**
 * An address short enough for a row: a long IPv6 one keeps its first four groups and its last.
 *
 * @param address - The address, canonical.
 * @returns The short form; the whole one belongs in the title.
 */
export function shortAddress(address: string): string {
  if (!address.includes(':')) return address;
  const [head = '', tail] = address.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail === undefined || tail === '' ? [] : tail.split(':');
  const groups =
    tail === undefined
      ? left
      : [...left, ...new Array<string>(8 - left.length - right.length).fill('0'), ...right];
  if (address.length <= 22) return address;
  return `${groups.slice(0, 4).join(':')}:…:${groups.at(-1) ?? ''}`;
}

/**
 * A period, as the segmented control shows it.
 *
 * @param period - The period.
 * @returns "1 h", "24 h", "7 days", "30 days".
 */
export function periodLabel(period: FirewallPeriod): string {
  switch (period) {
    case '1h':
      return translate('firewall.period.1h', '1 h');
    case '24h':
      return translate('firewall.period.24h', '24 h');
    case '7d':
      return translate('firewall.period.7d', '7 days');
    case '30d':
      return translate('firewall.period.30d', '30 days');
  }
}

/** How the line next to the title reads, and in which colour. */
export type FirewallStanding = { readonly text: string; readonly tone: 'success' | 'warning' };

/**
 * The line next to the title: on or off, who may connect, and what stops it from watching.
 *
 * @param overview - The firewall's state.
 * @returns The text and its tone.
 */
export function firewallStanding(overview: FirewallOverview): FirewallStanding {
  const watch = overview.netwatch;
  if (watch?.canWatch !== true) {
    return { text: translate('firewall.standing.notWatching', 'Not watching'), tone: 'warning' };
  }
  if (watch.isPaused) {
    return {
      text: translate('firewall.standing.paused', 'Paused · FIREWALL_OFF is set'),
      tone: 'warning',
    };
  }
  if (overview.isStale) {
    return {
      text: translate('firewall.standing.stale', 'On · not watching since {{time}}', {
        time: clockText(watch.at),
      }),
      tone: 'warning',
    };
  }
  if (!overview.enabled)
    return { text: translate('firewall.standing.off', 'Off'), tone: 'warning' };
  if (overview.internet === 'nobody') {
    return {
      text: translate('firewall.standing.nobody', 'On · only your network'),
      tone: 'success',
    };
  }
  if (overview.internet === 'countries') {
    if (
      overview.geoip !== 'ready' &&
      overview.geoip !== 'updating' &&
      overview.geoip !== 'failed'
    ) {
      return {
        text: translate('firewall.standing.countryPaused', 'On · country rule paused'),
        tone: 'warning',
      };
    }
    const names =
      overview.countries.length <= 3
        ? listFormat({ type: 'conjunction' }).format(
            overview.countries.map((code) => regionName(code)),
          )
        : translate('firewall.standing.countryCount', '{{count}} countries', {
            count: overview.countries.length,
          });
    return {
      text: translate('firewall.standing.countries', 'On · only {{names}}', { names }),
      tone: 'success',
    };
  }
  return {
    text: translate('firewall.standing.everyone', 'On · everyone can connect'),
    tone: 'success',
  };
}
