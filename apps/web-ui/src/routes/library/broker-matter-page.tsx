/**
 * The house's Matter fabric: how its controller stands, every device commissioned into it, and the
 * way a new one comes in.
 *
 * As the board draws a detail page: the way back, the mark, the name and its line, the state as a
 * Pill and whether the house's network is heard, **Add device** and **Restart** at the top right,
 * then the tabs.
 * Overview is the health strip, the devices added last and what the broker is, with a callout
 * when the controller failed or cannot hear the house's network. Devices is every device of the
 * fabric, a bridge with each device behind it. Network is the fabric as a map: what each node
 * reaches the house through, Wi-Fi or Thread, and how well. Add device opens the Add device wizard on Matter's
 * steps: the pairing code, the commissioning, then Details; closing it before the device joined the
 * fabric stops it.
 *
 * A node is added to the house the moment it is commissioned: an integration whose rules
 * recognise it takes it, and the platform takes the rest. A device is removed from its own page.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { MatterIdentity, MatterNode, MatterStatus } from '@nebulahome/contracts';
import { AppIcon, Button, HeroFact, Loading, Note, TabPanel, toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { toMessage } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { loadable } from '@/lib/loadable';
import { signalled } from '@/lib/signalled';
import { useTab } from '@/lib/use-tab';
import { fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import {
  BROKER_FALLBACK_MS,
  BROKER_QUERY_KEYS,
  fetchMatterNetwork,
  fetchMatterNodes,
  fetchMatterStatus,
  removeMatterNode,
  restartMatter,
  restoreMatterDevice,
} from '@/library/brokers-api';
import { AddDeviceWizard } from '@/routes/library/add-device/add-device-wizard';
import { MatterDevices } from '@/routes/library/broker-matter/matter-devices';
import { MatterOverview } from '@/routes/library/broker-matter/matter-overview';
import { everyRow, rowsOf } from '@/routes/library/broker-matter/matter-rows';
import { MatterSettingsDialog } from '@/routes/library/broker-matter/matter-settings-dialog';
import { BrokerFailedNote, BrokerPage, BrokerSettingsButton } from '@/routes/library/broker-page';
import { failuresOf, TabReads } from '@/routes/library/broker-parts';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { RestartBroker } from '@/routes/library/restart-broker';
import { useVendorsById } from '@/routes/library/transport-marks';

/** The network map, read only when its tab is opened: it brings the graph library with it. */
const NetworkGraph = loadable(
  async () => (await import('@/routes/library/broker-matter/network-graph')).NetworkGraph,
  () => <Loading />,
);

/** The tabs of the page; the first is the page itself. */
const TABS = ['overview', 'devices', 'network'] as const;

/** One tab. */
type MatterTab = (typeof TABS)[number];

/**
 * How often the network map is read again, its links' quality moving on its own; and how often
 * the fabric while a device is being commissioned.
 */
const REFRESH_MS = 10_000;
const COMMISSIONING_REFRESH_MS = 2000;

/**
 * Whether a commissioning is under way: running, or waiting for an answer.
 *
 * @param status - The fabric's state.
 * @returns True while it is.
 */
function isUnderWay(status: MatterStatus | undefined): boolean {
  const state = status?.commissioning?.state;

  return state === 'running' || state === 'needs-answer';
}

/**
 * Renders the Matter broker's page.
 *
 * @returns The page.
 */
export function MatterBrokerPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const can = useSession((state) => state.can);
  const canWrite = can('device:write');
  const canConfigure = can('integration:configure');
  const [isConfiguring, setConfiguring] = useState(false);
  const [tab, setTab] = useTab<MatterTab>(TABS);
  const [isAdding, setIsAdding] = useState(false);

  const status = useQuery<MatterStatus>({
    queryKey: BROKER_QUERY_KEYS.matterStatus,

    /**
     * Reads the fabric's state, faster while a device is being commissioned.
     *
     * @param query - The query, with what it read last.
     * @returns How often to read it again.
     */
    refetchInterval: (query) =>
      isUnderWay(query.state.data) ? COMMISSIONING_REFRESH_MS : BROKER_FALLBACK_MS,
    queryFn: signalled(fetchMatterStatus),
  });
  const isCommissioning = isUnderWay(status.data);

  const nodes = useQuery({
    queryKey: BROKER_QUERY_KEYS.matterNodes,
    refetchInterval: isCommissioning ? COMMISSIONING_REFRESH_MS : BROKER_FALLBACK_MS,
    queryFn: signalled(fetchMatterNodes),
  });

  // Not polled: the live channel marks the devices stale whenever one is added or changes.
  const devices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
  });

  const network = useQuery({
    queryKey: BROKER_QUERY_KEYS.matterNetwork,
    enabled: tab === 'network' || tab === 'devices',
    refetchInterval: REFRESH_MS,
    queryFn: signalled(fetchMatterNetwork),
  });

  const vendors = useVendorsById();

  /** Reads everything the fabric touches again. */
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: BROKER_QUERY_KEYS.brokers });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.vendors });
  };

  const restore = useMutation({
    /**
     * Brings a device back into the house.
     *
     * @param device - The device.
     * @returns Whether it was removed.
     */
    mutationFn: async (device: MatterIdentity) =>
      restoreMatterDevice(device.nodeId, device.endpoint),

    /** Reads everything again. */
    onSettled: refresh,

    /** Says it is back. */
    onSuccess: () => {
      toast.success({ title: t('brokers.matter.restored', 'Added back to the house') });
    },

    /**
     * Says why it is not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.matter.restoreFailed', 'Couldn’t add the device back'),
        message: toMessage(error),
      });
    },
  });

  const leave = useMutation({
    /**
     * Takes a node off the fabric.
     *
     * @param nodeId - The node.
     * @returns Once it left.
     */
    mutationFn: async (nodeId: string) => removeMatterNode(nodeId),

    /** Reads everything again. */
    onSettled: refresh,

    /** Says it left. */
    onSuccess: () => {
      toast.success({ title: t('brokers.matter.leftFabric', 'Removed from the fabric') });
    },

    /**
     * Says why it did not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.matter.leaveFailed', 'The device did not leave the fabric'),
        message: toMessage(error),
      });
    },
  });

  const found = status.data;
  const all: readonly MatterNode[] = nodes.data ?? [];
  const rows = rowsOf(all, devices.data ?? [], t('brokers.matter.bridge', 'bridge'));
  const icons = useCatalogueIcons(everyRow(rows).map((row) => row.view?.icon ?? null));
  const vendorNames = new Map([...vendors].map(([id, vendor]) => [id, vendor.name]));
  const count =
    nodes.data === undefined
      ? undefined
      : everyRow(rows).filter((row) => !row.device.isRemoved).length;

  return (
    <BrokerPage
      broker="matter"
      isPending={status.isPending}
      error={status.error}
      title={t('library.matterTag', 'Matter')}
      description={t(
        'brokers.matter.description',
        "The house's Matter fabric: every Matter device is reached through it, whoever makes it.",
      )}
      brokerState={found?.state}
      facts={
        found === undefined ? undefined : (
          <HeroFact icon="network">
            {found.isLanReachable
              ? t('brokers.matter.localNetwork', 'Local network')
              : t('brokers.matter.noNetwork', 'Network not heard')}
          </HeroFact>
        )
      }
      actions={
        canWrite && found !== undefined && found.state !== 'disabled' ? (
          <>
            {canConfigure ? (
              <BrokerSettingsButton
                label={t('brokers.matter.openSettings', 'Settings')}
                onOpen={() => {
                  setConfiguring(true);
                }}
              />
            ) : null}
            {found.state === 'running' ? (
              <Button
                onClick={() => {
                  setIsAdding(true);
                }}
              >
                <AppIcon id="plus" size={15} />
                {t('brokers.matter.addDevice', 'Add device')}
              </Button>
            ) : null}
            <RestartBroker
              name={t('library.matterTag', 'Matter')}
              line={t(
                'brokers.matter.restartLine',
                'Its devices are out of reach for a few seconds while the controller opens again.',
              )}
              restart={restartMatter}
            />
          </>
        ) : undefined
      }
      tabs={{
        value: tab,
        onChange: setTab,
        items: [
          { id: 'overview', label: t('brokers.matter.overview', 'Overview') },
          { id: 'devices', label: t('brokers.matter.devices', 'Devices'), count },
          { id: 'network', label: t('brokers.matter.networkTab', 'Network') },
        ],
      }}
    >
      {found === undefined ? null : (
        <>
          <BrokerFailedNote
            status={found}
            message={(error) =>
              t('brokers.matter.failed', 'The Matter controller did not start: {{error}}', {
                error,
              })
            }
          />
          {found.isLanReachable ? null : (
            <Note tone="warning">
              {t(
                'brokers.matter.needsHostNetwork',
                "Matter finds its devices over mDNS and IPv6, which the platform's bridge network does not carry. Run the platform on the host's network (NEBULA_NETWORK=host) for Matter devices to answer.",
              )}
            </Note>
          )}

          {tab === 'overview' ? (
            <TabPanel idPrefix="matter" id="overview">
              <TabReads queries={[nodes, devices]}>
                <MatterOverview
                  status={found}
                  rows={nodes.data === undefined ? undefined : rows}
                  icons={icons}
                  vendors={vendors}
                  onSeeDevices={() => {
                    setTab('devices');
                  }}
                />
              </TabReads>
            </TabPanel>
          ) : null}

          {tab === 'devices' ? (
            <TabPanel idPrefix="matter" id="devices">
              <TabReads queries={[nodes, devices]}>
                {nodes.data === undefined ? null : (
                  <MatterDevices
                    rows={rows}
                    icons={icons}
                    vendorNames={vendorNames}
                    threadNodes={
                      new Set(
                        (network.data?.nodes ?? []).flatMap((point) =>
                          point.network === 'thread' && point.nodeId !== null ? [point.nodeId] : [],
                        ),
                      )
                    }
                    isRestoring={restore.isPending}
                    isLeaving={leave.isPending}
                    {...(canWrite
                      ? {
                          /**
                           * Adds a device back into the house.
                           *
                           * @param identity - The device.
                           */
                          onRestore: (identity: MatterIdentity) => {
                            restore.mutate(identity);
                          },
                        }
                      : {})}
                    {...(can('device:delete')
                      ? {
                          /**
                           * Takes a node off the fabric.
                           *
                           * @param nodeId - The node.
                           */
                          onLeave: (nodeId: string) => {
                            leave.mutate(nodeId);
                          },
                        }
                      : {})}
                  />
                )}
              </TabReads>
            </TabPanel>
          ) : null}

          {tab === 'network' ? (
            <TabPanel idPrefix="matter" id="network">
              <NetworkGraph
                network={network.data}
                rows={rows}
                icons={icons}
                isWaiting={isWaiting(network, nodes, devices)}
                problem={failuresOf(network, nodes, devices)[0]}
              />
            </TabPanel>
          ) : null}

          {canWrite && isAdding ? (
            <AddDeviceWizard
              vendor={null}
              broker={{ broker: 'matter' }}
              canCreateTags={can('tag:write')}
              onClose={() => {
                setIsAdding(false);
                refresh();
              }}
            />
          ) : null}
          {isConfiguring ? (
            <MatterSettingsDialog
              onClose={() => {
                setConfiguring(false);
              }}
            />
          ) : null}
        </>
      )}
    </BrokerPage>
  );
}
