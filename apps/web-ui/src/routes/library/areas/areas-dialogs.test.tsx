/**
 * The Areas page's dialog: from a room to its form and back, Save only when something changed,
 * deleting asked first, a floor's level explained, and the devices without a room - ticked, put in
 * a room together, and put back with Undo.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { buildAreaTree } from '@/lib/area-tree';
import { deleteArea, fetchAreas, fetchIcons, updateArea, updateDevice } from '@/library/api';
import { vendorNamesOf } from '@/library/device-entities';
import {
  AREA_SAMPLE_AREAS,
  AREA_SAMPLE_DEVICES,
  AREA_SAMPLE_ENTITIES,
  AREA_SAMPLE_VENDORS,
} from '@/testing/area-samples';

import { AreasDialogs, type AreasView } from './areas-dialogs';
import { editFloorForm } from './floor-view';
import { looseView } from './loose-dialog';
import { editRoomForm } from './room-form-view';
import { roomView } from './room-view';
import { summariseRooms } from './use-room-summaries';

vi.mock('@/library/api', () => ({
  fetchAreas: vi.fn(),
  fetchDevices: vi.fn(() => Promise.resolve([])),
  fetchIcons: vi.fn(),
  createArea: vi.fn(),
  updateArea: vi.fn(),
  deleteArea: vi.fn(),
  updateDevice: vi.fn(),
  LIBRARY_QUERY_KEYS: {
    areas: ['library', 'areas'],
    devices: ['library', 'devices'],
    entities: ['library', 'entities'],
    icons: ['library', 'icons'],
  },
}));

const TREE = buildAreaTree(AREA_SAMPLE_AREAS);
const { rooms, loose } = summariseRooms({
  tree: TREE,
  devices: AREA_SAMPLE_DEVICES,
  entities: AREA_SAMPLE_ENTITIES,
  readings: {},
  vendorNames: vendorNamesOf(AREA_SAMPLE_VENDORS),
});

/**
 * An area of the sample house.
 *
 * @param id - Its id.
 * @returns The area.
 * @throws {Error} When the house has no such area.
 */
function areaOf(id: string) {
  const found = AREA_SAMPLE_AREAS.find((area) => area.id === id);

  if (found === undefined) {
    throw new Error(id);
  }

  return found;
}

/**
 * Opens the dialog on a view.
 *
 * @param view - The view.
 * @returns What the page is told.
 */
function renderDialog(view: AreasView) {
  const onClose = vi.fn();
  const onPulse = vi.fn();

  useSession.setState({
    status: 'signed-in',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'mattia',
      displayName: 'Mattia',
      role: 'owner',
      permissions: [{ key: 'area:write', scope: '*', effect: 'allow' }],
      avatarUrl: null,
      locale: 'en',
      houseLocale: 'en',
      timezone: 'Europe/Rome',
      isTwoFactorEnabled: false,
      mustChangePassword: false,
    },
  });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AreasDialogs
          opening={{ view, origin: null }}
          tree={TREE}
          rooms={rooms}
          loose={loose}
          icons={new Map()}
          roomIcons={new Map()}
          areas={AREA_SAMPLE_AREAS}
          onClose={onClose}
          onPulse={onPulse}
          onHouseSaved={vi.fn()}
          onFloorAdded={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { onClose, onPulse, dialog: within(screen.getByRole('dialog')) };
}

beforeEach(() => {
  vi.mocked(fetchAreas).mockResolvedValue([...AREA_SAMPLE_AREAS]);
  vi.mocked(fetchIcons).mockResolvedValue([]);
  vi.mocked(updateArea).mockReset();
  vi.mocked(deleteArea).mockReset();
  vi.mocked(updateDevice).mockReset();
});

describe('the room', () => {
  it('lists its devices by kind, and goes to its form and back as it was', async () => {
    const { dialog } = renderDialog(roomView('cucina'));

    expect(dialog.getByText('Piano Terra · 4 devices · 1 on')).toBeTruthy();
    expect(dialog.getByRole('region', { name: 'Lights' })).toBeTruthy();
    expect(dialog.getByText('22.4 °C · 48%')).toBeTruthy();

    fireEvent.click(dialog.getByRole('button', { name: 'Edit Cucina' }));

    expect(await dialog.findByText('Edit room')).toBeTruthy();

    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    expect(await dialog.findByText('Piano Terra · 4 devices · 1 on')).toBeTruthy();
  });

  it('can be searched past eight devices', () => {
    const { dialog } = renderDialog(roomView('sala'));

    fireEvent.change(dialog.getByRole('searchbox', { name: 'Search devices in Sala' }), {
      target: { value: 'tenda' },
    });

    expect(dialog.getByText('Tenda')).toBeTruthy();
    expect(dialog.queryByText('Soundbar')).toBeNull();
  });
});

describe('the room form', () => {
  it('saves only once something changed, and only what changed', async () => {
    vi.mocked(updateArea).mockResolvedValue(areaOf('cucina'));

    const { dialog, onPulse } = renderDialog(editRoomForm(areaOf('cucina')));
    const save = dialog.getByRole<HTMLButtonElement>('button', { name: 'Save' });

    expect(save.disabled).toBe(true);

    fireEvent.click(dialog.getByRole('radio', { name: /pink/iu }));
    fireEvent.click(save);

    await waitFor(() => {
      expect(updateArea).toHaveBeenCalledWith('cucina', { color: 'pink' });
    });
    expect(onPulse).toHaveBeenCalledWith('cucina');
  });

  it('moves a room to the end of another floor', async () => {
    vi.mocked(updateArea).mockResolvedValue(areaOf('cucina'));

    const { dialog } = renderDialog(editRoomForm(areaOf('cucina')));

    fireEvent.click(dialog.getByRole('radio', { name: /Secondo Piano/u }));
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateArea).toHaveBeenCalledWith('cucina', {
        parentId: 'secondo_piano',
        sortOrder: 30,
      });
    });
  });

  it('asks before deleting, saying what is left in no room', async () => {
    vi.mocked(deleteArea).mockResolvedValue(undefined);

    const { dialog, onClose } = renderDialog(editRoomForm(areaOf('cucina')));

    fireEvent.click(dialog.getByRole('button', { name: 'Delete room' }));

    expect(dialog.getByText(/Its 4 devices will have no room/u)).toBeTruthy();

    fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(deleteArea).toHaveBeenCalledWith('cucina');
      expect(onClose).toHaveBeenCalled();
    });
  });
});

describe('the floor form', () => {
  it('says a level is taken, and refuses to save it', () => {
    const { dialog } = renderDialog(editFloorForm(areaOf('piano_terra')));

    fireEvent.change(dialog.getByRole('spinbutton', { name: 'Level' }), {
      target: { value: '1' },
    });

    expect(dialog.getByText('Level 1 is taken by Secondo Piano.')).toBeTruthy();
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);

    fireEvent.change(dialog.getByRole('spinbutton', { name: 'Level' }), {
      target: { value: '2' },
    });

    expect(dialog.getByText('2nd floor, above Secondo Piano.')).toBeTruthy();
  });
});

describe('the devices without a room', () => {
  it('ticks all shown, and puts them in a room together, with Undo', async () => {
    vi.mocked(updateDevice).mockImplementation(async (id) =>
      Promise.resolve(
        AREA_SAMPLE_DEVICES.find((device) => device.id === id) ?? AREA_SAMPLE_DEVICES.at(-1)!,
      ),
    );

    const success = vi.spyOn(toast, 'success');
    const { dialog, onPulse } = renderDialog(looseView());

    fireEvent.click(dialog.getByRole('checkbox', { name: 'Select all' }));

    expect(dialog.getByText('6 selected')).toBeTruthy();

    fireEvent.click(dialog.getByRole('button', { name: 'Put in a room' }));
    fireEvent.click(await screen.findByRole('option', { name: /^Camera/u }));

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledTimes(6);
    });
    expect(updateDevice).toHaveBeenCalledWith('inverter', { areaId: 'camera' });
    expect(onPulse).toHaveBeenCalledWith('camera');

    const undo = success.mock.calls.at(-1)?.[0].action;

    undo?.onSelect();

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith('inverter', { areaId: null });
    });
  });
});
