/**
 * The foot of a library dialog that creates or edits one thing - a tag, an area, a house, a
 * scene: Remove (or Delete) on the left while there is something to remove, then Cancel and
 * Create or Save. The question that confirms a removal replaces it, and is the dialog's own.
 */
import { useTranslation } from 'react-i18next';

import { Button } from '@nebulahome/ui';

/** What the foot needs. */
export type EditFooterProps = {
  /** Whether the dialog creates the thing rather than edits it: Create, and nothing to remove. */
  readonly isNew: boolean;

  /** What removing is called here: "Remove", or "Delete" for a tag. */
  readonly removeLabel: string;

  /** Whether a save or a removal is under way: Remove and Cancel wait for it. */
  readonly isBusy: boolean;

  /** Whether the save is under way. */
  readonly isSaving: boolean;

  /** Whether the removal is under way: the save waits for it. */
  readonly isRemoving: boolean;

  /** Called by Remove: the dialog asks its question. */
  readonly onRemove: () => void;

  readonly onCancel: () => void;

  readonly onSave: () => void;
};

/**
 * Renders the foot.
 *
 * @param props - See {@link EditFooterProps}.
 * @returns The buttons.
 */
export function EditFooter(props: EditFooterProps) {
  const { t } = useTranslation();
  const { isNew, removeLabel, isBusy, isSaving, isRemoving, onRemove, onCancel, onSave } = props;

  return (
    <>
      {isNew ? null : (
        <Button variant="danger" disabled={isBusy} className="mr-auto" onClick={onRemove}>
          {removeLabel}
        </Button>
      )}
      <Button variant="ghost" disabled={isBusy} onClick={onCancel}>
        {t('common.cancel', 'Cancel')}
      </Button>
      <Button isBusy={isSaving} disabled={isRemoving} onClick={onSave}>
        {isNew ? t('common.create', 'Create') : t('common.save', 'Save')}
      </Button>
    </>
  );
}
