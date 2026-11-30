/**
 * The firewall's settings, read typed. A value that fails its schema - a row edited by hand, a key a future
 * version renamed - falls back to its default rather than stopping the firewall.
 */
import { inArray } from 'drizzle-orm';

import {
  FIREWALL_SETTING_PREFIX,
  SETTINGS,
  type BackupSchedule,
  type FirewallInternetPolicy,
} from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

/** The firewall's settings, each parsed or defaulted. */
export type FirewallSettings = {
  readonly enabled: boolean;
  readonly offUntil: string | null;
  readonly internet: FirewallInternetPolicy;
  readonly countries: readonly string[];
  readonly geoipAuto: boolean;
  readonly geoipSchedule: BackupSchedule;
};

/** The definitions of the firewall's keys. */
const DEFINITIONS = SETTINGS.filter((each) => each.key.startsWith(FIREWALL_SETTING_PREFIX));

/**
 * Parses one stored value with its definition.
 *
 * @param values - The stored values, by key.
 * @param key - The key.
 * @returns The parsed value, or the default.
 */
function valueOf(values: ReadonlyMap<string, unknown>, key: string): unknown {
  const definition = DEFINITIONS.find((each) => each.key === key);
  if (definition === undefined) return undefined;
  const parsed = definition.schema.safeParse(values.get(key));
  return parsed.success ? parsed.data : definition.defaultValue;
}

/**
 * Reads the firewall's settings.
 *
 * @param db - The database.
 * @returns Every setting, parsed or defaulted.
 */
export async function readFirewallSettings(db: Database): Promise<FirewallSettings> {
  const rows = await db
    .select({ key: schema.system.settings.key, value: schema.system.settings.value })
    .from(schema.system.settings)
    .where(
      inArray(
        schema.system.settings.key,
        DEFINITIONS.map((each) => each.key),
      ),
    );
  const values = new Map<string, unknown>(rows.map((row) => [row.key, row.value]));

  return {
    enabled: valueOf(values, 'firewall.enabled') as boolean,
    offUntil: valueOf(values, 'firewall.off_until') as string | null,
    internet: valueOf(values, 'firewall.internet') as FirewallInternetPolicy,
    countries: valueOf(values, 'firewall.countries') as readonly string[],
    geoipAuto: valueOf(values, 'firewall.geoip.auto') as boolean,
    geoipSchedule: valueOf(values, 'firewall.geoip.schedule') as BackupSchedule,
  };
}

/**
 * Whether the firewall applies its rules: switched on, or switched off for a while that has passed (the api turns
 * it back on within a minute, and `netwatch` does not wait for it).
 *
 * @param settings - The firewall's settings.
 * @param now - The moment.
 * @returns True when it does.
 */
export function isFirewallOn(
  settings: Pick<FirewallSettings, 'enabled' | 'offUntil'>,
  now: Date,
): boolean {
  return (
    settings.enabled ||
    (settings.offUntil !== null && Date.parse(settings.offUntil) <= now.getTime())
  );
}
