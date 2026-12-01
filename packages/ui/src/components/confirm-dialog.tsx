/**
 * The question before something that cannot be taken back: "Delete this automation?". A small
 * dialog with what happens, Cancel, and the button that does it.
 *
 * Cancel is always the quiet ghost button and comes first; the confirmation is danger for what
 * destroys and primary for what only changes. Anything the person must choose or read first goes
 * in as children.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from './button.js';
import { Modal, type ModalProps } from './modal.js';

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
    children = null,
  } = props;

  return (
    <Modal
      isOpen={isOpen}
      size={size}
      title={title}
      {...(description === undefined ? {} : { description })}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button variant={tone} isBusy={isBusy} disabled={isDisabled} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
