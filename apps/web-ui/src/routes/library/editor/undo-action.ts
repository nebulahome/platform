/**
 * The Undo of a message about the edit just made ("Removed", "Imported"). It takes back that edit
 * and no other: when something else was changed meanwhile it does not undo the wrong one, but what
 * the caller gives instead, or says so.
 */
import { toast, type ToastAction } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { isSameDocument, type EditorShellStore } from '@/routes/library/editor/document-store';

/**
 * Makes the button, for the message shown right after the edit.
 *
 * @param store - The editor's store, the edit already made.
 * @param otherwise - What to do once there are newer changes.
 * @returns The button.
 */
export function undoAction(store: EditorShellStore, otherwise?: () => void): ToastAction {
  const { draft: made } = store.getState();

  return {
    label: translate('common.undo', 'Undo'),

    /** Takes the edit back. */
    onSelect: () => {
      const { draft, undo } = store.getState();

      if (isSameDocument(draft, made)) {
        undo();
      } else if (otherwise === undefined) {
        toast.info({
          title: translate('editor.undo.newer', 'There are newer changes'),
          message: translate(
            'editor.undo.newerNote',
            'Undo at the top takes them back one by one.',
          ),
        });
      } else {
        otherwise();
      }
    },
  };
}
