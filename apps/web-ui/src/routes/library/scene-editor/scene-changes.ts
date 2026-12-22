/**
 * What changed in a scene since the last save: one entry for each block changed, added or removed
 * and one for each field of Details. Moving nothing but the order of the blocks is no change to
 * tell of: the grid puts them in rows whatever their order.
 */
import { sceneMemberKey, type SceneMember } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import type { SceneDraft } from '@/library/scene-draft';
import {
  changeReckoner,
  type DocumentChange,
  type DocumentChanges,
} from '@/routes/library/editor/unsaved-changes';
import { useScene, type SceneState } from '@/routes/library/scene-editor/scene-store';

/** A scene's own fields, in the order Details shows them. */
export type SceneField = 'name' | 'icon' | 'areaKey' | 'onFailure';

/** What the list of changes needs of a block. */
type ChangedBlock = { readonly member: SceneMember };

/** One change. */
export type SceneChange = DocumentChange<ChangedBlock, SceneField>;

/** Reckons the changes, again only when the scene or its saved version is another. */
const reckon = changeReckoner<SceneDraft, ChangedBlock, SceneField>({
  /**
   * A scene's blocks.
   *
   * @param draft - The scene.
   * @returns The blocks, by id.
   */
  blocksOf: (draft) =>
    new Map(
      draft.members.map((member) => [
        blockIdOf(member),
        {
          json: JSON.stringify([sceneMemberKey(member.target), member]),
          path: blockIdOf(member),
          block: { member },
        },
      ]),
    ),
  fields: ['name', 'icon', 'areaKey', 'onFailure'],
});

/**
 * Whether a block differs from the saved scene's.
 *
 * @param state - The editor's state.
 * @param id - The block.
 * @returns True for one changed or added.
 */
export function isChanged(state: Pick<SceneState, 'draft' | 'savedDraft'>, id: string): boolean {
  return reckon(state.draft, state.savedDraft).changedIds.has(id);
}

/**
 * What changed, for the list of changes.
 *
 * @returns The changes.
 */
export function useSceneChanges(): DocumentChanges<ChangedBlock, SceneField> {
  const draft = useScene((state) => state.draft);
  const saved = useScene((state) => state.savedDraft);

  return reckon(draft, saved);
}
