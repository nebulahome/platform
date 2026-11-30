/**
 * The firewall: what it watches and stops on Nebula's ports, and the settings that steer it.
 *
 * Only Nebula's traffic is watched and ruled: the ports Nebula listens on, the containers it installed and the
 * connections it opens. Other programs on the computer are never touched (HANDOFF_FIREWALL.md U15).
 */
import { z } from 'zod';

import { backupScheduleSchema, quietTimeSchema } from './backup.js';
import { timestampSchema } from './timestamp.js';

/** Who may connect from the internet. Your network is always let in, whatever this says. */
export const FIREWALL_INTERNET_POLICIES = ['everyone', 'countries', 'nobody'] as const;

/** One of {@link FIREWALL_INTERNET_POLICIES}. */
export type FirewallInternetPolicy = (typeof FIREWALL_INTERNET_POLICIES)[number];

/**
 * Every country and territory a location can name: the ISO 3166-1 alpha-2 codes, plus `XK` (Kosovo), which the
 * location data uses too. A closed list, so a code read from a downloaded file or a request is checked, not trusted.
 */
export const COUNTRY_CODES: ReadonlySet<string> = new Set(
  (
    'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY ' +
    'BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK ' +
    'FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR ' +
    'IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ' +
    'ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM ' +
    'PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF ' +
    'TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
  ).split(' '),
);

/** A country as ISO 3166-1 alpha-2, upper case: `IT`, `CH`. One of {@link COUNTRY_CODES}. */
export const countryCodeSchema = z
  .string()
  .refine((code) => COUNTRY_CODES.has(code), 'A country code, like IT');

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/**
 * Whether text is one IPv4 or IPv6 address, or a range of them written as `address/prefix`.
 *
 * A first gate for forms and settings, usable in the browser too. The services that act on an address parse it
 * again with the platform's own parser before it goes anywhere near a firewall rule.
 *
 * @param text - What was typed.
 * @returns True for `203.0.113.7`, `203.0.113.0/24`, `2001:db8::/32` and the like.
 */
export function isAddressOrRange(text: string): boolean {
  const [address, prefix, extra] = text.split('/');
  if (extra !== undefined || address === undefined || address === '') return false;
  const v4 = IPV4.test(address);
  const v6 = !v4 && isIpv6(address);
  if (!v4 && !v6) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  return Number(prefix) <= (v4 ? 32 : 128);
}

/**
 * Whether text is one IPv6 address, compressed or not, with an IPv4 tail allowed.
 *
 * @param address - The text, without a prefix.
 * @returns True for `2001:db8::1`, `::ffff:192.168.1.10` and the like.
 */
function isIpv6(address: string): boolean {
  if (
    !/^[0-9a-fA-F:.]+$/.test(address) ||
    address.split('::').length > 2 ||
    address.includes(':::')
  )
    return false;
  if (/^:[^:]/.test(address) || /[^:]:$/.test(address)) return false;
  const groups = address.split(':');
  const last = groups.at(-1) ?? '';
  const withV4 = last.includes('.');
  if (withV4 && !IPV4.test(last)) return false;
  const words = groups.filter((g) => g !== '').length + (withV4 ? 1 : 0);
  const compressed = address.includes('::');
  if (groups.some((g, i) => g.length > 4 && !(withV4 && i === groups.length - 1))) return false;
  return compressed ? words <= 7 : words === 8;
}

/** An address or range, checked by {@link isAddressOrRange}. */
export const addressOrRangeSchema = z
  .string()
  .max(64)
  .refine(isAddressOrRange, 'An address like 203.0.113.7, or a range like 203.0.113.0/24');

/** Where a proxy or tunnel in front of the server writes who is really connecting. */
export const FORWARDED_HEADERS = ['x-forwarded-for', 'forwarded', 'cf-connecting-ip'] as const;

/** A machine connections pass through on their way here, trusted to say who is really connecting. */
export const trustedProxySchema = z.strictObject({
  // Every hop inside the range is believed about who is behind it: no wider than a /16, or an IPv6 /48.
  address: addressOrRangeSchema.refine((text) => {
    const prefix = text.split('/')[1];
    return prefix === undefined || Number(prefix) >= (text.includes(':') ? 48 : 16);
  }, 'No wider than a /16, or an IPv6 /48'),
  header: z.enum(FORWARDED_HEADERS),
  name: z.string().max(80),
});

/** A machine connections pass through, trusted to say who is really connecting. */
export type TrustedProxy = z.output<typeof trustedProxySchema>;

/** What `GET /api/v1/firewall/proxies/suggestion` answers: a machine of your network that looks like a tunnel. */
export const proxySuggestionSchema = z.object({
  suggestion: z
    .object({
      address: z.string().max(49),
      header: z.enum(FORWARDED_HEADERS),
      requests: z.int().min(0),
      share: z.number().min(0).max(1),
    })
    .nullable(),
});

/** One of the automatic blocks that has only an on/off switch. */
export const firewallAutoSwitchSchema = z.strictObject({ enabled: z.boolean() });

/** Blocking after wrong passwords: on or off, and how many failed sign-ins in 10 minutes before the block. */
export const firewallAutoPasswordsSchema = z.strictObject({
  enabled: z.boolean(),
  threshold: z.union([z.literal(5), z.literal(10), z.literal(20)]),
});

/** When the firewall, switched off from the interface, turns back on by itself; null: when turned on. */
export const firewallOffUntilSchema = z.union([z.iso.datetime({ offset: true }), z.null()]);

/** Every setting key of the firewall: kept apart from the generic settings, changed with `firewall:write` only. */
export const FIREWALL_SETTING_PREFIX = 'firewall.';

// ---------------------------------------------------------------------------------------------
// Location data (HANDOFF_FIREWALL.md §7)
// ---------------------------------------------------------------------------------------------

/**
 * Where the location data stands:
 * - `never`: no copy downloaded yet, so countries are unknown and the country rule is suspended;
 * - `ready`: a copy is in use;
 * - `updating`: a download is running;
 * - `failed`: the last download failed; the copy in use, if any, stays.
 */
export const GEOIP_STATES = ['never', 'ready', 'updating', 'failed'] as const;

/** One of {@link GEOIP_STATES}. */
export type GeoipState = (typeof GEOIP_STATES)[number];

/** What `GET /api/v1/firewall/geoip` answers. */
export const geoipStatusSchema = z.object({
  state: z.enum(GEOIP_STATES),

  /** When the copy in use was downloaded; null when there is none. */
  updatedAt: timestampSchema.nullable(),

  /** The size of the copy in use on disk, in bytes; null when there is none. */
  sizeBytes: z.int().nullable(),

  /** Why the last download failed, in English, and when; null when it didn't. */
  error: z.string().nullable(),
  errorAt: timestampSchema.nullable(),

  /** When the next automatic download starts; null when they are off. */
  nextAt: timestampSchema.nullable(),

  /** Whether the data updates by itself, and when (`firewall.geoip.auto`, `firewall.geoip.schedule`). */
  auto: z.boolean(),
  schedule: backupScheduleSchema,

  /** The quietest time of day, for the "Quietest" choice. */
  quietTime: quietTimeSchema,
});

/** What `GET /api/v1/firewall/geoip` answers. */
export type GeoipStatus = z.output<typeof geoipStatusSchema>;
