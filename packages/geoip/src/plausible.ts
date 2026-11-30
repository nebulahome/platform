/**
 * Whether a new copy of the location data looks like the old one. A broken or tampered download that shrinks a
 * country would lock its people out when the firewall admits only some countries, so such a copy is refused and
 * the old one kept (HANDOFF_FIREWALL.md §7).
 */

/** Per country, its IPv4 addresses and IPv6 /64 networks. */
export type CountrySpace = Readonly<Record<string, { readonly v4: number; readonly v6: number }>>;

/** A country may shrink to this share of its space between two copies, no further. */
const KEEP_SHARE = 0.5;
/** The whole IPv4 space covered may shrink to this share. */
const KEEP_TOTAL = 0.8;
/** A first copy must name at least this many countries. */
const MIN_COUNTRIES = 150;

/**
 * The IPv4 space of every country together.
 *
 * @param space - Per country.
 * @returns The sum.
 */
function totalV4(space: CountrySpace): number {
  return Object.values(space).reduce((sum, s) => sum + s.v4, 0);
}

/**
 * Compares two copies.
 *
 * @param previous - The copy in use; null on the first download.
 * @param next - The copy just downloaded.
 * @param watched - The countries the firewall admits, checked one by one.
 * @returns Why the new copy is refused, or null when it is fine.
 */
export function implausibility(
  previous: CountrySpace | null,
  next: CountrySpace,
  watched: readonly string[],
): string | null {
  const countries = Object.keys(next).length;
  if (countries < MIN_COUNTRIES) return `Only ${String(countries)} countries in the new data`;
  if (!previous) return null;
  if (totalV4(next) < totalV4(previous) * KEEP_TOTAL)
    return 'The new data covers far fewer addresses';
  for (const code of watched) {
    const before = previous[code];
    if (!before) continue;
    const after = next[code] ?? { v4: 0, v6: 0 };
    if (after.v4 < before.v4 * KEEP_SHARE || after.v6 < before.v6 * KEEP_SHARE) {
      return `${code} would lose more than half of its addresses`;
    }
  }
  return null;
}
