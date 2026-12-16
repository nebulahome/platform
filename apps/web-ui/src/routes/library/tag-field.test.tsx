/**
 * The tag field: chips for what is on the row, folding to two rows, and the tag picker - every tag
 * with a tick, a search that can turn into "Add “x”", and the Add tag form.
 *
 * Every behaviour here is one that a screenshot cannot show has broken: the keys, what the panel
 * offers, and the path from a typed name to a tag that did not exist a moment ago.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TagView } from '@nebulahome/contracts';

import { createTag, fetchIcons, fetchTags } from '@/library/api';

import { TagField, type TagFieldProps } from './tag-field';

vi.mock('@/library/api', () => ({
  fetchTags: vi.fn(),
  createTag: vi.fn(),
  fetchIcons: vi.fn(),
  LIBRARY_QUERY_KEYS: { tags: ['library', 'tags'], icons: ['library', 'icons'] },
}));

/**
 * A tag, for lists that vary one of them.
 *
 * @param id - Its id, and its key.
 * @param name - What it is called.
 * @param deviceCount - How many devices carry it.
 * @param entityCount - How many entities carry it.
 * @returns The tag.
 */
function tag(id: string, name: string, deviceCount = 0, entityCount = 0): TagView {
  return { id, key: id, name, color: 'teal', icon: null, deviceCount, entityCount };
}

const TAGS = [tag('a', 'Città', 3, 1), tag('b', 'Energia', 1, 0), tag('c', 'Extra', 0, 2)];

/**
 * Renders the field with some tags on the row.
 *
 * @param props - What the test changes.
 * @returns The change callback.
 */
async function renderField(props: Partial<TagFieldProps> = {}) {
  const onChange = vi.fn();

  render(
    <QueryClientProvider client={new QueryClient()}>
      <TagField value={['b']} onChange={onChange} canCreate {...props} />
    </QueryClientProvider>,
  );
  await screen.findByText('Energia');

  return { onChange };
}

/**
 * Opens the panel from the box.
 *
 * @returns The panel's search.
 */
async function open(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('combobox'));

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
  vi.mocked(fetchTags).mockResolvedValue(TAGS);
  vi.mocked(fetchIcons).mockResolvedValue([]);
  vi.mocked(createTag).mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the box', () => {
  it('shows the chips with a ×, and takes a tag off with it', async () => {
    const { onChange } = await renderField({ value: ['a', 'b'] });

    fireEvent.click(screen.getByRole('button', { name: /remove energia/iu }));

    expect(onChange).toHaveBeenCalledWith(['a']);
  });

  it('takes the last tag off with Backspace', async () => {
    const { onChange } = await renderField({ value: ['a', 'b'] });

    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Backspace' });

    expect(onChange).toHaveBeenCalledWith(['a']);
  });

  it('folds what does not fit in two rows into "+N tags"', async () => {
    // Three chips to a row, 32 px apart; the "+N" chip sits where the next chip would.
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function measure(
      this: HTMLElement,
    ) {
      const box = this.parentElement;

      if (box === null || (!this.hasAttribute('data-chip') && !this.hasAttribute('data-more'))) {
        return 0;
      }

      const shown = [...box.querySelectorAll<HTMLElement>('[data-chip]')].filter(
        (chip) => !chip.hidden,
      );
      const place = this.hasAttribute('data-more') ? shown.length : shown.indexOf(this);

      return Math.floor(place / 3) * 32;
    });

    const many = Array.from({ length: 8 }, (unused, index) =>
      tag(`t${String(index)}`, `T${String(index)}`),
    );

    vi.mocked(fetchTags).mockResolvedValue([...many, ...TAGS]);
    // Nine chips: six fit two rows, the "+N" would be the seventh, so the sixth folds too.
    await renderField({ value: ['b', ...many.map((each) => each.id)] });

    expect(await screen.findByRole('button', { name: '+4 tags' })).toBeTruthy();
  });
});

describe('the panel', () => {
  it('lists every tag in name order with the chosen ticked, and the counts', async () => {
    await renderField();
    await open();

    expect(rows()).toEqual(['Città3 devices', 'Energia1 device', 'ExtraNo devices']);
    expect(screen.getByRole('option', { name: /energia/iu }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('counts entities when tagging an entity', async () => {
    await renderField({ counts: 'entities' });
    await open();

    expect(rows()).toEqual(['Città1 entity', 'EnergiaNo entities', 'Extra2 entities']);
  });

  it('narrows as you type, accents aside, and Enter ticks the lit row', async () => {
    const { onChange } = await renderField();
    const search = await open();

    fireEvent.change(search, { target: { value: 'citta' } });

    expect(rows()[0]).toContain('Città');

    fireEvent.keyDown(search, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith(['b', 'a']);
  });

  it('offers to add a name no tag has, and opens the form with it', async () => {
    await renderField();
    const search = await open();

    fireEvent.change(search, { target: { value: 'Giardino' } });
    fireEvent.click(screen.getByRole('option', { name: /add “giardino”/iu }));

    const name = await screen.findByRole('textbox', { name: 'Name' });

    expect((name as HTMLInputElement).value).toBe('Giardino');
  });

  it('makes the tag, ticks it and goes back to the list', async () => {
    const made = tag('n', 'Giardino');

    vi.mocked(createTag).mockResolvedValue(made);

    const { onChange } = await renderField();
    const search = await open();

    fireEvent.change(search, { target: { value: 'Giardino' } });
    fireEvent.click(screen.getByRole('option', { name: /add “giardino”/iu }));
    vi.mocked(fetchTags).mockResolvedValue([...TAGS, made]);
    fireEvent.click(await screen.findByRole('button', { name: 'Add tag' }));

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(['b', 'n']);
    });
    expect(createTag).toHaveBeenCalledWith({ name: 'Giardino', color: 'red', icon: 'trees' });
    expect(await screen.findByRole('searchbox')).toBeTruthy();
  });

  it('will not add a name another tag has', async () => {
    await renderField();
    await open();

    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), {
      target: { value: 'ENERGIA' },
    });

    expect(
      screen
        .getAllByRole('button', { name: 'Add tag' })
        .some((button) => (button as HTMLButtonElement).disabled),
    ).toBe(true);
  });

  it('offers no way to make a tag without the right', async () => {
    await renderField({ canCreate: false });
    const search = await open();

    fireEvent.change(search, { target: { value: 'Giardino' } });

    expect(screen.queryByRole('option', { name: /add “/iu })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add tag' })).toBeNull();
  });

  it('closes on Escape without reaching a dialog around it', async () => {
    const onDocumentKey = vi.fn();

    document.addEventListener('keydown', onDocumentKey);
    await renderField();

    const search = await open();

    fireEvent.keyDown(search, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('searchbox')).toBeNull();
    });
    expect(onDocumentKey).not.toHaveBeenCalled();
    document.removeEventListener('keydown', onDocumentKey);
  });

  it('lists the tags with their meta inside the listbox', async () => {
    await renderField();
    await open();

    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(3);
  });
});
