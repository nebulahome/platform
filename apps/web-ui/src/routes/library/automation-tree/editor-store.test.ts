import { beforeEach, describe, expect, it } from 'vitest';

import { blockIdOf } from '@/lib/block-ids';
import { emptyDraft, type AutomationDraft } from '@/library/automation-draft';
import { createEditorStore, PANEL_WIDTH } from '@/routes/library/automation-tree/editor-store';
import { isDirty, UNDO_STEPS } from '@/routes/library/editor/document-store';

beforeEach(() => {
  globalThis.sessionStorage.clear();
});

/**
 * A draft renamed.
 *
 * @param name - The name.
 * @returns A recipe giving the draft that name.
 */
const rename =
  (name: string) =>
  (draft: AutomationDraft): AutomationDraft => ({ ...draft, name });

describe('the editor store', () => {
  it('undoes and redoes edits, and an edit drops what Redo held', () => {
    const store = createEditorStore(emptyDraft());
    const { edit, undo, redo } = store.getState();

    edit(rename('a'));
    edit(rename('b'));
    undo();
    expect(store.getState().draft.name).toBe('a');
    redo();
    expect(store.getState().draft.name).toBe('b');
    undo();
    edit(rename('c'));
    expect(store.getState().future).toEqual([]);
    expect(store.getState().past.map((draft) => draft.name)).toEqual(['', 'a']);
  });

  it(`keeps ${String(UNDO_STEPS)} steps`, () => {
    const store = createEditorStore(emptyDraft());

    for (let step = 0; step < UNDO_STEPS + 20; step += 1) {
      store.getState().edit(rename(String(step)));
    }

    expect(store.getState().past).toHaveLength(UNDO_STEPS);
  });

  it('is dirty until saved, and a discard is an edit Undo brings back', () => {
    const store = createEditorStore(emptyDraft());

    store.getState().edit(rename('a'));
    expect(isDirty(store.getState())).toBe(true);
    store.getState().discard();
    expect(isDirty(store.getState())).toBe(false);
    store.getState().undo();
    expect(store.getState().draft.name).toBe('a');
    store.getState().markSaved();
    expect(isDirty(store.getState())).toBe(false);
  });

  it('has something to save while code is not applied, and a discard lets it go', () => {
    const store = createEditorStore(emptyDraft());

    store.getState().setCodeText('{');
    expect(isDirty(store.getState())).toBe(true);
    store.getState().discard();
    expect(isDirty(store.getState())).toBe(false);
    expect(store.getState().past).toEqual([]);
  });

  it('opens dirty when the saved version is another', () => {
    const store = createEditorStore({ ...emptyDraft(), name: 'Goodnight' }, emptyDraft());

    expect(isDirty(store.getState())).toBe(true);
  });

  it('keeps the selection through an edit, unless told or gone', () => {
    const trigger = { type: 'manual' as const };
    const id = blockIdOf(trigger);
    const store = createEditorStore({ ...emptyDraft(), triggers: [trigger] });

    store.getState().select(id);
    store.getState().edit(rename('a'), { born: ['block-2'] });
    expect(store.getState().selectedId).toBe(id);
    expect(store.getState().born.has('block-2')).toBe(true);
    store.getState().edit(rename('b'), { select: null });
    expect(store.getState().selectedId).toBeNull();
  });

  it('clears selection when edit, undo, or redo removes the selected block', () => {
    const store = createEditorStore(emptyDraft());
    const added = { type: 'manual' as const };
    const id = blockIdOf(added);

    // Selecting a block that disappears on undo clears the selection.
    store.getState().edit((draft) => ({ ...draft, triggers: [added] }), { select: id });
    expect(store.getState().selectedId).toBe(id);
    store.getState().undo();
    expect(store.getState().selectedId).toBeNull();

    // Selecting a block that disappears on edit clears the selection.
    store.getState().redo();
    store.getState().select(id);
    store.getState().edit((draft) => ({ ...draft, triggers: [] }));
    expect(store.getState().selectedId).toBeNull();

    // Selecting a block that disappears on redo clears the selection.
    store.getState().undo();
    store.getState().select(id);
    store.getState().redo();
    expect(store.getState().selectedId).toBeNull();
  });

  it('turns it on or off without making it dirty', () => {
    const store = createEditorStore(emptyDraft());

    store.getState().setEnabled(false);
    expect(store.getState().draft.isEnabled).toBe(false);
    expect(isDirty(store.getState())).toBe(false);
  });

  it('opens a panel instead of a selection, and History follows the run shown', () => {
    const store = createEditorStore(emptyDraft());

    store.getState().select('block-1');
    store.getState().openOverlay('history');
    expect(store.getState().selectedId).toBeNull();
    store.getState().showRun('run-3');
    expect(store.getState().openRunId).toBe('run-3');
  });
});

describe('typing in one field', () => {
  it('is one step for Undo, until another edit comes between', () => {
    const store = createEditorStore(emptyDraft());

    store.getState().edit(rename('a'), { coalesce: 'name' });
    store.getState().edit(rename('ab'), { coalesce: 'name' });
    store.getState().edit(rename('abc'), { coalesce: 'name' });
    expect(store.getState().past).toHaveLength(1);
    store.getState().edit(rename('x'));
    store.getState().edit(rename('xy'), { coalesce: 'name' });
    expect(store.getState().past).toHaveLength(3);
    store.getState().undo();
    expect(store.getState().draft.name).toBe('x');
  });
});

describe('panel width', () => {
  it('reads, rounds, clamps, and persists panelWidth in sessionStorage', () => {
    const store = createEditorStore(emptyDraft());

    expect(store.getState().panelWidth).toBe(PANEL_WIDTH.default);
    expect(store.getState().isPanelResizing).toBe(false);

    store.getState().setPanelWidth(420.6);
    expect(store.getState().panelWidth).toBe(421);
    expect(globalThis.sessionStorage.getItem('nebulahome.automation-tree.panel-width')).toBe('421');

    store.getState().setPanelWidth(999);
    expect(store.getState().panelWidth).toBe(PANEL_WIDTH.max);

    store.getState().setPanelWidth(100);
    expect(store.getState().panelWidth).toBe(PANEL_WIDTH.min);

    store.getState().setPanelResizing(true);
    expect(store.getState().isPanelResizing).toBe(true);

    globalThis.sessionStorage.setItem('nebulahome.automation-tree.panel-width', '500.2');
    const reopened = createEditorStore(emptyDraft());

    expect(reopened.getState().panelWidth).toBe(500);
  });
});
