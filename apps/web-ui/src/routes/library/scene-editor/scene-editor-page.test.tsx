/**
 * The scene editor on the sample house: blocks opened, chosen together, set, added, taken out,
 * tried, applied and saved. The API module is stood in for; the cache, the router and the store
 * are the real ones.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SceneView } from '@nebulahome/contracts';
import { Toaster } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { applyScene, createScene, fetchScene, tryScene, updateScene } from '@/library/api';
import {
  GUESTS,
  MOVIE_NIGHT,
  outcomeOf,
  runsOf,
  SCENES,
  seedSceneHouse,
} from '@/testing/scene-samples';

import { SceneEditorPage } from './scene-editor-page';

vi.mock('@/library/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  applyScene: vi.fn(),
  createScene: vi.fn(),
  fetchScene: vi.fn(),
  tryScene: vi.fn(),
  updateScene: vi.fn(),
}));

/** Measures nothing: jsdom has no layout. */
class NoResize {
  /** Observes nothing. */
  public observe(): void {
    // jsdom lays nothing out.
  }

  /** Stops observing nothing. */
  public unobserve(): void {
    // jsdom lays nothing out.
  }

  /** Lets go of nothing. */
  public disconnect(): void {
    // jsdom lays nothing out.
  }
}

/**
 * Opens the editor.
 *
 * @param scene - The scene; none for a new one.
 */
function openEditor(scene?: SceneView): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  seedSceneHouse(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/scenes/${scene?.id ?? 'new'}`]}>
        <Routes>
          <Route path="/scenes" element={<p>The list</p>} />
          <Route path="/scenes/new" element={<SceneEditorPage />} />
          <Route path="/scenes/:sceneId" element={<SceneEditorPage />} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  );
}

/**
 * A block of the grid, by the start of what it says.
 *
 * @param start - "Floor lamp".
 * @returns Its button.
 */
const block = (start: string): HTMLElement =>
  screen.getByRole('button', { name: new RegExp(`^${start} · `, 'u') });

/**
 * What a block says: its name and how it will be, without what its marks add.
 *
 * @param start - The start of it.
 * @returns "Floor lamp · On · 40% · Amber".
 */
const says = (start: string): string =>
  block(start).getAttribute('aria-label')?.split(', ')[0] ?? '';

/**
 * Whether a button cannot be pressed.
 *
 * @param button - The button.
 * @returns True when it is disabled.
 */
const isOff = (button: HTMLElement): boolean => button.hasAttribute('disabled');

/**
 * The panel.
 *
 * @returns What is asked of it.
 */
const panel = () => within(screen.getByRole('complementary', { name: 'Block' }));

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', NoResize);
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchScene).mockImplementation(async (id) =>
    Promise.resolve(SCENES.find((scene) => scene.id === id) ?? MOVIE_NIGHT),
  );
  vi.mocked(updateScene).mockImplementation(async (id, body) =>
    Promise.resolve(Object.assign({ ...MOVIE_NIGHT, id }, body)),
  );
  useSession.setState({ can: () => true });
});

describe('the grid', () => {
  it('draws a row for each kind of thing, each block saying how it will be', () => {
    openEditor(MOVIE_NIGHT);

    expect(
      [...document.querySelectorAll('section[data-flip]')].map((row) =>
        row.getAttribute('aria-label'),
      ),
    ).toEqual(['Lights', 'Covers', 'Climate', 'Media players']);
    expect(says('Floor lamp')).toBe('Floor lamp · On · 40% · Amber');
    expect(says('Whole house')).toBe('Whole house · Closed');
    expect(within(block('Ground floor')).getByText('2 lights')).toBeTruthy();
  });

  it('folds a row to how its blocks will be', () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(screen.getByRole('button', { name: /^Lights/u }));

    expect(screen.getByText('5 · 4 on, 1 off')).toBeTruthy();
  });
});

describe('one block', () => {
  it('sets it, keeps what it had while off, and undoes', () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('radio', { name: 'Off' }));

    expect(says('Floor lamp')).toBe('Floor lamp · Off');
    expect(panel().queryByRole('slider', { name: 'Brightness' })).toBeNull();
    expect(panel().getByText(/comes back when it is on/u)).toBeTruthy();

    fireEvent.click(panel().getByRole('radio', { name: 'On' }));
    expect(says('Floor lamp')).toBe('Floor lamp · On · 40% · Amber');

    fireEvent.click(panel().getByRole('button', { name: 'Blue' }));
    expect(says('Floor lamp')).toBe('Floor lamp · On · 40% · Blue');

    fireEvent.click(screen.getByRole('button', { name: /^Undo/u }));
    expect(says('Floor lamp')).toBe('Floor lamp · On · 40% · Amber');
  });

  it('leaves a setting alone, and sets another in place of one', () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Leave brightness as it is' }));
    expect(says('Floor lamp')).toBe('Floor lamp · On · Amber');

    fireEvent.click(panel().getByRole('button', { name: 'Add something to set' }));

    const white = screen.getByRole('menuitem', { name: /^Colour temperature/u });

    expect(white.textContent).toContain('In place of colour');
    fireEvent.click(white);
    expect(says('Floor lamp')).toMatch(/^Floor lamp · On · \d+ K$/u);
  });

  it('undoes from the bar just moved, which keeps the focus', () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Floor lamp'));

    const bar = panel().getByRole('slider', { name: 'Brightness' });

    fireEvent.change(bar, { target: { value: '70' } });
    expect(says('Floor lamp')).toBe('Floor lamp · On · 70% · Amber');

    fireEvent.keyDown(bar, { key: 'z', ctrlKey: true });
    expect(says('Floor lamp')).toBe('Floor lamp · On · 40% · Amber');
    // Delete is the slider's own business: it does not take the block out.
    fireEvent.keyDown(bar, { key: 'Delete' });
    expect(block('Floor lamp')).toBeTruthy();
  });

  it('takes how it is right now', () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Side lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Use current' }));

    expect(says('Side lamp')).toBe('Side lamp · On · 60% · 2700 K');
  });
});

describe('several blocks', () => {
  it('sets one thing on all of them and leaves the rest of each', () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(block('TV strip · Light'), { ctrlKey: true });

    expect(panel().getByText('2 selected')).toBeTruthy();
    expect(panel().getByText('30–40%')).toBeTruthy();
    expect(panel().getByText('Mixed')).toBeTruthy();

    fireEvent.click(panel().getByRole('button', { name: 'Red' }));
    expect(says('Floor lamp')).toBe('Floor lamp · On · 40% · Red');
    expect(says('TV strip')).toBe('TV strip · Light · On · 30% · Red');
  });

  it('are chosen from the keys, inside one row, and let go with Escape', () => {
    openEditor(MOVIE_NIGHT);
    block('Floor lamp').focus();
    fireEvent.keyDown(block('Floor lamp'), { key: ' ' });
    fireEvent.keyDown(block('Floor lamp'), { key: 'a', ctrlKey: true });
    expect(screen.getByText('5 of 5 selected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose TV' })).toBeNull();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByText('5 of 5 selected')).toBeNull();
    expect(panel().getByRole('heading', { level: 2 }).textContent).toBe('Night lights');
  });

  it('are taken out together with Delete, and brought back', async () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(screen.queryByRole('region', { name: 'Lights' })).toBeNull();

    const toast = await screen.findByText(/removed$/u);
    const undo = toast.closest('li, [role="status"], div')?.parentElement ?? document.body;

    fireEvent.click(within(undo).getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('region', { name: 'Lights' })).toBeTruthy();
  });
});

describe('a group', () => {
  it('says which of its entities follow another block, and moves to another domain’s row', () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Ground floor'));

    expect(panel().getByText(/follow their own blocks/u)).toBeTruthy();
    expect(panel().getByText('1 follows Night lights, which sets fewer.')).toBeTruthy();

    fireEvent.click(panel().getByRole('combobox', { name: /^Domain/u }));
    fireEvent.click(screen.getByRole('option', { name: /^Covers/u }));

    const covers = within(screen.getByRole('region', { name: 'Covers' }));

    expect(covers.getByRole('button', { name: /^Ground floor · /u })).toBeTruthy();
  });
});

describe('something missing', () => {
  it('is marked, and keeps the scene from being applied', () => {
    openEditor(GUESTS);

    expect(says('light.guest_room')).toBe('light.guest_room · Not in this house');
    expect(screen.getByText(/Can’t apply: 2 are missing/u)).toBeTruthy();
    expect(isOff(screen.getByRole('button', { name: 'Apply now' }))).toBe(true);

    fireEvent.click(block('light.guest_room'));
    expect(panel().getByText('It stands for')).toBeTruthy();
    expect(panel().getByText('On · 50%')).toBeTruthy();
    expect(isOff(panel().getByRole('button', { name: 'Try' }))).toBe(true);
  });
});

describe('sending', () => {
  it('tries the blocks as they stand, saving nothing', async () => {
    vi.mocked(tryScene).mockImplementation(async ({ members, only }) =>
      Promise.resolve(outcomeOf(members, only)),
    );
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('radio', { name: 'Off' }));
    fireEvent.click(panel().getByRole('button', { name: 'Try' }));

    expect(await screen.findByText('Floor lamp answered')).toBeTruthy();

    const [request] = vi.mocked(tryScene).mock.calls[0] ?? [];

    expect(request?.only).toEqual(['light.floor_lamp']);
    expect(request?.members[0]?.commands).toEqual([
      { capability: 'on_off', params: { command: 'turn_off' } },
    ]);
    expect(within(block('Floor lamp')).getByTitle('Done')).toBeTruthy();
    expect(updateScene).not.toHaveBeenCalled();
  });

  it('applies the saved scene and marks what did not answer', async () => {
    const [run] = runsOf(MOVIE_NIGHT, Date.now());

    if (run === undefined) {
      throw new Error('The samples have no run');
    }

    vi.mocked(applyScene).mockResolvedValue({
      ...run,
      ...outcomeOf(MOVIE_NIGHT.members, undefined, new Set(['media_player.tv'])),
    });
    openEditor(MOVIE_NIGHT);
    fireEvent.click(screen.getByRole('button', { name: 'Apply now' }));

    expect(await screen.findByText('11 of 13 applied')).toBeTruthy();
    expect(within(block('TV')).getByTitle('It did not answer within 5 s')).toBeTruthy();
    expect(within(block('Ground floor')).getByTitle('1 of 2 did not answer')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(applyScene).toHaveBeenCalledTimes(2);
    });
  });
});

describe('saving', () => {
  it('sends the members, and shows Apply now again', async () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Green' }));
    expect(screen.queryByRole('button', { name: 'Apply now' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Save/u }));
    expect(await screen.findByRole('button', { name: 'Apply now' })).toBeTruthy();

    const [id, body] = vi.mocked(updateScene).mock.calls[0] ?? [];

    expect(id).toBe(MOVIE_NIGHT.id);
    expect(body).toMatchObject({ name: 'Movie night' });
    // Its area was not touched, and is not sent.
    expect(body).not.toHaveProperty('areaId');
    expect(body?.members?.[0]?.commands[2]?.params).toMatchObject({ hue: 125 });
    // Still the same block, still open.
    expect(panel().getByRole('heading', { level: 2 }).textContent).toBe('Floor lamp');
  });

  it('does not save an empty scene', async () => {
    openEditor();
    expect(screen.getByText('What should this scene set?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Party' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save/u }));

    expect(await screen.findByText('Add an entity first')).toBeTruthy();
    expect(createScene).not.toHaveBeenCalled();
  });

  it('gives a new scene a key made from its name', async () => {
    vi.mocked(createScene).mockImplementation(async (body) =>
      Promise.resolve({ ...MOVIE_NIGHT, ...body, id: GUESTS.id } as unknown as SceneView),
    );
    openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Add to the scene' }));

    const picker = within(await screen.findByRole('dialog'));

    fireEvent.click(picker.getByRole('checkbox', { name: 'Add Hall light to the choice' }));
    fireEvent.click(picker.getByRole('button', { name: 'Add' }));
    // The dialog goes first.
    await waitFor(() => {
      expect(says('Hall light')).toBe('Hall light · Off');
    });

    fireEvent.click(screen.getByRole('button', { name: /^Save/u }));
    await waitFor(() => {
      expect(createScene).toHaveBeenCalled();
    });
    expect(vi.mocked(createScene).mock.calls[0]?.[0]).toMatchObject({
      key: 'new_scene',
      members: [{ target: { kind: 'entity', entityId: 'light.hall' } }],
    });
  });

  it('asks before leaving with changes', async () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Green' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to Scenes' }));

    expect((await screen.findByRole('dialog')).textContent).toContain(
      'Your changes to Movie night are not saved yet.',
    );
  });
});

describe('History', () => {
  it('says who applied it and how it went, and draws one time on the grid', () => {
    openEditor(MOVIE_NIGHT);
    fireEvent.click(screen.getByRole('button', { name: 'History' }));

    const history = within(screen.getByRole('complementary', { name: 'History' }));

    expect(history.getAllByText('By Anna').length).toBeGreaterThan(0);
    expect(history.getByText('By TV turns on after sunset')).toBeTruthy();
    expect(history.getByText('By an alias')).toBeTruthy();

    fireEvent.click(
      history.getAllByRole('button', { name: 'Show on the grid' })[0] ?? document.body,
    );
    expect(within(block('Ground floor')).getByTitle('1 of 2 did not answer')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose Floor lamp' })).toBeNull();
  });
});
