import { describe, expect, it } from 'vitest';

import type { AutomationAction } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import { emptyDraft, type AutomationDraft } from '@/library/automation-draft';
import { replaceBlock } from '@/routes/library/automation-tree/document-ops';
import { createEditorStore } from '@/routes/library/automation-tree/editor-store';
import { changesOf } from '@/routes/library/automation-tree/unsaved-changes';

/**
 * A wait of so many seconds.
 *
 * @param seconds - How long.
 * @returns The action.
 */
const wait = (seconds: number): AutomationAction => ({
  type: 'wait_duration',
  durationMs: seconds * 1000,
});

/**
 * A saved draft: a manual trigger, a time condition, an If holding a wait, and a Switch.
 *
 * @returns The draft.
 */
function savedDraft(): AutomationDraft {
  return {
    ...emptyDraft(),
    name: 'Night',
    triggers: [{ type: 'manual' }],
    if: [{ type: 'time', from: '22:00' }],
    then: [
      { type: 'if', conditions: [{ type: 'time', to: '06:00' }], then: [wait(5)] },
      { type: 'switch', entityId: 'input.mode', cases: [{ value: 'a', actions: [wait(1)] }] },
    ],
  };
}

describe('what changed since the last save', () => {
  it('finds nothing in the saved draft itself', () => {
    const saved = savedDraft();

    expect(changesOf(saved, saved)).toEqual({ count: 0, changedIds: new Set(), items: [] });
  });

  it('marks a block whose field changed', () => {
    const saved = savedDraft();
    const trigger = saved.triggers[0]!;
    const draft = replaceBlock(saved, blockIdOf(trigger), { type: 'manual', name: 'Go' });
    const changes = changesOf(draft, saved);

    expect(changes.count).toBe(1);
    expect([...changes.changedIds]).toEqual([blockIdOf(trigger)]);
    expect(changes.items[0]).toMatchObject({ kind: 'changed', family: 'trigger' });
  });

  it('marks a block added, and not the block it went into', () => {
    const saved = savedDraft();
    const added = wait(9);
    const draft: AutomationDraft = { ...saved, then: [...saved.then, added] };
    const changes = changesOf(draft, saved);

    expect([...changes.changedIds]).toEqual([blockIdOf(added)]);
    expect(changes.items).toMatchObject([{ kind: 'added', family: 'action' }]);
  });

  it('lists a removed block, with no badge', () => {
    const saved = savedDraft();
    const removed = saved.then[1]!;
    const draft: AutomationDraft = { ...saved, then: [saved.then[0]!] };
    const changes = changesOf(draft, saved);

    expect(changes.changedIds.size).toBe(0);
    expect(changes.items).toEqual([
      { kind: 'removed', id: blockIdOf(removed), family: 'action', block: removed },
    ]);
  });

  it('marks the action changed inside an If, not the If', () => {
    const saved = savedDraft();
    const inner = (saved.then[0] as Extract<AutomationAction, { type: 'if' }>).then[0]!;
    const draft = replaceBlock(saved, blockIdOf(inner), wait(6));
    const changes = changesOf(draft, saved);

    expect([...changes.changedIds]).toEqual([blockIdOf(inner)]);
  });

  it('marks the If when its own conditions change', () => {
    const saved = savedDraft();
    const block = saved.then[0] as Extract<AutomationAction, { type: 'if' }>;
    const draft = replaceBlock(saved, blockIdOf(block), {
      ...block,
      conditions: [{ type: 'time', to: '07:00' }],
    });

    expect([...changesOf(draft, saved).changedIds]).toEqual([blockIdOf(block)]);
  });

  it('marks a Switch given a new case', () => {
    const saved = savedDraft();
    const block = saved.then[1] as Extract<AutomationAction, { type: 'switch' }>;
    const draft = replaceBlock(saved, blockIdOf(block), {
      ...block,
      cases: [...block.cases, { value: 'b', actions: [] }],
    });

    expect([...changesOf(draft, saved).changedIds]).toEqual([blockIdOf(block)]);
  });

  it('counts each Details field changed', () => {
    const saved = savedDraft();
    const draft: AutomationDraft = { ...saved, name: 'Late', description: 'Lights' };
    const changes = changesOf(draft, saved);

    expect(changes.count).toBe(2);
    expect(changes.items).toEqual([
      { kind: 'details', field: 'name' },
      { kind: 'details', field: 'description' },
    ]);
  });

  it('counts one change when only the order of the blocks changed', () => {
    const saved = savedDraft();
    const draft: AutomationDraft = { ...saved, then: [saved.then[1]!, saved.then[0]!] };
    const changes = changesOf(draft, saved);

    expect(changes.count).toBe(1);
    expect(changes.items).toEqual([]);
  });

  it('finds nothing once discarded, and blocks keep their ids for the next edit', () => {
    const saved = savedDraft();
    const store = createEditorStore(saved);
    const trigger = saved.triggers[0]!;

    store.getState().edit((draft) => ({ ...draft, then: [] }));
    store.getState().discard();
    expect(changesOf(store.getState().draft, store.getState().savedDraft).count).toBe(0);

    store
      .getState()
      .edit((draft) => replaceBlock(draft, blockIdOf(trigger), { type: 'manual', name: 'Go' }));
    expect([...changesOf(store.getState().draft, store.getState().savedDraft).changedIds]).toEqual([
      blockIdOf(trigger),
    ]);
  });
});
