/**
 * The firewall: what it watches and stops on Nebula's ports, and the settings that steer it.
 *
 * Only Nebula's traffic is watched and ruled: the ports Nebula listens on, the containers it installed and the
 * connections it opens. Other programs on the computer are never touched (HANDOFF_FIREWALL.md U15).
 */
import { z } from 'zod';

/** Who may connect from the internet. Your network is always let in, whatever this says. */
export const FIREWALL_INTERNET_POLICIES = ['everyone', 'countries', 'nobody'] as const;

/** One of {@link FIREWALL_INTERNET_POLICIES}. */
export type FirewallInternetPolicy = (typeof FIREWALL_INTERNET_POLICIES)[number];

/** A country as ISO 3166-1 alpha-2, upper case: `IT`, `CH`. */
export const countryCodeSchema = z.string().regex(/^[A-Z]{2}$/, 'Two capital letters, like IT');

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
  address: addressOrRangeSchema,
  header: z.enum(FORWARDED_HEADERS),
  name: z.string().max(80),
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
