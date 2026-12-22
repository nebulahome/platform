/**
 * What can be done to a block from anywhere in the editor - its panel's tiles and foot, the keys,
 * the context menu: duplicate it, copy it, turn it off or on, remove it. Each says so in a toast;
 * Remove offers Undo (Appendix C §8).
 */
import { useTranslation } from 'react-i18next';

import { toast } from '@nebulahome/ui';

import { blockIdOf } from '@/lib/block-ids';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { useEditorShellStore } from '@/routes/library/editor/document-store';
import { undoAction } from '@/routes/library/editor/undo-action';
import { faceOf } from '@/routes/library/tree/block-face';
import { useBlockClipboard } from '@/routes/library/tree/clipboard';
import {
  copyOf,
  duplicateAt,
  findBlock,
  pasteAfter,
  removeAt,
  toggleEnabled,
} from '@/routes/library/tree/document-ops';
import { useTreeDocument } from '@/routes/library/tree/tree-document';

/** What can be done to a block, by its id. */
export type BlockActions = {
  readonly duplicate: (id: string) => void;
  readonly copy: (id: string) => void;
  readonly toggle: (id: string) => void;
  readonly remove: (id: string) => void;

  /** Pastes the copied block right after a block of its family. */
  readonly pasteAfter: (id: string) => void;

  /** Whether the copied block can go after a block: the same family. */
  readonly canPasteAfter: (id: string) => boolean;
};

/**
 * The actions on the editor's blocks.
 *
 * @returns The actions.
 */
export function useBlockActions(): BlockActions {
  const { t } = useTranslation();
  const store = useEditorShellStore();
  const tree = useTreeDocument();
  const house = useEditorHouse();
  const copyBlock = useBlockClipboard((state) => state.copy);
  const copied = useBlockClipboard((state) => state.copied);

  /**
   * A block's place and the words it is called by in a toast.
   *
   * @param id - The block.
   * @returns Its place and label, or null when it is not there.
   */
  const placeOf = (id: string) => {
    const place = findBlock(tree.getTree(), id);

    return place === null
      ? null
      : { place, label: faceOf(place.block, place.family, house.names).summary };
  };

  return {
    /**
     * Copies a block right after itself.
     *
     * @param id - The block.
     */
    duplicate: (id) => {
      const copied = duplicateAt(tree.getTree(), id);

      if (copied !== null) {
        tree.edit(() => copied.draft, { born: [copied.id], select: copied.id });
        toast.success({ title: t('automationTree.block.duplicated', 'Duplicated') });
      }
    },

    /**
     * Copies a block to the clipboard.
     *
     * @param id - The block.
     */
    copy: (id) => {
      const found = placeOf(id);

      if (found !== null) {
        copyBlock({ family: found.place.family, block: found.place.block });
        toast.success({
          title: t('automationTree.block.copied', 'Copied'),
          message: t(
            'automationTree.block.copiedNote',
            '“{{label}}”. Paste it from any + or Add.',
            { label: found.label },
          ),
        });
      }
    },

    /**
     * Turns a block off, or back on.
     *
     * @param id - The block.
     */
    toggle: (id) => {
      if (placeOf(id) === null) {
        return;
      }

      tree.edit((current) => toggleEnabled(current, id));
    },

    /**
     * Pastes the copied block after a block.
     *
     * @param id - The block it follows.
     */
    pasteAfter: (id) => {
      const place = findBlock(tree.getTree(), id);

      if (copied === null || place?.family !== copied.family) {
        return;
      }

      const refusal = tree.kind.refusal(copied.block, place.family);

      if (refusal !== null) {
        toast.warning({
          title: t('automationTree.block.notPasted', 'Not pasted'),
          message: refusal,
        });

        return;
      }

      const block = copyOf(copied.block);
      const pasted = blockIdOf(block);

      tree.edit((current) => pasteAfter(current, id, block, place.family), {
        born: [pasted],
        select: pasted,
      });
      toast.success({ title: t('automationTree.block.pasted', 'Pasted') });
    },

    /**
     * Whether the copied block can go after a block.
     *
     * @param id - The block.
     * @returns True for the same family.
     */
    canPasteAfter: (id) =>
      copied !== null && findBlock(tree.getTree(), id)?.family === copied.family,

    /**
     * Takes a block out, with Undo in the toast.
     *
     * @param id - The block.
     */
    remove: (id) => {
      const found = placeOf(id);

      // A block in no list - a wait's trigger - goes with the block that holds it.
      if (found?.place.slot === null || found === null) {
        return;
      }

      tree.edit((current) => removeAt(current, id), {
        ...(store.getState().selectedId === id ? { select: null } : {}),
      });
      toast.info({
        title: t('automationTree.block.removed', 'Removed'),
        message: `“${found.label}”`,
        action: undoAction(store),
      });
    },
  };
}
