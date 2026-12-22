/**
 * The house's MQTT broker: how it stands, the devices it hears, who may connect, the devices mapped
 * by hand, and the topics it carries.
 *
 * As the board draws a detail page: the way back, the mark, the name and its line, the state as a
 * Pill and the port, **Add client**, **Restart** and **Settings** at the top right, then the
 * tabs. Overview is the health strip and how a device connects, with a callout when the broker
 * could not listen. Devices is every device it hears, added to the house at once, a removed one
 * offered back. Clients is who may connect; Mappings the devices mapped by hand; Topics the last
 * message of every topic. What a press did - a device added back, a client removed - is said in a toast.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { MqttStatus } from '@nebulahome/contracts';
import { AppIcon, Button, HeroFact, TabPanel, toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Loaded } from '@/components/loaded';
import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { useTab } from '@/lib/use-tab';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import {
  BROKER_FALLBACK_MS,
  BROKER_QUERY_KEYS,
  BROKER_REFRESH_MS,
  fetchMqttClients,
  fetchMqttDevices,
  fetchMqttMappings,
  fetchMqttStatus,
  removeMqttClient,
  removeMqttMapping,
  restartMqtt,
  restoreMqttDevice,
} from '@/library/brokers-api';
import { AddClientDialog, MqttClients } from '@/routes/library/broker-mqtt/mqtt-clients';
import { MqttDevices } from '@/routes/library/broker-mqtt/mqtt-devices';
import { MapTopicDialog, MqttMappings } from '@/routes/library/broker-mqtt/mqtt-mappings';
import { MqttOverview } from '@/routes/library/broker-mqtt/mqtt-overview';
import { MqttSettingsDialog } from '@/routes/library/broker-mqtt/mqtt-settings-dialog';
import { MqttTopics } from '@/routes/library/broker-mqtt/mqtt-topics';
import { BrokerFailedNote, BrokerPage, BrokerSettingsButton } from '@/routes/library/broker-page';
import { RestartBroker } from '@/routes/library/restart-broker';
import { useVendorsById } from '@/routes/library/transport-marks';

/** The tabs of the page; the first is the page itself. */
const TABS = ['overview', 'devices', 'clients', 'mappings', 'topics'] as const;

/** One tab. */
type MqttTab = (typeof TABS)[number];

/**
 * Renders the MQTT broker's page.
 *
 * @returns The page.
 */
export function MqttBrokerPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const can = useSession((state) => state.can);
  const canConfigure = can('integration:configure');
  const canWrite = can('device:write');
  const canDelete = can('device:delete');
  const [tab, setTab] = useTab<MqttTab>(TABS);
  const [isAddingClient, setIsAddingClient] = useState(false);
  const [isMapping, setIsMapping] = useState(false);
  const [isConfiguring, setIsConfiguring] = useState(false);
  const vendors = useVendorsById();

  const status = useQuery<MqttStatus>({
    queryKey: BROKER_QUERY_KEYS.mqttStatus,
    refetchInterval: BROKER_REFRESH_MS,
    queryFn: signalled(fetchMqttStatus),
  });
  const devices = useQuery({
    queryKey: BROKER_QUERY_KEYS.mqttDevices,
    refetchInterval: BROKER_FALLBACK_MS,
    queryFn: signalled(fetchMqttDevices),
  });
  const clients = useQuery({
    queryKey: BROKER_QUERY_KEYS.mqttClients,
    refetchInterval: BROKER_FALLBACK_MS,
    queryFn: signalled(fetchMqttClients),
  });
  const mappings = useQuery({
    queryKey: BROKER_QUERY_KEYS.mqttMappings,
    queryFn: signalled(fetchMqttMappings),
  });

  /** Reads everything the broker touches again. */
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: BROKER_QUERY_KEYS.brokers });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices });
  };

  const restore = useMutation({
    mutationFn: restoreMqttDevice,
    onSettled: refresh,

    /** Says it is back. */
    onSuccess: () => {
      toast.success({ title: t('brokers.mqtt.restored', 'Added back to the house') });
    },

    /**
     * Says why it is not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.mqtt.restoreFailed', 'Couldn’t add the device back'),
        message: toMessage(error),
      });
    },
  });
  const removeClient = useMutation({
    mutationFn: removeMqttClient,
    onSettled: refresh,

    /** Says it is gone. */
    onSuccess: () => {
      toast.success({ title: t('brokers.mqtt.clientRemoved', 'Client removed') });
    },

    /**
     * Says why it is not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.mqtt.removeClientFailed', 'Couldn’t remove the client'),
        message: toMessage(error),
      });
    },
  });
  const removeMapping = useMutation({
    mutationFn: removeMqttMapping,
    onSettled: refresh,

    /** Says it is gone. */
    onSuccess: () => {
      toast.success({ title: t('brokers.mqtt.mappingRemoved', 'Mapping removed') });
    },

    /**
     * Says why it is not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.mqtt.removeMappingFailed', 'Couldn’t remove the mapping'),
        message: toMessage(error),
      });
    },
  });

  const found = status.data;
  const vendorNames = new Map([...vendors].map(([id, vendor]) => [id, vendor.name]));

  return (
    <BrokerPage
      broker="mqtt"
      isPending={status.isPending}
      error={status.error}
      title={t('brokers.mqtt.title', 'MQTT')}
      description={t(
        'brokers.mqtt.description',
        "The house's MQTT broker: every MQTT device and program of the house meets on it.",
      )}
      brokerState={found?.state}
      facts={
        found === undefined ? undefined : (
          <HeroFact icon="network">
            {t('brokers.mqtt.tcpPort', 'TCP {{port}}', { port: found.port })}
          </HeroFact>
        )
      }
      actions={
        canConfigure && found !== undefined ? (
          <>
            {found.state === 'running' ? (
              <Button
                onClick={() => {
                  setIsAddingClient(true);
                }}
              >
                <AppIcon id="plus" size={15} />
                {t('brokers.mqtt.addClientButton', 'Add client')}
              </Button>
            ) : null}
            <RestartBroker
              name={t('brokers.mqtt.title', 'MQTT')}
              line={t(
                'brokers.mqtt.restartLine',
                'Its clients are disconnected for a moment, and connect again.',
              )}
              restart={restartMqtt}
            />
            <BrokerSettingsButton
              label={t('brokers.mqtt.settings', 'Settings')}
              onOpen={() => {
                setIsConfiguring(true);
              }}
            />
          </>
        ) : undefined
      }
      tabs={{
        value: tab,
        onChange: setTab,
        items: [
          { id: 'overview', label: t('brokers.mqtt.overview', 'Overview') },
          {
            id: 'devices',
            label: t('brokers.mqtt.devices', 'Devices'),
            count: devices.data?.filter((device) => !device.isRemoved).length,
          },
          {
            id: 'clients',
            label: t('brokers.mqtt.clients', 'Clients'),
            count: clients.data?.items.length,
          },
          {
            id: 'mappings',
            label: t('brokers.mqtt.mappings', 'Mappings'),
            count: mappings.data?.length,
          },
          { id: 'topics', label: t('brokers.mqtt.topics', 'Topics') },
        ],
      }}
    >
      {found === undefined ? null : (
        <>
          <BrokerFailedNote
            status={found}
            message={(error) =>
              t('brokers.mqtt.failed', 'The MQTT broker is not listening: {{error}}', {
                error,
              })
            }
          />

          {tab === 'overview' ? (
            <TabPanel idPrefix="mqtt" id="overview">
              <MqttOverview
                status={found}
                onSeeDevices={() => {
                  setTab('devices');
                }}
              />
            </TabPanel>
          ) : null}

          {tab === 'devices' ? (
            <TabPanel idPrefix="mqtt" id="devices">
              <Loaded query={devices}>
                {(heard) => (
                  <MqttDevices
                    devices={heard}
                    vendorNames={vendorNames}
                    isRestoring={restore.isPending}
                    {...(canWrite
                      ? {
                          /**
                           * Adds a device back into the house.
                           *
                           * @param deviceKey - The device.
                           */
                          onRestore: (deviceKey: string) => {
                            restore.mutate(deviceKey);
                          },
                        }
                      : {})}
                  />
                )}
              </Loaded>
            </TabPanel>
          ) : null}

          {tab === 'clients' ? (
            <TabPanel idPrefix="mqtt" id="clients">
              <Loaded query={clients}>
                {(list) => (
                  <MqttClients
                    items={list.items}
                    anonymous={list.anonymous}
                    {...(canConfigure
                      ? {
                          /**
                           * Removes a device's client.
                           *
                           * @param username - Which.
                           */
                          onRemove: (username: string) => {
                            removeClient.mutate(username);
                          },
                        }
                      : {})}
                  />
                )}
              </Loaded>
            </TabPanel>
          ) : null}

          {tab === 'mappings' ? (
            <TabPanel idPrefix="mqtt" id="mappings">
              <div className="flex flex-col gap-3.5">
                {canWrite ? (
                  <Button
                    variant="ghost"
                    className="self-end"
                    onClick={() => {
                      setIsMapping(true);
                    }}
                  >
                    <AppIcon id="plus" size={15} />
                    {t('brokers.mqtt.mapTopic', 'Map a topic')}
                  </Button>
                ) : null}
                <Loaded query={mappings}>
                  {(list) => (
                    <MqttMappings
                      mappings={list}
                      {...(canDelete
                        ? {
                            /**
                             * Removes a mapping and its device.
                             *
                             * @param id - Which.
                             */
                            onRemove: (id: string) => {
                              removeMapping.mutate(id);
                            },
                          }
                        : {})}
                    />
                  )}
                </Loaded>
              </div>
            </TabPanel>
          ) : null}

          {tab === 'topics' ? (
            <TabPanel idPrefix="mqtt" id="topics">
              <MqttTopics />
            </TabPanel>
          ) : null}

          {canConfigure ? (
            <MqttSettingsDialog
              key={String(isConfiguring)}
              isOpen={isConfiguring}
              saved={found.settings}
              onClose={() => {
                setIsConfiguring(false);
              }}
            />
          ) : null}
          {canConfigure ? (
            <AddClientDialog
              isOpen={isAddingClient}
              port={found.port}
              onClose={() => {
                setIsAddingClient(false);
              }}
              onAdded={refresh}
            />
          ) : null}
          {canWrite ? (
            <MapTopicDialog
              isOpen={isMapping}
              onClose={() => {
                setIsMapping(false);
              }}
              onSaved={refresh}
            />
          ) : null}
        </>
      )}
    </BrokerPage>
  );
}
