/**
 * The tags page: a tile per tag with what it is on, a search that finds a tag by its things, the
 * empty page's suggestions and the no-match message.
 *
 * The library's reads are the sample house, seeded in the cache; only the icons and the writes are
 * stood in for.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TagView } from '@nebulahome/contracts';

import { fetchIcons } from '@/library/api';
import { signIn } from '@/testing/alias-samples';
import { seedTagSamples } from '@/testing/tag-samples';

import { TagsPage } from './tags-page';

vi.mock('@/library/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchIcons: vi.fn(),
  createTag: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
  updateDevice: vi.fn(),
  updateEntity: vi.fn(),
}));

/**
 * Renders the page over the sample house.
 *
 * @param options - What differs.
 * @param options.at - Where it opens.
 * @param options.tags - The tags listed.
 * @param options.permissions - What the viewer holds.
 */
function renderPage(
  options: {
    readonly at?: string;
    readonly tags?: readonly TagView[];
    readonly permissions?: readonly string[];
  } = {},
): void {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });

  signIn(options.permissions ?? ['tag:read', 'tag:write', 'device:write', 'entity:write']);
  render(
    <QueryClientProvider client={seedTagSamples(cache, options.tags)}>
      <MemoryRouter initialEntries={[options.at ?? '/tags']}>
        <TagsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(fetchIcons).mockResolvedValue([]);
});

describe('TagsPage', () => {
  it('draws a tile per tag, by name, with what it is on', () => {
    renderPage();

    const tiles = screen.getAllByRole('button', { name: /^Open / });

    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual([
      'Open aaa, Nothing yet',
      'Open Batteria, 6 devices · 6 entities',
      'Open Clima, 1 device · 2 entities',
      'Open Consumi, 2 entities',
      'Open Esterno, 3 devices',
      'Open Luci notte, 2 devices',
      'Open Natale, Nothing yet',
      'Open Ospiti, 1 device',
      'Open Sicurezza, 4 devices',
      'Open Vacanza, 2 devices',
    ]);
    expect(screen.getByRole('button', { name: 'Edit Esterno' })).toBeTruthy();
    // In the search, and the tile after the last tag.
    expect(screen.getAllByRole('button', { name: 'New tag' })).toHaveLength(2);
  });

  it('finds a tag by what it is on, and says so under its name', () => {
    renderPage({ at: '/tags?q=giardino' });

    const tiles = screen.getAllByRole('button', { name: /^Open / });

    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual([
      'Open Esterno, 3 devices',
      'Open Luci notte, 2 devices',
    ]);
    expect(tiles[0]?.parentElement?.textContent).toContain('On Luce giardino');
    // The New tag tile is for a blank search.
    expect(screen.queryByText('New tag', { selector: '.add-tile-label' })).toBeNull();
  });

  it('offers suggestions on an empty page, and one fills the form', async () => {
    renderPage({ tags: [] });

    fireEvent.click(screen.getByRole('button', { name: 'Outdoors' }));

    const name = await screen.findByRole('textbox', { name: /Name/u, hidden: true });

    expect((name as HTMLInputElement).value).toBe('Outdoors');
    expect(screen.getByRole('heading', { name: 'New tag', hidden: true })).toBeTruthy();
  });

  it('shows neither suggestions nor New tag to somebody who may only read', () => {
    renderPage({ tags: [], permissions: ['tag:read'] });

    expect(screen.queryByRole('button', { name: 'Outdoors' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New tag' })).toBeNull();
  });

  it('says when nothing matches, and offers to make the tag searched for', async () => {
    renderPage({ at: '/tags?q=zzz' });

    expect(screen.getByText('No tag, and nothing tagged, matches “zzz”.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'New tag “zzz”' }));

    const name = await screen.findByRole('textbox', { name: /Name/u, hidden: true });

    expect((name as HTMLInputElement).value).toBe('zzz');

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(10);
    });
  });
});
