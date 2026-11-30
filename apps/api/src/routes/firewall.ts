/**
 * The firewall's routes (HANDOFF_FIREWALL.md §9.2): its settings, kept apart from the generic ones so that
 * `settings:write` alone cannot open or close the house to the internet, and its location data.
 */
import {
  FIREWALL_SETTING_PREFIX,
  busSubjects,
  geoipStatusSchema,
  settingsResponseSchema,
  updateSettingsRequestSchema,
  type GeoipStatus,
  type SettingView,
} from '@nebulahome/contracts';

import { requirePermission } from '../auth/permissions.js';
import type { ApiContext } from '../context.js';
import { defineRoute, type RouteEnvironment } from '../http/route.js';
import { auditOrigin } from '../services/audit.js';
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
}
