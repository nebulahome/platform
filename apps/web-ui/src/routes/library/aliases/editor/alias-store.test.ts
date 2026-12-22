import { describe, expect, it } from 'vitest';

import type { AliasAction } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import { without } from '@/lib/without';
import {
  draftFromAlias,
  updateFrom,
  withAction,
  withActions,
  withPart,
} from '@/library/alias-draft';
import { aliasChanges, isActionEdited } from '@/routes/library/aliases/editor/alias-changes';
import { createAliasStore, partId } from '@/routes/library/aliases/editor/alias-store';
import { isDirty } from '@/routes/library/editor/document-store';
import { LIGHTS } from '@/testing/alias-samples';

const wait = (durationMs: number) => ({ type: 'wait_duration', durationMs }) as const;
const action: AliasAction = {
  id: 'a1',
  when: { kind: 'command', command: 'turn_on', isInstead: false },
  if: [],
  then: [wait(1000), wait(2000)],
};
const base = withActions(draftFromAlias(LIGHTS), 'on', () => [action]);

describe('the alias editor’s store', () => {
  it('counts each value, each action and each block that changed, once', () => {
    const edited = withAction(
      withPart(base, 'brightness', (config) => ({ ...config, min: 5 })),
      'on',
      'a1',
      (each) => ({ ...each, then: [...each.then, wait(3000)] }),
    );
    const changes = aliasChanges(edited, base);
    const removed = aliasChanges(
      withActions(edited, 'on', () => []),
      base,
    );

    expect(changes.items).toMatchObject([
      { piece: 'block', part: 'on', action: 'a1', kind: 'added' },
      { piece: 'part', part: 'brightness', kind: 'changed' },
    ]);
    expect(isActionEdited(changes, edited, 'on', 'a1')).toBe(true);
    // Removed with the steps it held: listed once.
    expect(removed.items).toMatchObject([
      { piece: 'part', part: 'brightness' },
      { piece: 'action', part: 'on', action: 'a1', kind: 'removed' },
    ]);
  });

  it('takes what the server has now without losing what is being written', () => {
    const store = createAliasStore(base);
    const elsewhere = structuredClone({ ...base, name: 'Renamed elsewhere' });

    store.getState().rebase(elsewhere);
    expect(store.getState().draft.name).toBe('Renamed elsewhere');
    expect(isDirty(store.getState())).toBe(false);

    // The same blocks still, so what was chosen stays chosen.
    const [step] = store.getState().draft.parts['on']?.actions?.[0]?.then ?? [];

    expect(blockIdOf(step ?? {})).toBe(blockIdOf(action.then[0] ?? {}));

    store.getState().edit((draft) => ({ ...draft, debounceMs: 300 }));
    store.getState().rebase(structuredClone({ ...elsewhere, icon: 'sofa' }));

    expect(store.getState().draft.debounceMs).toBe(300);
    expect(store.getState().savedDraft.icon).toBe('sofa');
    expect(isDirty(store.getState())).toBe(true);
  });

  it('puts what others saved under what is being written, value by value, and under Undo', () => {
    const store = createAliasStore(base);
    const { edit, undo, rebase } = store.getState();

    edit((draft) => ({ ...draft, debounceMs: 500 }));
    edit((draft) => withPart(draft, 'brightness', (config) => ({ ...config, min: 5 })));
    rebase(
      structuredClone({
        ...withActions(base, 'on', () => []),
        name: 'Renamed elsewhere',
      }),
    );

    // Only what was touched here is a change, so only that is sent.
    expect(store.getState().draft).toMatchObject({ name: 'Renamed elsewhere', debounceMs: 500 });
    expect(Object.keys(updateFrom(store.getState().savedDraft, store.getState().draft))).toEqual([
      'parts',
      'debounceMs',
    ]);
    expect(store.getState().draft.parts['on']?.actions ?? []).toEqual([]);

    undo();
    undo();
    expect(isDirty(store.getState())).toBe(false);
    expect(store.getState().draft.name).toBe('Renamed elsewhere');
  });

  it('lets go of what is chosen when it is gone', () => {
    const store = createAliasStore(base);

    store.getState().select(partId('brightness'));
    store.getState().edit((draft) => ({ ...draft, parts: without(draft.parts, 'brightness') }));
    expect(store.getState().selectedId).toBeNull();
  });
});
