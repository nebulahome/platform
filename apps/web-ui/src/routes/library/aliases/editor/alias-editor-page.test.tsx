/**
 * The alias editor on the sample house: opened over its list, a value moved to another source, an
 * action added, kept from the devices, copied and pasted, saved, refused, discarded, left. The API
 * module is stood in for; the cache, the router, the store and React Flow are the real ones.
 */
import { EditorView } from '@codemirror/view';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  AliasActionRun,
  AliasUpdate,
  AliasView,
  AutomationTestReply,
} from '@nebulahome/contracts';
import { clearToasts, Toaster } from '@nebulahome/ui';

import { fetchAlias, LIBRARY_QUERY_KEYS, testAliasBlock, updateAlias } from '@/library/api';
import { useLive, type LiveReading } from '@/live/live-store';
import { AliasEditorPage } from '@/routes/library/aliases/editor/alias-editor-page';
import { useTests } from '@/routes/library/tree/test/test-store';
import {
  detailOf,
  GARAGE_POWER,
  GUEST_MODE,
  LIGHTS,
  sampleAliasCache,
  signIn,
  THERMOSTAT,
  WASHER,
} from '@/testing/alias-samples';

vi.mock('@/library/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAlias: vi.fn(),
  testAliasBlock: vi.fn(),
  updateAlias: vi.fn(),
}));

/** Measures once, as a page as wide as a computer's: jsdom has no layout. */
class OnceResize {
  private readonly tell: (entries: readonly unknown[]) => void;

  /**
   * Keeps who to tell.
   *
   * @param tell - Called with the size.
   */
  public constructor(tell: (entries: readonly unknown[]) => void) {
    this.tell = tell;
  }

  /**
   * Tells the size at once, of the flow alone.
   *
   * @param target - What is measured.
   */
  public observe(target: Element): void {
    if (target.classList.contains('alias-canvas')) {
      this.tell([]);
    }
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
 * @param alias - The alias.
 * @param query - The rest of its address.
 * @param runs - The runs of its actions.
 */
async function openEditor(
  alias: AliasView,
  query = '',
  runs: readonly AliasActionRun[] = [],
): Promise<void> {
  const cache = sampleAliasCache(false);

  cache.setQueryData([...LIBRARY_QUERY_KEYS.aliases, alias.id, 'action-runs', 7], runs);
  vi.mocked(fetchAlias).mockResolvedValue(detailOf(alias));
  render(
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={[`/aliases/${alias.id}${query}`]}>
        <Routes>
          <Route path="/aliases" element={<p>The list</p>} />
          <Route path="/aliases/:aliasId" element={<AliasEditorPage />} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: /^(?:Back to Aliases|Back to .+)$/u });
}

/**
 * A piece of the flow.
 *
 * @param selector - What it is found by.
 * @returns Its button.
 * @throws {Error} When it is not there.
 */
function piece(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);

  if (found === null) {
    throw new Error(`No ${selector}`);
  }

  return found;
}

/**
 * A value's row in the card.
 *
 * @param key - The value.
 * @returns Its button.
 */
const row = (key: string): HTMLElement => piece(`[data-part="${key}"]`);

/**
 * An action's block.
 *
 * @param key - The value it is of, and its id.
 * @returns Its button.
 */
const action = (key: string): HTMLElement => piece(`[data-action="${key}"] button`);

/**
 * A run of an action of the brightness.
 *
 * @param actionId - The action.
 * @returns The run.
 */
const runOf = (actionId: string): AliasActionRun => ({
  id: `00000000-0000-4000-8000-00000000${actionId === 'gone' ? '0001' : '0002'}`,
  aliasId: LIGHTS.id,
  part: 'brightness',
  actionId,
  time: new Date(Date.now() - (actionId === 'gone' ? 120_000 : 60_000)),
  when: { kind: 'command', command: { command: 'set_level', level: 40 } },
  origin: { type: 'user', id: null, name: null },
  result: 'success',
  finishedAt: new Date(),
  durationMs: 40,
  trace: [
    {
      path: 'then.0',
      kind: 'action',
      type: 'command',
      at: new Date(),
      durationMs: 20,
      result: 'ok',
    },
  ],
  error: null,
});

/**
 * What the last save sent.
 *
 * @returns The change.
 */
const saved = (): AliasUpdate | undefined => vi.mocked(updateAlias).mock.lastCall?.[1];

const press = (name: RegExp | string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', OnceResize);
  // What CodeMirror measures its lines with, which jsdom has not.
  Range.prototype.getClientRects = () => document.createElement('i').getClientRects();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1400);
});

beforeEach(() => {
  vi.clearAllMocks();
  clearToasts();
  useLive.getState().reset();
  signIn(['alias:read', 'alias:write', 'entity:control', 'history:read']);
  vi.mocked(updateAlias).mockImplementation(async (id, change) => {
    const alias = [LIGHTS, THERMOSTAT, GUEST_MODE, WASHER].find((each) => each.id === id) ?? LIGHTS;

    return Promise.resolve({
      ...alias,
      parts: change.parts ?? alias.parts,
      isEnabled: change.isEnabled ?? alias.isEnabled,
    });
  });
});

afterEach(() => {
  globalThis.sessionStorage.clear();
});

describe('the alias editor', () => {
  it('shows what each value follows, what it is and what it does', async () => {
    await openEditor(LIGHTS);

    expect(row('brightness').textContent).toContain('80 %');
    expect(screen.getByText('3 lights, average')).toBeTruthy();
    // The action as a small automation: its start, the command kept, its steps.
    expect(screen.getByText('It is set')).toBeTruthy();
    expect(screen.getByText('Not sent to 3 lights')).toBeTruthy();
    expect(screen.getByText('Lounge light · level = value')).toBeTruthy();
    expect(screen.getByText(/^Failed .*Kitchen did not answer/u)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add an action to On / off' })).toBeTruthy();
  });

  it('says what is wrong on the block that has it', async () => {
    await openEditor(WASHER);
    expect(screen.getByText('Stops at line 8')).toBeTruthy();
  });

  it('says a silent device on its input', async () => {
    await openEditor(GARAGE_POWER);
    expect(screen.getByText(/Not answering/u)).toBeTruthy();
  });

  it('moves a value to another source and keeps its actions', async () => {
    await openEditor(LIGHTS);
    fireEvent.click(row('brightness'));

    const panel = within(await screen.findByRole('complementary'));

    fireEvent.click(panel.getByRole('combobox', { name: /^Input/u }));
    fireEvent.click(await screen.findByRole('option', { name: /^Stored value/u }));
    fireEvent.click(await screen.findByRole('button', { name: /^Save/u }));

    await waitFor(() => {
      expect(saved()?.parts?.['brightness']).toMatchObject({
        from: 'stored',
        actions: LIGHTS.parts['brightness']?.actions,
      });
    });
    // Only what changed is sent.
    expect(Object.keys(saved() ?? {})).toEqual(['parts']);
  });

  it('adds an action, opened on what starts it, and does not save it without a step', async () => {
    await openEditor(THERMOSTAT);
    press('Add an action to Current temperature');
    // It only follows a sensor: nobody can set it.
    expect(await screen.findByRole('menuitem', { name: /^Nobody can set it/u })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /^It rises above a number/u }));

    expect(await screen.findByText('Starts this action of Current temperature.')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /^It starts when/u })).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: /^Save/u }));
    expect(await screen.findByText('It cannot be saved yet')).toBeTruthy();
    expect(updateAlias).not.toHaveBeenCalled();

    press('Back to Living room thermostat');
    expect(await screen.findByText('No steps yet')).toBeTruthy();
  });

  it('sends the command to the devices too, once told to', async () => {
    await openEditor(LIGHTS, '?part=brightness&action=level');
    fireEvent.click(await screen.findByRole('button', { name: /^Set by someone/u }));

    const also = await screen.findByRole('switch', { name: 'Send it to 3 lights too' });

    expect(also.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(also);
    fireEvent.click(await screen.findByRole('button', { name: /^Save/u }));

    await waitFor(() => {
      expect(saved()?.parts?.['brightness']?.actions?.[0]?.when).toEqual({
        kind: 'command',
        command: 'set_level',
        isInstead: false,
      });
    });
  });

  it('opens each block’s own menu with the right button and with the keyboard', async () => {
    await openEditor(LIGHTS);
    fireEvent.contextMenu(row('on'));

    const menu = await screen.findByRole('menu');

    expect(within(menu).getByRole('menuitem', { name: /^Add an action/u })).toBeTruthy();
    // A light always has its on and off.
    expect(
      within(menu)
        .getByRole('menuitem', { name: /^Remove/u })
        .hasAttribute('disabled'),
    ).toBe(true);
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    fireEvent.keyDown(row('brightness'), { key: 'F10', shiftKey: true });
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Remove/u }));
    await waitFor(() => {
      expect(document.querySelector('[data-part="brightness"]')).toBeNull();
    });
  });

  it('copies an action onto another value, with a start that value has', async () => {
    await openEditor(LIGHTS);

    fireEvent.contextMenu(action('brightness/bright'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Copy(?! ID)/u }));
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    fireEvent.contextMenu(row('on'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Paste action/u }));
    // On and off do not rise above a number.
    expect(await screen.findByText(/^It now starts when/u)).toBeTruthy();
    await waitFor(() => {
      expect(document.querySelectorAll('[data-action^="on/"]')).toHaveLength(1);
    });
  });

  it('acts with the keys on the block that has the focus', async () => {
    await openEditor(LIGHTS);
    action('brightness/bright').focus();
    fireEvent.keyDown(action('brightness/bright'), { key: 'd', ctrlKey: true });
    await waitFor(() => {
      expect(document.querySelectorAll('[data-action^="brightness/"]')).toHaveLength(3);
    });
    action('brightness/bright').focus();
    fireEvent.keyDown(action('brightness/bright'), { key: 'Delete' });
    await waitFor(() => {
      expect(document.querySelector('[data-action="brightness/bright"]')).toBeNull();
    });
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      expect(action('brightness/bright')).toBeTruthy();
    });
  });

  it('puts the saved version back, and asks before it is left with changes', async () => {
    await openEditor(LIGHTS);
    fireEvent.contextMenu(row('brightness'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Remove/u }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back to Aliases' }));

    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^(?:Keep editing|Cancel|Stay)/u }));
    fireEvent.click(await screen.findByRole('button', { name: /^Discard/u }));
    await waitFor(() => {
      expect(row('brightness')).toBeTruthy();
    });
  });

  it('sets a value at once: it is no part of what is saved', async () => {
    await openEditor(THERMOSTAT);
    fireEvent.click(row('action'));
    expect(screen.queryByText('Set it now')).toBeNull();
    fireEvent.click(row('target_temperature'));
    expect(await screen.findByText('Set it now')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Save/u })).toBeNull();
  });

  it('tests an action from its menu, with the value as it is', async () => {
    vi.mocked(testAliasBlock).mockResolvedValue({
      kind: 'action',
      result: 'ok',
      durationMs: 12,
      steps: [],
    });
    await openEditor(LIGHTS);

    fireEvent.contextMenu(action('brightness/level'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Test/u }));
    await waitFor(() => {
      expect(testAliasBlock).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(testAliasBlock).mock.lastCall?.[0].target).toMatchObject({
      kind: 'alias_step',
      given: { value: 80 },
    });
  });

  it('enables a disabled alias from its switch, on its own', async () => {
    await openEditor(GUEST_MODE);
    fireEvent.click(screen.getByRole('switch', { name: 'Enabled' }));
    await waitFor(() => {
      expect(saved()).toEqual({ isEnabled: true });
    });
  });

  it('shows a run on its action’s tree, and goes back to stay', async () => {
    await openEditor(LIGHTS, '?tab=history', [runOf('level'), runOf('gone')]);
    fireEvent.click(await screen.findByRole('radio', { name: 'Actions' }));

    const rows = await screen.findAllByRole('button', { name: /^Ran/u });

    // The action of the second is no longer in the alias: there is no tree to show it on.
    fireEvent.click(rows[1] ?? document.body);
    expect(await screen.findByText('This action is no longer here.')).toBeTruthy();
    fireEvent.click(rows[0] ?? document.body);
    fireEvent.click(await screen.findByRole('button', { name: 'Show on tree' }));

    const back = await screen.findByRole('button', { name: 'Back to Downstairs lights' });

    fireEvent.click(back);
    expect(await screen.findByRole('button', { name: 'Back to Aliases' })).toBeTruthy();
    // The focus is on the block the tree came out of.
    expect(document.activeElement?.closest('[data-action]')?.getAttribute('data-action')).toBe(
      'brightness/level',
    );
  });

  it('keeps a test’s answer while the house around it changes', async () => {
    let answer: ((reply: AutomationTestReply) => void) | undefined;

    vi.mocked(testAliasBlock).mockImplementation(
      async () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await openEditor(LIGHTS, '?part=brightness&action=level');
    fireEvent.click(await screen.findByRole('button', { name: /^Test/u }));
    await waitFor(() => {
      expect(testAliasBlock).toHaveBeenCalledTimes(1);
    });
    act(() => {
      const { readings } = useLive.getState();
      const hall: LiveReading = {
        state: { on_off: { isOn: false } },
        isAvailable: true,
        attributes: {},
        changedAt: new Date(),
        receivedAt: 0,
      };

      useLive.setState({ readings: { ...readings, 'light.hall': hall } });
    });
    expect(useTests.getState().run?.isRunning).toBe(true);
    await act(async () => {
      answer?.({ kind: 'action', result: 'ok', durationMs: 5, steps: [] });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(useTests.getState().tags.size).toBeGreaterThan(0);
    });
  });

  it('undoes a discard in the code, and saves nothing when nothing changed', async () => {
    await openEditor(THERMOSTAT, '?tab=code');

    const editor = await waitFor(() => {
      const found = EditorView.findFromDOM(piece('.cm-editor'));

      if (found === null) {
        throw new Error('No editor');
      }

      return found;
    });

    fireEvent.keyDown(editor.contentDOM, { key: 's', ctrlKey: true });
    expect(updateAlias).not.toHaveBeenCalled();

    act(() => {
      editor.dispatch({ changes: { from: 0, insert: '# mine\n' } });
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Discard/u }));
    await waitFor(() => {
      expect(editor.state.doc.toString()).not.toContain('# mine');
    });
    // The toast's: the island's own is on its way out.
    const said = (await screen.findByText('Discarded')).parentElement;

    fireEvent.click(within(said ?? document.body).getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(editor.state.doc.toString()).toContain('# mine');
    });
  });

  it('puts the code over an action’s tree', async () => {
    await openEditor(LIGHTS, '?part=brightness&action=level');

    const canvas = await waitFor(() => piece('.tree-stage-canvas:not(.alias-canvas)'));

    expect(canvas.dataset['view']).toBe('canvas');
    fireEvent.click(screen.getByRole('radio', { name: 'Code' }));
    expect(canvas.dataset['view']).toBe('code');
  });

  it('shows an action’s tree to who may not change it, with nothing to change it by', async () => {
    signIn(['alias:read']);
    await openEditor(LIGHTS, '?part=brightness&action=level');

    const step = await screen.findByRole('button', { name: /Lounge light/u });

    expect(screen.queryByRole('button', { name: 'Add a condition' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add step here' })).toBeNull();
    fireEvent.click(step);
    fireEvent.keyDown(step, { key: 'Delete' });
    fireEvent.contextMenu(step);
    expect(
      (await screen.findAllByRole('menuitem')).map((item) => item.textContent.slice(0, 4)),
    ).toEqual(['Open', 'Copy']);
    expect(screen.getByRole('button', { name: /Lounge light/u })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.contextMenu(screen.getByRole('button', { name: /^Set by someone/u }));
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
      'Open↵',
    ]);
  });

  it('offers no control to who may not command it', async () => {
    signIn(['alias:read', 'alias:write']);
    await openEditor(LIGHTS);
    expect(screen.queryByRole('button', { name: 'Turn off' })).toBeNull();
    fireEvent.click(row('brightness'));
    await screen.findByRole('complementary');
    expect(screen.queryByText('Set it now')).toBeNull();
  });

  it('changes nothing without the right to', async () => {
    signIn(['alias:read']);
    await openEditor(LIGHTS);
    expect(screen.queryByRole('button', { name: 'Add an action to On / off' })).toBeNull();
    fireEvent.click(row('brightness'));

    const panel = within(await screen.findByRole('complementary'));

    expect(panel.queryByText('Add an action')).toBeNull();
    expect(panel.getByRole('combobox', { name: /^Input/u }).hasAttribute('disabled')).toBe(true);
  });
});
