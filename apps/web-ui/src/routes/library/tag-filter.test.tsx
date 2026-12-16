/**
 * The Tag facet: ticking and unticking report ids, "No tag" for things with none, Clear, what the
 * trigger says, and a listbox its trigger owns (so a Filter sheet stays open on a press in it).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TagView } from '@nebulahome/contracts';

import { NO_TAG } from '@/lib/tag-icons';
import { fetchIcons, fetchTags } from '@/library/api';

import { TagFilter, type TagFilterProps } from './tag-filter';

vi.mock('@/library/api', () => ({
  fetchTags: vi.fn(),
  fetchIcons: vi.fn(),
  LIBRARY_QUERY_KEYS: { tags: ['library', 'tags'], icons: ['library', 'icons'] },
}));

/**
 * A tag.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @returns The tag.
 */
function tag(id: string, name: string): TagView {
  return { id, key: id, name, color: 'teal', icon: null, deviceCount: 0, entityCount: 0 };
}

const COUNTS = new Map([
  ['a', 3],
  ['b', 1],
  ['c', 2],
  [NO_TAG, 4],
]);

/**
 * Renders the facet.
 *
 * @param props - What the test changes.
 * @returns The change callback.
 */
async function renderFilter(props: Partial<TagFilterProps> = {}) {
  const onChange = vi.fn();

  render(
    <QueryClientProvider client={new QueryClient()}>
      <TagFilter
        label="Tag"
        values={[]}
        onChange={onChange}
        counts={COUNTS}
        countWord={(count) => `${String(count)} devices`}
        {...props}
      />
    </QueryClientProvider>,
  );
  await screen.findByRole('combobox', { name: 'Tag' });

  return { onChange };
}

/** Opens the panel. */
async function open(): Promise<void> {
  fireEvent.click(screen.getByRole('combobox', { name: 'Tag' }));
  await screen.findByRole('searchbox');
}

beforeEach(() => {
  vi.mocked(fetchTags).mockResolvedValue([
    tag('a', 'Esterno'),
    tag('b', 'Notte'),
    tag('c', 'Clima'),
  ]);
  vi.mocked(fetchIcons).mockResolvedValue([]);
});

describe('TagFilter', () => {
  it('ticks and unticks by id', async () => {
    const { onChange } = await renderFilter({ values: ['b'] });

    await open();
    fireEvent.click(await screen.findByRole('option', { name: /esterno/iu }));
    fireEvent.click(screen.getByRole('option', { name: /notte/iu }));

    expect(onChange).toHaveBeenNthCalledWith(1, ['b', 'a']);
    expect(onChange).toHaveBeenNthCalledWith(2, []);
  });

  it('offers "No tag" first, with its count', async () => {
    const { onChange } = await renderFilter();

    await open();

    const first = (await screen.findAllByRole('option'))[0];

    expect(first?.textContent).toBe('No tag4 devices');
    fireEvent.click(screen.getByRole('option', { name: /no tag/iu }));
    expect(onChange).toHaveBeenCalledWith([NO_TAG]);
  });

  it('clears every choice', async () => {
    const { onChange } = await renderFilter({ values: ['a', NO_TAG] });

    await open();
    fireEvent.click(screen.getByRole('button', { name: /clear 2/iu }));

    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('says Any, the names, or the first and how many more', async () => {
    await renderFilter({ values: ['a', 'b', 'c'] });

    const trigger = screen.getByRole('combobox', { name: 'Tag' });

    expect(await screen.findByText('Esterno')).toBeTruthy();
    expect(trigger.textContent).toContain('+2');
  });

  it('names its listbox from the trigger', async () => {
    await renderFilter();
    await open();

    const trigger = screen.getByRole('combobox', { name: 'Tag' });

    expect(trigger.getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
  });
});
