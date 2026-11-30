/**
 * What the firewall does with an address, and why (HANDOFF_FIREWALL.md §10.3, board FW-Address-States): the first
 * thing an address's dialog says, the status of a row of the address list, and - from F5 - what the api decides for
 * a call to it. One reading of the rules, the settings and the trusted sessions serves a whole page.
 *
 * The order is the kernel's (§6.3.4): your network always gets in; an address always allowed gets in; a blocked one
 * does not; then the country rule, which a trusted session or token passes.
 */
import { and, eq, gt, isNotNull, isNull, or } from 'drizzle-orm';

import type { AddressState, FirewallAddressStatus } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';
import {
  cidrContains,
  FIXED_HOME,
  inRanges,
  normalizeIp,
  rangeSet,
  type GeoLookup,
} from '@nebulahome/geoip';

import { readFirewallSettings, type FirewallSettings } from './firewall-settings.js';

/** A rule in force. */
export type ActiveRule = {
  readonly id: string;
  readonly kind: 'block' | 'allow' | 'auto';
  readonly target: string | null;
  readonly asn: number | null;
  readonly scope: 'nebula' | 'web';
  readonly until: Date | null;
  readonly note: string;
};

/** A trusted session or token, and where it was last seen. */
type Trusted = { readonly ip: string; readonly name: string };

/** What the judge knows about an address beyond its rules. */
export type AddressFacts = {
  readonly remote: string;
  readonly country: string | null;
  readonly asn: number | null;
  /** Whether everything seen of it was opened by Nebula. */
  readonly isOnlyOut?: boolean;
  readonly person?: string | null;
  readonly device?: string | null;
  readonly failedSignIns?: number;
};

/** What the judge needs. */
export type JudgeSources = {
  readonly db: Database;
  readonly geo: GeoLookup;
  /** Your network as `netwatch` last read it; the fixed ranges when it never spoke. */
  readonly home: readonly string[];
  /** Whether the location data is there: without it the country rule waits (U22). */
  readonly hasGeoip: boolean;
  readonly now: Date;
};

/**
 * Reads the rules in force.
 *
 * @param db - The database.
 * @param now - The moment.
 * @returns Every rule that has not ended.
 */
export async function readActiveRules(db: Database, now: Date): Promise<ActiveRule[]> {
  const rules = schema.system.firewallRules;
  const rows = await db
    .select({
      id: rules.id,
      kind: rules.kind,
      target: rules.target,
      asn: rules.asn,
      scope: rules.scope,
      until: rules.until,
      note: rules.note,
    })
    .from(rules)
    .where(or(isNull(rules.until), gt(rules.until, now)));
  return rows.map((row) => ({
    ...row,
    kind: row.kind === 'allow' ? 'allow' : row.kind === 'auto' ? 'auto' : 'block',
    scope: row.scope === 'web' ? 'web' : 'nebula',
  }));
}

/** Decides what the firewall does with addresses, from one reading of its rules and settings. */
export class AddressJudge {
  readonly #rules: readonly ActiveRule[];
  readonly #settings: FirewallSettings;
  readonly #trusted: readonly Trusted[];
  readonly #home: ReturnType<typeof rangeSet>;
  readonly #hasGeoip: boolean;
  readonly #geo: GeoLookup;

  /**
   * Holds what was read.
   *
   * @param parts - The rules, settings, trusted sessions, your network and the lookups.
   * @param parts.rules - The rules in force.
   * @param parts.settings - The firewall's settings.
   * @param parts.trusted - The trusted sessions and tokens, by their last address.
   * @param parts.home - Your network.
   * @param parts.hasGeoip - Whether the location data is there.
   * @param parts.geo - The lookups, for the networks of rules naming one.
   */
  constructor(parts: {
    rules: readonly ActiveRule[];
    settings: FirewallSettings;
    trusted: readonly Trusted[];
    home: readonly string[];
    hasGeoip: boolean;
    geo: GeoLookup;
  }) {
    this.#rules = parts.rules;
    this.#settings = parts.settings;
    this.#trusted = parts.trusted;
    this.#home = rangeSet([...FIXED_HOME, ...parts.home]);
    this.#hasGeoip = parts.hasGeoip;
    this.#geo = parts.geo;
  }

  /**
   * Reads everything the judge needs.
   *
   * @param sources - Where to read.
   * @returns The judge.
   */
  static async read(sources: JudgeSources): Promise<AddressJudge> {
    const { sessions, accessTokens, users } = schema.auth;
    const [rules, settings, trustedSessions, trustedTokens] = await Promise.all([
      readActiveRules(sources.db, sources.now),
      readFirewallSettings(sources.db),
      sources.db
        .select({ ip: sessions.lastIp, name: users.displayName, username: users.username })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(
          and(
            eq(sessions.trusted, true),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, sources.now),
            isNotNull(sessions.lastIp),
          ),
        ),
      sources.db
        .select({ ip: accessTokens.lastIp, name: accessTokens.name })
        .from(accessTokens)
        .where(
          and(
            eq(accessTokens.trusted, true),
            isNull(accessTokens.revokedAt),
            isNotNull(accessTokens.lastIp),
          ),
        ),
    ]);
    const trusted: Trusted[] = [];
    for (const row of [...trustedSessions, ...trustedTokens]) {
      const ip = normalizeIp(row.ip ?? '');
      if (ip === null) continue;
      const name = 'username' in row && row.name === '' ? row.username : row.name;
      trusted.push({ ip, name: String(name) });
    }
    return new AddressJudge({
      rules,
      settings,
      trusted,
      home: sources.home,
      hasGeoip: sources.hasGeoip,
      geo: sources.geo,
    });
  }

  /**
   * The firewall's settings, as read with the rules.
   *
   * @returns The settings.
   */
  get settings(): FirewallSettings {
    return this.#settings;
  }

  /**
   * Whether an address is your network.
   *
   * @param remote - The address, canonical.
   * @returns True when it always gets in.
   */
  isHome(remote: string): boolean {
    return inRanges(this.#home, remote);
  }

  /**
   * The rules that name an address, allowing ones first, then blocks by hand, then automatic ones.
   *
   * @param remote - The address, canonical.
   * @param scope - Only the rules that cover this part: `web` for a call to the web interface.
   * @returns The rules.
   */
  rulesFor(remote: string, scope: 'nebula' | 'web' = 'nebula'): ActiveRule[] {
    let asn: number | null | undefined;
    const order = { allow: 0, block: 1, auto: 2 } as const;
    return this.#rules
      .filter((rule) => {
        // A web-only rule covers the web interface only; an every-port rule covers it too.
        if (scope === 'nebula' && rule.scope === 'web' && rule.kind !== 'allow') return false;
        if (rule.target !== null) return cidrContains(rule.target, remote);
        asn ??= this.#geo.network(remote)?.asn ?? null;
        return rule.asn !== null && rule.asn === asn;
      })
      .sort((a, b) => order[a.kind] - order[b.kind]);
  }

  /**
   * The trusted session or token last seen at an address.
   *
   * @param remote - The address, canonical.
   * @returns Its name, or null.
   */
  trustedAt(remote: string): string | null {
    return this.#trusted.find((each) => each.ip === remote)?.name ?? null;
  }

  /**
   * Whether the country rule stops an address: a policy of some countries or nobody, the location data there, and
   * the address's country not among those admitted.
   *
   * @param country - Its country, or null when unknown.
   * @returns True when it is stopped.
   */
  isCountryStopped(country: string | null): boolean {
    if (this.#settings.internet === 'everyone' || !this.#settings.enabled) return false;
    if (this.#settings.internet === 'nobody') return true;
    if (!this.#hasGeoip) return false;
    return country === null || !this.#settings.countries.includes(country);
  }

  /**
   * What the firewall does with an address.
   *
   * @param facts - What else is known of it.
   * @returns Its state and why.
   */
  judge(facts: AddressFacts): FirewallAddressStatus {
    const base: Omit<FirewallAddressStatus, 'state' | 'failedSignIns'> = {
      ruleId: null,
      ruleTarget: null,
      until: null,
      note: null,
      name: null,
    };
    const failedSignIns = facts.failedSignIns ?? 0;
    /**
     * A state with what else it carries.
     *
     * @param state - The state.
     * @param extra - Its rule or name.
     * @returns The status.
     */
    const of = (state: AddressState, extra: Partial<typeof base> = {}): FirewallAddressStatus => ({
      ...base,
      ...extra,
      state,
      failedSignIns,
    });
    if (this.isHome(facts.remote))
      return of(facts.device ? 'device' : 'lan', { name: facts.device ?? null });
    const [rule] = this.rulesFor(facts.remote);
    if (rule !== undefined) {
      return of(rule.kind === 'allow' ? 'allowed' : rule.kind === 'auto' ? 'auto' : 'rule', {
        ruleId: rule.id,
        ruleTarget: rule.target ?? (rule.asn === null ? null : `AS${String(rule.asn)}`),
        until: rule.until,
        note: rule.note === '' ? null : rule.note,
      });
    }
    const trusted = this.trustedAt(facts.remote);
    if (trusted !== null) return of('trusted', { name: trusted });
    if (facts.person) return of('person', { name: facts.person });
    if (facts.isOnlyOut === true) return of('opened');
    if (this.isCountryStopped(facts.country)) return of('country');
    return of('let_in');
  }
}
