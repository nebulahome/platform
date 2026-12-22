/**
 * The blocks of a tree as what changed since the last save compares them
 * (`editor/unsaved-changes.ts`).
 *
 * Each block is compared with the saved one with its children left out (the lists of an If, a
 * Switch, a Parallel, a loop), so a change inside an If marks the action that changed, not the If.
 * A Switch's case values do count: adding a case marks the Switch. Conditions inside a block are
 * part of it, as its panel edits them.
 */
import { forEachBlock } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import { stableJson } from '@/lib/stable-json';
import type { BlockFamily, TreeDraft } from '@/library/block-path';
import type { ComparedBlock } from '@/routes/library/editor/unsaved-changes';

/** The keys holding a block's children, left out of its own content. */
const CHILD_KEYS = new Set(['then', 'else', 'branches', 'actions', 'default']);

/**
 * A block's own content, as JSON: its children left out, a Switch's cases as their values.
 *
 * @param block - The block.
 * @returns The JSON.
 */
function ownContent(block: object): string {
  const own: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(block)) {
    if (key === 'cases' && Array.isArray(value)) {
      own[key] = value.map((branch: Record<string, unknown>) => ({
        ...branch,
        actions: undefined,
      }));
    } else if (!CHILD_KEYS.has(key)) {
      own[key] = value;
    }
  }

  return stableJson(own);
}

/** What the list of changes needs to name a block of a tree. */
export type ChangedBlock = {
  readonly family: BlockFamily;

  /** The block: as it is now, or as it was saved when removed. */
  readonly block: object;
};

/**
 * The blocks on the tree, by id: the triggers, the top-level conditions and every action. A
 * condition inside a block, or a wait's trigger, is part of that block.
 *
 * @param tree - The tree.
 * @param prefix - Where the tree stands in its document, when it is only a part of one.
 * @returns The blocks.
 */
export function treeBlocks(tree: TreeDraft, prefix = ''): Map<string, ComparedBlock<ChangedBlock>> {
  const blocks = new Map<string, ComparedBlock<ChangedBlock>>();

  forEachBlock(tree, (visited) => {
    if (visited.family === 'action' || /^(?:triggers|if)\.\d+$/u.test(visited.path)) {
      blocks.set(blockIdOf(visited.block), {
        json: ownContent(visited.block),
        path: `${prefix}${visited.path}`,
        block: { family: visited.family, block: visited.block },
      });
    }
  });

  return blocks;
}
