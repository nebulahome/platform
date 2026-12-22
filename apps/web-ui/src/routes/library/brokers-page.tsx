/**
 * The brokers: what the platform runs for whole protocols, each with a page of its own.
 *
 * The house's Matter fabric - the controller every Matter device is reached through, whoever makes
 * it - its MQTT broker, which every MQTT device and program meets on, and its Modbus client, which
 * every Modbus server is reached through; Thread, Bluetooth, Serial and Infrared beside them, in
 * the order of kinship (`BROKER_IDS`). A card per broker, as the
 * integrations page draws a vendor's - how it stands, how many devices the house has through it and
 * of which kinds - and the card is the way to its page.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { BrokerSummary, DeviceView } from '@nebulahome/contracts';
import { GROUP_TILE_GRID, TileFact } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { BrandTile } from '@/components/brand-tile';
import { signalled } from '@/lib/signalled';
import { fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { brokerOf } from '@/library/broker-transport';
import { BROKER_FALLBACK_MS, BROKER_QUERY_KEYS, fetchBrokers } from '@/library/brokers-api';
import {
  BROKER_TINTS,
  BrokerMark,
  brokerNameOf,
  brokerStateOf,
} from '@/routes/library/broker-mark';
import type { DeviceIcons } from '@/routes/library/device-icon';
import { deviceMembersOf, useDevicesByOwner } from '@/routes/library/device-members';
import { LibraryPage } from '@/routes/library/library-page';

/**
 * One broker's card.
 *
 * @param props - The broker, and what the house has through it.
 * @param props.broker - The broker.
 * @param props.devices - The devices reached through it.
 * @param props.icons - The icons they carry.
 * @returns The card, the way to its page.
 */
function BrokerCard(props: {
  readonly broker: BrokerSummary;
  readonly devices: readonly DeviceView[];
  readonly icons: DeviceIcons;
}) {
  const { t } = useTranslation();
  const { broker, devices, icons } = props;

  return (
    <BrandTile
      name={brokerNameOf(broker.id)}
      to={`/brokers/${broker.id}`}
      mark={<BrokerMark broker={broker.id} size={40} />}
      tint={BROKER_TINTS[broker.id]}
      standing={{
        ...brokerStateOf(broker.state),
        isBusy: broker.state === 'starting',
        detail: t('brokers.card.devices', {
          count: broker.devices.total,
          defaultValue_one: '{{count}} device',
          defaultValue_other: '{{count}} devices',
        }),
      }}
      facts={<TileFact icon="lock" title={t('brokers.card.platform', 'Comes with the platform')} />}
      members={deviceMembersOf(devices, icons)}
      membersTotal={devices.length}
      isIdle={broker.state !== 'running'}
    />
  );
}

/**
 * Renders the brokers page.
 *
 * @returns The page.
 */
export function BrokersPage() {
  const { t } = useTranslation();
  const brokers = useQuery({
    queryKey: BROKER_QUERY_KEYS.brokers,
    refetchInterval: BROKER_FALLBACK_MS,
    queryFn: signalled(fetchBrokers),
  });
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    enabled: useSession((state) => state.can)('device:read'),
    queryFn: signalled(fetchDevices),
  });
  const { devicesBy, icons } = useDevicesByOwner(devices.data, (device) =>
    brokerOf(device.transport),
  );
  const all = brokers.data ?? [];

  return (
    <LibraryPage
      title={t('brokers.title', 'Brokers')}
      counted={(count) =>
        t('brokers.count', {
          count,
          defaultValue_one: '{{count}} broker',
          defaultValue_other: '{{count}} brokers',
        })
      }
      count={brokers.isPending ? undefined : all.length}
      isPending={brokers.isPending}
      error={brokers.error}
      isEmpty={all.length === 0}
      emptyMessage={t('brokers.empty', 'This installation runs no broker.')}
    >
      <ul className={GROUP_TILE_GRID}>
        {all.map((broker) => (
          <BrokerCard
            key={broker.id}
            broker={broker}
            devices={devicesBy.get(broker.id) ?? []}
            icons={icons}
          />
        ))}
      </ul>
    </LibraryPage>
  );
}
