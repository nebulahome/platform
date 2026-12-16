/**
 * The room picker: named by its label, rooms by their bare names, the keys, a search that folds
 * accents and keeps a floor found by name, "Add “q”" and the Add room form, the whole floor and
 * whole house rows, the recent rooms, and keys for a caller that stores keys.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaView } from '@nebulahome/contracts';

import { createArea, fetchAreas, fetchDevices, fetchIcons } from '@/library/api';
import { aDevice, anArea } from '@/testing/fixtures';

import { RoomPicker, type RoomPickerProps } from './room-picker';

vi.mock('@/library/api', () => ({
  fetchAreas: vi.fn(),
  fetchDevices: vi.fn(),
  createArea: vi.fn(),
  fetchIcons: vi.fn(),
  LIBRARY_QUERY_KEYS: {
    areas: ['library', 'areas'],
    devices: ['library', 'devices'],
    icons: ['library', 'icons'],
  },
}));

const HOUSE: readonly AreaView[] = [
  anArea('casa', 'house', null, { name: 'Casa' }),
  anArea('terra', 'floor', 'casa', { name: 'Piano Terra', level: 0 }),
  anArea('primo', 'floor', 'casa', { name: 'Primo Piano', level: 1 }),
  anArea('soffitta', 'floor', 'casa', { name: 'Soffitta', level: 2 }),
  anArea('sala', 'room', 'terra', { name: 'Sala', deviceCount: 3 }),
  anArea('cucina', 'room', 'terra', { name: 'Cucina', deviceCount: 1 }),
  anArea('bagno', 'room', 'terra', { name: 'Bagno' }),
  anArea('camera', 'room', 'primo', { name: 'Càmera' }),
  anArea('bagno_2', 'room', 'primo', { name: 'Bagno' }),
  anArea('studio', 'room', 'primo', { name: 'Studio' }),
];

/**
 * Renders the field.
 *
 * @param props - What the test changes.
 * @returns The change callback.
 */
async function renderPicker(props: Partial<RoomPickerProps> = {}) {
  const onChange = vi.fn();

  render(
    <QueryClientProvider client={new QueryClient()}>
      <RoomPicker label="Room" value={null} onChange={onChange} canAddRoom {...props} />
    </QueryClientProvider>,
  );
  await waitFor(() => {
    expect(fetchAreas).toHaveBeenCalled();
  });

  return { onChange };
}

/**
 * Opens the panel.
 *
 * @returns The panel's search.
 */
async function open(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('combobox', { name: 'Room' }));

  return screen.findByRole('searchbox');
}

/**
 * The listed rows' texts.
 *
 * @returns Each option's text.
 */
function rows(): string[] {
  return screen.getAllByRole('option').map((option) => option.textContent);
}

beforeEach(() => {
  vi.mocked(fetchAreas).mockResolvedValue([...HOUSE]);
  vi.mocked(fetchDevices).mockResolvedValue([]);
  vi.mocked(fetchIcons).mockResolvedValue([]);
  vi.mocked(createArea).mockReset();
});

describe('the field', () => {
  it('is named by its label and says No room for none', async () => {
    await renderPicker();

    expect(screen.getByRole('combobox', { name: 'Room' }).textContent).toContain('No room');
  });

  it('shows the room and its floor, or Unknown room for one the house lost', async () => {
    await renderPicker({ value: 'camera' });

    await screen.findByText('Càmera');
    expect(screen.getByText('Primo Piano')).toBeTruthy();
  });

  it('keeps a value the house does not have', async () => {
    await renderPicker({ value: 'gone' });

    expect(await screen.findByText('Unknown room')).toBeTruthy();
  });
});

describe('the panel', () => {
  it('lists no room, then the rooms by name under their floors, with an empty floor’s Add room', async () => {
    await renderPicker();
    await open();

    expect(rows()).toEqual([
      'No room',
      'BagnoPiano TerraEmpty',
      'Cucina1 device',
      'Sala3 devices',
      'BagnoPrimo PianoEmpty',
      'CàmeraEmpty',
      'StudioEmpty',
      'Add room',
    ]);
  });

  it('picks with the arrows and Enter', async () => {
    const { onChange } = await renderPicker();
    const search = await open();

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('cucina');
  });

  it('reports null for the none row', async () => {
    const { onChange } = await renderPicker({ value: 'sala' });

    await open();
    fireEvent.click(screen.getByRole('option', { name: /No room/u }));

    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('folds accents, and keeps every room of a floor found by its name', async () => {
    await renderPicker();
    const search = await open();

    fireEvent.change(search, { target: { value: 'CAMERA' } });

    expect(rows()).toEqual(['CàmeraEmpty']);

    fireEvent.change(search, { target: { value: 'cam' } });

    expect(rows()).toEqual(['CàmeraEmpty', 'Add “cam”']);

    fireEvent.change(search, { target: { value: 'primo' } });

    expect(rows()).toEqual(['BagnoPrimo PianoEmpty', 'CàmeraEmpty', 'StudioEmpty', 'Add “primo”']);
  });

  it('offers no Add for a name a room has', async () => {
    await renderPicker();
    const search = await open();

    fireEvent.change(search, { target: { value: 'sala' } });

    expect(rows()).toEqual(['Sala3 devices']);
  });

  it('turns Add “q” into the form, and picks the room it makes', async () => {
    const { onChange } = await renderPicker({ value: 'studio' });

    vi.mocked(createArea).mockResolvedValue(
      anArea('lavanderia', 'room', 'primo', { name: 'Lavanderia' }),
    );

    const search = await open();

    fireEvent.change(search, { target: { value: 'Lavanderia ' } });
    fireEvent.click(screen.getByRole('option', { name: /Add “Lavanderia”/u }));

    const name = await screen.findByRole('textbox', { name: /name and icon/iu });

    expect((name as HTMLInputElement).value).toBe('Lavanderia');

    fireEvent.click(screen.getAllByRole('button', { name: 'Add room' }).at(-1)!);

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('lavanderia');
    });
    expect(createArea).toHaveBeenCalledWith({
      kind: 'room',
      name: 'Lavanderia',
      parentId: 'primo',
      icon: 'washing-machine',
    });
  });

  it('goes back to the list with Escape in the form', async () => {
    await renderPicker();
    await open();

    fireEvent.click(screen.getByRole('button', { name: 'Add room' }));
    fireEvent.keyDown(await screen.findByRole('textbox', { name: /name and icon/iu }), {
      key: 'Escape',
    });

    expect(await screen.findByRole('searchbox')).toBeTruthy();
  });

  it('offers no Add room without the right', async () => {
    await renderPicker({ canAddRoom: false });
    await open();

    expect(rows()).not.toContain('Add room');
    expect(screen.queryByRole('button', { name: 'Add room' })).toBeNull();
  });
});

describe('the variants', () => {
  it('offers the whole house and each whole floor', async () => {
    const { onChange } = await renderPicker({
      none: 'None',
      canPickHouse: true,
      canPickFloors: true,
    });

    await open();

    expect(rows().slice(0, 3)).toEqual(['None', 'Whole house', 'Whole floor']);

    fireEvent.click(screen.getAllByRole('option', { name: 'Whole floor' })[1]!);

    expect(onChange).toHaveBeenCalledWith('primo');
  });

  it('reports keys', async () => {
    const { onChange } = await renderPicker({ by: 'key', none: null, value: null });

    expect(screen.getByRole('combobox', { name: 'Room' }).textContent).toContain('Choose a room');

    await open();

    expect(rows()[0]).toBe('BagnoPiano TerraEmpty');

    fireEvent.click(screen.getByRole('option', { name: /Studio/u }));

    expect(onChange).toHaveBeenCalledWith('studio');
  });
});

describe('the recents', () => {
  it('show the rooms of the newest devices, without the chosen one, from six rooms', async () => {
    vi.mocked(fetchDevices).mockResolvedValue([
      aDevice({ id: 'd1', areaId: 'sala', createdAt: new Date('2026-01-03') }),
      aDevice({ id: 'd2', areaId: 'cucina', createdAt: new Date('2026-01-02') }),
      aDevice({ id: 'd3', areaId: 'studio', createdAt: new Date('2026-01-01') }),
    ]);
    const { onChange } = await renderPicker({ hasRecents: true, value: 'cucina' });

    await open();

    const recent = await screen.findByText('Recent');
    const chips = recent.parentElement?.querySelectorAll('button') ?? [];

    expect([...chips].map((chip) => chip.textContent)).toEqual(['Sala', 'Studio']);

    fireEvent.click(chips[0] as HTMLElement);

    expect(onChange).toHaveBeenCalledWith('sala');
  });

  it('stay away without the variant', async () => {
    await renderPicker();
    await open();

    expect(screen.queryByText('Recent')).toBeNull();
  });
});
