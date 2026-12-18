import { describe, expect, it } from 'vitest';

import type { AutomationAction } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import { emptyDraft, type AutomationDraft } from '@/library/automation-draft';
import {
  duplicateAt,
  findPath,
  insertAt,
  pasteAfter,
  removeAt,
  replaceBlock,
  slotOf,
  toggleEnabled,
} from '@/routes/library/automation-tree/document-ops';

/**
 * A draft with an If holding a wait and an Else, and a Parallel with two branches.
 *
 * @returns The draft.
 */
function nested(): AutomationDraft {
  return {
    ...emptyDraft(),
    triggers: [{ type: 'manual' }],
    if: [{ type: 'and', conditions: [{ type: 'sun', phase: 'night' }] }],
    then: [
      {
        type: 'if',
        conditions: [],
        then: [{ type: 'wait_duration', durationMs: 1000 }],
        else: [{ type: 'stop' }],
      },
      {
        type: 'parallel',
        branches: [[{ type: 'scene', sceneKey: 'a' }], []],
      },
      {
        type: 'wait_for_trigger',
        trigger: { type: 'manual' },
        timeoutMs: 1000,
      },
    ] as AutomationAction[],
  };
}

/**
 * The block at a path of a draft, by walking it.
 *
 * @param draft - The draft.
 * @param path - The path, in the draft's own fields.
 * @returns The value there.
 */
function at(draft: AutomationDraft, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], draft);
}

describe('document ops', () => {
  it('finds a block however deep it is', () => {
    const draft = nested();
    const wait = at(draft, 'then.0.then.0') as object;
    const condition = at(draft, 'if.0.conditions.0') as object;

    expect(findPath(draft, blockIdOf(wait))).toBe('then.0.then.0');
    expect(findPath(draft, blockIdOf(condition))).toBe('if.0.conditions.0');
    expect(findPath(draft, 'nothing')).toBeNull();
  });

  it('reads the slot of a path', () => {
    expect(slotOf('then.2.else.0')).toEqual({ list: 'then.2.else', index: 0 });
    expect(slotOf('then.2.trigger')).toBeNull();
  });

  it('inserts only where the family goes', () => {
    const draft = nested();
    const scene = { type: 'scene', sceneKey: 'b' };
    const inBranch = insertAt(draft, { list: 'then.1.branches.1', index: 0 }, scene, 'action');

    expect(at(inBranch, 'then.1.branches.1.0')).toBe(scene);
    expect(insertAt(draft, { list: 'triggers', index: 0 }, scene, 'action')).toBe(draft);
  });

  it('removes a block and keeps the containers it passed through', () => {
    const draft = nested();
    const holder = at(draft, 'then.0') as object;
    const stop = at(draft, 'then.0.else.0') as object;
    const removed = removeAt(draft, blockIdOf(stop));

    expect(at(removed, 'then.0.else')).toEqual([]);
    expect(blockIdOf(at(removed, 'then.0') as object)).toBe(blockIdOf(holder));
  });

  it('duplicates a block right after it, with ids of its own', () => {
    const draft = nested();
    const parallel = at(draft, 'then.1') as object;
    const copied = duplicateAt(draft, blockIdOf(parallel));

    expect(copied).not.toBeNull();
    expect(at(copied!.draft, 'then.2')).toEqual(parallel);
    expect(copied!.id).not.toBe(blockIdOf(parallel));
    expect(findPath(copied!.draft, copied!.id)).toBe('then.2');
    expect(blockIdOf(at(copied!.draft, 'then.2.branches.0.0') as object)).not.toBe(
      blockIdOf(at(draft, 'then.1.branches.0.0') as object),
    );
  });

  it('pastes after a block of the same family only', () => {
    const draft = nested();
    const sun = at(draft, 'if.0.conditions.0') as object;
    const pasted = pasteAfter(draft, blockIdOf(sun), { type: 'sun', phase: 'day' }, 'condition');

    expect(at(pasted, 'if.0.conditions.1')).toEqual({ type: 'sun', phase: 'day' });
    expect(pasteAfter(draft, blockIdOf(sun), { type: 'stop' }, 'action')).toBe(draft);
  });

  it('replaces a block, which keeps its id', () => {
    const draft = nested();
    const wait = at(draft, 'then.0.then.0') as object;
    const longer = { type: 'wait_duration', durationMs: 2000 };
    const replaced = replaceBlock(draft, blockIdOf(wait), longer);

    expect(at(replaced, 'then.0.then.0')).toBe(longer);
    expect(blockIdOf(longer)).toBe(blockIdOf(wait));
  });

  it("replaces a wait's trigger inside its block", () => {
    const draft = nested();
    const trigger = at(draft, 'then.2.trigger') as object;
    const replaced = replaceBlock(draft, blockIdOf(trigger), { type: 'quiet' });

    expect(at(replaced, 'then.2.trigger')).toEqual({ type: 'quiet' });
    expect(at(replaced, 'then.2.timeoutMs')).toBe(1000);
  });

  it('turns a block off and on again', () => {
    const draft = nested();
    const id = blockIdOf(at(draft, 'then.1') as object);
    const off = toggleEnabled(draft, id);

    expect(at(off, 'then.1.isEnabled')).toBe(false);
    expect(at(toggleEnabled(off, id), 'then.1')).not.toHaveProperty('isEnabled');
  });
});
