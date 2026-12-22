/**
 * The brokers' steps in the Add device wizard (ROOT PLAN_INTEGRATIONS_V2.md §5.9): each broker's
 * own steps reach Details, and Add device saves the broker's way, against a mocked API.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  BluetoothNearby,
  IntegrationKind,
  IntegrationVendorView,
  MatterCommissioning,
  SerialPort,
} from '@nebulahome/contracts';

import { createDevice, fetchDevices, fetchVendors, updateDevice } from '@/library/api';
import { addBluetoothDevice, fetchBluetoothNearby } from '@/library/bluetooth-api';
import { commissionMatter, fetchMatterStatus } from '@/library/brokers-api';
import { fetchInfraredBlasters, saveInfraredRemote } from '@/library/infrared-api';
import { fetchModbusTemplates, saveModbusDevice } from '@/library/modbus-api';
import { fetchSerialPorts } from '@/library/serial-api';
import { AddDeviceWizard } from '@/routes/library/add-device/add-device-wizard';
import type { BrokerOpening } from '@/routes/library/add-device/kinds/broker/props';
import { aConnection, aDevice, aVendor } from '@/testing/fixtures';
import { MATTER_SAMPLE_STATUS, matterNewDeviceSample } from '@/testing/matter-samples';

vi.mock('@/library/api', async (original) => ({
  ...(await original<object>()),
  fetchDevices: vi.fn(() => Promise.resolve([])),
  fetchVendors: vi.fn(() => Promise.resolve([])),
  fetchAreas: vi.fn(() => Promise.resolve([])),
  fetchTags: vi.fn(() => Promise.resolve([])),
  fetchIcons: vi.fn(() => Promise.resolve({ items: [], total: 0 })),
  updateDevice: vi.fn(),
  createDevice: vi.fn(),
}));
vi.mock('@/library/brokers-api', async (original) => ({
  ...(await original<object>()),
  fetchMatterStatus: vi.fn(),
  commissionMatter: vi.fn(),
  cancelMatter: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/library/links-api', async (original) => ({
  ...(await original<object>()),
  fetchSuggestionOfDevice: vi.fn(() => Promise.resolve(null)),
}));
vi.mock('@/library/bluetooth-api', async (original) => ({
  ...(await original<object>()),
  fetchBluetoothNearby: vi.fn(),
  addBluetoothDevice: vi.fn(),
  leaseBluetoothNearby: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/library/modbus-api', async (original) => ({
  ...(await original<object>()),
  fetchModbusTemplates: vi.fn(),
  identifyModbus: vi.fn(() => new Promise(() => undefined)),
  saveModbusDevice: vi.fn(),
}));
vi.mock('@/library/infrared-api', async (original) => ({
  ...(await original<object>()),
  fetchInfraredBlasters: vi.fn(),
  saveInfraredRemote: vi.fn(),
}));
vi.mock('@/library/serial-api', async (original) => ({
  ...(await original<object>()),
  fetchSerialPorts: vi.fn(),
}));

/**
 * A vendor whose devices are reached through a broker.
 *
 * @param id - The vendor.
 * @param broker - The broker.
 * @param drivers - Its drivers.
 * @returns The vendor.
 */
function brokerVendor(
  id: string,
  broker: 'matter' | 'bluetooth' | 'modbus' | 'infrared' | 'serial',
  drivers: IntegrationKind[] = [],
): IntegrationVendorView {
  return aVendor({
    id,
    name: id,
    drivers,
    connections: [
      aConnection({
        id: broker,
        kind: 'broker',
        broker,
        fields: [],
        driverIds: drivers.map((driver) => driver.driverId),
      }),
    ],
  });
}

/**
 * Draws the wizard: from a broker's page, or from a vendor's.
 *
 * @param opening - The broker page's opening, or the vendor.
 * @param onClose - Called when it shuts.
 */
function renderWizard(
  opening: BrokerOpening | IntegrationVendorView,
  onClose: () => void = vi.fn(),
): void {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        {'broker' in opening ? (
          <AddDeviceWizard vendor={null} broker={opening} canCreateTags={false} onClose={onClose} />
        ) : (
          <AddDeviceWizard vendor={opening} canCreateTags={false} onClose={onClose} />
        )}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * Names the device on Details and adds it.
 *
 * @param name - The name.
 */
async function nameAndAdd(name: string): Promise<void> {
  fireEvent.change(await screen.findByLabelText(/^Name/u), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: /Add device/u }));
}

beforeEach(() => {
  vi.mocked(updateDevice).mockReset().mockResolvedValue(aDevice());
  vi.mocked(createDevice).mockReset().mockResolvedValue(aDevice());
  vi.mocked(fetchDevices).mockResolvedValue([]);
  vi.mocked(fetchVendors).mockResolvedValue([]);
});

describe('the brokers in the Add device wizard', () => {
  it('Matter: pairs the code, then names the device it added', async () => {
    const done: MatterCommissioning = {
      ...matterNewDeviceSample(),
      id: 'job-1',
      mode: 'shared',
      state: 'succeeded',
      deviceId: 'matter-1f',
    };

    vi.mocked(fetchMatterStatus).mockResolvedValue({
      ...MATTER_SAMPLE_STATUS,
      commissioning: null,
    });
    vi.mocked(commissionMatter).mockImplementation(() => {
      vi.mocked(fetchMatterStatus).mockResolvedValue({
        ...MATTER_SAMPLE_STATUS,
        commissioning: done,
      });

      return Promise.resolve(done);
    });
    vi.mocked(fetchDevices).mockResolvedValue([
      aDevice({
        id: 'matter-1f',
        vendorId: 'matter',
        kind: 'matter/generic',
        connectionId: 'matter',
      }),
    ]);
    vi.mocked(fetchVendors).mockResolvedValue([brokerVendor('matter', 'matter')]);
    const onClose = vi.fn();

    renderWizard({ broker: 'matter' }, onClose);

    expect(screen.getByRole('dialog', { name: 'Add a device' })).toBeTruthy();
    fireEvent.change(await screen.findByLabelText('Setup code'), {
      target: { value: '3497-011-2332' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Pair/u }));
    await nameAndAdd('Desk lamp');

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(commissionMatter).toHaveBeenCalledWith('34970112332', 'shared');
    expect(updateDevice).toHaveBeenCalledWith(
      'matter-1f',
      expect.objectContaining({ name: 'Desk lamp' }),
    );
  });

  it('Bluetooth: adds the device picked nearby, then names it', async () => {
    const bot: BluetoothNearby = {
      address: 'E2:4A:9C:11:07:3B',
      addressType: 'random',
      isPrivate: false,
      name: 'WoHand',
      maker: null,
      companyId: null,
      serviceUuids: [],
      rssi: -61,
      heardBy: [
        {
          scannerId: 'local',
          scannerName: 'Kitchen plug',
          rssi: -61,
          at: new Date('2026-12-05T10:00:00.000Z'),
        },
      ],
      lastHeardAt: new Date('2026-12-05T10:00:00.000Z'),
      claims: [
        { vendorId: 'switchbot', vendorName: 'SwitchBot', kind: 'switchbot/bot', model: 'Bot' },
      ],
      deviceId: null,
      isIgnored: false,
      manufacturerData: {},
      serviceData: {},
    };

    vi.mocked(fetchBluetoothNearby).mockResolvedValue([bot]);
    vi.mocked(addBluetoothDevice).mockResolvedValue('switchbot-bot');
    vi.mocked(fetchDevices).mockResolvedValue([
      aDevice({
        id: 'switchbot-bot',
        vendorId: 'switchbot',
        kind: 'switchbot/bot',
        connectionId: 'bluetooth',
      }),
    ]);
    vi.mocked(fetchVendors).mockResolvedValue([brokerVendor('switchbot', 'bluetooth')]);

    renderWizard({ broker: 'bluetooth', address: bot.address });

    expect(await screen.findByText('Bot')).toBeTruthy();
    expect(screen.getByText('Heard by Kitchen plug.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));
    await nameAndAdd('Kettle bot');

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith(
        'switchbot-bot',
        expect.objectContaining({ name: 'Kettle bot' }),
      );
    });
    expect(addBluetoothDevice).toHaveBeenCalledWith(bot.address, 'switchbot/bot');
  });

  it('Modbus: takes the address and template, then saves the device under the name given', async () => {
    vi.mocked(fetchModbusTemplates).mockResolvedValue([
      {
        id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e01',
        vendorId: null,
        vendorName: null,
        document: { name: 'Garage relays' },
      },
    ] as unknown as Awaited<ReturnType<typeof fetchModbusTemplates>>);
    vi.mocked(saveModbusDevice).mockResolvedValue({
      id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e02',
      deviceId: 'modbus-garage-relays',
    } as unknown as Awaited<ReturnType<typeof saveModbusDevice>>);
    vi.mocked(fetchVendors).mockResolvedValue([brokerVendor('modbus', 'modbus')]);

    renderWizard({ broker: 'modbus' });

    fireEvent.change(screen.getByLabelText('Address'), { target: { value: '192.168.1.60' } });
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: /Continue/u }).disabled).toBe(
        false,
      );
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));
    await nameAndAdd('Garage relays');

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith('modbus-garage-relays', expect.anything());
    });
    expect(saveModbusDevice).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Garage relays',
        host: '192.168.1.60',
        port: 502,
        unitId: 1,
        template: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e01',
      }),
    );
  });

  it('Infrared: blaster, type and buttons, then makes the remote under the name given', async () => {
    vi.mocked(fetchInfraredBlasters).mockResolvedValue([
      {
        deviceId: 'broadlink-rm4',
        name: 'Living room RM4 pro',
        vendorName: 'Broadlink',
        areaId: null,
        isOnline: true,
        signals: ['ir'],
      },
    ] as unknown as Awaited<ReturnType<typeof fetchInfraredBlasters>>);
    vi.mocked(saveInfraredRemote).mockResolvedValue({
      id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e03',
      deviceId: 'infrared-living-room-tv',
    } as unknown as Awaited<ReturnType<typeof saveInfraredRemote>>);
    vi.mocked(fetchVendors).mockResolvedValue([brokerVendor('infrared', 'infrared')]);

    renderWizard({ broker: 'infrared' });

    expect(await screen.findByText('Living room RM4 pro')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));
    expect(screen.getByText('Through Living room RM4 pro')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: /Continue/u }).disabled).toBe(
        false,
      );
    });
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));
    await nameAndAdd('Living room TV');

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith('infrared-living-room-tv', expect.anything());
    });
    expect(saveInfraredRemote).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Living room TV', kind: 'tv', blasterId: 'broadlink-rm4' }),
    );
  });

  it('Serial: picks the port, then adds the device on it with the name given', async () => {
    const port = {
      id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e04',
      kind: 'usb',
      name: 'VE.Direct cable',
      path: '/dev/serial/by-id/usb-victron',
      devicePath: '/dev/ttyUSB0',
      usb: null,
      network: null,
      holder: null,
      line: null,
      isConnected: true,
      isIgnored: false,
      claims: [],
      lastSeenAt: null,
    } as unknown as SerialPort;
    const victron = brokerVendor('victron', 'serial', [
      {
        id: 'victron/vedirect',
        vendorId: 'victron',
        driverId: 'vedirect',
        name: 'VE.Direct',
        transport: 'victron/serial',
        models: ['SmartShunt 500A'],
        options: { constants: {}, fields: [] },
        serial: { baudRate: 19_200, dataBits: 8, parity: 'none', stopBits: 1, flowControl: 'none' },
      },
    ]);

    vi.mocked(fetchSerialPorts).mockResolvedValue([port]);

    renderWizard(victron);

    fireEvent.click(await screen.findByRole('combobox', { name: /^Port/u }));
    fireEvent.click(await screen.findByRole('option', { name: 'VE.Direct cable' }));
    fireEvent.click(screen.getByRole('button', { name: /Continue/u }));
    await nameAndAdd('Battery shunt');

    await waitFor(() => {
      expect(createDevice).toHaveBeenCalledWith(
        expect.objectContaining({
          vendorId: 'victron',
          connectionId: 'serial',
          model: 'SmartShunt 500A',
          name: 'Battery shunt',
        }),
      );
    });
    expect(vi.mocked(createDevice).mock.calls[0]?.[0].values['serial']).toMatchObject({
      portId: port.id,
    });
  });

  it('MQTT: says where its devices come from, and closes', () => {
    const onClose = vi.fn();

    renderWizard(
      aVendor({
        id: 'tasmota',
        name: 'Tasmota',
        connections: [aConnection({ id: 'mqtt', kind: 'broker', broker: 'mqtt', fields: [] })],
      }),
      onClose,
    );

    expect(screen.getByText(/added by themselves once they publish/u)).toBeTruthy();
    // The step's own Close, beside the dialog's.
    const [, close] = screen.getAllByRole('button', { name: /Close/u });

    if (close !== undefined) {
      fireEvent.click(close);
    }

    expect(onClose).toHaveBeenCalled();
  });
});
