import { act, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@nebulahome/ui';

import { emptyDraft, type AutomationDraft } from '@/library/automation-draft';
import { CodeView } from '@/routes/library/automation-tree/code/code-view';
import { useViewSwitch } from '@/routes/library/automation-tree/code/use-view-switch';
import {
  createEditorStore,
  EditorStoreProvider,
  type EditorStore,
} from '@/routes/library/automation-tree/editor-store';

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

describe('useViewSwitch', () => {
  it('leaves the code with nothing to apply when the text was not edited', () => {
    const store = codeStore();
    const { result } = renderHook(() => useViewSwitch(), { wrapper: wrapperOf(store) });

    expect(result.current('tree')).toBe(true);
    expect(store.getState().view).toBe('tree');
    expect(store.getState().past).toEqual([]);
  });

  it('stays in the code while the text has a problem', () => {
    const error = vi.spyOn(toast, 'error');
    const store = codeStore();
    const { result } = renderHook(() => useViewSwitch(), { wrapper: wrapperOf(store) });

    store.getState().setCodeText('{ "triggers": [');
    expect(result.current('tree')).toBe(false);
    expect(store.getState().view).toBe('code');
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ title: 'Fix the code first' }));
  });

  it('applies edited text in one step Undo takes back', () => {
    const success = vi.spyOn(toast, 'success');
    const store = codeStore();
    const { result } = renderHook(() => useViewSwitch(), { wrapper: wrapperOf(store) });

    store.getState().select('somewhere');
    store
      .getState()
      .setCodeText(
        '{ "triggers": [{ "type": "manual" }], "then": [{ "type": "stop" }, { "type": "stop" }] }',
      );
    expect(result.current('tree')).toBe(true);

    const state = store.getState();

    expect(state.view).toBe('tree');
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

describe('CodeView', () => {
  it('draws nothing while the tree is shown', () => {
    const store = createEditorStore(draft());
    const { container } = render(<CodeView />, { wrapper: wrapperOf(store) });

    expect(container.innerHTML).toBe('');
  });

  it('names the file and says the text is the tree’s own', async () => {
    render(<CodeView />, { wrapper: wrapperOf(codeStore()) });

    expect(screen.getByText('evening.json')).toBeTruthy();
    expect(screen.getByText('Same as the tree')).toBeTruthy();
    expect(await screen.findByLabelText('Automation as JSON')).toBeTruthy();
  });

  it('says what is wrong with the edited text', () => {
    const store = codeStore();

    render(<CodeView />, { wrapper: wrapperOf(store) });
    act(() => {
      store.getState().setCodeText('{}');
    });
    expect(screen.getByText('It needs a "triggers" list and a "then" list.')).toBeTruthy();
  });
});
