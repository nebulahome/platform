/**
 * What the brokers' pages, an integration's Found tab and the dialogs around them say before they
 * know, and when they cannot (RULES.md 15.8). Each holds back, or refuses, the one answer it used
 * to do without.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BluetoothBrokerPage } from '@/routes/library/broker-bluetooth-page';
import { InfraredBrokerPage } from '@/routes/library/broker-infrared-page';
import { MatterSettingsDialog } from '@/routes/library/broker-matter/matter-settings-dialog';
import { ModbusBrokerPage } from '@/routes/library/broker-modbus-page';
import { MqttTopics } from '@/routes/library/broker-mqtt/mqtt-topics';
import { ThreadSetupDialog } from '@/routes/library/broker-thread/thread-dialogs';
import { ThreadBrokerPage } from '@/routes/library/broker-thread-page';
import { DeviceRemovalDialog } from '@/routes/library/device-removal';
import { VendorPage } from '@/routes/library/vendor-page';
import { BLUETOOTH_SAMPLE_STATUS } from '@/testing/bluetooth-samples';
import { aVendor } from '@/testing/fixtures';
import { renderHeld } from '@/testing/held-house';
import { INFRARED_SAMPLE_STATUS } from '@/testing/infrared-samples';
import { MODBUS_SAMPLE_DEVICES, MODBUS_SAMPLE_STATUS } from '@/testing/modbus-samples';
import { THREAD_SAMPLE_BEFORE, THREAD_SAMPLE_STATUS } from '@/testing/thread-samples';

/** What the house says of a role that may not. */
const REFUSED = 'You are not allowed to do that';

/** A house whose Modbus client runs, with no list of its own. */
const MODBUS = { '/brokers/modbus': MODBUS_SAMPLE_STATUS };

/** What removing the garage relay would do. */
const REMOVAL = {
  devices: [
    { id: 'shelly-garage', name: 'Garage relay', model: null, parentId: null, entities: 3 },
  ],
  usedBy: { automations: [], scenes: [], dashboards: [], aliases: [] },
  blockedBy: { aliases: [] },
};

/**
 * Draws the question removing the garage relay asks.
 *
 * @param options - What the house holds back, refuses or gives.
 * @returns The button that removes it.
 */
async function askRemoval(options: Parameters<typeof renderHeld>[1]): Promise<HTMLButtonElement> {
  renderHeld(
    <DeviceRemovalDialog
      device={{ id: 'shelly-garage', name: 'Garage relay' }}
      isBusy={false}
      onCancel={vi.fn()}
      onConfirm={vi.fn()}
    />,
    options,
  );

  return within(
    await screen.findByRole('dialog', { name: 'Remove Garage relay?' }),
  ).getByRole<HTMLButtonElement>('button', { name: 'Remove' });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a broker, before its lists are here', () => {
  it('Thread does not say that no device is on the network', async () => {
    renderHeld(<ThreadBrokerPage />, {
      holds: ['/brokers/thread/devices', '/brokers/thread/border-routers'],
      gives: { '/brokers/thread': THREAD_SAMPLE_STATUS },
      at: '/brokers/thread?tab=devices',
    });

    expect(await screen.findByRole('tab', { name: 'Border routers' })).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText(/No device on the network yet/u)).toBeNull();
  });

  it('Thread’s Overview does not wait for the border routers, which are slow to answer', async () => {
    renderHeld(<ThreadBrokerPage />, {
      holds: ['/brokers/thread/devices', '/brokers/thread/border-routers'],
      gives: { '/brokers/thread': THREAD_SAMPLE_STATUS },
    });

    expect(await screen.findByText('Credentials')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('Thread not set up waits for nothing', async () => {
    renderHeld(<ThreadBrokerPage />, { gives: { '/brokers/thread': THREAD_SAMPLE_BEFORE } });

    expect(await screen.findByText('Thread needs a radio')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('Modbus waits once on Overview, and counts nothing on its tabs', async () => {
    renderHeld(<ModbusBrokerPage />, { holds: ['/brokers/modbus/devices'], gives: MODBUS });

    expect(await screen.findByRole('button', { name: 'Add device' })).toBeTruthy();
    // The other lists are here, and say so; this one's tab says nothing yet.
    expect(await screen.findByRole('tab', { name: /Templates.*0/u })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Devices' })).toBeTruthy();
    expect(screen.getAllByText('Loading…')).toHaveLength(1);
    expect(screen.queryByText(/No Modbus device yet/u)).toBeNull();
  });

  it('Bluetooth’s Nearby keeps its search, and does not say that nothing is heard', async () => {
    renderHeld(<BluetoothBrokerPage hasLease={false} />, {
      holds: ['/brokers/bluetooth/nearby'],
      gives: { '/brokers/bluetooth': BLUETOOTH_SAMPLE_STATUS },
      at: '/brokers/bluetooth?tab=nearby',
    });

    expect(await screen.findByPlaceholderText('Search by name, address or maker')).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('Nothing heard yet.')).toBeNull();
    expect(screen.queryByText('0 of 0')).toBeNull();
  });

  it('Infrared does not ask for a blaster it has', async () => {
    renderHeld(<InfraredBrokerPage />, {
      holds: ['/brokers/infrared/blasters'],
      gives: { '/brokers/infrared': INFRARED_SAMPLE_STATUS },
    });

    const add = await screen.findByRole<HTMLButtonElement>('button', { name: 'Add remote' });

    expect(add.disabled).toBe(false);
    expect(screen.queryByText('Add an IR blaster first')).toBeNull();
  });

  it('MQTT’s topics are not counted', () => {
    renderHeld(<MqttTopics />, { holds: ['/brokers/mqtt/topics'] });

    expect(screen.getByRole('heading', { name: 'Topics' })).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText(/Nothing published/u)).toBeNull();
  });
});

describe('a broker’s list that could not be read', () => {
  it('is said by its own tab', async () => {
    renderHeld(<ModbusBrokerPage />, {
      refuses: ['/brokers/modbus/devices'],
      gives: MODBUS,
      at: '/?tab=devices',
    });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText(/No Modbus device yet/u)).toBeNull();
  });

  it('leaves the rest of Overview, and none of what was counted from it', async () => {
    renderHeld(<ModbusBrokerPage />, { refuses: ['/brokers/modbus/devices'], gives: MODBUS });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.getByText('Traffic')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText(/No Modbus device yet/u)).toBeNull();
  });
});

describe('what an integration found', () => {
  const vendor = aVendor();
  const address = {
    at: `/integrations/${vendor.id}?tab=found`,
    route: '/integrations/:vendorId',
    gives: { [`/integrations/vendors/${vendor.id}`]: vendor },
  };

  it('is not nothing before it is read', async () => {
    renderHeld(<VendorPage />, {
      ...address,
      holds: ['/discovery', `/integrations/vendors/${vendor.id}/found`],
    });

    expect(await screen.findByRole('tab', { name: 'Found' })).toBeTruthy();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText('found on your network')).toBeNull();
  });

  it('says why it could not be read', async () => {
    renderHeld(<VendorPage />, {
      ...address,
      refuses: ['/discovery', `/integrations/vendors/${vendor.id}/found`],
    });

    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByText(/Nothing of .* found/u)).toBeNull();
    expect(screen.getByRole('tab', { name: 'Found' })).toBeTruthy();
  });
});

describe('removing a device', () => {
  it('waits to know what goes with it', async () => {
    const remove = await askRemoval({ holds: ['/devices/removal-preview'] });

    expect(remove.disabled).toBe(true);
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByText(/no undo/u)).toBeNull();
  });

  it('says what goes with it, then can be done', async () => {
    const remove = await askRemoval({ gives: { '/devices/removal-preview': REMOVAL } });

    expect(await screen.findByText(/Its 3 entities go with it/u)).toBeTruthy();
    expect(remove.disabled).toBe(false);
  });

  it('can still be done when that could not be read, and says so', async () => {
    const remove = await askRemoval({ refuses: ['/devices/removal-preview'] });

    expect(await screen.findByText('What it takes with it could not be read.')).toBeTruthy();
    expect(remove.disabled).toBe(false);
    expect(screen.queryByText(/no undo/u)).toBeNull();
  });
});

describe('a dialog, before what it asks from is here', () => {
  it('Thread’s setup does not say that there is no port', async () => {
    renderHeld(<ThreadSetupDialog status={THREAD_SAMPLE_BEFORE} onClose={vi.fn()} />, {
      holds: ['/brokers/thread/radios'],
    });

    expect(await screen.findByText('Loading…')).toBeTruthy();
    expect(screen.queryByText(/No free serial port/u)).toBeNull();
    // A border router elsewhere needs no port of this server.
    expect(screen.getByText('Use an external border router')).toBeTruthy();
  });

  it('Matter’s settings do not show an empty form over a network that is stored', async () => {
    renderHeld(<MatterSettingsDialog onClose={vi.fn()} />, {
      holds: ['/brokers/matter/networks'],
    });

    expect(await screen.findByText('Loading…')).toBeTruthy();
    expect(screen.queryByLabelText('Network name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('Add a remote does not ask for a blaster before the blasters are read', async () => {
    renderHeld(<InfraredBrokerPage />, {
      holds: ['/brokers/infrared/blasters'],
      gives: { '/brokers/infrared': INFRARED_SAMPLE_STATUS },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Add remote' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add a remote' });

    expect(within(dialog).getByText('Loading…')).toBeTruthy();
    expect(within(dialog).queryByText('Add an IR blaster first')).toBeNull();
  });
});

describe('typing what MQTT’s topics start with', () => {
  it('keeps the field and the topics there are, while the others are read', async () => {
    const { cache } = renderHeld(<MqttTopics />, {
      gives: {
        '/brokers/mqtt/topics': {
          items: [
            {
              topic: 'tele/plug/STATE',
              payload: '{}',
              size: 2,
              isRetained: false,
              count: 2,
              updatedAt: new Date('2026-12-22T10:00:00Z'),
            },
          ],
          total: 1,
        },
      },
    });

    expect(await screen.findByText('tele/plug/STATE')).toBeTruthy();

    const field = screen.getByLabelText('Starting with');

    fireEvent.change(field, { target: { value: 'tele/' } });
    expect(cache.isFetching()).toBe(1);
    expect(screen.getByText('tele/plug/STATE')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.getByLabelText('Starting with')).toBe(field);
    await waitFor(() => {
      expect(cache.isFetching()).toBe(0);
    });
  });
});

describe('the devices of a broker', () => {
  it('are drawn once they are read', async () => {
    renderHeld(<ModbusBrokerPage />, {
      gives: { ...MODBUS, '/brokers/modbus/devices': { items: MODBUS_SAMPLE_DEVICES } },
      at: '/?tab=devices',
    });

    expect((await screen.findAllByText(MODBUS_SAMPLE_DEVICES[0]?.name ?? '')).length).toBe(1);
    expect(screen.queryByText('Loading…')).toBeNull();
  });
});
