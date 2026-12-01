/**
 * The addresses behind the page's Who filter (PLAN_FIREWALL_PAGE.md §2.1). The history has no person column, so
 * "people of the house" are the addresses their open sessions last came from, and "trusted" the addresses of the
 * trusted sessions and tokens. An address shared by others (a carrier's NAT) brings their traffic with it.
 */
import { and, eq, gt, isNull, or } from 'drizzle-orm';

import type { FirewallWho } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import { normalizeIp } from '@nebulahome/geoip';

/** Sessions read at most, as the live cache reads them. */
const MAX_SESSIONS = 2000;

/**
 * Reads the addresses of who is asked for.
 *
 * @param db - The database.
 * @param who - People, trusted, or both.
 * @param now - Sessions and tokens still valid at this time.
 * @returns The addresses, normalized and without repeats; null when nobody is asked for.
 */
export async function readWhoAddresses(
  db: Database,
  who: readonly FirewallWho[],
  now: Date,
): Promise<string[] | null> {
  if (who.length === 0) return null;
  const { sessions, accessTokens } = schema.auth;
  const open = and(isNull(sessions.revokedAt), gt(sessions.expiresAt, now));
  const [people, trustedSessions, trustedTokens] = await Promise.all([
    who.includes('people')
      ? db
          .select({ lastIp: sessions.lastIp, ipAddress: sessions.ipAddress })
          .from(sessions)
          .where(open)
          .limit(MAX_SESSIONS)
      : [],
    who.includes('trusted')
      ? db
          .select({ lastIp: sessions.lastIp, ipAddress: sessions.ipAddress })
          .from(sessions)
          .where(and(open, eq(sessions.trusted, true)))
          .limit(MAX_SESSIONS)
      : [],
    who.includes('trusted')
      ? db
          .select({ lastIp: accessTokens.lastIp })
          .from(accessTokens)
          .where(
            and(
              eq(accessTokens.trusted, true),
              isNull(accessTokens.revokedAt),
              or(isNull(accessTokens.expiresAt), gt(accessTokens.expiresAt, now)),
            ),
          )
      : [],
  ]);
  const addresses = new Set<string>();
  for (const row of [...people, ...trustedSessions]) {
    const address = normalizeIp(row.lastIp ?? row.ipAddress ?? '');
    if (address !== null) addresses.add(address);
  }
  for (const row of trustedTokens) {
    const address = normalizeIp(row.lastIp ?? '');
    if (address !== null) addresses.add(address);
  }
  return [...addresses];
}
