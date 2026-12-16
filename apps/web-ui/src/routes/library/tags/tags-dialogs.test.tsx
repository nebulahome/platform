/**
 * The Tags page's dialog, opened from its tiles: a tag's contents, its form and the way back, the
 * delete question, and taking a tag off a thing.
 *
 * The library's reads are the sample house; the writes are stood in for.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@nebulahome/ui';

import {
  createTag,
  fetchDevices,
  fetchEntities,
  fetchIcons,
  fetchTags,
  updateDevice,
  updateEntity,
  updateTag,
} from '@/library/api';
import { TagsPage } from '@/routes/library/tags-page';
import { signIn } from '@/testing/alias-samples';
import {
  seedTagSamples,
  TAG_SAMPLE_DEVICES,
  TAG_SAMPLE_ENTITIES,
  TAG_SAMPLE_TAGS,
} from '@/testing/tag-samples';

vi.mock('@/library/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchIcons: vi.fn(),
  fetchTags: vi.fn(),
  fetchDevices: vi.fn(),
  fetchEntities: vi.fn(),
  createTag: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
  updateDevice: vi.fn(),
  updateEntity: vi.fn(),
}));

/**
 * Renders the page over the sample house, as somebody who may change everything.
 */
function renderPage(): void {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });

  signIn(['tag:read', 'tag:write', 'device:write', 'entity:write', 'user:read']);
  render(
    <QueryClientProvider client={seedTagSamples(cache)}>
      <MemoryRouter initialEntries={['/tags']}>
        <TagsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * The open dialog.
 *
 * @returns It.
 */
function dialog(): HTMLElement {
  return screen.getByRole('dialog', { hidden: true });
}

/**
 * Opens a tag's contents from its tile.
 *
 * @param name - The tag's name.
 */
function openTag(name: string): void {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Open ${name},`, 'u') }));
}

beforeEach(() => {
  vi.mocked(fetchIcons).mockResolvedValue([]);
  vi.mocked(fetchTags).mockResolvedValue([...TAG_SAMPLE_TAGS]);
  vi.mocked(fetchDevices).mockResolvedValue([...TAG_SAMPLE_DEVICES]);
  vi.mocked(fetchEntities).mockResolvedValue([...TAG_SAMPLE_ENTITIES]);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('a tag’s contents', () => {
  it('lists what the tag is on, room by room, with the role that reaches it', () => {
    renderPage();
    openTag('Ospiti');

    const box = within(dialog());

    expect(box.getByRole('heading', { name: 'Ospiti', hidden: true })).toBeTruthy();
    expect(box.getByText('1 device · 1 room')).toBeTruthy();
    expect(box.getByText('Camera')).toBeTruthy();
    expect(box.getByText('Lampada comodino')).toBeTruthy();
    expect(dialog().textContent).toContain(
      'People with the role Ospiti can use only what carries this tag.',
    );
  });

  it('says when a tag is on nothing', () => {
    renderPage();
    openTag('Natale');

    expect(within(dialog()).getByText('No devices or entities')).toBeTruthy();
    expect(within(dialog()).getByText("Natale isn't on anything yet.")).toBeTruthy();
  });

  it('searches a tag on more than eight things', () => {
    renderPage();
    openTag('Batteria');

    const box = within(dialog());

    fireEvent.change(box.getByRole('searchbox', { name: 'Search in Batteria', hidden: true }), {
      target: { value: 'camera' },
    });

    expect(box.getByText('Sensore finestra')).toBeTruthy();
    expect(box.queryByText('Sensore porta')).toBeNull();
  });

  it('takes the tag off a thing, and puts it back on Undo', async () => {
    vi.mocked(updateDevice).mockImplementation(async (id) =>
      Promise.resolve(
        TAG_SAMPLE_DEVICES.find((device) => device.id === id) ?? TAG_SAMPLE_DEVICES[0]!,
      ),
    );
    const success = vi.spyOn(toast, 'success');

    renderPage();
    openTag('Esterno');

    fireEvent.click(
      within(dialog()).getByRole('button', {
        name: 'Take Esterno off Luce giardino',
        hidden: true,
      }),
    );

    await waitFor(() => {
      expect(updateDevice).toHaveBeenCalledWith('luce-giardino', { tagIds: ['t3'] });
    });

    const said = success.mock.calls.at(-1)?.[0];

    expect(said?.title).toBe('Took Esterno off Luce giardino');
    said?.action?.onSelect();

    await waitFor(() => {
      expect(updateDevice).toHaveBeenLastCalledWith('luce-giardino', { tagIds: ['t1', 't3'] });
    });
  });
});

describe('the tag form', () => {
  it('goes from the contents to the form and back, saving only a change', async () => {
    vi.mocked(updateTag).mockResolvedValue({ ...TAG_SAMPLE_TAGS[7]!, name: 'Guests' });
    renderPage();
    openTag('Ospiti');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Edit Ospiti', hidden: true }));

    const box = within(dialog());
    const save = box.getByRole('button', { name: 'Save', hidden: true });

    expect(box.getByRole('heading', { name: 'Edit tag', hidden: true })).toBeTruthy();
    expect(save.hasAttribute('disabled')).toBe(true);

    fireEvent.click(box.getByRole('button', { name: 'Cancel', hidden: true }));
    expect(within(dialog()).getByRole('heading', { name: 'Ospiti', hidden: true })).toBeTruthy();

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Edit Ospiti', hidden: true }));
    fireEvent.change(within(dialog()).getByRole('textbox', { name: /Name/u, hidden: true }), {
      target: { value: 'Guests' },
    });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save', hidden: true }));

    await waitFor(() => {
      expect(updateTag).toHaveBeenCalledWith('t8', { name: 'Guests' });
    });
  });

  it('asks before deleting, naming the role that loses access', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Ospiti' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete', hidden: true }));

    expect(dialog().textContent).toContain(
      'Delete Ospiti? It comes off 1 device, and the role Ospiti loses access to them.',
    );

    // Escape takes the question back first, and leaves the form open.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(dialog().textContent).not.toContain('loses access');
    expect(within(dialog()).getByRole('heading', { name: 'Edit tag', hidden: true })).toBeTruthy();
  });
});

/**
 * Opens what a tag groups from its contents' Add.
 *
 * @param name - The tag's name.
 */
function openPick(name: string): void {
  openTag(name);
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Add', hidden: true }));
}

/**
 * A checkbox in the dialog, by its name.
 *
 * @param name - What it is called.
 * @returns It.
 */
function tick(name: string): HTMLElement {
  return within(dialog()).getByRole('checkbox', { name, hidden: true });
}

describe('what a tag groups', () => {
  it('ticks the shown devices of a room at once, mixed while only some are', () => {
    renderPage();
    openPick('Clima');

    expect(
      within(dialog()).getByRole('heading', { name: 'What Clima groups', hidden: true }),
    ).toBeTruthy();
    expect(tick('Every device in Camera').getAttribute('aria-checked')).toBe('mixed');

    fireEvent.click(tick('Every device in Camera'));

    expect(tick('Every device in Camera').getAttribute('aria-checked')).toBe('true');
    expect(tick('Lampada comodino').getAttribute('aria-checked')).toBe('true');
    expect(dialog().textContent).toContain('2 to add');
  });

  it('ticks a device and its entities apart', () => {
    renderPage();
    openPick('Clima');

    expect(tick('Termometro cucina').getAttribute('aria-checked')).toBe('false');
    expect(tick('Termometro cucina · Humidity').getAttribute('aria-checked')).toBe('true');
    expect(dialog().textContent).toContain('2 of 3 entities');

    fireEvent.click(tick('Termometro cucina'));

    expect(tick('Termometro cucina').getAttribute('aria-checked')).toBe('true');
    expect(tick('Termometro cucina · Humidity').getAttribute('aria-checked')).toBe('true');
    expect(within(dialog()).getByText('Added')).toBeTruthy();
  });

  it('sends only what changed, and puts it back on Undo', async () => {
    const success = vi.spyOn(toast, 'success');

    vi.mocked(updateDevice).mockResolvedValue(TAG_SAMPLE_DEVICES[0]!);
    vi.mocked(updateEntity).mockResolvedValue(TAG_SAMPLE_ENTITIES[0]!);
    renderPage();
    openPick('Clima');

    const save = within(dialog()).getByRole('button', { name: 'Save', hidden: true });

    expect(save.hasAttribute('disabled')).toBe(true);

    fireEvent.click(tick('Termometro cucina'));
    fireEvent.keyDown(tick('Termometro cucina · Humidity'), { key: ' ' });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save', hidden: true }));

    await waitFor(() => {
      expect(success).toHaveBeenCalled();
    });
    expect(updateDevice).toHaveBeenCalledTimes(1);
    expect(updateDevice).toHaveBeenCalledWith('termometro-cucina', { tagIds: ['t2', 't7'] });
    expect(updateEntity).toHaveBeenCalledTimes(1);
    expect(updateEntity).toHaveBeenCalledWith('sensor.termometro_cucina_umidita', { tagIds: [] });

    const said = success.mock.calls.at(-1)?.[0];

    expect(said?.title).toBe('Clima: 1 added, 1 taken off');
    said?.action?.onSelect();

    await waitFor(() => {
      expect(updateDevice).toHaveBeenLastCalledWith('termometro-cucina', { tagIds: ['t2'] });
    });
    expect(updateEntity).toHaveBeenLastCalledWith('sensor.termometro_cucina_umidita', {
      tagIds: ['t7'],
    });
  });

  it('asks what a new tag groups once it is made, with Skip to leave it empty', async () => {
    const made = {
      ...TAG_SAMPLE_TAGS[0]!,
      id: 't11',
      key: 'giardino',
      name: 'Giardino',
      deviceCount: 0,
      entityCount: 1,
    };

    vi.mocked(createTag).mockResolvedValue(made);
    vi.mocked(fetchTags).mockResolvedValue([...TAG_SAMPLE_TAGS, made]);
    renderPage();

    fireEvent.click(screen.getAllByRole('button', { name: 'New tag' })[0]!);
    fireEvent.change(within(dialog()).getByRole('textbox', { name: /Name/u, hidden: true }), {
      target: { value: 'Giardino' },
    });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Create tag', hidden: true }));

    const heading = await within(dialog()).findByRole('heading', {
      name: 'What Giardino groups',
      hidden: true,
    });

    expect(heading).toBeTruthy();
    expect(dialog().textContent).toContain('Tag made.');
    // The first colour no tag has, and the icon the name suggests.
    expect(createTag).toHaveBeenCalledWith({ name: 'Giardino', color: 'lime', icon: 'trees' });

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Skip', hidden: true }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
    });
  });
});
