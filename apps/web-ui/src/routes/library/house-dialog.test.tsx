/**
 * The house view of the Areas page's dialog: a name, where the house stands and the radius of the
 * map kept round it.
 *
 * The API and the map are stood in for. What is checked is what the view sends, and that it tells
 * the page whether the house moved or its ring changed - which is what fetches the map again.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaView } from '@nebulahome/contracts';

import { createArea, fetchIcons, updateArea } from '@/library/api';
import { AreasDialogs } from '@/routes/library/areas/areas-dialogs';
import { anArea } from '@/testing/fixtures';

import { houseView } from './house-dialog';
import type { HouseMapProps } from './house-map';

vi.mock('@/library/api', () => ({
  createArea: vi.fn(),
  updateArea: vi.fn(),
  fetchIcons: vi.fn(),
  LIBRARY_QUERY_KEYS: {
    areas: ['library', 'areas'],
    devices: ['library', 'devices'],
    entities: ['library', 'entities'],
    icons: ['library', 'icons'],
  },
}));

vi.mock('./house-map', () => ({
  /**
   * A map with one place on it, and a ring that grows.
   *
   * @param props - What the real map takes.
   * @returns Buttons that place the house in Milan and widen its ring.
   */
  // eslint-disable-next-line @typescript-eslint/naming-convention -- a component's export
  HouseMap: (props: HouseMapProps) => (
    <>
      <button
        type="button"
        onClick={() => {
          props.onChange({ latitude: 45.4642, longitude: 9.19 });
        }}
      >
        Place in Milan
      </button>
      <button
        type="button"
        onClick={() => {
          props.onRadiusChange?.(500);
        }}
      >
        Widen
      </button>
    </>
  ),
}));

const HOME: AreaView = anArea('home', 'house', null, {
  id: '018f1c2e-4a5b-7c8d-9e0f-1a2b3c4d5e6f',
  name: 'Home',
  latitude: 45.4642,
  longitude: 9.19,
});

/**
 * Renders the house's view.
 *
 * @param house - The house, or null to make one.
 * @returns What the page is told.
 */
function renderView(house: AreaView | null) {
  const onHouseSaved = vi.fn();
  const onClose = vi.fn();

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AreasDialogs
          opening={{ view: houseView(house), origin: null }}
          tree={null}
          rooms={new Map()}
          loose={[]}
          icons={new Map()}
          roomIcons={new Map()}
          areas={house === null ? [] : [house]}
          onClose={onClose}
          onPulse={vi.fn()}
          onHouseSaved={onHouseSaved}
          onFloorAdded={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { onHouseSaved, onClose };
}

beforeEach(() => {
  vi.mocked(createArea).mockReset();
  vi.mocked(updateArea).mockReset();
  vi.mocked(fetchIcons).mockResolvedValue([]);
});

describe('the house view', () => {
  it('makes the house where the map was clicked, and says it was placed', async () => {
    vi.mocked(createArea).mockResolvedValue(HOME);

    const { onHouseSaved } = renderView(null);

    fireEvent.change(screen.getByLabelText(/^Name/u), { target: { value: 'Home' } });
    fireEvent.click(screen.getByRole('button', { name: 'Place in Milan' }));

    expect(screen.getByLabelText<HTMLInputElement>('Latitude').value).toBe('45.4642');
    expect(screen.getByLabelText<HTMLInputElement>('Longitude').value).toBe('9.1900');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(createArea).toHaveBeenCalledWith({
        kind: 'house',
        name: 'Home',
        icon: 'house',
        latitude: 45.4642,
        longitude: 9.19,
      });
      expect(onHouseSaved).toHaveBeenCalledWith(HOME, true);
    });
  });

  it('moves the house from typed coordinates, a comma for the point, and says so', async () => {
    vi.mocked(updateArea).mockResolvedValue({ ...HOME, latitude: 41.9, longitude: 12.5 });

    const { onHouseSaved } = renderView(HOME);

    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '41,9' } });
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '12.5' } });

    expect(screen.getByText('The map for the new area is fetched when you save.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateArea).toHaveBeenCalledWith(HOME.id, { latitude: 41.9, longitude: 12.5 });
      expect(onHouseSaved).toHaveBeenCalledWith(expect.objectContaining({ latitude: 41.9 }), true);
    });
  });

  it('sends a wider ring alone, as a move', async () => {
    vi.mocked(updateArea).mockResolvedValue({ ...HOME, radius: 500 });

    const { onHouseSaved } = renderView(HOME);

    fireEvent.click(screen.getByRole('button', { name: 'Widen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateArea).toHaveBeenCalledWith(HOME.id, { radius: 500 });
      expect(onHouseSaved).toHaveBeenCalledWith(expect.objectContaining({ radius: 500 }), true);
    });
  });

  it('sends a rename alone, and says the house did not move', async () => {
    vi.mocked(updateArea).mockResolvedValue({ ...HOME, name: 'Casa' });

    const { onHouseSaved } = renderView(HOME);

    fireEvent.change(screen.getByLabelText(/^Name/u), { target: { value: 'Casa' } });

    expect(screen.getByText('Unsaved changes.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateArea).toHaveBeenCalledWith(HOME.id, { name: 'Casa' });
      expect(onHouseSaved).toHaveBeenCalledWith(expect.objectContaining({ name: 'Casa' }), false);
    });
  });

  it('saves nothing unchanged, nor a position off the globe', () => {
    renderView(HOME);

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '181' } });

    expect(screen.getByText('The coordinates are out of range.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
  });

  it('offers no way to delete the house', () => {
    renderView(HOME);

    expect(screen.queryByRole('button', { name: /delete|remove/iu })).toBeNull();
  });
});
