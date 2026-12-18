/**
 * The editor's save bar: it rises at the bottom centre while the automation has changes not saved,
 * with Undo and Redo, Discard and Save (Appendix C §4.2, item 4), and sinks away once there is
 * nothing left to save.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SaveBar } from '@nebulahome/ui';

import { isDirty, useEditor } from '@/routes/library/automation-tree/editor-store';

/** How long the bar takes to sink away. */
const LEAVE_MS = 360;

/** What the bar needs. */
export type EditorSaveBarProps = {
  /** Saves the automation. */
  readonly onSave: () => void;

  /** Puts the saved version back. */
  readonly onDiscard: () => void;

  /** Whether it is being saved. */
  readonly isSaving: boolean;
};

/**
 * Renders the bar while there is something to save.
 *
 * @param props - See {@link EditorSaveBarProps}.
 * @returns The bar, or nothing.
 */
export function EditorSaveBar(props: EditorSaveBarProps) {
  const { onSave, onDiscard, isSaving } = props;
  const { t } = useTranslation();
  const isChanged = useEditor(isDirty);
  const canUndo = useEditor((state) => state.past.length > 0);
  const canRedo = useEditor((state) => state.future.length > 0);
  const undo = useEditor((state) => state.undo);
  const redo = useEditor((state) => state.redo);

  // Kept while it sinks away (adjusted in render, RULES.md 15.2).
  const [isShown, setShown] = useState(isChanged);

  if (isChanged && !isShown) {
    setShown(true);
  }

  useEffect(() => {
    if (isChanged || !isShown) {
      return;
    }

    const timer = setTimeout(() => {
      setShown(false);
    }, LEAVE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [isChanged, isShown]);

  if (!isShown) {
    return null;
  }

  return (
    <SaveBar
      placement="canvas"
      count={1}
      label={t('automationTree.unsaved', 'Unsaved changes')}
      history={{ canUndo, canRedo, onUndo: undo, onRedo: redo }}
      isBusy={isSaving}
      isLeaving={!isChanged}
      onDiscard={onDiscard}
      onSave={onSave}
    />
  );
}
