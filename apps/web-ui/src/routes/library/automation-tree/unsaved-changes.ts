/**
 * What changed in an automation since the last save (`editor/unsaved-changes.ts`), block by block
 * of its tree.
 *
 * How the tree falls into blocks is every tree's (`tree/tree-changes.ts`); the Details fields count
 * one change each.
 */
import type { AutomationDraft } from '@/library/automation-draft';
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import {
  changeReckoner,
  type DocumentChange,
  type DocumentChanges,
} from '@/routes/library/editor/unsaved-changes';
import { treeBlocks, type ChangedBlock } from '@/routes/library/tree/tree-changes';

/** The Details fields that count as changes, in the order the list shows them. */
export const DETAILS_FIELDS = ['name', 'icon', 'description', 'mode', 'maxRuntimeMs'] as const;

/** One of {@link DETAILS_FIELDS}. */
export type DetailsField = (typeof DETAILS_FIELDS)[number];

/** One change. */
export type DraftChange = DocumentChange<ChangedBlock, DetailsField>;

/** What changed. */
export type DraftChanges = DocumentChanges<ChangedBlock, DetailsField>;

/**
 * What changed from the saved draft to the draft, worked out once for each pair.
 *
 * @param draft - The draft.
 * @param saved - The draft as last saved, whose blocks share ids with the draft's.
 * @returns The changes.
 */
export const changesOf: (draft: AutomationDraft, saved: AutomationDraft) => DraftChanges =
  changeReckoner<AutomationDraft, ChangedBlock, DetailsField>({
    /**
     * The blocks of the automation.
     *
     * @param draft - The automation.
     * @returns Them, by id.
     */
    blocksOf: (draft) => treeBlocks(draft),
    fields: DETAILS_FIELDS,
  });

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
