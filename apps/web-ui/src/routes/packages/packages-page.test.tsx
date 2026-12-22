/**
 * The packages page: what is installed, where each stands and the updates out, and the button
 * that opens the Community Hub's search - for who may install.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { fetchAvailablePackages, fetchPackages, searchCatalogue } from '@/extensions/api';
import { aListing, aPackage, anOffer } from '@/testing/package-fixtures';

import { PackagesPage } from './packages-page';

vi.mock('@/extensions/api', () => ({
  fetchPackages: vi.fn(),
  fetchAvailablePackages: vi.fn(),
  searchCatalogue: vi.fn(),
  planPackage: vi.fn(),
  installPackage: vi.fn(),
  updatePackage: vi.fn(),
  fetchPackageCatalogueDetail: vi.fn(),
  packageLogoUrl: vi.fn(() => undefined),
  catalogueLogoUrl: vi.fn(() => undefined),
  PACKAGE_QUERY_KEYS: {
    all: ['packages'],
    list: ['packages', 'list'],
    available: ['packages', 'available'],
    catalogue: (q: string) => ['packages', 'catalogue', q],
    catalogueDetail: (id: string) => ['packages', 'catalogue-detail', id],
    plan: (id: string) => ['packages', 'plan', id],
  },
}));

/**
 * Draws the page, for somebody who may do what is given.
 *
 * @param permissions - What they may do.
 */
function renderPage(permissions: readonly string[] = ['package:read', 'package:install']): void {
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
      <MemoryRouter initialEntries={['/packages']}>
        <Routes>
          <Route path="/packages" element={<PackagesPage />} />
          <Route path="/packages/:packageId" element={<p>The package page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(fetchPackages).mockReset();
  vi.mocked(fetchAvailablePackages).mockReset();
  vi.mocked(searchCatalogue).mockReset();
  vi.mocked(fetchPackages).mockResolvedValue([aPackage()]);
  vi.mocked(searchCatalogue).mockResolvedValue({
    items: [aListing()],
    nextCursor: null,
    hubNotice: null,
  });
  vi.mocked(fetchAvailablePackages).mockResolvedValue({
    items: [
      anOffer({
        id: 'mqtt',
        name: 'MQTT',
        description: 'The broker.',
        installedVersion: '1.0.0',
        hasUpdate: true,
        newestVersion: '1.1.0',
        latest: {
          version: '1.1.0',
          requires: { packages: {}, services: [] },
          provides: [],
          publishedAt: new Date('2026-09-25T08:00:00.000Z'),
          changelogUrl: null,
          source: 'index',
        },
      }),
      anOffer(),
    ],
    checkedAt: new Date('2026-09-29T08:00:00.000Z'),
    error: null,
  });
});

describe('PackagesPage', () => {
  it('lists what is installed, where each stands, and the updates out', async () => {
    renderPage();

    const link = await screen.findByRole('link', { name: 'MQTT' });
    const tile = link.closest('li') as HTMLElement;

    expect(within(tile).getByText('Running')).toBeTruthy();
    // An update out is a mark, named for whoever cannot see it.
    expect(await within(tile).findByTitle(/is out/u)).toBeTruthy();
    // What it adds: a page, a card, a device.
    expect(within(tile).getByTitle('A page of its own')).toBeTruthy();
    expect(within(tile).getByTitle('1 card for the dashboards')).toBeTruthy();
    expect(screen.getByText(/1 update out/u)).toBeTruthy();
    // What the index offers is no list of its own here: only the updates are read from it.
    expect(screen.queryByText('Records the cameras.')).toBeNull();
  });

  it('narrows the grid to the states ticked in the filter', async () => {
    vi.mocked(fetchPackages).mockResolvedValue([
      aPackage(),
      aPackage({ id: 'nvr', name: 'NVR', state: 'failed' }),
    ]);
    renderPage();

    expect(await screen.findByRole('link', { name: 'MQTT' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Filter/u }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Failed/u }));

    expect(screen.queryByRole('link', { name: 'MQTT' })).toBeNull();
    expect(screen.getByRole('link', { name: 'NVR' })).toBeTruthy();
  });

  it('opens the Community Hub’s search from Install', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Install' }));

    expect(await screen.findByRole('heading', { name: 'Install a package' })).toBeTruthy();
    expect(await screen.findByText('Records the cameras.')).toBeTruthy();
  });

  it('offers no Install to somebody who may only look', async () => {
    renderPage(['package:read']);

    expect(await screen.findByRole('link', { name: 'MQTT' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
  });
});
