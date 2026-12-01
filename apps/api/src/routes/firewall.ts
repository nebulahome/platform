/**
 * The firewall's routes (HANDOFF_FIREWALL.md §9.2): its settings, kept apart from the generic ones so that
 * `settings:write` alone cannot open or close the house to the internet, and its location data.
 */
import { and, asc, eq, isNotNull } from 'drizzle-orm';

import {
  FIREWALL_SETTING_PREFIX,
  busSubjects,
  firewallOverviewSchema,
  firewallSummaryQuerySchema,
  firewallSummarySchema,
  geoipStatusSchema,
  proxySuggestionSchema,
  settingsResponseSchema,
  updateSettingsRequestSchema,
  type FirewallOverview,
  type FirewallSummary,
  type GeoipStatus,
  type SettingView,
} from '@nebulahome/contracts';
import { schema } from '@nebulahome/db';
import { normalizeIp } from '@nebulahome/geoip';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { auditOrigin } from '../services/audit.js';
import { readFirewallSettings } from '../services/firewall-settings.js';
import { readFirewallSummary } from '../services/firewall-summary.js';
import { readWhoAddresses } from '../services/firewall-who.js';
import {
  auditableChanges,
  readSettingValues,
  readSettings,
  validateSettingChanges,
  writeSettings,
} from '../services/settings.js';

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
 * Registers the firewall's routes.
 *
 * @param environment - The server and its registry.
 * @param context - The service context.
 */
export function registerFirewallRoutes(environment: RouteEnvironment, context: ApiContext): void {
  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/status',
      summary: "Read the firewall's state",
      tag: 'Firewall',
      permission: 'firewall:read',
      response: firewallOverviewSchema,
    },

    /**
     * Reads what the page says under its title: whether the firewall is on and for whom, what `netwatch` can do
     * here, whether the location data is there, and where the house is on the map.
     *
     * @param route - Who is asking.
     * @returns The state.
     */
    async (route): Promise<FirewallOverview> => {
      requirePermission(route.identity, 'firewall:read');

      const { areas } = schema.registry;
      const [settings, geoip, houses] = await Promise.all([
        readFirewallSettings(context.db),
        context.geoip.status(),
        context.db
          .select({ name: areas.name, latitude: areas.latitude, longitude: areas.longitude })
          .from(areas)
          .where(
            and(eq(areas.kind, 'house'), isNotNull(areas.latitude), isNotNull(areas.longitude)),
          )
          .orderBy(asc(areas.sortOrder))
          .limit(1),
      ]);
      const netwatch = context.firewall.status();
      const house = houses[0];

      return {
        netwatch: netwatch?.status ?? null,
        isStale: netwatch?.isStale ?? false,
        enabled: settings.enabled,
        offUntil: settings.offUntil === null ? null : new Date(settings.offUntil),
        internet: settings.internet,
        countries: [...settings.countries],
        geoip: geoip.state,
        callerCountry: context.geo.country(normalizeIp(route.request.ip) ?? ''),
        home:
          house?.latitude == null || house.longitude == null
            ? null
            : {
                latitude: house.latitude,
                longitude: house.longitude,
                label: house.name.slice(0, 120),
              },
      };
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/summary',
      summary: 'Read what the firewall saw in a period',
      tag: 'Firewall',
      permission: 'firewall:read',
      query: firewallSummaryQuerySchema,
      response: firewallSummarySchema,
    },

    /**
     * Reads the tiles, the Traffic bars, the countries and the parts of Nebula for a period, narrowed by the
     * page's filters.
     *
     * @param route - The period, the filters and who is asking.
     * @returns The summary.
     */
    async (route): Promise<FirewallSummary> => {
      requirePermission(route.identity, 'firewall:read');
      const { period, kind, country, service, who } = route.query;
      const now = context.now();
      const remotes = await readWhoAddresses(context.db, who, now);
      return readFirewallSummary(context.db, period, now, { kind, country, service, remotes });
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/settings',
      summary: "Read the firewall's settings",
      tag: 'Firewall',
      permission: 'firewall:read',
      response: settingsResponseSchema,
    },

    /**
     * Reads the firewall's settings.
     *
     * @param route - Who is asking.
     * @returns Each `firewall.*` setting, its default, and who last changed it.
     */
    async (route): Promise<{ items: SettingView[] }> => {
      requirePermission(route.identity, 'firewall:read');
      return firewallSettings(context);
    },
  );

  defineRoute(
    environment,
    {
      method: 'PATCH',
      url: '/firewall/settings',
      summary: "Change the firewall's settings",
      tag: 'Firewall',
      permission: 'firewall:write',
      body: updateSettingsRequestSchema,
      response: settingsResponseSchema,
    },

    /**
     * Changes the firewall's settings, then tells `netwatch` to read them again.
     *
     * @param route - The changes and who is asking.
     * @returns Every `firewall.*` setting, as it now stands.
     */
    async (route): Promise<{ items: SettingView[] }> => {
      requirePermission(route.identity, 'firewall:write');

      const current = await readSettingValues(context.db);
      const accepted = validateSettingChanges(current, route.body.changes, 'firewall');

      await writeSettings(context.db, accepted, route.identity.userId);
      await context.audit.record({
        action: 'firewall.settings.update',
        resourceType: 'settings',
        result: 'success',
        ...auditOrigin(route),
        details: { changes: auditableChanges(accepted) },
      });

      context.bus?.publish(busSubjects.firewallChanged(), {});
      await context.firewallGate.reload();

      if ([...accepted.keys()].some((key) => key.startsWith('firewall.geoip.'))) {
        await context.geoip.reload().catch((error: unknown) => {
          context.logger.warn({ err: error }, 'Could not plan the location data updates');
        });
      }

      return firewallSettings(context);
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/geoip',
      summary: 'Read where the location data stands',
      tag: 'Firewall',
      permission: 'firewall:read',
      response: geoipStatusSchema,
    },

    /**
     * Reads where the location data stands.
     *
     * @param route - Who is asking.
     * @returns When it was downloaded, when it is next, and the last failure.
     */
    async (route): Promise<GeoipStatus> => {
      requirePermission(route.identity, 'firewall:read');
      return context.geoip.status();
    },
  );

  defineRoute(
    environment,
    {
      method: 'POST',
      url: '/firewall/geoip/update',
      summary: 'Download the location data now',
      tag: 'Firewall',
      permission: 'firewall:write',
      response: geoipStatusSchema,
      successStatus: 202,
    },

    /**
     * Starts a download; the status answered says `updating` until it ends.
     *
     * @param route - Who is asking.
     * @returns Where the location data stands now.
     */
    async (route): Promise<GeoipStatus> => {
      requirePermission(route.identity, 'firewall:write');

      void context.geoip.update();
      await context.audit.record({
        action: 'firewall.geoip.update',
        resourceType: 'settings',
        result: 'success',
        ...auditOrigin(route),
      });

      return context.geoip.status();
    },
  );

  defineRoute(
    environment,
    {
      method: 'GET',
      url: '/firewall/proxies/suggestion',
      summary: 'Name a machine of your network that looks like a proxy or tunnel nobody added',
      tag: 'Firewall',
      permission: 'firewall:read',
      response: proxySuggestionSchema,
    },

    /**
     * Names the machine whose calls nearly all say who is behind it.
     *
     * @param route - Who is asking.
     * @returns The machine, or null.
     */
    (route): Promise<{ suggestion: ReturnType<ApiContext['proxies']['suggestion']> }> => {
      requirePermission(route.identity, 'firewall:read');
      return Promise.resolve({ suggestion: context.proxies.suggestion() });
    },
  );
}
