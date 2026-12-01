/**
 * How the firewall page says things: the parts of Nebula by name, a long IPv6 address shortened, the line next to
 * the title. Outside React, through `translate`, so lists and tests use them too.
 */
import type { FirewallOverview, FirewallPeriod } from '@nebulahome/contracts';

import { translate } from '@/i18n/messages';
import { clockText } from '@/lib/format-time';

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

/** How the status pill reads, and in which colour. */
export type FirewallStanding = { readonly text: string; readonly tone: 'success' | 'warning' };

/**
 * The status pill next to the title (PLAN_FIREWALL_PAGE.md D2): on, off, paused or not watching, and nothing
 * else. Who may connect is in its popover ({@link internetText}).
 *
 * @param overview - The firewall's state.
 * @returns The text and its tone.
 */
export function firewallStanding(overview: FirewallOverview): FirewallStanding {
  const watch = overview.netwatch;
  if (watch?.canWatch !== true || !watch.canAdmin)
    return { text: translate('firewall.standing.notWatching', 'Not watching'), tone: 'warning' };
  if (watch.isPaused)
    return { text: translate('firewall.standing.pausedShort', 'Paused'), tone: 'warning' };
  if (overview.isStale) {
    return {
      text: translate('firewall.standing.staleShort', 'Not watching since {{time}}', {
        time: clockText(watch.at),
      }),
      tone: 'warning',
    };
  }
  if (!overview.enabled) {
    return overview.offUntil === null
      ? { text: translate('firewall.standing.off', 'Off'), tone: 'warning' }
      : {
          text: translate('firewall.standing.offUntil', 'Off · until {{time}}', {
            time: clockText(overview.offUntil),
          }),
          tone: 'warning',
        };
  }
  return { text: translate('firewall.standing.on', 'On'), tone: 'success' };
}

/** Who may connect from the internet, as the pill's popover says it. */
export type InternetText =
  /** Only some countries: their codes are drawn; `isWaiting` while the location data isn't there. */
  | { readonly kind: 'countries'; readonly codes: readonly string[]; readonly isWaiting: boolean }
  | { readonly kind: 'text'; readonly text: string };

/**
 * Who may connect from the internet.
 *
 * @param overview - The firewall's state.
 * @returns The countries, or the words.
 */
export function internetText(overview: FirewallOverview): InternetText {
  if (overview.internet === 'nobody')
    return { kind: 'text', text: translate('firewall.status.nobody', 'Nobody') };
  if (overview.internet === 'countries') {
    return {
      kind: 'countries',
      codes: overview.countries,
      isWaiting:
        overview.geoip !== 'ready' && overview.geoip !== 'updating' && overview.geoip !== 'failed',
    };
  }
  return { kind: 'text', text: translate('firewall.status.everyone', 'Everyone') };
}

/**
 * What the server answered a request, in words.
 *
 * @param status - The HTTP status.
 * @param path - The path, for a refused sign-in.
 * @returns "Too many requests", "Wrong username or password"…
 */
export function requestResultText(status: number, path: string): string {
  if (status === 0)
    return translate('firewall.result.more', 'More calls than the record keeps one by one');
  if (status === 401) {
    return path.endsWith('/auth/login') || path.endsWith('/auth/two-factor')
      ? translate('firewall.result.wrongPassword', 'Wrong username or password')
      : translate('firewall.result.signInNeeded', 'Sign-in needed');
  }
  if (status === 403) return translate('firewall.result.forbidden', 'Not allowed');
  if (status === 404) return translate('firewall.result.notFound', 'Nothing there');
  if (status === 429) return translate('firewall.result.tooMany', 'Too many requests');
  if (status >= 500) return translate('firewall.result.serverError', 'The server failed');
  if (status >= 400) return translate('firewall.result.refused', 'Refused');
  return translate('firewall.result.answered', 'Answered');
}

/**
 * What the firewall did or noticed, in words.
 *
 * @param event - Its kind.
 * @param details - What was kept with it.
 * @returns A title and a line.
 */
export function eventText(
  event: string,
  details: Record<string, unknown>,
): { title: string; text: string } {
  const times = typeof details['count'] === 'number' ? details['count'] : 1;
  const username = typeof details['username'] === 'string' ? details['username'] : null;
  switch (event) {
    case 'sign_in_failed':
      return {
        title: translate('firewall.event.signInFailed', 'Sign-in refused'),
        text:
          username === null
            ? translate('firewall.event.signInFailedTimes', '{{n}} times', { n: times })
            : translate('firewall.event.signInFailedAs', '{{n}} times, as {{username}}', {
                n: times,
                username,
              }),
      };
    case 'mqtt_sign_in_failed':
      return {
        title: translate('firewall.event.mqttFailed', 'MQTT sign-in refused'),
        text: translate('firewall.event.mqttFailedAs', '{{n}} times, as {{username}}', {
          n: times,
          username: username ?? '—',
        }),
      };
    case 'slowed_down':
      return {
        title: translate('firewall.event.slowedDown', 'Slowed down'),
        text: translate(
          'firewall.event.slowedDownText',
          'More requests than the server takes. Each answer waits, and says to come back later.',
        ),
      };
    case 'blocked':
    case 'blocked_auto':
      return {
        title:
          event === 'blocked'
            ? translate('firewall.event.blocked', 'Blocked')
            : translate('firewall.event.blockedAuto', 'Blocked automatically'),
        text: typeof details['note'] === 'string' ? details['note'] : '',
      };
    case 'unblocked':
      return { title: translate('firewall.event.unblocked', 'Unblocked'), text: '' };
    case 'allowed':
      return { title: translate('firewall.event.allowed', 'Always allowed'), text: '' };
    case 'stopped':
      return {
        title: translate('firewall.event.stopped', 'Refused at the door'),
        text:
          details['reason'] === 'country'
            ? translate(
                'firewall.event.stoppedCountry',
                '{{n}} calls from a country you don’t allow',
                {
                  n: times,
                },
              )
            : translate('firewall.event.stoppedRule', '{{n}} calls from a blocked address', {
                n: times,
              }),
      };
    case 'rule_changed':
      return { title: translate('firewall.event.ruleChanged', 'Its rule changed'), text: '' };
    default:
      return { title: event, text: '' };
  }
}
