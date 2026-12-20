/**
 * What changed since the last save: one reckoning the subtitle's count, the list of changes and
 * the badges on the blocks all read, so the three always agree.
 *
 * Each block on the tree is compared with the saved one by id, its children left out (the lists of
 * an If, a Switch, a Parallel, a loop), so a change inside an If marks the action that changed, not
 * the If. A Switch's case values do count: adding a case marks the Switch. Conditions inside a
 * block are part of it, as its panel edits them. A block saved and no longer in the draft is
 * removed (once, with the blocks it held); the Details fields count one change each.
 */
import { forEachBlock } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import type { AutomationDraft } from '@/library/automation-draft';
import type { BlockFamily } from '@/library/block-path';
import { useEditor } from '@/routes/library/automation-tree/editor-store';

/** The Details fields that count as changes, in the order the list shows them. */
export const DETAILS_FIELDS = ['name', 'icon', 'description', 'mode', 'maxRuntimeMs'] as const;

/** One of {@link DETAILS_FIELDS}. */
export type DetailsField = (typeof DETAILS_FIELDS)[number];

/** One change. */
export type DraftChange =
  | {
      /** Edited, new since the save, or gone from the tree. */
      readonly kind: 'changed' | 'added' | 'removed';
      readonly id: string;
      readonly family: BlockFamily;

      /** The block: as it is now, or as it was saved when removed. */
      readonly block: object;
    }
  | { readonly kind: 'details'; readonly field: DetailsField };

/** What changed. */
export type DraftChanges = {
  /** How many changes; 1 when only the order of the blocks changed. */
  readonly count: number;

  /** The blocks changed or added, which wear the badge. */
  readonly changedIds: ReadonlySet<string>;

  /** The list, blocks in document order then the Details fields. */
  readonly items: readonly DraftChange[];
};

/** The keys holding a block's children, left out of its own content. */
const CHILD_KEYS = new Set(['then', 'else', 'branches', 'actions', 'default']);

/** One block as compared. */
type Shallow = {
  readonly json: string;
  readonly family: BlockFamily;
  readonly block: object;
  readonly path: string;
};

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

  return JSON.stringify(own);
}

/**
 * The blocks on the tree, by id: the triggers, the top-level conditions and every action. A
 * condition inside a block, or a wait's trigger, is part of that block.
 *
 * @param draft - The draft.
 * @returns The blocks.
 */
function treeBlocks(draft: AutomationDraft): Map<string, Shallow> {
  const blocks = new Map<string, Shallow>();

  forEachBlock(draft, (visited) => {
    if (visited.family === 'action' || /^(?:triggers|if)\.\d+$/u.test(visited.path)) {
      blocks.set(blockIdOf(visited.block), {
        json: ownContent(visited.block),
        family: visited.family,
        block: visited.block,
        path: visited.path,
      });
    }
  });

  return blocks;
}

/**
 * What changed from the saved draft to the draft.
 *
 * @param draft - The draft.
 * @param saved - The draft as last saved, whose blocks share ids with the draft's.
 * @returns The changes.
 */
export function changesOf(draft: AutomationDraft, saved: AutomationDraft): DraftChanges {
  const before = treeBlocks(saved);
  const after = treeBlocks(draft);
  const changedIds = new Set<string>();
  const items: DraftChange[] = [];

  for (const [id, now] of after) {
    const was = before.get(id);

    if (was?.json !== now.json) {
      changedIds.add(id);
      items.push({
        kind: was === undefined ? 'added' : 'changed',
        id,
        family: now.family,
        block: now.block,
      });
    }
  }

  // A block removed with the one holding it is listed once, as that one.
  const removedPaths: string[] = [];

  for (const [id, was] of before) {
    if (!after.has(id) && !removedPaths.some((path) => was.path.startsWith(`${path}.`))) {
      removedPaths.push(was.path);
      items.push({ kind: 'removed', id, family: was.family, block: was.block });
    }
  }

  for (const field of DETAILS_FIELDS) {
    if (JSON.stringify(draft[field]) !== JSON.stringify(saved[field])) {
      items.push({ kind: 'details', field });
    }
  }

  const isReordered = items.length === 0 && JSON.stringify(draft) !== JSON.stringify(saved);

  return { count: isReordered ? 1 : items.length, changedIds, items };
}

/** The last reckoning, kept so every block on the tree reads it without working it out again. */
let last: {
  readonly draft: AutomationDraft;
  readonly saved: AutomationDraft;
  readonly changes: DraftChanges;
} | null = null;

/**
 * {@link changesOf}, worked out again only when the draft or the saved version changes.
 *
 * @param draft - The draft.
 * @param saved - The draft as last saved.
 * @returns The changes.
 */
function cachedChangesOf(draft: AutomationDraft, saved: AutomationDraft): DraftChanges {
  if (last?.draft !== draft || last.saved !== saved) {
    last = { draft, saved, changes: changesOf(draft, saved) };
  }

  return last.changes;
}

/**
 * What changed in the editor since the last save.
 *
 * @returns The changes.
 */
export function useUnsavedChanges(): DraftChanges {
  const draft = useEditor((state) => state.draft);
  const saved = useEditor((state) => state.savedDraft);

  return cachedChangesOf(draft, saved);
}

/**
 * Whether a block has changed since the last save, for its badge.
 *
 * @param id - The block.
 * @returns True when it changed or is new.
 */
export function useIsEdited(id: string): boolean {
  return useEditor((state) => cachedChangesOf(state.draft, state.savedDraft).changedIds.has(id));
}
