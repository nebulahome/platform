/**
 * The question before something that cannot be taken back: "Delete this automation?". A small
 * dialog with what happens, Cancel, and the button that does it.
 *
 * Cancel is always the quiet ghost button and comes first; the confirmation is danger for what
 * destroys and primary for what only changes. Anything the person must choose or read first goes
 * in as children.
 *
 * `card` is the app's dialog with a mark at the start of its header (`lead`), Cancel at the
 * footer's start and the confirmation at its end; `plain`, the default, the compact one.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from './button.js';
import { Modal, ModalActions, type ModalProps } from './modal.js';

/** What the question needs. */
export type ConfirmDialogProps = {
  /** Whether it is asked now. */
  readonly isOpen: boolean;

  /** Called when it is dismissed: Cancel, Escape, a click away. */
  readonly onClose: () => void;

  /** The question. */
  readonly title: string;

  /** What happens if the answer is yes. */
  readonly description?: ReactNode;

  /** The button that does it: "Delete", "Turn it off". */
  readonly confirmLabel: ReactNode;

  /** Called on yes. */
  readonly onConfirm: () => void;

  /** Danger for what destroys, primary for what only changes. */
  readonly tone?: 'danger' | 'primary';

  /** Whether the answer is being carried out. */
  readonly isBusy?: boolean;

  /** Whether yes cannot be given yet. */
  readonly isDisabled?: boolean;

  /** How wide it is. */
  readonly size?: ModalProps['size'];

  /** The compact dialog, or the card one with a mark; plain when absent. */
  readonly layout?: 'plain' | 'card';

  /** The `card` header's mark: a `ModalMark`. */
  readonly lead?: ReactNode;

  /** What must be read or chosen first. */
  readonly children?: ReactNode;
};

/**
 * Renders the question.
 *
 * @param props - See {@link ConfirmDialogProps}.
 * @returns The dialog.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { t } = useTranslation();
  const {
    isOpen,
    onClose,
    title,
    description,
    confirmLabel,
    onConfirm,
    tone = 'danger',
    isBusy = false,
    isDisabled = false,
    size = 'small',
    layout = 'plain',
    lead,
    children = null,
  } = props;
  const cancel = (
    <Button variant="ghost" onClick={onClose}>
      {t('common.cancel', 'Cancel')}
    </Button>
  );
  const confirm = (
    <Button variant={tone} isBusy={isBusy} disabled={isDisabled} onClick={onConfirm}>
      {confirmLabel}
    </Button>
  );

  return (
    <Modal
      isOpen={isOpen}
      size={size}
      title={title}
      {...(description === undefined ? {} : { description })}
      {...(layout === 'card' ? { layout, isSheetOnPhone: true } : {})}
      {...(lead === undefined ? {} : { lead })}
      onClose={onClose}
      footer={
        layout === 'card' ? (
          <ModalActions start={cancel}>{confirm}</ModalActions>
        ) : (
          <>
            {cancel}
            {confirm}
          </>
        )
      }
    >
      {children}
    </Modal>
  );
}
