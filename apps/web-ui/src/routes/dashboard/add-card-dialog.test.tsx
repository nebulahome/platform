/**
 * The Add card picker's integration cards: offered only when the house has a device they work
 * with, and one quiet note when some are left out for that.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CardView, DeviceView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import type * as PackagesApi from '@/extensions/api';
import { fetchPackages } from '@/extensions/api';
import type * as LibraryApi from '@/library/api';
import { fetchDevices, fetchVendors } from '@/library/api';
import { sampleDashboardData } from '@/routes/dashboard/card-samples';
import { aDevice, aVendor } from '@/testing/fixtures';

import { AddCardDialog } from './add-card-dialog';

vi.mock('@/extensions/api', async (original) => ({
  ...(await original<typeof PackagesApi>()),
  fetchPackages: vi.fn(),
}));
vi.mock('@/library/api', async (original) => ({
  ...(await original<typeof LibraryApi>()),
  fetchVendors: vi.fn(),
  fetchDevices: vi.fn(),
}));

/**
 * A card of Acme's that asks for one of its devices of a driver.
 *
 * @param id - The card's id.
 * @param name - Its name.
 * @param driver - The driver its device option asks for.
 * @returns The card.
 */
function acmeCard(id: string, name: string, driver: string): CardView {
  return {
    id,
    name,
    description: null,
    icon: 'plug',
    sizes: ['small', 'wide'],
    padding: 'default',
    options: [
      { key: 'device', type: 'device', label: 'Plug', isRequired: true, drivers: [driver] },
    ],
    preview: null,
  };
}

/** Acme, with its plug's card and its bulb's. */
const ACME = aVendor({
  id: 'acme',
  name: 'Acme',
  cards: [acmeCard('duo', 'Acme Duo', 'duo'), acmeCard('bulb', 'Acme Bulb', 'bulb')],
});

/**
 * Opens the picker over the devices given.
 *
 * @param devices - The house's devices.
 */
function renderPicker(devices: DeviceView[]): void {
  vi.mocked(fetchDevices).mockResolvedValue(devices);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AddCardDialog
          isOpen
          targetName="Home"
          isInGroup={false}
          data={sampleDashboardData()}
          scenes={[]}
          onClose={vi.fn()}
          onAdd={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(fetchPackages).mockResolvedValue([]);
  vi.mocked(fetchVendors).mockResolvedValue([ACME]);
  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia Carli',
      role: 'member',
      permissions: [{ key: 'integration:read', scope: '*', effect: 'allow' }],
      avatarUrl: null,
      locale: 'en',
      houseLocale: 'en',
      timezone: 'Europe/Rome',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
    },
  });
});

describe('AddCardDialog', () => {
  it('offers an integration card for the devices it works with, and says why another is left out', async () => {
    renderPicker([
      aDevice({ id: 'studio-plug', vendorId: 'acme', driverId: 'duo' }),
      aDevice({ id: 'kitchen-plug', vendorId: 'acme', driverId: 'duo' }),
      // Another vendor's device of the same driver id is not Acme's.
      aDevice({ id: 'other-bulb', vendorId: 'beta', driverId: 'bulb' }),
    ]);

    fireEvent.click(await screen.findByRole('button', { name: /From integrations/u }));

    expect(screen.getByText('Acme Duo')).toBeTruthy();
    expect(screen.getByText('From Acme · for 2 of your devices')).toBeTruthy();
    expect(screen.queryByText('Acme Bulb')).toBeNull();
    expect(
      screen.getByText(
        'An integration card appears here only when the house has a device it works with.',
      ),
    ).toBeTruthy();
  });

  it('offers no integration card when the house has none of its devices', async () => {
    renderPicker([aDevice()]);

    expect(
      await screen.findByText(
        'An integration card appears here only when the house has a device it works with.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Acme Duo')).toBeNull();
    expect(screen.queryByRole('button', { name: /From integrations/u })).toBeNull();
  });
});
