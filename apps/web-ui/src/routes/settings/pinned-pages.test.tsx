/**
 * The list of pinned pages: adding several in one go, moving them from the keyboard, taking them
 * off, and a pin that leads nowhere now, which is neither listed nor lost.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import type * as PackagesApi from '@/extensions/api';
import { PinnedPages } from '@/routes/settings/pinned-pages';
import { usePreferences } from '@/settings/preferences';
import { aPackage } from '@/testing/package-fixtures';

vi.mock('@/extensions/api', async (original) => ({
  ...(await original<typeof PackagesApi>()),
  fetchPackages: vi.fn(async () => {
    const { ui } = aPackage();

    return Promise.resolve([
      aPackage({
        id: 'music',
        name: 'Music',
        ui: ui === null ? null : { ...ui, page: true, sidebar: {} },
      }),
    ]);
  }),
}));

/**
 * Renders the setting for somebody who may read the automations, the devices and the packages.
 *
 * @param pinnedPages - What they pinned.
 */
function renderWith(pinnedPages: readonly string[]): void {
  usePreferences.setState({ pinnedPages });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PinnedPages />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * The names in the list, in order.
 *
 * @returns The names, from each row's grip.
 */
function listed(): (string | null)[] {
  return screen
    .getAllByRole('button', { name: /^Move /u })
    .map((grip) => grip.getAttribute('aria-label'));
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  useSession.setState({
    can: (key: string) => ['automation:read', 'device:read', 'package:read'].includes(key),
  });
});

describe('PinnedPages', () => {
  it('adds several pages in one go: the menu stays open and each joins at the end', async () => {
    renderWith([]);
    fireEvent.click(screen.getByRole('button', { name: 'Add a page' }));

    const menu = within(screen.getByRole('listbox', { name: 'Pinned pages' }));

    fireEvent.click(menu.getByRole('option', { name: 'Devices' }));
    fireEvent.click(await menu.findByRole('option', { name: 'Music' }));

    expect(usePreferences.getState().pinnedPages).toEqual(['/devices', '/packages/music/app']);
    expect(listed()).toEqual(['Move Devices', 'Move Music']);

    fireEvent.click(menu.getByRole('option', { name: 'Devices' }));

    expect(usePreferences.getState().pinnedPages).toEqual(['/packages/music/app']);
  });

  it('offers only the pages the role may see', () => {
    renderWith([]);
    fireEvent.click(screen.getByRole('button', { name: 'Add a page' }));

    expect(screen.getByRole('option', { name: 'Automations' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Scenes' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Calendar' })).toBeNull();
  });

  it('moves a page with the arrow keys, and says where it went', () => {
    renderWith(['/devices', '/automations']);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Automations' }), { key: 'ArrowUp' });

    expect(usePreferences.getState().pinnedPages).toEqual(['/automations', '/devices']);
    expect(screen.getByText('Automations: place 1 of 2')).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Automations' }), { key: 'ArrowUp' });

    expect(usePreferences.getState().pinnedPages).toEqual(['/automations', '/devices']);
  });

  it('takes a page off from its row', () => {
    renderWith(['/devices', '/automations']);
    fireEvent.click(screen.getByRole('button', { name: 'Unpin Devices' }));

    expect(usePreferences.getState().pinnedPages).toEqual(['/automations']);
  });

  it('neither lists nor loses the pin of a package that is stopped', () => {
    renderWith(['/devices', '/packages/stopped/app', '/automations']);

    expect(listed()).toEqual(['Move Devices', 'Move Automations']);

    fireEvent.click(screen.getByRole('button', { name: 'Add a page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear 2' }));

    expect(usePreferences.getState().pinnedPages).toEqual(['/packages/stopped/app']);
  });
});
