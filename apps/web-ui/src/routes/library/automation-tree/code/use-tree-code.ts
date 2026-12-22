/**
 * The automation as code (`editor/code/`): how edited text becomes the tree's. A block still where
 * it was keeps its id, so only what the text changed shows as changed.
 */
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { readCode } from '@/routes/library/automation-tree/code/code-json';
import { carryDraftBlockIds } from '@/routes/library/automation-tree/document-ops';
import { useEditorStore } from '@/routes/library/automation-tree/editor-store';
import {
  useCodeSwitch,
  type CodeReading,
  type CodeSwitch,
} from '@/routes/library/editor/code/use-code-switch';

/**
 * Switches the automation editor between the tree and the code.
 *
 * @returns See {@link CodeSwitch}.
 */
export function useTreeCode(): CodeSwitch {
  const store = useEditorStore();
  const { t } = useTranslation();
  const read = useCallback(
    (text: string): CodeReading => {
      const check = readCode(text);

      if (!check.ok) {
        return check;
      }

      const { definition } = check;

      return {
        ok: true,
        /** Puts the definition in the draft. */
        apply: () => {
          store.getState().edit(
            (draft) =>
              carryDraftBlockIds(draft, {
                ...draft,
                triggers: structuredClone(definition.triggers),
                if: structuredClone(definition.if ?? []),
                then: structuredClone(definition.then),
              }),
            { select: null },
          );
        },
      };
    },
    [store],
  );

  return useCodeSwitch(read, t('automationTree.code.appliedNote', 'Tree updated from code.'));
}
