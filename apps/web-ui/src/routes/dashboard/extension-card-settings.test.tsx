/**
 * An integration card's settings: a device option that names no vendor offers only the devices of
 * the card's own integration.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { DashboardCard, DashboardExtensionCard } from '@nebulahome/contracts';

import type * as LibraryApi from '@/library/api';
import { fetchDevices } from '@/library/api';
import { sampleDashboardData } from '@/routes/dashboard/card-samples';
import { aDevice, aVendor } from '@/testing/fixtures';

import { ExtensionCardSettings } from './extension-card-settings';

vi.mock('@/library/api', async (original) => ({
  ...(await original<typeof LibraryApi>()),
  fetchDevices: vi.fn(),
}));

/** Acme's plug card, as a layout keeps it, with no plug chosen yet. */
const CARD: DashboardExtensionCard = {
  id: 'card-1',
  type: 'extension',
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  source: { kind: 'integration', id: 'acme' },
  cardId: 'duo',
  title: null,
  options: {},
};

describe('ExtensionCardSettings', () => {
  it("offers only the card's own integration's devices, and keeps the one chosen", async () => {
    const onChange = vi.fn();
    const vendor = aVendor({
      id: 'acme',
      name: 'Acme',
      cards: [
        {
          id: 'duo',
          name: 'Acme Duo',
          description: null,
          icon: 'plug',
          sizes: ['small'],
          padding: 'default',
          options: [
            { key: 'device', type: 'device', label: 'Plug', isRequired: true, drivers: ['duo'] },
          ],
          preview: null,
        },
      ],
    });

    vi.mocked(fetchDevices).mockResolvedValue([
      aDevice({ id: 'studio-plug', name: 'Studio plug', vendorId: 'acme', driverId: 'duo' }),
      aDevice({ id: 'beta-plug', name: 'Beta plug', vendorId: 'beta', driverId: 'duo' }),
    ]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ExtensionCardSettings
          card={CARD}
          data={{ ...sampleDashboardData(), vendorById: new Map([['acme', vendor]]) }}
          onChange={onChange}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('radio', { name: /Studio plug/u }));

    expect(screen.queryByText('Beta plug')).toBeNull();

    const update = onChange.mock.calls[0]?.[0] as (current: DashboardCard) => DashboardCard;

    expect(update(CARD)).toMatchObject({ options: { device: 'studio-plug' } });
  });
});
