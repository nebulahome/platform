/**
 * Moving between the tree and the code (Appendix C §13.3).
 *
 * Going to the code changes nothing. Leaving it with edited text reads the text first: text with
 * a problem keeps the person in the code with a toast saying what; text that holds becomes the
 * tree's in one step Undo takes back. A block still where it was keeps its id, so only what the
 * text changed shows as changed.
 */
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { toast } from '@nebulahome/ui';

import { readCode } from '@/routes/library/automation-tree/code/code-json';
import { carryDraftBlockIds } from '@/routes/library/automation-tree/document-ops';
import { useEditorStore } from '@/routes/library/automation-tree/editor-store';

/**
 * Switches the editor between the tree and the code.
 *
 * @returns Shows a view; true when it is now the one shown, false when the code had a problem.
 */
export function useViewSwitch(): (view: 'tree' | 'code') => boolean {
  const store = useEditorStore();
  const { t } = useTranslation();

  return useCallback(
    (view) => {
      const state = store.getState();

      if (state.view === 'code' && view === 'tree' && state.codeText !== null) {
        const read = readCode(state.codeText);

        if (!read.ok) {
          toast.error({
            title: t('automationTree.code.fixFirst', 'Fix the code first'),
            message: read.message,
          });
          return false;
        }

        const { definition } = read;

        state.edit(
          (draft) =>
            carryDraftBlockIds(draft, {
              ...draft,
              triggers: structuredClone(definition.triggers),
              if: structuredClone(definition.if ?? []),
              then: structuredClone(definition.then),
            }),
          { select: null },
        );
        state.setCodeText(null);
        toast.success({
          title: t('automationTree.code.applied', 'Code applied'),
          message: t('automationTree.code.appliedNote', 'Tree updated from code.'),
          action: { label: t('common.undo', 'Undo'), onSelect: store.getState().undo },
        });
      }

      state.setView(view);
      return true;
    },
    [store, t],
  );
}
