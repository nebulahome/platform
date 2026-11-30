/**
 * What the firewall does with an address, and why (HANDOFF_FIREWALL.md §10.3, board FW-Address-States): the first
 * thing an address's dialog says, the status of a row of the address list, and - from F5 - what the api decides for
 * a call to it. One reading of the rules, the settings and the trusted sessions serves a whole page.
 *
 * The order is the kernel's (§6.3.4): your network always gets in; an address always allowed gets in; a blocked one
 * does not; then the country rule, which a trusted session or token passes.
 */
import type { BlockList } from 'node:net';

import { and, eq, gt, isNull, or } from 'drizzle-orm';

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

import { displayTarget } from './firewall-rules.js';
import { isFirewallOn, readFirewallSettings, type FirewallSettings } from './firewall-settings.js';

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
export type Trusted = {
  readonly kind: 'session' | 'token';
  readonly id: string;
  readonly ip: string | null;
  readonly name: string;
};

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
  /** Each rule naming a range, its range parsed once; and every range together, to answer most calls at once. */
  readonly #ranges: readonly { readonly rule: ActiveRule; readonly range: BlockList }[];
  readonly #anyRange: BlockList;
  readonly #hasNetworks: boolean;
  readonly #settings: FirewallSettings;
  readonly #trusted: readonly Trusted[];
  readonly #home: ReturnType<typeof rangeSet>;
  readonly #homeRanges: readonly string[];
  readonly #hasGeoip: boolean;
  readonly #geo: GeoLookup;
  readonly #isOn: boolean;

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
   * @param parts.now - The moment, for a firewall turned off for a while; now when left out.
   */
  constructor(parts: {
    rules: readonly ActiveRule[];
    settings: FirewallSettings;
    trusted: readonly Trusted[];
    home: readonly string[];
    hasGeoip: boolean;
    geo: GeoLookup;
    now?: Date;
  }) {
    this.#rules = parts.rules;
    this.#ranges = parts.rules.flatMap((rule) =>
      rule.target === null ? [] : [{ rule, range: rangeSet([rule.target]) }],
    );
    this.#anyRange = rangeSet(
      parts.rules.flatMap((rule) => (rule.target === null ? [] : [rule.target])),
    );
    this.#hasNetworks = parts.rules.some((rule) => rule.asn !== null);
    this.#settings = parts.settings;
    this.#trusted = parts.trusted;
    this.#homeRanges = [...new Set([...FIXED_HOME, ...parts.home])];
    this.#home = rangeSet(this.#homeRanges);
    this.#hasGeoip = parts.hasGeoip;
    this.#geo = parts.geo;
    this.#isOn = isFirewallOn(parts.settings, parts.now ?? new Date());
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
        .select({
          id: sessions.id,
          ip: sessions.lastIp,
          name: users.displayName,
          username: users.username,
        })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(
          and(
            eq(sessions.trusted, true),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, sources.now),
          ),
        ),
      sources.db
        .select({ id: accessTokens.id, ip: accessTokens.lastIp, name: accessTokens.name })
        .from(accessTokens)
        .where(
          and(
            eq(accessTokens.trusted, true),
            isNull(accessTokens.revokedAt),
            or(isNull(accessTokens.expiresAt), gt(accessTokens.expiresAt, sources.now)),
          ),
        ),
    ]);
    const trusted: Trusted[] = [
      ...trustedSessions.map((row) => ({
        kind: 'session' as const,
        id: row.id,
        ip: normalizeIp(row.ip ?? ''),
        name: row.name === '' ? row.username : row.name,
      })),
      ...trustedTokens.map((row) => ({
        kind: 'token' as const,
        id: row.id,
        ip: normalizeIp(row.ip ?? ''),
        name: row.name,
      })),
    ];
    return new AddressJudge({
      rules,
      settings,
      trusted,
      home: sources.home,
      hasGeoip: sources.hasGeoip,
      geo: sources.geo,
      now: sources.now,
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
   * Your network as this reading has it.
   *
   * @returns Its ranges.
   */
  get homeRanges(): readonly string[] {
    return this.#homeRanges;
  }

  /**
   * Whether the firewall applies its rules: on, or off for a while that has passed.
   *
   * @returns True when it does.
   */
  get isOn(): boolean {
    return this.#isOn;
  }

  /**
   * Whether a session or a token is trusted: it passes the country rule.
   *
   * @param kind - A session or a personal access token.
   * @param id - Its id.
   * @returns True when it is.
   */
  isTrusted(kind: 'session' | 'token', id: string | undefined): boolean {
    return id !== undefined && this.#trusted.some((each) => each.kind === kind && each.id === id);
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
    const order = { allow: 0, block: 1, auto: 2 } as const;
    /**
     * Whether a rule covers this part of Nebula: a web-only block covers the web interface only.
     *
     * @param rule - The rule.
     * @returns True when it does.
     */
    const covers = (rule: ActiveRule): boolean =>
      !(scope === 'nebula' && rule.scope === 'web' && rule.kind !== 'allow');
    const found = inRanges(this.#anyRange, remote)
      ? this.#ranges
          .filter((each) => covers(each.rule) && inRanges(each.range, remote))
          .map((each) => each.rule)
      : [];
    if (this.#hasNetworks) {
      const asn = this.#geo.network(remote)?.asn ?? null;
      if (asn !== null)
        found.push(...this.#rules.filter((rule) => rule.asn === asn && covers(rule)));
    }
    return found.sort((a, b) => order[a.kind] - order[b.kind]);
  }

  /**
   * Whether a trusted session or token was last seen inside a range: an automatic block of an IPv6 /64 must not
   * shut out the owner on the same hotel or office network.
   *
   * @param range - The range, `address/prefix`.
   * @returns True when one was.
   */
  isTrustedWithin(range: string): boolean {
    return this.#trusted.some((each) => each.ip !== null && cidrContains(range, each.ip));
  }

  /**
   * The trusted session or token last seen at an address.
   *
   * @param remote - The address, canonical.
   * @returns Its name, or null.
   */
  trustedAt(remote: string): string | null {
    return this.trustedEntryAt(remote)?.name ?? null;
  }

  /**
   * The trusted session or token last seen at an address.
   *
   * @param remote - The address, canonical.
   * @returns It, or undefined.
   */
  trustedEntryAt(remote: string): Trusted | undefined {
    return this.#trusted.find((each) => each.ip !== null && each.ip === remote);
  }

  /**
   * Whether the country rule stops an address: a policy of some countries or nobody, the location data there, and
   * the address's country not among those admitted.
   *
   * @param country - Its country, or null when unknown.
   * @returns True when it is stopped.
   */
  isCountryStopped(country: string | null): boolean {
    if (this.#settings.internet === 'everyone' || !this.#isOn) return false;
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
      trusted: null,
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
        ruleTarget:
          rule.target === null
            ? rule.asn === null
              ? null
              : `AS${String(rule.asn)}`
            : displayTarget(rule.target),
        until: rule.until,
        note: rule.note === '' ? null : rule.note,
      });
    }
    const trusted = this.trustedEntryAt(facts.remote);
    if (trusted !== undefined) {
      return of('trusted', { name: trusted.name, trusted: { kind: trusted.kind, id: trusted.id } });
    }
    if (facts.person) return of('person', { name: facts.person });
    if (facts.isOnlyOut === true) return of('opened');
    if (this.isCountryStopped(facts.country)) return of('country');
    return of('let_in');
  }
}
