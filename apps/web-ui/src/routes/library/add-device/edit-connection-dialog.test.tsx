/**
 * Changing a device's connection (ROOT PLAN_INTEGRATIONS_V2.md D13): saved when the same hardware
 * answers, refused under the field when another device does.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectionView, DeviceView, SetupField } from '@nebulahome/contracts';

import { beginConnectionEdit, fetchAreas } from '@/library/api';
import { aConnection, aDevice, anArea, aVendor } from '@/testing/fixtures';

import { EditConnectionDialog } from './edit-connection-dialog';

vi.mock('@/library/api', async (original) => ({
  ...(await original<object>()),
  fetchDiscovered: vi.fn(() => Promise.resolve([])),
  fetchIcons: vi.fn(() => Promise.resolve({ items: [], total: 0 })),
  fetchAreas: vi.fn(() => Promise.resolve([])),
  beginConnectionEdit: vi.fn(),
  cancelPairing: vi.fn(() => Promise.resolve()),
}));

/** The address and the password. */
const FIELDS: SetupField[] = [
  { key: 'host', use: 'host', type: 'text', label: 'Address', isRequired: true, maxLength: 255 },
  {
    key: 'password',
    use: 'password',
    type: 'secret',
    label: 'Password',
    isRequired: false,
    maxLength: 512,
  },
];
const CONNECTION = aConnection({ fields: FIELDS });
const DEVICE = aDevice({
  id: 'shelly-coffee',
  name: 'Coffee machine',
  connectionId: 'lan',
  transportConfig: { host: '192.168.1.61', password: '' },
});

/**
 * Draws the dialog.
 *
 * @param device - The device; the coffee machine unless said.
 * @param connection - What reaches it.
 * @param vendor - What differs in its vendor.
 */
function renderDialog(
  device: DeviceView = DEVICE,
  connection: ConnectionView = CONNECTION,
  vendor: Parameters<typeof aVendor>[0] = {},
): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <EditConnectionDialog
          device={device}
          vendor={aVendor({ connections: [connection], ...vendor })}
          connection={connection}
          onClose={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * Types a new address and saves.
 *
 * @param address - The new address.
 */
function moveTo(address: string): void {
  fireEvent.change(screen.getByRole('combobox', { name: /Address/u }), {
    target: { value: address },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
}

beforeEach(() => {
  vi.mocked(beginConnectionEdit).mockReset();
});

describe('changing a connection', () => {
  it('saves it once the same device answers at the new address', async () => {
    vi.mocked(beginConnectionEdit).mockResolvedValue({
      kind: 'connected',
      result: { type: 'updated', deviceId: 'shelly-coffee', values: {} },
    });
    renderDialog();

    moveTo('192.168.1.75');

    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(beginConnectionEdit).toHaveBeenCalledWith(
      'shelly-coffee',
      expect.objectContaining({ host: '192.168.1.75' }),
    );
  });

  it('refuses an address where another device answers, under the field, and changes nothing', async () => {
    vi.mocked(beginConnectionEdit).mockResolvedValue({
      kind: 'failed',
      message: 'This address is another device (H&T Gen3).',
      field: 'host',
      canAddAnyway: false,
    });
    renderDialog();

    moveTo('192.168.1.52');

    expect(await screen.findByText('This address is another device (H&T Gen3).')).toBeTruthy();
    expect(screen.getByText('Coffee machine stays at 192.168.1.61.')).toBeTruthy();
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('keeps a weather place where it is, when that is not the house', async () => {
    vi.mocked(fetchAreas).mockResolvedValue([
      anArea('home', 'house', null, { latitude: 45.4642, longitude: 9.19 }),
    ]);
    renderDialog(
      aDevice({ connectionId: 'place', transportConfig: { latitude: 41.9, longitude: 12.5 } }),
      aConnection({
        id: 'place',
        kind: 'service',
        fields: [
          {
            key: 'latitude',
            use: 'latitude',
            type: 'number',
            isInteger: false,
            label: 'Latitude',
            isRequired: true,
          },
          {
            key: 'longitude',
            use: 'longitude',
            type: 'number',
            isInteger: false,
            label: 'Longitude',
            isRequired: true,
          },
        ],
      }),
    );

    expect(
      (await screen.findByRole('radio', { name: /Another location/u })).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
    expect(screen.getByLabelText<HTMLInputElement>('Latitude').value).toBe('41.9');
    expect(screen.getByLabelText<HTMLInputElement>('Longitude').value).toBe('12.5');
  });

  it('does not offer to take a password from an account, which only adding does', () => {
    renderDialog(
      DEVICE,
      aConnection({
        fields: FIELDS.map((field) =>
          field.key === 'password' ? { ...field, fromAccount: true } : field,
        ),
      }),
      {
        accounts: [
          {
            vendorId: 'shelly',
            id: 'bobby',
            label: 'bobby@casa.lan',
            status: 'connected',
            lastError: null,
            connectedAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      },
    );

    expect(screen.queryByRole('radio', { name: /From my/u })).toBeNull();
    expect(screen.getByLabelText('Password')).toBeTruthy();
  });
});
