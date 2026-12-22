/**
 * The integrations grid: one card per vendor, narrowed from the header.
 *
 * The API module is stood in for. What is asserted is what the page shows for what the hub
 * lists, and what the search and the filter leave standing.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DiscoveredDevice, IntegrationVendorView } from '@nebulahome/contracts';

import { useSession } from '@/auth/session-store';
import {
  fetchAreas,
  fetchDevices,
  fetchDiscovered,
  fetchIcons,
  fetchTags,
  fetchVendors,
} from '@/library/api';
import { searchIntegrationCatalogue } from '@/library/integration-catalogue-api';
import { aConnection, aDevice } from '@/testing/fixtures';

import { IntegrationsPage } from './integrations-page';

vi.mock('@/library/integration-catalogue-api', () => ({
  searchIntegrationCatalogue: vi.fn(async () =>
    Promise.resolve({ items: [], nextCursor: null, hubNotice: null }),
  ),
  fetchIntegrationDetail: vi.fn(),
  installIntegration: vi.fn(),
  removeIntegration: vi.fn(),
  INTEGRATION_CATALOGUE_KEYS: {
    all: ['integrations', 'catalogue'],
    search: (q: string) => ['integrations', 'catalogue', 'search', q],
    detail: (id: string) => ['integrations', 'catalogue', 'detail', id],
  },
}));

vi.mock('@/library/api', () => ({
  fetchVendors: vi.fn(),
  fetchDiscovered: vi.fn(),
  fetchDevices: vi.fn(),
  adoptDiscovered: vi.fn(),
  fetchIcons: vi.fn(),
  fetchTags: vi.fn(),
  createTag: vi.fn(),
  fetchAreas: vi.fn(),
  LIBRARY_QUERY_KEYS: {
    vendors: ['library', 'vendors'],
    discovered: ['library', 'discovered'],
    devices: ['library', 'devices'],
    icons: ['library', 'icons'],
    tags: ['library', 'tags'],
    areas: ['library', 'areas'],
  },
}));

beforeEach(() => {
  vi.mocked(fetchDiscovered).mockClear();
  vi.mocked(fetchDiscovered).mockResolvedValue([]);
  vi.mocked(fetchDevices).mockResolvedValue([]);
  vi.mocked(fetchTags).mockResolvedValue([]);
  vi.mocked(fetchAreas).mockResolvedValue([]);
  vi.mocked(fetchIcons).mockResolvedValue([]);
});

/** A Shelly relay the hub found and nobody has added. */
const FOUND: DiscoveredDevice = {
  id: '0123456789abcdef',
  vendorId: 'shelly',
  driverId: 'switch-pm',
  kind: 'shelly/switch-pm',
  source: 'mdns',
  address: '192.168.1.40',
  externalId: 'shelly1pmg3-a8032ab12345',
  name: 'Kitchen',
  model: '1PM Gen3',
  modelChoices: ['1PM Gen3'],
  modelCode: 'S3SW-001P16EU',
  swVersion: '1.4.2',
  transportConfig: { host: '192.168.1.40' },
  movedFrom: null,
  mac: null,
  notes: [],
  isDismissed: false,
  dismissedAt: null,
  adoption: 'owner',
  firstSeenAt: new Date('2026-09-23T10:00:00.000Z'),
  lastSeenAt: new Date('2026-09-23T10:05:00.000Z'),
  origin: 'listen',
  connectionId: 'lan',
  existingDevice: null,
  twinOf: null,
  isListed: true,
};

/**
 * A vendor as the list serves it.
 *
 * @param overrides - What differs from Shelly.
 * @returns The vendor.
 */
function vendor(overrides: Partial<IntegrationVendorView>): IntegrationVendorView {
  return {
    id: 'shelly',
    version: '1.0.0',
    name: 'Shelly',
    color: '#3B9DFF',
    origin: 'development',
    install: null,
    hasCode: false,
    logoPadding: 0,
    internetRequired: false,
    transports: ['http'],
    wires: ['http'],
    discoverySources: [],
    twins: [],
    twinsPrefer: [],
    pairing: null,
    listener: null,
    passedOver: [],
    requires: { packages: {}, services: [] },
    packageProblems: [],
    account: null,
    accounts: [],
    needsAccount: false,
    needsPackage: false,
    update: null,
    containers: [],
    containerStatuses: [],
    settings: { constants: {}, fields: [] },
    connections: [aConnection()],
    cards: [],
    ui: null,
    drivers: [],
    needsSetup: false,
    isConfigured: false,
    transportConfig: {},
    options: {},
    configuredAt: null,
    deviceCount: 2,
    entityCount: 6,
    ...overrides,
  };
}

/**
 * Renders the page with an owner signed in.
 *
 * @param permissions - What the owner may do; configuring integrations when not said.
 * @param address - Where the page is opened.
 */
function renderPage(
  permissions: readonly string[] = ['integration:configure'],
  address = '/integrations',
): void {
  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia Carli',
      role: 'owner',
      permissions: permissions.map((key) => ({ key, scope: '*', effect: 'allow' as const })),
      avatarUrl: null,
      locale: 'it',
      houseLocale: 'en',
      timezone: 'Europe/Rome',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
    },
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[address]}>
        <IntegrationsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * The tile a vendor's link covers.
 *
 * @param name - The vendor.
 * @returns The tile.
 */
function tileOf(name: string): HTMLElement {
  return screen.getByRole('link', { name }).closest('li') as HTMLElement;
}

describe('the integrations grid', () => {
  it('shows one card per vendor, each linking to its page, with what came in through it', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([
      vendor({}),
      vendor({
        id: 'bambu-lab',
        name: 'Bambu Lab',
        transports: ['mqtt'],
        wires: ['mqtt'],
        discoverySources: [],
        pairing: null,
        listener: null,
        passedOver: [],
        requires: { packages: {}, services: [] },
        packageProblems: [],
        account: null,
        accounts: [],
        needsAccount: false,
        needsPackage: false,
        update: null,
        containers: [],
        containerStatuses: [],
        entityCount: 12,
      }),
    ]);
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Shelly' })).toBeTruthy();
    });
    expect(screen.getByRole('link', { name: 'Bambu Lab' }).getAttribute('href')).toBe(
      '/integrations/bambu-lab',
    );
    expect(tileOf('Shelly').textContent).toContain('2 devices');
    // Devices only: an entity count beside it wrapped the line onto a second one.
    expect(tileOf('Bambu Lab').textContent).not.toContain('entities');
  });

  it('marks a vendor that needs the internet, and one that still needs setting up', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([
      vendor({ id: 'tuya', name: 'Tuya', internetRequired: true, needsSetup: true }),
    ]);
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Needs the internet' })).toBeTruthy();
    });
    expect(tileOf('Tuya').textContent).toContain('Needs setup');
  });

  it('narrows the grid from the search in the header', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([
      vendor({}),
      vendor({ id: 'bambu-lab', name: 'Bambu Lab', transports: ['mqtt'], wires: ['mqtt'] }),
    ]);
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Shelly' })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'bambu' } });

    expect(screen.queryByRole('link', { name: 'Shelly' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Bambu Lab' })).toBeTruthy();
  });

  it('narrows the grid by the wire, from the filter in the header', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([
      vendor({}),
      vendor({ id: 'bambu-lab', name: 'Bambu Lab', transports: ['mqtt'], wires: ['mqtt'] }),
    ]);
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Shelly' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Filter/u }));
    fireEvent.click(screen.getByRole('combobox', { name: /Wire/u }));
    fireEvent.click(screen.getByRole('option', { name: 'MQTT' }));

    expect(screen.queryByRole('link', { name: 'Shelly' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Bambu Lab' })).toBeTruthy();
  });

  it('offers Install to whoever may install integrations, and opens the Hub’s search', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([vendor({})]);
    renderPage(['integration:install']);

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Shelly' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Install' }));

    expect(await screen.findByRole('heading', { name: 'Install an integration' })).toBeTruthy();
    expect(searchIntegrationCatalogue).toHaveBeenCalledWith('', undefined, expect.anything());
  });

  it('opens the Hub’s search on what the command palette asked for, ?hub=', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([vendor({})]);
    renderPage(['integration:install'], '/integrations?hub=zigbee');

    expect(await screen.findByRole('heading', { name: 'Install an integration' })).toBeTruthy();
    await waitFor(() => {
      expect(searchIntegrationCatalogue).toHaveBeenCalledWith(
        'zigbee',
        undefined,
        expect.anything(),
      );
    });
  });

  it('does not offer Install to somebody who may only configure integrations', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([vendor({})]);
    renderPage(['integration:configure']);

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Shelly' })).toBeTruthy();
    });

    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
  });
});

describe('what an integration is missing', () => {
  it('is given from its tile, in a dialog over the page', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([vendor({ needsSetup: true, deviceCount: 0 })]);
    renderPage(['integration:configure']);

    fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));

    expect(await screen.findByRole('heading', { name: 'Set up Shelly' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Integrations' })).toBeTruthy();
  });

  it('is only said to somebody who may not give it', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([vendor({ needsSetup: true, deviceCount: 0 })]);
    renderPage(['integration:read']);

    expect(await screen.findByText('Needs setup')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set up' })).toBeNull();
  });

  it('is its first device once nothing else is, and none after it', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([
      vendor({ deviceCount: 0 }),
      vendor({ id: 'sonoff', name: 'Sonoff', deviceCount: 0 }),
    ]);
    // The vendor's own count is a while behind: what the devices say goes.
    vi.mocked(fetchDevices).mockResolvedValue([aDevice({ vendorId: 'shelly' })]);
    renderPage(['device:read', 'device:write']);

    await waitFor(() => {
      expect(tileOf('Shelly').textContent).toContain('1 device');
    });
    expect(screen.getAllByRole('button', { name: 'Add a device' })).toHaveLength(1);
    expect(tileOf('Sonoff').textContent).toContain('Add a device');
  });
});

describe('the devices found on the network', () => {
  it('are not counted once set aside, on the tile or beside the title', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([vendor({})]);
    vi.mocked(fetchDiscovered).mockResolvedValue([
      FOUND,
      { ...FOUND, id: 'fedcba9876543210', isDismissed: true },
    ]);
    renderPage(['device:read']);

    expect(await screen.findByTitle('1 found on the network')).toBeTruthy();
    expect(screen.getByText(/1 found on the network/u)).toBeTruthy();
  });

  it('are counted on their vendor card, and left to the vendor page to adopt', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([vendor({})]);
    vi.mocked(fetchDiscovered).mockResolvedValue([FOUND]);
    renderPage(['device:read', 'device:write']);

    // The count is a mark on the card, named in words for whoever cannot see it.
    expect(await screen.findByTitle('1 found on the network')).toBeTruthy();
    expect(screen.queryByRole('region', { name: /Found on your network/u })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adopt Kitchen' })).toBeNull();
  });

  it('leave looking for them to each vendor page', async () => {
    // Looking is per vendor: the page for all of them offers no search of its own.
    vi.mocked(fetchVendors).mockResolvedValue([vendor({ discoverySources: ['mdns'] })]);
    renderPage(['device:read', 'device:write']);

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Shelly' })).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: /Scan network|Discover devices/u })).toBeNull();
  });

  it('are not asked for from somebody who may not see devices', async () => {
    vi.mocked(fetchVendors).mockResolvedValue([vendor({})]);
    vi.mocked(fetchDiscovered).mockResolvedValue([FOUND]);
    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Shelly' })).toBeTruthy();
    });

    expect(fetchDiscovered).not.toHaveBeenCalled();
    expect(screen.queryByTitle(/found on the network/u)).toBeNull();
  });
});
