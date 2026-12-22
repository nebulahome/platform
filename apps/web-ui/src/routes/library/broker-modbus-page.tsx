/**
 * The house's Modbus broker: the hub's Modbus TCP client, the gateways and devices it reads, the
 * network search, and the templates that say what a device's registers mean.
 *
 * As the board draws a detail page: the way back, the mark, the name and its line, the state and
 * `Modbus TCP`, **Add device** and **Settings** at the top right, then the tabs. Overview is the
 * health strip and the gateways with their devices; Devices every device in a table; Discovery how
 * the network search went and what it found; Templates the owner's and the integrations'. The
 * template editor is a page of its own (`broker-modbus/template-editor`).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type {
  ModbusDevice,
  ModbusFound,
  ModbusTemplate,
  ModbusTemplateRecord,
} from '@nebulahome/contracts';
import { AppIcon, Button, HeroFact, Modal, TabPanel, toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Loaded } from '@/components/loaded';
import { toMessage } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';
import { useTab } from '@/lib/use-tab';
import { fetchDevices, LIBRARY_QUERY_KEYS } from '@/library/api';
import { BROKER_FALLBACK_MS, BROKER_QUERY_KEYS, BROKER_REFRESH_MS } from '@/library/brokers-api';
import {
  fetchModbusDevices,
  fetchModbusFound,
  fetchModbusStatus,
  fetchModbusTemplates,
  ignoreModbus,
  MODBUS_QUERY_KEYS,
  removeModbusDevice,
  removeModbusTemplate,
  saveModbusTemplate,
  searchModbus,
} from '@/library/modbus-api';
import { AddDeviceWizard } from '@/routes/library/add-device/add-device-wizard';
import { ModbusDevices } from '@/routes/library/broker-modbus/modbus-devices';
import { ModbusDiscovery } from '@/routes/library/broker-modbus/modbus-discovery';
import { ModbusOverview } from '@/routes/library/broker-modbus/modbus-overview';
import { ModbusSettingsDialog } from '@/routes/library/broker-modbus/modbus-settings-dialog';
import { ModbusTemplates } from '@/routes/library/broker-modbus/modbus-templates';
import { BrokerFailedNote, BrokerPage, BrokerSettingsButton } from '@/routes/library/broker-page';
import { TabReads } from '@/routes/library/broker-parts';
import { RemovalBody, useRemovalPreview } from '@/routes/library/device-removal';
import { useVendorsById } from '@/routes/library/transport-marks';
import { useAreas } from '@/routes/library/use-areas';

/** The tabs of the page; the first is the page itself. */
const TABS = ['overview', 'devices', 'discovery', 'templates'] as const;

/** One tab. */
type ModbusTab = (typeof TABS)[number];

/**
 * Renders the Modbus broker's page.
 *
 * @returns The page.
 */
export function ModbusBrokerPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const can = useSession((state) => state.can);
  const canConfigure = can('integration:configure');
  const canWrite = can('device:write');
  const canDelete = can('device:delete');
  const [tab, setTab] = useTab<ModbusTab>(TABS);
  const [isConfiguring, setIsConfiguring] = useState(false);
  const [adding, setAdding] = useState<{ readonly found: ModbusFound | null } | null>(null);
  const [removing, setRemoving] = useState<ModbusDevice | null>(null);
  const vendors = useVendorsById();

  const status = useQuery({
    queryKey: MODBUS_QUERY_KEYS.status,
    refetchInterval: BROKER_REFRESH_MS,
    queryFn: signalled(fetchModbusStatus),
  });
  const devices = useQuery({
    queryKey: MODBUS_QUERY_KEYS.devices,
    refetchInterval: BROKER_REFRESH_MS,
    queryFn: signalled(fetchModbusDevices),
  });
  const templates = useQuery({
    queryKey: MODBUS_QUERY_KEYS.templates,
    queryFn: signalled(fetchModbusTemplates),
  });
  const found = useQuery({
    queryKey: MODBUS_QUERY_KEYS.found,
    refetchInterval: BROKER_FALLBACK_MS,
    queryFn: signalled(fetchModbusFound),
  });
  const houseDevices = useQuery({
    queryKey: LIBRARY_QUERY_KEYS.devices,
    queryFn: signalled(fetchDevices),
  });
  const { roomOf } = useAreas();
  // A device not yet in the house has nothing that reads it.
  const removingId = removing?.deviceId ?? null;
  const asked = removingId === null ? null : [removingId];
  const preview = useRemovalPreview(asked);
  const removal = preview.data;
  const isBlocked = (removal?.blockedBy.aliases.length ?? 0) > 0;

  /** Reads everything the broker touches again. */
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: BROKER_QUERY_KEYS.brokers });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEYS.devices });
  };

  const remove = useMutation({
    /**
     * Removes a device from the house.
     *
     * @param device - Which.
     * @returns Once removed.
     */
    mutationFn: async (device: ModbusDevice) => removeModbusDevice(device.id),
    onSettled: refresh,

    /** Says it is gone. */
    onSuccess: () => {
      toast.success({ title: t('brokers.modbus.removed', 'Device removed') });
      setRemoving(null);
    },

    /**
     * Says why it is not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.modbus.removeFailed', 'Couldn’t remove the device'),
        message: toMessage(error),
      });
    },
  });
  const ignore = useMutation({
    mutationFn: ignoreModbus,
    onSettled: refresh,

    /**
     * Says why it is not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.modbus.ignoreFailed', 'Couldn’t change what is ignored'),
        message: toMessage(error),
      });
    },
  });
  const search = useMutation({
    mutationFn: searchModbus,
    onSettled: refresh,

    /**
     * Says why it is not searching.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.modbus.searchFailed', 'Couldn’t search the network'),
        message: toMessage(error),
      });
    },
  });
  const create = useMutation({
    /**
     * Saves a template as a new one of the owner's.
     *
     * @param document - The template.
     * @returns It, saved.
     */
    mutationFn: async (document: ModbusTemplate) => saveModbusTemplate({ id: undefined, document }),
    onSettled: refresh,

    /**
     * Opens it in the editor.
     *
     * @param saved - The template saved.
     */
    onSuccess: (saved) => {
      void navigate(`/brokers/modbus/templates/${saved.id}`);
    },

    /**
     * Says why it is not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.modbus.createFailed', 'Couldn’t save the template'),
        message: toMessage(error),
      });
    },
  });
  const removeTemplate = useMutation({
    /**
     * Removes one of the owner's templates.
     *
     * @param template - Which.
     * @returns Once removed.
     */
    mutationFn: async (template: ModbusTemplateRecord) => removeModbusTemplate(template.id),
    onSettled: refresh,

    /** Says it is gone. */
    onSuccess: () => {
      toast.success({ title: t('brokers.modbus.templateRemoved', 'Template removed') });
    },

    /**
     * Says why it is not.
     *
     * @param error - What failed.
     */
    onError: (error) => {
      toast.error({
        title: t('brokers.modbus.removeTemplateFailed', 'Couldn’t remove the template'),
        message: toMessage(error),
      });
    },
  });

  const current = status.data;
  const vendorNames = new Map([...vendors].map(([id, vendor]) => [id, vendor.name]));

  /**
   * The room a device of the house is in.
   *
   * @param deviceId - The device, once it is in the house.
   * @returns The room's name, or null.
   */
  const areaOf = (deviceId: string | null): string | null => {
    return roomOf(houseDevices.data?.find((device) => device.id === deviceId)?.areaId ?? null);
  };

  /**
   * Opens the Add device wizard at a server found.
   *
   * @param server - The server.
   */
  const addFound = (server: ModbusFound): void => {
    setAdding({ found: server });
  };

  /**
   * Ignores a server found.
   *
   * @param server - The server.
   */
  const ignoreFound = (server: ModbusFound): void => {
    ignore.mutate({ host: server.host, port: server.port, isIgnored: true });
  };

  return (
    <BrokerPage
      broker="modbus"
      isPending={status.isPending}
      error={status.error}
      title={t('brokers.modbus.title', 'Modbus')}
      description={t(
        'brokers.modbus.description',
        'The house’s Modbus TCP client: every gateway is reached through one connection, whoever’s devices are behind it.',
      )}
      brokerState={current?.state}
      facts={<HeroFact icon="network">{t('brokers.modbus.modbusTcp', 'Modbus TCP')}</HeroFact>}
      actions={
        current === undefined ? undefined : (
          <>
            {canWrite ? (
              <Button
                onClick={() => {
                  setAdding({ found: null });
                }}
              >
                <AppIcon id="plus" size={15} />
                {t('brokers.modbus.addDevice', 'Add device')}
              </Button>
            ) : null}
            {canConfigure ? (
              <BrokerSettingsButton
                label={t('brokers.modbus.settings', 'Settings')}
                onOpen={() => {
                  setIsConfiguring(true);
                }}
              />
            ) : null}
          </>
        )
      }
      tabs={{
        value: tab,
        onChange: setTab,
        items: [
          { id: 'overview', label: t('brokers.modbus.overview', 'Overview') },
          {
            id: 'devices',
            label: t('brokers.modbus.devices', 'Devices'),
            count: devices.data?.length,
          },
          {
            id: 'discovery',
            label: t('brokers.modbus.discovery', 'Discovery'),
            count: found.data?.items.length,
          },
          {
            id: 'templates',
            label: t('brokers.modbus.templates', 'Templates'),
            count: templates.data?.length,
          },
        ],
      }}
    >
      {current === undefined ? null : (
        <>
          <BrokerFailedNote
            status={current}
            message={(error) =>
              t('brokers.modbus.failed', 'The Modbus client is not running: {{error}}', {
                error,
              })
            }
          />

          {tab === 'overview' ? (
            <TabPanel idPrefix="modbus" id="overview">
              <TabReads queries={[devices, found]}>
                <ModbusOverview
                  status={current}
                  devices={devices.data}
                  found={found.data?.items ?? []}
                  areaOf={areaOf}
                  vendorNames={vendorNames}
                  onAdd={canWrite ? addFound : undefined}
                  onIgnore={canWrite ? ignoreFound : undefined}
                />
              </TabReads>
            </TabPanel>
          ) : null}

          {tab === 'devices' ? (
            <TabPanel idPrefix="modbus" id="devices">
              <Loaded query={devices}>
                {(list) => (
                  <ModbusDevices
                    devices={list}
                    areaOf={areaOf}
                    vendorNames={vendorNames}
                    onRemove={canDelete ? setRemoving : undefined}
                  />
                )}
              </Loaded>
            </TabPanel>
          ) : null}

          {tab === 'discovery' ? (
            <TabPanel idPrefix="modbus" id="discovery">
              <TabReads queries={[found, devices]}>
                <ModbusDiscovery
                  status={current}
                  found={found.data?.items}
                  ignored={found.data?.ignored ?? []}
                  devices={devices.data ?? []}
                  isSearching={search.isPending}
                  onSettings={
                    canConfigure
                      ? () => {
                          setIsConfiguring(true);
                        }
                      : undefined
                  }
                  onSearch={
                    canConfigure
                      ? () => {
                          search.mutate();
                        }
                      : undefined
                  }
                  onAdd={canWrite ? addFound : undefined}
                  onIgnore={
                    canWrite
                      ? (host, port, isIgnored) => {
                          ignore.mutate({ host, port, isIgnored });
                        }
                      : undefined
                  }
                  onSeeDevices={() => {
                    setTab('devices');
                  }}
                />
              </TabReads>
            </TabPanel>
          ) : null}

          {tab === 'templates' ? (
            <TabPanel idPrefix="modbus" id="templates">
              <Loaded query={templates}>
                {(list) => (
                  <ModbusTemplates
                    templates={list}
                    onCreate={
                      canWrite
                        ? (document) => {
                            create.mutate(document);
                          }
                        : undefined
                    }
                    onRemove={
                      canWrite
                        ? (template) => {
                            removeTemplate.mutate(template);
                          }
                        : undefined
                    }
                  />
                )}
              </Loaded>
            </TabPanel>
          ) : null}

          {canConfigure ? (
            <ModbusSettingsDialog
              key={String(isConfiguring)}
              isOpen={isConfiguring}
              saved={current.settings}
              lastRun={current.search.lastRun}
              onClose={() => {
                setIsConfiguring(false);
              }}
            />
          ) : null}
          {canWrite && adding !== null ? (
            <AddDeviceWizard
              vendor={null}
              broker={{
                broker: 'modbus',
                ...(adding.found === null ? {} : { found: adding.found }),
              }}
              canCreateTags={can('tag:write')}
              onClose={() => {
                setAdding(null);
                refresh();
              }}
            />
          ) : null}
          <Modal
            isOpen={removing !== null}
            onClose={() => {
              setRemoving(null);
            }}
            size="small"
            title={t('brokers.modbus.removeTitle', 'Remove {{name}}?', {
              name: removing?.name ?? '',
            })}
            description={t(
              'brokers.modbus.removeLine',
              'Its entities leave the house, and the automations that use them stop finding them.',
            )}
            footer={
              <>
                <Button
                  variant="bare"
                  onClick={() => {
                    setRemoving(null);
                  }}
                >
                  {t('common.cancel', 'Cancel')}
                </Button>
                <Button
                  variant="danger"
                  isBusy={remove.isPending}
                  disabled={isBlocked || isWaiting(preview)}
                  onClick={() => {
                    if (removing !== null) {
                      remove.mutate(removing);
                    }
                  }}
                >
                  {t('brokers.modbus.remove', 'Remove')}
                </Button>
              </>
            }
          >
            <RemovalBody removal={removal} preview={preview} asked={asked ?? []} />
          </Modal>
        </>
      )}
    </BrokerPage>
  );
}
