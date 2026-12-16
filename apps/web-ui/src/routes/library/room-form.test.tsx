/**
 * The room form: the icon follows the name until one is picked, the suggestions hide on typing and
 * skip names the floor has, Auto is chosen while the colour is null, and Enter submits.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaView } from '@nebulahome/contracts';

import { buildAreaTree } from '@/lib/area-tree';
import { fetchIcons } from '@/library/api';

import {
  isRoomDraftChanged,
  newRoomDraft,
  roomDraftOf,
  RoomFormFields,
  type RoomDraft,
} from './room-form';

vi.mock('@/library/api', () => ({
  fetchIcons: vi.fn(),
  LIBRARY_QUERY_KEYS: { icons: ['library', 'icons'] },
}));

/**
 * An area with only what the form reads.
 *
 * @param id - Its id.
 * @param kind - Its kind.
 * @param name - Its name.
 * @param parentId - What it is in.
 * @returns The area.
 */
function area(id: string, kind: AreaView['kind'], name: string, parentId: string | null): AreaView {
  return {
    id,
    key: id,
    name,
    kind,
    parentId,
    icon: kind === 'room' ? 'cooking-pot' : null,
    sortOrder: 10,
    level: kind === 'floor' ? (id === 'first' ? 1 : 0) : null,
    latitude: null,
    longitude: null,
    color: null,
    radius: null,
    deviceCount: 0,
    entityCount: 0,
  };
}

const KITCHEN = area('kitchen', 'room', 'Kitchen', 'ground');
const FLOORS =
  buildAreaTree([
    area('home', 'house', 'Home', null),
    area('ground', 'floor', 'Ground floor', 'home'),
    area('first', 'floor', 'First floor', 'home'),
    KITCHEN,
  ])?.floors ?? [];

/**
 * Renders the fields around a draft they own, the way a dialog does.
 *
 * @param start - The draft to begin with.
 * @param isNew - Whether the room is being made.
 * @returns The submit callback and a way to read the draft.
 */
function renderForm(start: RoomDraft, isNew = true) {
  const onSubmit = vi.fn();
  let current = start;

  /**
   * The owner of the draft.
   *
   * @returns The fields.
   */
  function Harness() {
    const [draft, setDraft] = useState(start);

    current = draft;

    return (
      <RoomFormFields
        draft={draft}
        onChange={setDraft}
        floors={FLOORS}
        isNew={isNew}
        onSubmit={onSubmit}
      />
    );
  }

  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness />
    </QueryClientProvider>,
  );

  return { onSubmit, draft: () => current };
}

/**
 * The name box.
 *
 * @returns The input.
 */
function nameBox(): HTMLElement {
  return screen.getByRole('textbox', { name: /name and icon/iu });
}

beforeEach(() => {
  vi.mocked(fetchIcons).mockResolvedValue([]);
});

describe('the icon', () => {
  it('follows the name until one is picked', () => {
    const { draft } = renderForm(newRoomDraft('ground'));

    fireEvent.change(nameBox(), { target: { value: 'Bagno' } });

    expect(draft().icon).toBe('bath');
    expect(screen.getByText('The icon follows the name until you pick one.')).toBeTruthy();
  });

  it('stays put while editing a room', () => {
    const { draft } = renderForm(roomDraftOf(KITCHEN), false);

    fireEvent.change(nameBox(), { target: { value: 'Bagno' } });

    expect(draft().icon).toBe('cooking-pot');
    expect(screen.getByText('Click the icon to pick another.')).toBeTruthy();
  });
});

describe('the suggestions', () => {
  it('skip the names the floor has, and fill the name', () => {
    const { draft } = renderForm(newRoomDraft('ground'));

    expect(screen.queryByRole('button', { name: 'Kitchen' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Bedroom' }));

    expect(draft().name).toBe('Bedroom');
    expect(draft().icon).toBe('bed-double');
    expect(document.activeElement).toBe(nameBox());
  });

  it('come back on another floor, and hide once a name is typed', () => {
    renderForm(newRoomDraft('first'));

    expect(screen.getByRole('button', { name: 'Kitchen' })).toBeTruthy();

    fireEvent.change(nameBox(), { target: { value: 'S' } });

    expect(screen.queryByRole('button', { name: 'Kitchen' })).toBeNull();
  });

  it('are not offered while editing', () => {
    renderForm({ ...roomDraftOf(KITCHEN), name: '' }, false);

    expect(screen.queryByRole('button', { name: 'Bedroom' })).toBeNull();
  });
});

describe('the colour', () => {
  it('is Auto while null, and takes a swatch', () => {
    const { draft } = renderForm(newRoomDraft('ground', 'Bagno'));
    const auto = screen.getByRole('radio', { name: 'Auto' });

    expect((auto as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: /pink/iu }));

    expect(draft().color).toBe('pink');

    fireEvent.click(auto);

    expect(draft().color).toBeNull();
  });
});

describe('the floor', () => {
  it('moves the room to the floor chosen', () => {
    const { draft } = renderForm(newRoomDraft('ground'));

    fireEvent.click(screen.getByRole('radio', { name: /First floor/u }));

    expect(draft().floorId).toBe('first');
  });
});

describe('Enter', () => {
  it('is handed to the caller', () => {
    const { onSubmit } = renderForm(newRoomDraft('ground', 'Studio'));

    fireEvent.keyDown(nameBox(), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledOnce();
  });
});

describe('isRoomDraftChanged', () => {
  it('sees a change of name, icon, floor or colour', () => {
    const draft = roomDraftOf(KITCHEN);

    expect(isRoomDraftChanged(draft, KITCHEN)).toBe(false);
    expect(isRoomDraftChanged({ ...draft, name: ' Kitchen ' }, KITCHEN)).toBe(false);
    expect(isRoomDraftChanged({ ...draft, floorId: 'first' }, KITCHEN)).toBe(true);
    expect(isRoomDraftChanged({ ...draft, color: 'teal' }, KITCHEN)).toBe(true);
    expect(isRoomDraftChanged({ ...draft, icon: 'bath' }, KITCHEN)).toBe(true);
  });
});
