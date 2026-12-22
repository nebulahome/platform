/**
 * What the scene editor must not lose, repeat or mistake: a scene saved twice or over another, an
 * area nobody touched, code beside an edit, the wrong edit undone, the run being looked at. The
 * scenes come as the database gives them, their keys in an order of its own.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_SCENE_MEMBERS, sceneViewSchema, type SceneView } from '@nebulahome/contracts';
import { clearToasts, Toaster } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { blockIdOf } from '@/lib/block-ids';
import {
  createScene,
  fetchAreas,
  fetchScene,
  fetchSceneUsers,
  LIBRARY_QUERY_KEYS,
  tryScene,
  updateScene,
} from '@/library/api';
import { draftFromScene } from '@/library/scene-draft';
import {
  GUESTS,
  MOVIE_NIGHT,
  outcomeOf,
  runsOf,
  SCENE_AREAS,
  seedSceneHouse,
} from '@/testing/scene-samples';

import { sceneToCode, useSceneCode } from './scene-code';
import { SceneEditorPage } from './scene-editor-page';
import { createSceneStore, SceneStoreProvider, type SceneStore } from './scene-store';

vi.mock('@/library/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createScene: vi.fn(),
  fetchAreas: vi.fn(),
  fetchScene: vi.fn(),
  fetchSceneUsers: vi.fn(),
  tryScene: vi.fn(),
  updateScene: vi.fn(),
}));

/** Measures nothing: jsdom has no layout. */
class NoResize {
  public observe = vi.fn();
  public unobserve = vi.fn();
  public disconnect = vi.fn();
}

/**
 * A value as PostgreSQL gives a `jsonb` back: shorter keys first, then by letter.
 *
 * @param value - The value.
 * @returns The same value, its keys in that order.
 */
function asStored(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((each) => asStored(each));
  }

  return typeof value === 'object' && value !== null
    ? Object.fromEntries(
        Object.entries(value)
          .toSorted(([one], [other]) => one.length - other.length || one.localeCompare(other))
          .map(([key, each]) => [key, asStored(each)]),
      )
    : value;
}

/**
 * A scene as the API answers it.
 *
 * @param scene - The scene.
 * @returns It, its members as stored.
 */
const answered = (scene: object): SceneView =>
  sceneViewSchema.parse({
    ...scene,
    members: asStored((scene as Pick<SceneView, 'members'>).members),
  });

const MOVIE = answered(MOVIE_NIGHT);

let client: QueryClient;

/**
 * Opens the editor.
 *
 * @param at - `new`, or a scene's id.
 */
function openEditor(at = MOVIE.id): void {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/scenes/${at}`]}>
        <Link to="/scenes/new">New scene</Link>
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

const block = (start: string): HTMLElement =>
  screen.getByRole('button', { name: new RegExp(`^${start} · `, 'u') });
const says = (start: string): string =>
  block(start).getAttribute('aria-label')?.split(', ')[0] ?? '';
const panel = () => within(screen.getByRole('complementary', { name: 'Block' }));
const changes = () => screen.queryByRole('button', { name: /unsaved change/u });

/** Presses Ctrl+S. */
const pressSave = (): void => {
  fireEvent.keyDown(document.body, { key: 's', ctrlKey: true });
};

/** Waits for the scene to be saved: Apply now stands where Save did. */
const saved = async (): Promise<void> => {
  await screen.findByRole('button', { name: 'Apply now' });
};

/**
 * Adds an entity with the picker.
 *
 * @param name - Which.
 */
const add = async (name: string): Promise<void> => {
  fireEvent.click(screen.getByRole('button', { name: 'Add to the scene' }));

  const picker = within(await screen.findByRole('dialog'));

  fireEvent.click(picker.getByRole('checkbox', { name: `Add ${name} to the choice` }));
  fireEvent.click(picker.getByRole('button', { name: 'Add' }));
  await waitFor(() => {
    block(name);
  });
};

/**
 * Presses a message's button.
 *
 * @param title - The message.
 * @param button - Its button.
 */
const pressIn = async (title: RegExp, button: string): Promise<void> => {
  const message = await screen.findByText(title);
  const box = message.closest('li, [role="status"], div')?.parentElement ?? document.body;

  fireEvent.click(within(box).getByRole('button', { name: button }));
};

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', NoResize);
});

beforeEach(() => {
  vi.clearAllMocks();
  // Those of the test before would keep these waiting.
  clearToasts();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  seedSceneHouse(client, [MOVIE, GUESTS]);
  vi.mocked(fetchScene).mockResolvedValue(MOVIE);
  vi.mocked(fetchSceneUsers).mockResolvedValue({ automations: [], aliases: [] });
  vi.mocked(updateScene).mockImplementation(async (id, body) =>
    Promise.resolve(answered({ ...MOVIE_NIGHT, id, ...body })),
  );
  vi.mocked(createScene).mockImplementation(async (body) =>
    Promise.resolve(answered({ ...MOVIE_NIGHT, areaKey: null, ...body, id: GUESTS.id })),
  );
  useSession.setState({ can: () => true });
});

describe('a new scene', () => {
  it('is another one after the first is saved, and never saves over it', async () => {
    openEditor('new');
    await add('Hall light');
    pressSave();
    await saved();

    fireEvent.click(screen.getByText('New scene', { selector: 'a' }));
    expect(screen.getByText('What should this scene set?')).toBeTruthy();

    await add('Hall light');
    pressSave();
    await waitFor(() => {
      expect(createScene).toHaveBeenCalledTimes(2);
    });
    expect(updateScene).not.toHaveBeenCalled();
  });

  it('is made once however often Save is pressed', async () => {
    openEditor('new');
    await add('Hall light');
    pressSave();
    pressSave();
    fireEvent.keyDown(document.body, { key: 's', ctrlKey: true, repeat: true });
    await saved();

    expect(createScene).toHaveBeenCalledTimes(1);
  });

  it('keeps the key its first save gave it when Undo goes back past it', async () => {
    openEditor('new');
    await add('Hall light');
    fireEvent.click(panel().getByRole('radio', { name: 'On' }));
    pressSave();
    await saved();
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    fireEvent.click(panel().getByRole('radio', { name: 'On' }));

    expect(changes()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByText('new_scene')).toBeTruthy();
  });
});

describe('what counts as a change', () => {
  it('is not the order the database keeps keys in', () => {
    openEditor();
    fireEvent.click(block('Floor lamp'));

    const bar = panel().getByRole('slider', { name: 'Brightness' });

    fireEvent.change(bar, { target: { value: '70' } });
    expect(changes()).not.toBeNull();
    fireEvent.change(bar, { target: { value: '40' } });
    expect(changes()).toBeNull();

    fireEvent.click(block('TV strip · Light'));
    fireEvent.change(panel().getByRole('slider', { name: 'Brightness' }), {
      target: { value: '40' },
    });
    fireEvent.click(block('Floor lamp'), { ctrlKey: true });
    expect(panel().getByText('40%')).toBeTruthy();
  });

  it('is only the block edited while the first save was on its way', async () => {
    let answer = (): void => undefined;

    vi.mocked(createScene).mockImplementation(
      async (body) =>
        new Promise((resolve) => {
          answer = () => {
            resolve(answered({ ...MOVIE_NIGHT, areaKey: null, ...body, id: GUESTS.id }));
          };
        }),
    );
    openEditor('new');
    await add('Hall light');
    await add('Counter light');
    pressSave();
    await waitFor(() => {
      expect(createScene).toHaveBeenCalled();
    });
    fireEvent.click(block('Hall light'));
    fireEvent.click(panel().getByRole('radio', { name: 'On' }));
    act(answer);

    await waitFor(() => {
      expect(changes()?.textContent).toContain('1 unsaved change');
    });
  });
});

describe('the area', () => {
  it('stays where it was when the areas cannot be read, and nothing is missing for it', async () => {
    vi.mocked(fetchAreas).mockRejectedValue(new Error('Not yours to read'));
    client.removeQueries({ queryKey: LIBRARY_QUERY_KEYS.areas });
    openEditor();
    await waitFor(() => {
      expect(fetchAreas).toHaveBeenCalled();
    });
    expect(screen.queryByText(/Can’t apply/u)).toBeNull();

    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Green' }));
    pressSave();
    await waitFor(() => {
      expect(updateScene).toHaveBeenCalled();
    });
    expect(vi.mocked(updateScene).mock.calls[0]?.[1]).not.toHaveProperty('areaId');
  });

  it('is sent once it is another', async () => {
    openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    fireEvent.click(screen.getByRole('combobox', { name: /^Area/u }));
    fireEvent.click(await screen.findByRole('option', { name: /^Kitchen/u }));
    pressSave();
    await waitFor(() => {
      expect(updateScene).toHaveBeenCalled();
    });
    expect(vi.mocked(updateScene).mock.calls[0]?.[1].areaId).toBe(
      SCENE_AREAS.find((area) => area.key === 'kitchen')?.id,
    );
  });
});

describe('what is kept while off', () => {
  it('is not given to a block that stands for another kind of thing by then', () => {
    openEditor();
    fireEvent.click(block('Ground floor'));
    fireEvent.click(panel().getByRole('radio', { name: 'Off' }));
    fireEvent.click(panel().getByRole('combobox', { name: /^Domain/u }));
    fireEvent.click(screen.getByRole('option', { name: /^Switches/u }));
    fireEvent.click(panel().getByRole('radio', { name: 'On' }));

    expect(says('Ground floor')).toBe('Ground floor · On');
  });
});

describe('code not applied yet', () => {
  /**
   * Opens the code with some text typed in it.
   *
   * @param typed - The text.
   * @returns The editor's store.
   */
  const editCode = (typed: string): SceneStore => {
    const store = createSceneStore(draftFromScene(MOVIE));
    const { result } = renderHook(() => useSceneCode(), {
      wrapper: ({ children }) => <SceneStoreProvider store={store}>{children}</SceneStoreProvider>,
    });

    result.current.switchView('code');
    store.getState().setCodeText(typed);

    return store;
  };
  const { text } = sceneToCode(draftFromScene(MOVIE));
  const off = { capability: 'on_off', params: { command: 'turn_off' } } as const;

  it('goes in before an edit made beside it, and neither is lost', () => {
    const store = editCode(text.replace('"partial"', '"rollback"'));
    const [lamp] = store.getState().draft.members;

    store.getState().setOn(new Set([blockIdOf(lamp ?? {})]), off);

    const { draft, codeText } = store.getState();

    expect(draft.onFailure).toBe('rollback');
    expect(draft.members[0]?.commands).toEqual([off]);
    expect(codeText).toBeNull();
  });

  it('is kept, and the edit is not made, while it has a problem', () => {
    const store = editCode('{');
    const before = store.getState().draft;

    store.getState().setOn(new Set([blockIdOf(before.members[0] ?? {})]), off);
    expect(store.getState().draft).toBe(before);
    expect(store.getState().codeText).toBe('{');
  });
});

describe('Undo in a message', () => {
  it('brings back what the message is about, leaving a later edit', async () => {
    openEditor();
    fireEvent.click(block('Side lamp'));
    fireEvent.keyDown(document.body, { key: 'Delete' });
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Green' }));
    await pressIn(/removed$/u, 'Undo');

    expect(block('Side lamp')).toBeTruthy();
    expect(says('Floor lamp')).toContain('Green');
  });

  it('undoes nothing else when it cannot', async () => {
    openEditor();
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Green' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(block('Side lamp'));
    fireEvent.click(panel().getByRole('radio', { name: 'Off' }));
    await pressIn(/^Discarded$/u, 'Undo');

    expect(says('Side lamp')).toContain('Off');
    expect(await screen.findByText('There are newer changes')).toBeTruthy();
  });
});

describe('a run on the grid', () => {
  it('stays the one chosen when a newer one arrives', async () => {
    const runs = runsOf(MOVIE_NIGHT, Date.now());
    const key = [...LIBRARY_QUERY_KEYS.scenes, MOVIE.id, 'runs'];
    const [newest] = runs;

    client.setQueryData(key, { pages: [{ items: runs }], pageParams: [undefined] });
    openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Show on the grid' })[0]!);
    expect(within(block('Ground floor')).getByTitle('1 of 2 did not answer')).toBeTruthy();

    act(() => {
      client.setQueryData(key, {
        pages: [
          {
            items: [
              { ...newest, id: GUESTS.id, result: 'applied', entities: [], time: new Date() },
              ...runs,
            ],
          },
        ],
        pageParams: [undefined],
      });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Newer run' }).hasAttribute('disabled')).toBe(
        false,
      );
    });
    expect(within(block('Ground floor')).getByTitle('1 of 2 did not answer')).toBeTruthy();
  });

  it('is not read by somebody who may not read history', () => {
    useSession.setState({ can: (key: string) => key !== 'history:read' });
    openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'History' }));

    expect(screen.getByText('You may not read history')).toBeTruthy();
  });
});

describe('sending', () => {
  it('sends one thing at a time', async () => {
    let land = (): void => undefined;

    vi.mocked(tryScene).mockImplementation(
      async ({ members, only }) =>
        new Promise((resolve) => {
          land = () => {
            resolve(outcomeOf(members, only));
          };
        }),
    );
    openEditor();
    fireEvent.contextMenu(block('Floor lamp'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Try' }));
    fireEvent.contextMenu(block('Side lamp'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Try' }));

    expect(tryScene).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Apply now' }).hasAttribute('disabled')).toBe(true);
    act(land);
    expect(await screen.findByText('Floor lamp answered')).toBeTruthy();
  });
});

describe('somebody who may only read scenes', () => {
  it('sees how it is, and is offered nothing that would be refused', () => {
    useSession.setState({ can: (key: string) => key.endsWith(':read') });
    openEditor();
    fireEvent.click(block('Floor lamp'));

    expect(panel().getByRole('radio', { name: 'On' }).matches(':disabled')).toBe(true);
    expect(panel().queryByRole('button', { name: 'Try' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add to the scene' })).toBeNull();

    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(block('Floor lamp')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Export'),
    ]);
  });
});

describe('a full scene', () => {
  it('says so instead of offering more', async () => {
    const [lamp] = MOVIE.members;

    vi.mocked(fetchScene).mockResolvedValue(MOVIE);
    client.setQueryData([...LIBRARY_QUERY_KEYS.scenes, MOVIE.id], {
      ...MOVIE,
      members: Array.from({ length: MAX_SCENE_MEMBERS }, (unused, index) => ({
        ...lamp,
        target: { kind: 'entity', entityId: `light.lamp_${String(index)}` },
      })),
    });
    openEditor();
    // By its words: looking for roles among this many blocks takes seconds.
    fireEvent.click(screen.getByText('Add to the scene', { selector: 'button' }));

    expect(await screen.findByText('The scene is full', {}, { timeout: 5000 })).toBeTruthy();
    expect(document.querySelector('dialog[open]')).toBeNull();
  });
});

describe('the keys and the ear', () => {
  it('go on from the block beside one taken out', async () => {
    openEditor();
    block('Floor lamp').focus();
    fireEvent.click(block('Floor lamp'));
    fireEvent.keyDown(document.body, { key: 'Delete' });

    await waitFor(() => {
      expect(document.activeElement).toBe(block('Side lamp'));
    });
  });

  it('go back to the block when its panel is closed', async () => {
    openEditor();
    block('Floor lamp').focus();
    fireEvent.click(block('Floor lamp'));

    const close = panel().getByRole('button', { name: 'Close (Esc)' });

    close.focus();
    fireEvent.click(close);
    await waitFor(() => {
      expect(document.activeElement).toBe(block('Floor lamp'));
    });
  });

  it('close a menu with Escape, and not the panel under it', () => {
    openEditor();
    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Add something to set' }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(panel().getByRole('heading', { level: 2 }).textContent).toBe('Floor lamp');
  });

  it('are told what the marks of a block show', () => {
    openEditor();
    expect(block('Ground floor').getAttribute('aria-label')).toContain(', 2 lights');

    fireEvent.click(block('Floor lamp'));
    fireEvent.click(panel().getByRole('button', { name: 'Green' }));
    expect(block('Floor lamp').getAttribute('aria-label')).toBe(
      'Floor lamp · On · 40% · Green, changed',
    );
  });
});

describe('leaving with changes that cannot be saved', () => {
  it('goes back to the page, where it says why', async () => {
    openEditor('new');
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Party' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to Scenes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save and leave' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByText('Add an entity first')).toBeTruthy();
  });
});

describe('a folded row', () => {
  it('opens when something in it went wrong in the run drawn', async () => {
    client.setQueryData([...LIBRARY_QUERY_KEYS.scenes, MOVIE.id, 'runs'], {
      pages: [{ items: runsOf(MOVIE_NIGHT, Date.now()) }],
      pageParams: [undefined],
    });
    openEditor();

    const heading = (): HTMLElement => screen.getByRole('button', { name: /^Lights/u });

    fireEvent.click(heading());
    expect(heading().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Show on the grid' })[0]!);
    await waitFor(() => {
      expect(heading().getAttribute('aria-expanded')).toBe('true');
    });
  });
});

describe('deleting', () => {
  it('names the automations and the aliases that apply it', async () => {
    vi.mocked(fetchSceneUsers).mockResolvedValue({
      automations: ['Dusk'],
      aliases: ['Cinema button'],
    });
    openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Delete/u }));

    expect(await screen.findByText(/Dusk.*Cinema button.*will fail at that step/u)).toBeTruthy();
  });
});
