/**
 * What the log's sources, levels and periods are called.
 */
import { useQuery } from '@tanstack/react-query';

import { RECORDABLE_SERVICES, type LogPeriod, type LogSource } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import { useInstalledPackages } from '@/extensions/use-packages';
import { defineMessage, translate, type Message } from '@/i18n/messages';
import { signalled } from '@/lib/signalled';
import { fetchVendors, LIBRARY_QUERY_KEYS } from '@/library/api';
import type { LogView } from '@/logs/log-filters';

/** The services, by the names they have everywhere: nobody translates Postgres. */
const SERVICE_NAMES: Readonly<Record<string, string>> = {
  api: 'API',
  backup: 'Backup',
  core: 'Core',
  hub: 'Hub',
  logger: 'Logger',
  nats: 'NATS',
  netwatch: 'Netwatch',
  otbr: 'OpenThread',
  'packet-manager': 'Packet manager',
  postgres: 'Postgres',
  proxy: 'Proxy',
  supervisor: 'Supervisor',
};

/** The platform's own ways into a house, which write as integrations and are none. */
const BROKER_NAMES: Readonly<Record<string, string>> = {
  bluetooth: 'Bluetooth',
  infrared: 'Infrared',
  matter: 'Matter',
  modbus: 'Modbus',
  mqtt: 'MQTT',
  serial: 'Serial',
  thread: 'Thread',
};

/** What each view is called. */
export const VIEW_NAMES: Readonly<Record<LogView, Message>> = {
  problems: defineMessage('logs.views.problems', 'Problems'),
  lines: defineMessage('logs.views.lines', 'All lines'),
  live: defineMessage('logs.views.live', 'Live'),
};

/** What each period is called. */
export const PERIOD_NAMES: Readonly<Record<LogPeriod, Message>> = {
  '1h': defineMessage('logs.periods.hour', '1 h'),
  '24h': defineMessage('logs.periods.day', '24 h'),
  '7d': defineMessage('logs.periods.week', '7 days'),
  '14d': defineMessage('logs.periods.fortnight', '14 days'),
};

/** Names a source. */
export type NameSource = (source: Pick<LogSource, 'kind' | 'id'>) => string;

/**
 * What every source is called: an integration and a package by the name they are installed under,
 * or by their id for somebody who may not see them.
 *
 * @returns What names a source.
 */
export function useSourceNames(): NameSource {
  const canReadIntegrations = useSession((state) => state.can('integration:read'));
  const vendors = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.vendors,
    queryFn: signalled(fetchVendors),
    enabled: canReadIntegrations,
  });
  const { packages } = useInstalledPackages();

  return ({ kind, id }) => {
    switch (kind) {
      case 'service': {
        return SERVICE_NAMES[id] ?? id;
      }
      case 'integration': {
        return vendors.data?.find((vendor) => vendor.id === id)?.name ?? BROKER_NAMES[id] ?? id;
      }
      case 'package': {
        return packages.find((each) => each.id === id)?.name ?? id;
      }
      case 'browser': {
        return translate('logs.browser', 'Browser');
      }
    }
  };
}

/**
 * Whether every step of a source can be recorded.
 *
 * @param source - The source.
 * @returns False for the programs that are not ours, and for a browser.
 */
export function isRecordable(
  source: Pick<LogSource, 'kind' | 'id'>,
): source is { kind: 'service' | 'integration' | 'package'; id: string } {
  return source.kind === 'service'
    ? (RECORDABLE_SERVICES as readonly string[]).includes(source.id)
    : source.kind !== 'browser';
}
