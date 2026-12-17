/**
 * The areas page: the house card, the floors and their room tiles, the search through devices, the
 * onboarding of a house with no floors, moving a room from the keyboard, and the map kept around
 * the house - fetched when the house is placed, finished when found half-fetched.
 *
 * The API and the map are stood in for; the house is the mockups' sample house.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import {
  createArea,
  fetchAreas,
  fetchDevices,
  fetchEntities,
  fetchIcons,
  fetchTileStatus,
  fetchVendors,
  prefetchTiles,
  updateArea,
} from '@/library/api';
import {
  AREA_SAMPLE_AREAS,
  AREA_SAMPLE_DEVICES,
  AREA_SAMPLE_ENTITIES,
  AREA_SAMPLE_VENDORS,
} from '@/testing/area-samples';
import { anArea } from '@/testing/fixtures';

import { AreasPage } from './areas-page';
import type { HouseMapProps } from './house-map';

vi.mock('@/library/api', () => ({
  fetchAreas: vi.fn(),
  fetchDevices: vi.fn(),
  fetchEntities: vi.fn(),
  fetchVendors: vi.fn(),
  createArea: vi.fn(),
  updateArea: vi.fn(),
  deleteArea: vi.fn(),
  updateDevice: vi.fn(),
  fetchTileStatus: vi.fn(),
  prefetchTiles: vi.fn(),
  fetchIcons: vi.fn(),
  LIBRARY_QUERY_KEYS: {
    areas: ['library', 'areas'],
    tiles: ['library', 'tiles'],
    devices: ['library', 'devices'],
    entities: ['library', 'entities'],
    vendors: ['library', 'vendors'],
    icons: ['library', 'icons'],
  },
}));

vi.mock('./house-map', () => ({
  /**
   * A map with one place on it.
   *
   * @param props - What the real map takes.
   * @returns A button that places the house in Milan.
   */
  // eslint-disable-next-line @typescript-eslint/naming-convention -- a component's export
  HouseMap: (props: HouseMapProps) => (
    <button
      type="button"
      onClick={() => {
        props.onChange({ latitude: 45.4642, longitude: 9.19 });
      }}
    >
      Place in Milan
    </button>
  ),
}));

const HOUSE = anArea('casa', 'house', null, {
  name: 'Casa',
  latitude: 45.3452,
  longitude: 10.7368,
});

/**
 * Renders the page with somebody signed in.
 *
 * @param permissions - What they hold.
 */
function renderPage(permissions: string[] = ['area:read', 'area:write']): void {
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
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/areas']}>
        <AreasPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(fetchAreas)
    .mockReset()
    .mockResolvedValue([...AREA_SAMPLE_AREAS]);
  vi.mocked(fetchDevices).mockResolvedValue([...AREA_SAMPLE_DEVICES]);
  vi.mocked(fetchEntities).mockResolvedValue([...AREA_SAMPLE_ENTITIES]);
  vi.mocked(fetchVendors).mockResolvedValue([...AREA_SAMPLE_VENDORS]);
  vi.mocked(createArea).mockReset();
  vi.mocked(updateArea).mockReset();
  vi.mocked(prefetchTiles).mockReset();
  vi.mocked(fetchIcons).mockResolvedValue([]);
  vi.mocked(fetchTileStatus).mockReset().mockResolvedValue({ total: 180, cached: 180 });
});

describe('AreasPage', () => {
  it('asks for the house when there is none, from somebody who may make it', async () => {
    vi.mocked(fetchAreas).mockResolvedValue([]);

    renderPage();

    expect(await screen.findByRole('button', { name: 'Create your house' })).toBeTruthy();
    expect(screen.getByText(/No house yet/u)).toBeTruthy();
  });

  it('keeps the button from somebody who may only read', async () => {
    vi.mocked(fetchAreas).mockResolvedValue([]);

    renderPage(['area:read']);

    expect(await screen.findByText(/No house yet/u)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create your house' })).toBeNull();
  });

  it('shows the house card, the floors by level and their rooms as tiles', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Casa' })).toBeTruthy();
    expect(await screen.findByText('Map saved for offline use')).toBeTruthy();
    expect(screen.getByRole('button', { name: /6\s*without a room/u })).toBeTruthy();

    const ground = screen.getByRole('region', { name: 'Piano Terra' });

    expect(within(ground).getByText('3 rooms · 19 devices')).toBeTruthy();
    expect(within(ground).getByRole('button', { name: 'Open Cucina' })).toBeTruthy();
    expect(within(ground).getByText('4 devices · 1 on')).toBeTruthy();
    expect(within(ground).getByText('22.4°')).toBeTruthy();
    expect(within(ground).getByRole('button', { name: 'Add a room to Piano Terra' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add floor' })).toBeTruthy();
  });

  it('keeps every write from somebody who may only read', async () => {
    renderPage(['area:read']);

    expect(await screen.findByRole('heading', { name: 'Casa' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add floor' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add a room/u })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit house' })).toBeNull();
  });

  it('finds a room by a device in it, and says which', async () => {
    renderPage();

    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search rooms and devices' }), {
      target: { value: 'soundbar' },
    });

    expect(await screen.findByRole('button', { name: 'Open Sala' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Cucina' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add a room/u })).toBeNull();
  });

  it('offers the devices without a room a search finds', async () => {
    renderPage();

    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search rooms and devices' }), {
      target: { value: 'router' },
    });

    expect(await screen.findByText(/has no room yet/u)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose a room' })).toBeTruthy();
  });

  it('makes the floors of a shape for a house with none', async () => {
    vi.mocked(fetchAreas).mockResolvedValue([HOUSE]);
    vi.mocked(createArea).mockResolvedValue(HOUSE);

    renderPage();

    fireEvent.click(await screen.findByRole('radio', { name: /With a basement/u }));

    await waitFor(() => {
      expect(createArea).toHaveBeenCalledTimes(3);
    });
    expect(createArea).toHaveBeenCalledWith({
      kind: 'floor',
      name: 'Basement',
      parentId: HOUSE.id,
      level: -1,
    });
  });

  it('moves a room one place later with Alt+Down', async () => {
    vi.mocked(updateArea).mockResolvedValue(HOUSE);

    renderPage();

    const cucina = await screen.findByRole('button', { name: 'Open Cucina' });

    fireEvent.keyDown(cucina, { key: 'ArrowDown', altKey: true });

    await waitFor(() => {
      expect(updateArea).toHaveBeenCalledWith('cucina', { sortOrder: 20 });
    });
    expect(updateArea).toHaveBeenCalledWith('bagno', { sortOrder: 10 });
  });

  it('finishes a half-fetched map in the background, and says so', async () => {
    vi.mocked(fetchTileStatus).mockResolvedValue({ total: 180, cached: 12 });
    vi.mocked(prefetchTiles).mockResolvedValue({ total: 180, cached: 180, failed: 0 });

    renderPage();

    await waitFor(() => {
      expect(prefetchTiles).toHaveBeenCalledWith('casa');
    });
    expect(prefetchTiles).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saving the map for offline use…')).toBeTruthy();
  });

  it('fetches the map around the house as soon as the house is placed', async () => {
    vi.mocked(fetchAreas).mockResolvedValue([]);
    vi.mocked(createArea).mockResolvedValue(HOUSE);
    vi.mocked(prefetchTiles).mockResolvedValue({ total: 180, cached: 180, failed: 0 });

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Create your house' }));

    const dialog = within(screen.getByRole('dialog'));

    fireEvent.change(dialog.getByLabelText(/^Name/u), { target: { value: 'Casa' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Place in Milan' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(prefetchTiles).toHaveBeenCalledWith('casa');
    });
  });
});
