/**
 * Moving between the drawn view and the code (Appendix C §13.3).
 *
 * Going to the code changes nothing. Leaving it with edited text reads the text first: text with a
 * problem keeps the person in the code with a toast saying what; text that holds becomes the
 * document's in one step Undo takes back. Saving applies it the same way, and so does any edit made
 * beside it - from the panel, the menu, a file - so what is saved is what is on the page.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { toast } from '@nebulahome/ui';

import { useEditorShellStore, type EditorView } from '@/routes/library/editor/document-store';
import { undoAction } from '@/routes/library/editor/undo-action';

/** What edited text says: how to make it the document's, or what is wrong with it. */
export type CodeReading =
  | {
      readonly ok: true;

      /** Edits the document, in one step for Undo. */
      readonly apply: () => void;
    }
  | { readonly ok: false; readonly message: string };

/** What the switch does. */
export type CodeSwitch = {
  /** Shows a view; true when it is now the one shown, false when the code had a problem. */
  readonly switchView: (view: EditorView) => boolean;

  /** Applies the text edited, if any; false when it had a problem, which it has said. */
  readonly applyCode: () => boolean;
};

/**
 * Switches an editor between its drawn view and the code.
 *
 * @param read - Reads edited text; the same function while it reads the same way.
 * @param appliedNote - What the toast adds once it is applied: "Tree updated from code."
 * @returns See {@link CodeSwitch}.
 */
export function useCodeSwitch(
  read: (text: string) => CodeReading,
  appliedNote: string,
): CodeSwitch {
  const store = useEditorShellStore();
  const { t } = useTranslation();

  const applyCode = useCallback((): boolean => {
    const { codeText, setCodeText } = store.getState();

    if (codeText === null) {
      return true;
    }

    const reading = read(codeText);

    if (!reading.ok) {
      toast.error({
        title: t('editor.code.fixFirst', 'Fix the code first'),
        message: reading.message,
      });

      return false;
    }

    // Let go of first: applying it is an edit, and an edit applies what is left of it.
    setCodeText(null);
    reading.apply();

    return true;
  }, [read, store, t]);

  useEffect(() => {
    store.getState().bindCode(applyCode);
  }, [store, applyCode]);

  const switchView = useCallback(
    (view: EditorView): boolean => {
      const state = store.getState();
      const isApplying = state.view === 'code' && view === 'canvas' && state.codeText !== null;

      if (isApplying) {
        if (!applyCode()) {
          return false;
        }

        toast.success({
          title: t('editor.code.applied', 'Code applied'),
          message: appliedNote,
          action: undoAction(store),
        });
      }

      state.setView(view);

      return true;
    },
    [applyCode, appliedNote, store, t],
  );

  return useMemo(() => ({ switchView, applyCode }), [switchView, applyCode]);
}
