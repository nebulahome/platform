/**
 * Changing a device's connection (ROOT PLAN_INTEGRATIONS_V2.md D13): saved when the same hardware
 * answers, refused under the field when another device does.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SetupField } from '@nebulahome/contracts';

import { beginConnectionEdit } from '@/library/api';
import { aConnection, aDevice, aVendor } from '@/testing/fixtures';

import { EditConnectionDialog } from './edit-connection-dialog';

vi.mock('@/library/api', async (original) => ({
  ...(await original<object>()),
  fetchDiscovered: vi.fn(() => Promise.resolve([])),
  fetchIcons: vi.fn(() => Promise.resolve({ items: [], total: 0 })),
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

/** Draws the dialog for the coffee machine. */
function renderDialog(): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <EditConnectionDialog
          device={DEVICE}
          vendor={aVendor({ connections: [CONNECTION] })}
          connection={CONNECTION}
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
});
