import { describe, expect, it } from 'vitest';

import { emptyDraft, type AutomationDraft } from '@/library/automation-draft';
import {
  createEditorStore,
  isDirty,
  UNDO_STEPS,
} from '@/routes/library/automation-tree/editor-store';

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

  it('opens dirty when the saved version is another', () => {
    const store = createEditorStore({ ...emptyDraft(), name: 'Goodnight' }, emptyDraft());

    expect(isDirty(store.getState())).toBe(true);
  });

  it('clears tests on an edit, and keeps the selection unless told', () => {
    const store = createEditorStore(emptyDraft());

    store.getState().select('block-1');
    store.getState().setTests(new Map([['block-1', 'worked']]), null);
    store.getState().edit(rename('a'), { born: ['block-2'] });
    expect(store.getState().tests.size).toBe(0);
    expect(store.getState().selectedId).toBe('block-1');
    expect(store.getState().born.has('block-2')).toBe(true);
    store.getState().edit(rename('b'), { select: null });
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
    store.getState().showRun(3);
    expect(store.getState().openRunIndex).toBe(3);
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
