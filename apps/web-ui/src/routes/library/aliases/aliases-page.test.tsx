/**
 * The aliases' list: what needs a look first, then family by family, folded and paged; narrowed,
 * sorted, switched and right-clicked from its rows. And New alias: from devices, a stored value, a
 * formula, code.
 */
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAlias, updateAlias } from '@/library/api';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { useLive } from '@/live/live-store';
import {
  GUEST_MODE,
  HOUSE_TEMPERATURE,
  listItemOf,
  sampleAliasCache,
  signIn,
} from '@/testing/alias-samples';

import { AliasesPage } from './aliases-page';

vi.mock('@/library/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createAlias: vi.fn(),
  updateAlias: vi.fn(),
}));

/**
 * Where the app is.
 *
 * @returns The address.
 */
function Address() {
  const { pathname, search } = useLocation();

  return <output aria-label="Address">{`${pathname}${search}`}</output>;
}

/**
 * Renders the list.
 *
 * @param cache - What it reads.
 * @param at - Where it opens.
 */
function renderList(
  cache: QueryClient,
  at: string | { readonly pathname: string; readonly state: unknown } = '/aliases',
): void {
  render(
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/aliases/new" element={<AliasesPage isCreating />} />
          <Route path="/aliases" element={<AliasesPage />}>
            <Route path=":aliasId" element={<p>The alias</p>} />
          </Route>
        </Routes>
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * The names listed, in order.
 *
 * @returns The names.
 */
const listed = (): (string | null)[] =>
  [...document.querySelectorAll('[data-editor-row] b')].map((name) => name.textContent);

/**
 * The dialog open.
 *
 * @returns What is asked of it.
 */
const dialog = () => within(screen.getByRole('dialog'));

/**
 * What New alias asked for.
 *
 * @returns The request.
 */
const asked = () => vi.mocked(createAlias).mock.lastCall?.[0];

beforeEach(() => {
  useLive.getState().reset();
  signIn(['alias:read', 'alias:write', 'history:read']);
  vi.mocked(updateAlias).mockReset();
  vi.mocked(createAlias).mockReset().mockResolvedValue(HOUSE_TEMPERATURE);
});

describe('the list of aliases', () => {
  it('puts what needs a look first, and folds a group away', () => {
    renderList(sampleAliasCache(false));

    expect(listed()).toEqual([
      'Garage power',
      'Washing done',
      'House temperature',
      'Downstairs lights',
      'Guest mode',
      'Living room thermostat',
    ]);
    expect(screen.getByText('Line 8 · avg() got None')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Need a look/u }));
    expect(listed()[0]).toBe('House temperature');
  });

  it('is paged, and says when a group goes on', () => {
    const cache = sampleAliasCache(false);

    cache.setQueryData(
      LIBRARY_QUERY_KEYS.aliases,
      Array.from({ length: 60 }, (unused, index) => ({
        ...listItemOf(HOUSE_TEMPERATURE),
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        name: `Sensor ${String(index).padStart(2, '0')}`,
      })),
    );
    renderList(cache);

    const first = listed().length;

    expect(first).toBeLessThan(60);
    fireEvent.click(screen.getByRole('button', { name: /next/iu }));
    expect(listed()[0]).toBe(`Sensor ${String(first)}`);
    expect(screen.getByText('60 · continued')).toBeTruthy();
  });

  it('goes back to the page an alias opened from it is on', async () => {
    const cache = sampleAliasCache(false);
    const sensors = Array.from({ length: 60 }, (unused, index) => ({
      ...listItemOf(HOUSE_TEMPERATURE),
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      name: `Sensor ${String(index).padStart(2, '0')}`,
    }));

    cache.setQueryData(LIBRARY_QUERY_KEYS.aliases, sensors);
    renderList(cache, { pathname: '/aliases', state: { returnedFrom: sensors[55]?.id } });

    await waitFor(() => {
      expect(listed()).toContain('Sensor 55');
    });
  });

  it('keeps only what is asked for, and goes back to all of it', () => {
    renderList(sampleAliasCache(false), '/aliases?status=failing');

    expect(listed()).toEqual(['Washing done']);
    fireEvent.click(screen.getByRole('button', { name: /Filter/u }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Failing/u }));
    expect(listed()).toHaveLength(6);
    // By room, or in one run.
    fireEvent.click(screen.getByRole('radio', { name: 'Room' }));
    expect(screen.getByRole('button', { name: /^Living room/u })).toBeTruthy();
  });

  it('enables from the switch, and opens from the menu of the right button', async () => {
    vi.mocked(updateAlias).mockResolvedValue({ ...GUEST_MODE, isEnabled: true });
    renderList(sampleAliasCache(false));
    fireEvent.click(screen.getByRole('switch', { name: 'Guest mode enabled' }));
    await waitFor(() => {
      expect(updateAlias).toHaveBeenCalledWith(GUEST_MODE.id, { isEnabled: true });
    });

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Open Guest mode' }));

    const menu = within(await screen.findByRole('menu'));

    expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Open↵',
      'Rename',
      'Enable',
      'Copy ID',
      'Duplicate',
      'Export',
      'Delete',
    ]);
    fireEvent.click(menu.getByRole('menuitem', { name: /^Open/u }));
    expect(await screen.findByText('The alias')).toBeTruthy();
  });

  it('says what an alias is when there are none', () => {
    renderList(sampleAliasCache(true));

    expect(screen.getByText('No aliases yet')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /New alias/u }).length).toBeGreaterThan(0);
  });

  it('lets nobody change anything without the right to', () => {
    signIn(['alias:read']);
    renderList(sampleAliasCache(false));

    expect(screen.queryByRole('button', { name: 'New alias' })).toBeNull();
    expect(
      screen.getByRole('switch', { name: 'Guest mode enabled' }).hasAttribute('disabled'),
    ).toBe(true);
  });
});

describe('New alias', () => {
  it('takes what the devices are: type, name and values', async () => {
    renderList(sampleAliasCache(false), '/aliases/new');

    const create = () => dialog().getByRole('button', { name: 'Create' });

    expect(create().hasAttribute('disabled')).toBe(true);
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Hall light' }));
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Kitchen light' }));

    expect(dialog().getByRole('combobox', { name: /^Becomes/u }).textContent).toContain('Light');
    expect(dialog().getByRole('textbox', { name: 'Name' }).getAttribute('value')).toBe('2 lights');
    expect(dialog().getByText('On')).toBeTruthy();
    fireEvent.change(dialog().getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Downstairs' },
    });
    fireEvent.click(create());

    await waitFor(() => {
      expect(asked()).toMatchObject({
        name: 'Downstairs',
        behavesAs: 'light',
        device: { kind: 'shared' },
        parts: {
          on: { from: 'entities', entities: ['light.hall', 'light.kitchen'], rule: 'any' },
          brightness: { from: 'entities', rule: 'average' },
        },
      });
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Address').textContent).toBe(`/aliases/${HOUSE_TEMPERATURE.id}`);
    });
  });

  it('makes nothing out of devices that cannot be what is picked', () => {
    renderList(sampleAliasCache(false), '/aliases/new');
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Kitchen temperature' }));
    expect(dialog().getByText('Now it would be').textContent).toContain('22.1 °C');
    fireEvent.click(dialog().getByRole('combobox', { name: /^Becomes/u }));
    fireEvent.click(screen.getByRole('option', { name: 'Switch' }));

    expect(dialog().getByText('These devices cannot be that: choose another')).toBeTruthy();
    expect(dialog().getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);
  });

  it('works a formula out as it is written', async () => {
    renderList(sampleAliasCache(false), '/aliases/new');
    fireEvent.click(dialog().getByRole('radio', { name: 'Formula or code' }));
    fireEvent.change(dialog().getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Warmer' },
    });
    fireEvent.change(dialog().getByRole('textbox', { name: /^Formula/u }), {
      target: { value: 'sensor.kitchen_temperature + 1' },
    });

    expect(await dialog().findByText('23.1')).toBeTruthy();
    fireEvent.click(dialog().getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(asked()?.parts).toEqual({
        value: { from: 'formula', formula: 'sensor.kitchen_temperature + 1' },
      });
    });
  });

  it('opens on the code when that is what is left to write', async () => {
    renderList(sampleAliasCache(false), '/aliases/new');
    fireEvent.click(dialog().getByRole('radio', { name: 'Formula or code' }));
    fireEvent.click(dialog().getByRole('radio', { name: 'Code' }));
    fireEvent.change(dialog().getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Mine' },
    });
    fireEvent.click(dialog().getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(asked()?.parts).toEqual({ value: { from: 'code', function: 'value' } });
    });
    expect(asked()?.code).toMatch(/^def value\(\):/u);
    await waitFor(() => {
      expect(screen.getByLabelText('Address').textContent).toContain('?tab=code');
    });
  });
});
