/**
 * What changed in an automation since the last save (`editor/unsaved-changes.ts`), block by block
 * of its tree.
 *
 * Each block is compared with the saved one with its children left out (the lists of an If, a
 * Switch, a Parallel, a loop), so a change inside an If marks the action that changed, not the If.
 * A Switch's case values do count: adding a case marks the Switch. Conditions inside a block are
 * part of it, as its panel edits them. The Details fields count one change each.
 */
import { forEachBlock } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import { stableJson } from '@/lib/stable-json';
import type { AutomationDraft } from '@/library/automation-draft';
import type { BlockFamily } from '@/library/block-path';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import {
  changeReckoner,
  type ComparedBlock,
  type DocumentChange,
  type DocumentChanges,
} from '@/routes/library/editor/unsaved-changes';

/** The Details fields that count as changes, in the order the list shows them. */
export const DETAILS_FIELDS = ['name', 'icon', 'description', 'mode', 'maxRuntimeMs'] as const;

/** One of {@link DETAILS_FIELDS}. */
export type DetailsField = (typeof DETAILS_FIELDS)[number];

/** What the list of changes needs to name a block. */
type ChangedBlock = {
  readonly family: BlockFamily;

  /** The block: as it is now, or as it was saved when removed. */
  readonly block: object;
};

/** One change. */
export type DraftChange = DocumentChange<ChangedBlock, DetailsField>;

/** What changed. */
export type DraftChanges = DocumentChanges<ChangedBlock, DetailsField>;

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

/**
 * The blocks on the tree, by id: the triggers, the top-level conditions and every action. A
 * condition inside a block, or a wait's trigger, is part of that block.
 *
 * @param draft - The draft.
 * @returns The blocks.
 */
function treeBlocks(draft: AutomationDraft): Map<string, ComparedBlock<ChangedBlock>> {
  const blocks = new Map<string, ComparedBlock<ChangedBlock>>();

  forEachBlock(draft, (visited) => {
    if (visited.family === 'action' || /^(?:triggers|if)\.\d+$/u.test(visited.path)) {
      blocks.set(blockIdOf(visited.block), {
        json: ownContent(visited.block),
        path: visited.path,
        block: { family: visited.family, block: visited.block },
      });
    }
  });

  return blocks;
}

/**
 * What changed from the saved draft to the draft, worked out once for each pair.
 *
 * @param draft - The draft.
 * @param saved - The draft as last saved, whose blocks share ids with the draft's.
 * @returns The changes.
 */
export const changesOf: (draft: AutomationDraft, saved: AutomationDraft) => DraftChanges =
  changeReckoner({ blocksOf: treeBlocks, fields: DETAILS_FIELDS });

/**
 * What changed in the editor since the last save.
 *
 * @returns The changes.
 */
export function useUnsavedChanges(): DraftChanges {
  const draft = useEditor((state) => state.draft);
  const saved = useEditor((state) => state.savedDraft);

  return changesOf(draft, saved);
}

/**
 * Whether a block has changed since the last save, for its badge.
 *
 * @param id - The block.
 * @returns True when it changed or is new.
 */
export function useIsEdited(id: string): boolean {
  return useEditor((state) => changesOf(state.draft, state.savedDraft).changedIds.has(id));
}
