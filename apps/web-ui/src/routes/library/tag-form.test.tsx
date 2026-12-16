/**
 * The tag form: the icon follows the name until one is picked, a name another tag has is refused
 * (case and accents aside, the edited tag aside), a glyph nobody chose is stored as none, and Enter
 * submits only a valid draft.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TagView } from '@nebulahome/contracts';

import { fetchIcons } from '@/library/api';

import {
  isTagDraftChanged,
  newTagDraft,
  storedIconOf,
  tagDraftClash,
  tagDraftOf,
  TagFormFields,
  type TagDraft,
} from './tag-form';

vi.mock('@/library/api', () => ({
  fetchIcons: vi.fn(),
  LIBRARY_QUERY_KEYS: { icons: ['library', 'icons'] },
}));

/**
 * A tag with only what the form reads.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param icon - Its icon.
 * @returns The tag.
 */
function tag(id: string, name: string, icon: string | null = null): TagView {
  return { id, key: id, name, color: 'red', icon, deviceCount: 0, entityCount: 0 };
}

const CITTA = tag('a', 'Città');
const ESTERNO = tag('b', 'Esterno', 'trees');
const TAGS = [CITTA, ESTERNO];

/**
 * Renders the fields around a draft they own, the way a dialog does.
 *
 * @param start - The draft to begin with.
 * @param editing - The tag being edited.
 * @returns The submit callback and a way to read the draft.
 */
function renderForm(start: TagDraft, editing?: TagView) {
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
      <TagFormFields
        draft={draft}
        onChange={setDraft}
        tags={TAGS}
        editing={editing}
        swatchSize="medium"
        hasPreview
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

beforeEach(() => {
  vi.mocked(fetchIcons).mockResolvedValue([]);
});

describe('the icon', () => {
  it('follows the name until one is picked', () => {
    const { draft } = renderForm(newTagDraft(TAGS));

    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Batteria' },
    });

    expect(draft().icon).toBe('battery-medium');
    expect(draft().isIconAuto).toBe(true);
  });

  it('stays put while editing a tag', () => {
    const { draft } = renderForm(tagDraftOf(ESTERNO), ESTERNO);

    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Batteria' },
    });

    expect(draft().icon).toBe('trees');
  });

  it('counts a suggestion as picked', () => {
    expect(newTagDraft(TAGS, 'Holiday', { color: 'cyan', icon: 'plane' })).toEqual({
      name: 'Holiday',
      icon: 'plane',
      isIconAuto: false,
      color: 'cyan',
    });
  });
});

describe('the name clash', () => {
  it('folds case and accents and shows the other tag’s name', () => {
    renderForm(newTagDraft(TAGS, 'CITTA'));

    expect(screen.getByText("There's already a tag called “Città”.")).toBeTruthy();
  });

  it('ignores the tag being edited', () => {
    expect(tagDraftClash(tagDraftOf(CITTA), TAGS, CITTA)).toBeUndefined();
  });
});

describe('storedIconOf', () => {
  it('keeps none for the glyph nobody chose', () => {
    expect(storedIconOf(newTagDraft(TAGS, 'Zzz'))).toBeNull();
    expect(storedIconOf(tagDraftOf(CITTA), CITTA)).toBeNull();
  });

  it('keeps a picked or suggested icon', () => {
    expect(storedIconOf(newTagDraft(TAGS, 'Batteria'))).toBe('battery-medium');
    expect(storedIconOf({ ...newTagDraft(TAGS, 'Zzz'), isIconAuto: false })).toBe('tag');
  });

  it('makes an untouched tag unchanged', () => {
    expect(isTagDraftChanged(tagDraftOf(CITTA), CITTA)).toBe(false);
    expect(isTagDraftChanged({ ...tagDraftOf(CITTA), color: 'blue' }, CITTA)).toBe(true);
  });
});

describe('Enter', () => {
  it('submits a valid draft', () => {
    const { onSubmit } = renderForm(newTagDraft(TAGS, 'Giardino'));

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Enter' });

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('does nothing while the name is blank or clashes', () => {
    const { onSubmit } = renderForm(newTagDraft(TAGS, 'Esterno'));
    const input = screen.getByRole('textbox', { name: 'Name' });

    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: '  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('the colour', () => {
  it('keeps focus in the name', () => {
    const { draft } = renderForm(newTagDraft(TAGS, 'Giardino'));

    fireEvent.click(screen.getByRole('radio', { name: /blue/iu }));

    expect(draft().color).toBe('blue');
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
  });
});
