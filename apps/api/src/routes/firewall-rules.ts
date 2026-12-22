/**
 * The firewall's rules and switches (HANDOFF_FIREWALL.md §9.2, PLAN_FIREWALL.md F5.1): rules made, changed, made
 * longer and deleted; an address unblocked; the firewall off for a while or until turned on; sessions and tokens
 * trusted past the country rule. Every change is audited and tells `netwatch` to read the rules again.
 */
import { and, count, eq, gt, inArray, isNull, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import {
  type AuditAction,
  busSubjects,
  ConflictError,
  firewallOffSchema,
  firewallRuleCheckRequestSchema,
  firewallRuleCheckSchema,
  firewallRuleCreateSchema,
  firewallRuleSchema,
  firewallRulesSchema,
  firewallRuleUpdateSchema,
  firewallTrustedListSchema,
  firewallTrustSchema,
  firewallUnblockSchema,
  FIREWALL_SETTING_PREFIX,
  NotFoundError,
  settingsResponseSchema,
  ValidationError,
  type FirewallRule,
  type FirewallRuleCheck,
  type FirewallTrusted,
  type JsonValue,
  type SettingView,
} from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';
import { normalizeIp } from '@nebulahome/geoip';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { auditOrigin } from '../services/audit.js';
import {
  checkRule,
  displayTarget,
  extendedUntil,
  parseRuleTarget,
  readRules,
  untilOf,
  type CheckSources,
  type RuleTarget,
} from '../services/firewall-rules.js';
import { readSettings, writeSettings } from '../services/settings.js';

/** The most rules the firewall keeps (HANDOFF_FIREWALL.md §6.3.5); `netwatch` would drop the rest. */
const MAX_RULES = 10_000;

/** A rule in a path. */
const ruleParamsSchema = z.object({ id: z.uuid() });

/** A session or token in a path. */
const trustedParamsSchema = z.object({ kind: z.enum(['session', 'token']), id: z.uuid() });

/** The rules' table. */
const rules = schema.system.firewallRules;

/**
 * What the check and the rules' views read.
 *
 * @param context - The service context.
 * @returns The sources.
 */
function ruleSources(context: ApiContext): CheckSources {
  return {
    db: context.db,
    geo: context.geo,
    asns: context.asns,
    now: context.now(),
    home: context.firewallGate.judge?.homeRanges ?? [],
  };
}

/**
 * The single address a target names, for the events of that address; null for a range or a network.
 *
 * @param target - The target.
 * @returns The address, or null.
 */
function singleAddress(target: RuleTarget | null): string | null {
  return target?.kind === 'range' && target.size === 1 ? target.canonical : null;
}

/**
 * The target of a stored rule.
 *
 * @param row - Its target and its network.
 * @param row.target - The range, or null.
 * @param row.asn - The network, or null.
 * @returns What it names.
 */
function storedTarget(row: { target: string | null; asn: number | null }): RuleTarget | null {
  return parseRuleTarget(row.target ?? (row.asn === null ? '' : `AS${String(row.asn)}`));
}

/**
 * Tells `netwatch` to read the rules again, and the door to as well.
 *
 * @param context - The service context.
 * @returns Once the door read them.
 */
async function changed(context: ApiContext): Promise<void> {
  context.bus?.publish(busSubjects.firewallChanged(), {});
  await context.firewallGate.reload();
}

/**
 * A rule as the settings show it.
 *
 * @param context - The service context.
 * @param id - Its id.
 * @returns The rule.
 * @throws {NotFoundError} When there is none.
 */
async function readRule(context: ApiContext, id: string): Promise<FirewallRule> {
  const [rule] = await readRules(ruleSources(context), [id]);
  if (rule === undefined) throw new NotFoundError('No such rule', { details: { id } });
  return rule;
}

/**
 * Turns the firewall on, or off for a while or until turned on.
 *
 * @param context - The service context.
 * @param off - Null to turn it on; otherwise until when it stays off, null for until turned on.
 * @param userId - Who did; null for the firewall turning back on by itself.
 * @returns Once written and told.
 */
export async function switchFirewall(
  context: ApiContext,
  off: { until: Date | null } | null,
  userId: string | null,
): Promise<void> {
  const values = new Map<string, JsonValue>([
    ['firewall.enabled', off === null],
    ['firewall.off_until', off?.until?.toISOString() ?? null],
  ]);
  await writeSettings(context.db, values, userId);
  context.firewallEvents.record(
    off === null ? 'on' : 'off',
    null,
    off === null ? {} : { until: off.until?.toISOString() ?? null },
  );
  await changed(context);
}

/**
 * The firewall's settings, as the settings routes show them.
 *
 * @param context - The service context.
 * @returns Every `firewall.*` setting.
 */
async function firewallSettings(context: ApiContext): Promise<{ items: SettingView[] }> {
  const items = await readSettings(context.db);
  return { items: items.filter((item) => item.key.startsWith(FIREWALL_SETTING_PREFIX)) };
}

/**
 * The sessions and tokens that may be trusted: every one still open.
 *
 * @param context - The service context.
 * @param thisSession - The session of the asking page.
 * @returns Them, trusted first, then the most recently seen.
 */
async function readTrusted(
  context: ApiContext,
  thisSession: string | undefined,
): Promise<FirewallTrusted[]> {
  const { sessions, accessTokens, users } = schema.auth;
  const now = context.now();
  const [openSessions, tokens] = await Promise.all([
    context.db
      .select({
        id: sessions.id,
        userAgent: sessions.userAgent,
        trusted: sessions.trusted,
        lastIp: sessions.lastIp,
        lastSeenAt: sessions.lastIpAt,
        displayName: users.displayName,
        username: users.username,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(isNull(sessions.revokedAt), gt(sessions.expiresAt, now))),
    context.db
      .select({
        id: accessTokens.id,
        name: accessTokens.name,
        trusted: accessTokens.trusted,
        lastIp: accessTokens.lastIp,
        lastSeenAt: accessTokens.lastUsedAt,
        displayName: users.displayName,
        username: users.username,
      })
      .from(accessTokens)
      .innerJoin(users, eq(users.id, accessTokens.userId))
      .where(
        and(
          isNull(accessTokens.revokedAt),
          or(isNull(accessTokens.expiresAt), gt(accessTokens.expiresAt, now)),
        ),
      ),
  ]);

  /**
   * One row's address facts.
   *
   * @param ip - Its last address.
   * @returns The address, its country and its network.
   */
  const where = (ip: string | null): Pick<FirewallTrusted, 'lastIp' | 'country' | 'org'> => {
    const address = ip === null ? null : normalizeIp(ip);
    return {
      lastIp: address,
      country: address === null ? null : context.geo.country(address),
      org: address === null ? null : (context.geo.network(address)?.org ?? null),
    };
  };

  const items: FirewallTrusted[] = [
    ...openSessions.map((row) => ({
      kind: 'session' as const,
      id: row.id,
      name: (row.userAgent ?? '').slice(0, 200),
      person: row.displayName === '' ? row.username : row.displayName,
      trusted: row.trusted,
      lastSeenAt: row.lastSeenAt,
      isThis: row.id === thisSession,
      ...where(row.lastIp),
    })),
    ...tokens.map((row) => ({
      kind: 'token' as const,
      id: row.id,
      name: row.name,
      person: row.displayName === '' ? row.username : row.displayName,
      trusted: row.trusted,
      lastSeenAt: row.lastSeenAt,
      isThis: false,
      ...where(row.lastIp),
    })),
  ];
  return items.sort(
    (a, b) =>
      Number(b.trusted) - Number(a.trusted) ||
      (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0),
  );
}

/**
 * Registers the routes.
 *
 * @param environment - The server and its registry.
 * @param context - The service context.
 */
export function registerFirewallRuleRoutes(
  environment: RouteEnvironment,
  context: ApiContext,
): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/rules',
      summary: "List the firewall's rules in force",
      tag: 'Firewall',
      permission: 'firewall:read',
      response: firewallRulesSchema,
    },

    /**
     * Lists the rules.
     *
     * @param route - Who is asking.
     * @returns Every rule that has not ended, newest first.
     */
    async (route): Promise<{ items: FirewallRule[] }> => {
      requirePermission(route.identity, 'firewall:read');
      return { items: await readRules(ruleSources(context)) };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/firewall/rules/check',
      summary: 'Check a rule while it is typed',
      tag: 'Firewall',
      permission: 'firewall:write',
      body: firewallRuleCheckRequestSchema,
      response: firewallRuleCheckSchema,
    },

    /**
     * Checks a rule: its canonical form, whether it is your network, what already covers it, whether it is the
     * asking page's own address, and what was seen from it today.
     *
     * @param route - The rule and who is asking.
     * @returns What the field says.
     */
    async (route): Promise<FirewallRuleCheck> => {
      requirePermission(route.identity, 'firewall:write');
      return checkRule(ruleSources(context), route.body, normalizeIp(route.request.ip));
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/firewall/rules',
      summary: 'Block an address, a range or a network, or always let it in',
      tag: 'Firewall',
      permission: 'firewall:write',
      body: firewallRuleCreateSchema,
      response: firewallRuleSchema,
      successStatus: 201,
    },

    /**
     * Makes a rule.
     *
     * @param route - The rule and who is asking.
     * @returns The rule made.
     * @throws {ValidationError} When the target is none, is your network, or the end has passed.
     * @throws {ConflictError} When the firewall already keeps as many rules as it can.
     */
    async (route): Promise<FirewallRule> => {
      requirePermission(route.identity, 'firewall:write');
      const target = parseRuleTarget(route.body.target);
      if (target === null) {
        throw new ValidationError('That is not an address, a range or a network', {
          details: { target: route.body.target },
        });
      }
      const sources = ruleSources(context);
      const check = await checkRule(
        sources,
        { kind: route.body.kind, target: route.body.target },
        null,
      );
      if (check.problem === 'home') {
        throw new ValidationError('That is your own network: it always gets in', {
          details: { target: target.canonical },
        });
      }
      const until =
        route.body.until === undefined
          ? untilOf(route.body.duration, sources.now)
          : route.body.until === null
            ? null
            : new Date(route.body.until);
      if (until !== null && until <= sources.now) {
        throw new ValidationError('That end has already passed', { details: { until } });
      }
      const [total] = await context.db.select({ value: count() }).from(rules);
      if ((total?.value ?? 0) >= MAX_RULES) {
        throw new ConflictError('The firewall keeps at most 10,000 rules');
      }

      const [row] = await context.db
        .insert(rules)
        .values({
          kind: route.body.kind,
          target: target.kind === 'range' ? target.cidr : null,
          asn: target.kind === 'network' ? target.asn : null,
          scope: route.body.scope,
          until,
          note: route.body.note,
          createdBy: route.identity.userId,
        })
        .returning({ id: rules.id });
      if (row === undefined) throw new ConflictError('The rule was not made');

      await context.audit.record({
        action: 'firewall.rule.create',
        resourceType: 'firewall_rule',
        resourceId: row.id,
        result: 'success',
        ...auditOrigin(route),
        details: {
          kind: route.body.kind,
          target: target.canonical,
          scope: route.body.scope,
          until,
        },
      });
      context.firewallEvents.record(
        route.body.kind === 'block' ? 'blocked' : 'allowed',
        singleAddress(target),
        { target: target.canonical, until: until?.toISOString() ?? null },
      );
      await changed(context);
      return readRule(context, row.id);
    },
  );

  /**
   * Changes a rule and answers it as it now stands.
   *
   * @param route - Who is asking, and from where.
   * @param route.identity - Who.
   * @param route.request - The call.
   * @param id - The rule.
   * @param action - What the audit calls the change.
   * @param change - What to change, given the rule as it stands.
   * @returns The rule.
   */
  const update = async (
    route: Parameters<typeof auditOrigin>[0],
    id: string,
    action: AuditAction,
    change: (row: typeof rules.$inferSelect) => Partial<typeof rules.$inferInsert>,
  ): Promise<FirewallRule> => {
    const [row] = await context.db.select().from(rules).where(eq(rules.id, id));
    if (row === undefined) throw new NotFoundError('No such rule', { details: { id } });
    const values = change(row);
    await context.db
      .update(rules)
      .set({ ...values, updatedAt: context.now() })
      .where(eq(rules.id, id));
    await context.audit.record({
      action,
      resourceType: 'firewall_rule',
      resourceId: id,
      result: 'success',
      ...auditOrigin(route),
      details: { ...values },
    });
    const target = storedTarget(row);
    context.firewallEvents.record('rule_changed', singleAddress(target), {
      target: target?.canonical ?? null,
    });
    await changed(context);
    return readRule(context, id);
  };

  defineRoute(
    environment,
    {
      method: 'PATCH',
      url: '/firewall/rules/:id',
      summary: 'Change where a rule applies, its note or its end',
      tag: 'Firewall',
      permission: 'firewall:write',
      params: ruleParamsSchema,
      body: firewallRuleUpdateSchema,
      response: firewallRuleSchema,
    },

    /**
     * Changes a rule.
     *
     * @param route - The rule, the changes and who is asking.
     * @returns The rule.
     * @throws {ValidationError} When the new end has passed.
     */
    async (route): Promise<FirewallRule> => {
      requirePermission(route.identity, 'firewall:write');
      const { until } = route.body;
      const end = until === undefined || until === null ? until : new Date(until);
      if (end instanceof Date && end <= context.now()) {
        throw new ValidationError('That end has already passed', { details: { until } });
      }
      return update(route, route.params.id, 'firewall.rule.update', () => ({
        ...(route.body.scope === undefined ? {} : { scope: route.body.scope }),
        ...(route.body.note === undefined ? {} : { note: route.body.note }),
        ...(end === undefined ? {} : { until: end }),
      }));
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/firewall/rules/:id/extend',
      summary: 'Make a rule last a day longer',
      tag: 'Firewall',
      permission: 'firewall:write',
      params: ruleParamsSchema,
      response: firewallRuleSchema,
    },

    /**
     * Adds a day to a rule that ends.
     *
     * @param route - The rule and who is asking.
     * @returns The rule.
     * @throws {ConflictError} When it never ends.
     */
    async (route): Promise<FirewallRule> => {
      requirePermission(route.identity, 'firewall:write');
      return update(route, route.params.id, 'firewall.rule.extend', (row) => {
        if (row.until === null) throw new ConflictError('That rule never ends');
        return { until: extendedUntil(row.until, context.now()) };
      });
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/firewall/rules/:id/make-permanent',
      summary: 'Make a rule never end; an automatic block becomes a block by hand',
      tag: 'Firewall',
      permission: 'firewall:write',
      params: ruleParamsSchema,
      response: firewallRuleSchema,
    },

    /**
     * Makes a rule permanent: "Block for good".
     *
     * @param route - The rule and who is asking.
     * @returns The rule.
     */
    async (route): Promise<FirewallRule> => {
      requirePermission(route.identity, 'firewall:write');
      return update(route, route.params.id, 'firewall.rule.make_permanent', (row) => ({
        until: null,
        ...(row.kind === 'auto'
          ? { kind: 'block', autoLevel: null, createdBy: route.identity.userId }
          : {}),
      }));
    },
  );

  /**
   * Deletes rules, audits each and tells `netwatch`.
   *
   * @param route - Who is asking, and from where.
   * @param where - Which rules.
   * @returns The rules deleted, as they were: what an Undo puts back.
   */
  const remove = async (
    route: Parameters<typeof auditOrigin>[0],
    where: SQL | undefined,
  ): Promise<FirewallRule[]> => {
    const found = await context.db.select({ id: rules.id }).from(rules).where(where);
    if (found.length === 0) return [];
    const gone = await readRules(
      ruleSources(context),
      found.map((row) => row.id),
    );
    await context.db.delete(rules).where(
      inArray(
        rules.id,
        found.map((row) => row.id),
      ),
    );
    for (const rule of gone) {
      // eslint-disable-next-line no-await-in-loop -- one entry per rule, in order
      await context.audit.record({
        action: 'firewall.rule.delete',
        resourceType: 'firewall_rule',
        resourceId: rule.id,
        result: 'success',
        ...auditOrigin(route),
        details: { kind: rule.kind, target: rule.target ?? `AS${String(rule.asn)}` },
      });
      const target = parseRuleTarget(rule.target ?? '');
      context.firewallEvents.record(
        rule.kind === 'allow' ? 'rule_changed' : 'unblocked',
        singleAddress(target),
        { target: rule.target ?? `AS${String(rule.asn)}` },
      );
    }
    await changed(context);
    return gone;
  };

  defineRoute(
    environment,
    {
      method: 'DELETE',
      url: '/firewall/rules/:id',
      summary: 'Delete a rule',
      tag: 'Firewall',
      permission: 'firewall:write',
      params: ruleParamsSchema,
      response: firewallRuleSchema,
    },

    /**
     * Deletes a rule.
     *
     * @param route - The rule and who is asking.
     * @returns The rule as it was, for an Undo.
     * @throws {NotFoundError} When there is none.
     */
    async (route): Promise<FirewallRule> => {
      requirePermission(route.identity, 'firewall:write');
      const [rule] = await remove(route, eq(rules.id, route.params.id));
      if (rule === undefined) {
        throw new NotFoundError('No such rule', { details: { id: route.params.id } });
      }
      return rule;
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/firewall/unblock',
      summary: 'Unblock an address, a range or a network',
      tag: 'Firewall',
      permission: 'firewall:write',
      body: firewallUnblockSchema,
      response: firewallRulesSchema,
    },

    /**
     * Deletes the blocks, by hand or automatic, that name exactly this target.
     *
     * @param route - The target and who is asking.
     * @returns The blocks deleted, for an Undo.
     * @throws {NotFoundError} When no block names it.
     */
    async (route): Promise<{ items: FirewallRule[] }> => {
      requirePermission(route.identity, 'firewall:write');
      const target = parseRuleTarget(route.body.target);
      if (target === null) {
        throw new ValidationError('That is not an address, a range or a network', {
          details: { target: route.body.target },
        });
      }
      const items = await remove(
        route,
        and(
          inArray(rules.kind, ['block', 'auto']),
          target.kind === 'range' ? eq(rules.target, target.cidr) : eq(rules.asn, target.asn),
        ),
      );
      if (items.length === 0) {
        throw new NotFoundError('No block names that', {
          details: { target: displayTarget(target.canonical) },
        });
      }
      return { items };
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/firewall/off',
      summary: 'Turn the firewall off for an hour or until it is turned on',
      tag: 'Firewall',
      permission: 'firewall:write',
      body: firewallOffSchema,
      response: settingsResponseSchema,
    },

    /**
     * Turns the firewall off: it keeps counting, applies nothing.
     *
     * @param route - For how long, and who is asking.
     * @returns The firewall's settings.
     */
    async (route): Promise<{ items: SettingView[] }> => {
      requirePermission(route.identity, 'firewall:write');
      const until = route.body.for === '1h' ? new Date(context.now().getTime() + 3_600_000) : null;
      await switchFirewall(context, { until }, route.identity.userId);
      await context.audit.record({
        action: 'firewall.off',
        resourceType: 'settings',
        result: 'success',
        ...auditOrigin(route),
        details: { until },
      });
      return firewallSettings(context);
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/firewall/on',
      summary: 'Turn the firewall on',
      tag: 'Firewall',
      permission: 'firewall:write',
      response: settingsResponseSchema,
    },

    /**
     * Turns the firewall on.
     *
     * @param route - Who is asking.
     * @returns The firewall's settings.
     */
    async (route): Promise<{ items: SettingView[] }> => {
      requirePermission(route.identity, 'firewall:write');
      await switchFirewall(context, null, route.identity.userId);
      await context.audit.record({
        action: 'firewall.on',
        resourceType: 'settings',
        result: 'success',
        ...auditOrigin(route),
      });
      return firewallSettings(context);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/trusted',
      summary: 'List the sessions and tokens that may pass the country rule',
      tag: 'Firewall',
      permission: 'firewall:read',
      response: firewallTrustedListSchema,
    },

    /**
     * Lists every open session and token, trusted or not.
     *
     * @param route - Who is asking.
     * @returns Them, trusted first.
     */
    async (route): Promise<{ items: FirewallTrusted[] }> => {
      requirePermission(route.identity, 'firewall:read');
      return { items: await readTrusted(context, route.identity.sessionId) };
    },
  );

  defineRoute(
    environment,
    {
      method: 'PUT',
      url: '/firewall/trusted/:kind/:id',
      summary: 'Trust a session or a token past the country rule, or stop',
      tag: 'Firewall',
      permission: 'firewall:write',
      params: trustedParamsSchema,
      body: firewallTrustSchema,
      response: firewallTrustedListSchema,
    },

    /**
     * Trusts a session or a token, or stops trusting it.
     *
     * @param route - Which, whether, and who is asking.
     * @returns Every open session and token.
     * @throws {NotFoundError} When there is none open.
     */
    async (route): Promise<{ items: FirewallTrusted[] }> => {
      requirePermission(route.identity, 'firewall:write');
      const { sessions, accessTokens } = schema.auth;
      const { kind, id } = route.params;
      const updated =
        kind === 'session'
          ? await context.db
              .update(sessions)
              .set({ trusted: route.body.trusted })
              .where(and(eq(sessions.id, id), isNull(sessions.revokedAt)))
              .returning({ id: sessions.id })
          : await context.db
              .update(accessTokens)
              .set({ trusted: route.body.trusted })
              .where(and(eq(accessTokens.id, id), isNull(accessTokens.revokedAt)))
              .returning({ id: accessTokens.id });
      if (updated.length === 0)
        throw new NotFoundError('No such session or token', { details: { kind, id } });
      await context.audit.record({
        action: 'firewall.trusted.update',
        resourceType: kind === 'session' ? 'session' : 'access_token',
        resourceId: id,
        result: 'success',
        ...auditOrigin(route),
        details: { trusted: route.body.trusted },
      });
      await context.firewallGate.reload();
      return { items: await readTrusted(context, route.identity.sessionId) };
    },
  );
}
