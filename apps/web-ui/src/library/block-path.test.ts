/**
 * Moving a block anywhere a block of its kind can go - into an If's else, out of a loop, into an
 * OR group - as a pure rewrite of the draft. The traps are the ones an index makes: a block moved
 * down its own list, a block moved into a later sibling (whose index shifts when it leaves), and a
 * block dropped into itself.
 */
import { describe, expect, it } from 'vitest';

import type { AutomationAction, ConditionNode } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';

import { emptyDraft, type AutomationDraft } from './automation-draft';
import { familyOfList, getBlock, getList, setList } from './block-path';

const SCENE: AutomationAction = { type: 'scene', sceneKey: 'evening' };
const WAIT: AutomationAction = { type: 'wait_duration', durationMs: 1_000 };
const STOP: AutomationAction = { type: 'stop' };
const MORNING: ConditionNode = { type: 'time', from: '06:00', to: '12:00' };

/**
 * A draft with these blocks under Then.
 *
 * @param then - The Then lane.
 * @returns The draft.
 */
function draftWith(then: readonly AutomationAction[]): AutomationDraft {
  return { ...emptyDraft(), triggers: [{ type: 'manual' }], then };
}

describe('reading paths', () => {
  const draft = draftWith([
    { type: 'if', conditions: [MORNING], then: [SCENE], else: [WAIT] },
    {
      type: 'switch',
      entityId: '',
      cases: [{ value: 'away', actions: [STOP] }],
    },
    { type: 'parallel', branches: [[SCENE], [WAIT]] },
  ]);

  it('finds every list by the path the trace uses', () => {
    expect(getList(draft, 'then.0.then')).toEqual([SCENE]);
    expect(getList(draft, 'then.0.else')).toEqual([WAIT]);
    expect(getList(draft, 'then.0.conditions')).toEqual([MORNING]);
    expect(getList(draft, 'then.1.cases.0')).toEqual([STOP]);
    expect(getList(draft, 'then.2.branches.1')).toEqual([WAIT]);
    expect(getBlock(draft, 'then.2.branches.0.0')).toEqual(SCENE);
  });

  it('says which family a list holds', () => {
    expect(familyOfList('triggers')).toBe('trigger');
    expect(familyOfList('if')).toBe('condition');
    expect(familyOfList('if.0.conditions')).toBe('condition');
    expect(familyOfList('then.0.conditions')).toBe('condition');
    expect(familyOfList('then.0.else')).toBe('action');
    expect(familyOfList('then.1.cases.0')).toBe('action');
  });

  it('creates an Otherwise that was not there, and keeps the switch the same block', () => {
    const before = getBlock(draft, 'then.1');
    const next = setList(draft, 'then.1.default', [WAIT]);
    const after = getBlock(next, 'then.1');

    expect(getList(next, 'then.1.default')).toEqual([WAIT]);
    expect(before && after && blockIdOf(after)).toBe(before && blockIdOf(before));
  });
});
