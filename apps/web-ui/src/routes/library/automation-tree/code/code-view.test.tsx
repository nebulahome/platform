import { act, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@nebulahome/ui';

import { emptyDraft, type AutomationDraft } from '@/library/automation-draft';
import { TreeCodeView } from '@/routes/library/automation-tree/code/tree-code-view';
import { useTreeCode } from '@/routes/library/automation-tree/code/use-tree-code';
import { createEditorStore, type EditorStore } from '@/routes/library/automation-tree/editor-store';
import { EditorStoreProvider } from '@/routes/library/automation-tree/editor-store-provider';

/**
 * A draft with one trigger and one action.
 *
 * @returns The draft.
 */
function draft(): AutomationDraft {
  return {
    ...emptyDraft(),
    key: 'evening',
    triggers: [{ type: 'manual' }],
    then: [{ type: 'stop' }],
  };
}

/**
 * A store showing the code.
 *
 * @returns The store.
 */
function codeStore(): EditorStore {
  const store = createEditorStore(draft());

  store.getState().setView('code');
  return store;
}

/** The store the next test draws in. */
let current: EditorStore = createEditorStore(draft());

/**
 * Wraps what is drawn in the current store.
 *
 * @param props - What it wraps.
 * @param props.children - The tree drawn.
 * @returns The tree, in the store.
 */
function Wrapper(props: { readonly children: ReactNode }) {
  return <EditorStoreProvider store={current}>{props.children}</EditorStoreProvider>;
}

/**
 * Makes a store the current one.
 *
 * @param store - The store.
 * @returns The wrapper drawing in it.
 */
function wrapperOf(store: EditorStore): typeof Wrapper {
  current = store;
  return Wrapper;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useTreeCode', () => {
  it('leaves the code with nothing to apply when the text was not edited', () => {
    const store = codeStore();
    const { result } = renderHook(() => useTreeCode(), { wrapper: wrapperOf(store) });

    expect(result.current.switchView('canvas')).toBe(true);
    expect(store.getState().view).toBe('canvas');
    expect(store.getState().past).toEqual([]);
  });

  it('stays in the code while the text has a problem', () => {
    const error = vi.spyOn(toast, 'error');
    const store = codeStore();
    const { result } = renderHook(() => useTreeCode(), { wrapper: wrapperOf(store) });

    store.getState().setCodeText('{ "triggers": [');
    expect(result.current.switchView('canvas')).toBe(false);
    expect(store.getState().view).toBe('code');
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ title: 'Fix the code first' }));
  });

  it('applies what was typed before a save, staying in the code, and refuses what does not read', () => {
    vi.spyOn(toast, 'error');

    const store = codeStore();
    const { result } = renderHook(() => useTreeCode(), { wrapper: wrapperOf(store) });

    store.getState().setCodeText('{ "triggers": [');
    expect(result.current.applyCode()).toBe(false);
    store
      .getState()
      .setCodeText('{ "triggers": [{ "type": "manual" }], "then": [{ "type": "stop" }] }');
    expect(result.current.applyCode()).toBe(true);
    expect(store.getState().draft.then).toHaveLength(1);
    expect(store.getState().codeText).toBeNull();
    expect(store.getState().view).toBe('code');
  });

  it('applies edited text in one step Undo takes back', () => {
    const success = vi.spyOn(toast, 'success');
    const store = codeStore();
    const { result } = renderHook(() => useTreeCode(), { wrapper: wrapperOf(store) });

    store.getState().select('somewhere');
    store
      .getState()
      .setCodeText(
        '{ "triggers": [{ "type": "manual" }], "then": [{ "type": "stop" }, { "type": "stop" }] }',
      );
    expect(result.current.switchView('canvas')).toBe(true);

    const state = store.getState();

    expect(state.view).toBe('canvas');
    expect(state.codeText).toBeNull();
    expect(state.selectedId).toBeNull();
    expect(state.draft.then).toHaveLength(2);
    expect(success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Code applied' }));

    act(() => {
      success.mock.calls[0]?.[0].action?.onSelect();
    });
    expect(store.getState().draft.then).toHaveLength(1);
  });
});

describe('TreeCodeView', () => {
  it('draws nothing while the tree is shown', () => {
    const store = createEditorStore(draft());
    const { container } = render(<TreeCodeView />, { wrapper: wrapperOf(store) });

    expect(container.innerHTML).toBe('');
  });

  it('names the file and says the text is the tree’s own', async () => {
    render(<TreeCodeView />, { wrapper: wrapperOf(codeStore()) });

    expect(screen.getByText('evening.json')).toBeTruthy();
    expect(screen.getByText('Matches tree')).toBeTruthy();
    expect(await screen.findByLabelText('Automation as JSON')).toBeTruthy();
  });

  it('says what is wrong with the edited text', () => {
    const store = codeStore();

    render(<TreeCodeView />, { wrapper: wrapperOf(store) });
    act(() => {
      store.getState().setCodeText('{}');
    });
    expect(screen.getByText('Requires both "triggers" and "then" arrays.')).toBeTruthy();
  });
});
