/**
 * Leaving the automation editor with changes not saved (AT17, §E15.1): the editor's Back, and any
 * link of the app pressed outside the editor - the rail's included - are held while the automation
 * has changes, and a dialog asks: Keep editing, Discard changes, or Save and leave.
 *
 * The app runs on `<BrowserRouter>`, where React Router's blocker is not there: the browser's Back
 * and the command palette's moves are not held (owner, D15).
 */
import { useTranslation } from 'react-i18next';
import type { To } from 'react-router';

import { useUnsavedGuard, type LeaveGuard } from '@/lib/use-unsaved-guard';
import { isDirty, useEditorStore } from '@/routes/library/automation-tree/editor-store';

export type { LeaveGuard } from '@/lib/use-unsaved-guard';

/** What the guard needs. */
export type LeaveGuardOptions = {
  /** Saves the automation; true once it is saved. */
  readonly onSave: () => Promise<boolean>;

  /** Leaves for a place: by default React Router's navigation there. */
  readonly onLeave?: (to: To, state?: unknown) => void;
};

/**
 * Holds the editor's moves while the automation has changes.
 *
 * @param options - See {@link LeaveGuardOptions}.
 * @returns How to leave, and the dialog to render.
 */
export function useLeaveGuard(options: LeaveGuardOptions): LeaveGuard {
  const { t } = useTranslation();
  const store = useEditorStore();

  return useUnsavedGuard({
    ...options,
    /**
     * Reads the draft against what was saved.
     *
     * @returns Whether the automation has changes.
     */
    isDirty: () => isDirty(store.getState()),
    note: t('automationTree.leave.note', 'Your changes to {{name}} are not saved yet.', {
      name: store.getState().draft.name,
    }),
  });
}
