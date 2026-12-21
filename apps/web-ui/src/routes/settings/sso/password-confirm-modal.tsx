/**
 * Reusable owner password-confirmation modal and grace-window hook for sensitive SSO mutations.
 *
 * Integrates with `session.user.reauthValidUntil` (5-minute session grace):
 * - When grace is active, callers invoke the mutation directly without prompting.
 * - If grace has expired locally or the server returns `details.reason ===
 *   'password_confirmation_required'`, the modal opens, collects the owner password, retries the
 *   action cleanly, and refreshes the session so subsequent edits reuse the renewed grace window.
 */
import { useCallback, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, FormMessage, Modal, ModalActions, ModalMark } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { PasswordField } from '@/components/password-field';
import { toMessage } from '@/lib/error-message';
import { isPasswordConfirmRequired, isReauthGraceActive } from '@/routes/settings/sso/sso-helpers';

/** Props accepted by {@link PasswordConfirmModal}. */
export type PasswordConfirmModalProps = {
  readonly isOpen: boolean;
  readonly title?: string;
  readonly description?: string;
  readonly confirmLabel?: string;
  readonly isBusy?: boolean;
  readonly error?: string | undefined;
  readonly onClose: () => void;
  readonly onConfirm: (password: string) => void;
};

/**
 * Renders a focused modal asking the owner for their password before applying a sensitive change.
 *
 * @param props - See {@link PasswordConfirmModalProps}.
 * @returns The dialog.
 */
export function PasswordConfirmModal(props: PasswordConfirmModalProps) {
  const { t } = useTranslation();
  const {
    isOpen,
    title = t('settings.sso.reauth.title', 'Confirm it is you'),
    description = t(
      'settings.sso.reauth.description',
      'SSO settings control who can enter the house, so saving requires your owner password.',
    ),
    confirmLabel = t('settings.sso.reauth.confirm', 'Confirm'),
    isBusy = false,
    error,
    onClose,
    onConfirm,
  } = props;
  const [password, setPassword] = useState('');
  const [wasOpen, setWasOpen] = useState(isOpen);

  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (!isOpen && password.length > 0) {
      setPassword('');
    }
  }

  /** Closes the modal and clears the typed password from state. */
  const handleClose = (): void => {
    setPassword('');
    onClose();
  };

  /**
   * Submits the entered owner password.
   *
   * @param event - Form submit event.
   */
  const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();

    if (password.length === 0 || isBusy) {
      return;
    }

    onConfirm(password);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={title}
      description={description}
      size="small"
      layout="card"
      closesOnBackdrop={false}
      lead={
        <ModalMark tone="primary">
          <AppIcon id="lock" size={20} />
        </ModalMark>
      }
      footer={
        <ModalActions>
          <Button variant="bare" disabled={isBusy} onClick={handleClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            type="submit"
            form="sso-password-confirm-form"
            isBusy={isBusy}
            disabled={password.length === 0}
          >
            {confirmLabel}
          </Button>
        </ModalActions>
      }
    >
      <form id="sso-password-confirm-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
        <PasswordField
          label={t('settings.sso.reauth.passwordLabel', 'Owner password')}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          hasRules={false}
          required
          error={error}
        />
        {error === undefined ? null : <FormMessage>{error}</FormMessage>}
      </form>
    </Modal>
  );
}

/** Optional copy overrides passed when triggering {@link usePasswordConfirm}. */
export type PasswordConfirmPrompt = {
  readonly title?: string;
  readonly description?: string;
  readonly confirmLabel?: string;
};

/** Action callback executed by {@link usePasswordConfirm}. */
export type ConfirmedAction = (confirmPassword?: string) => Promise<void>;

/** State and helpers returned by {@link usePasswordConfirm}. */
export type UsePasswordConfirmResult = {
  /** Runs an action immediately if grace is active, or prompts for the owner password first. */
  readonly run: (action: ConfirmedAction, prompt?: PasswordConfirmPrompt) => Promise<void>;

  /** Ready-to-render modal element; mount once inside the page or dialog. */
  readonly modalProps: PasswordConfirmModalProps;

  /** True while a confirmed action is actively running. */
  readonly isPending: boolean;
};

/**
 * Coordinates owner password confirmation with the 5-minute session grace window.
 *
 * @returns Helper to execute protected SSO mutations and props for {@link PasswordConfirmModal}.
 */
export function usePasswordConfirm(): UsePasswordConfirmResult {
  const reauthValidUntil = useSession((state) => state.user?.reauthValidUntil);
  const refreshUser = useSession((state) => state.refreshUser);
  const pendingAction = useRef<ConfirmedAction | null>(null);
  const [isOpen, setOpen] = useState(false);
  const [prompt, setPrompt] = useState<PasswordConfirmPrompt>({});
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  /** Clears the active confirmation modal state. */
  const close = useCallback((): void => {
    pendingAction.current = null;
    setOpen(false);
    setBusy(false);
    setError(undefined);
  }, []);

  /**
   * Executes a protected mutation, skipping the prompt while session grace is valid and opening
   * the modal automatically whenever the API replies with `password_confirmation_required`.
   *
   * @param action - Mutation accepting an optional `confirmPassword`.
   * @param nextPrompt - Optional modal copy overrides.
   */
  const run = useCallback(
    async (action: ConfirmedAction, nextPrompt: PasswordConfirmPrompt = {}): Promise<void> => {
      if (!isReauthGraceActive(reauthValidUntil)) {
        pendingAction.current = action;
        setPrompt(nextPrompt);
        setError(undefined);
        setOpen(true);

        return;
      }

      setBusy(true);
      setError(undefined);

      try {
        await action();
      } catch (failure: unknown) {
        if (isPasswordConfirmRequired(failure)) {
          pendingAction.current = action;
          setPrompt(nextPrompt);
          setOpen(true);

          return;
        }

        throw failure;
      } finally {
        setBusy(false);
      }
    },
    [reauthValidUntil],
  );

  /**
   * Retries the suspended mutation with the entered owner password.
   *
   * @param password - Owner password collected by {@link PasswordConfirmModal}.
   */
  const onConfirm = useCallback(
    (password: string): void => {
      const action = pendingAction.current;

      if (action === null) {
        close();

        return;
      }

      setBusy(true);
      setError(undefined);

      void (async () => {
        try {
          await action(password);
          close();
          await refreshUser();
        } catch (failure: unknown) {
          setBusy(false);
          setError(toMessage(failure));
        }
      })();
    },
    [close, refreshUser],
  );

  return {
    run,
    isPending: isBusy,
    modalProps: {
      isOpen,
      isBusy,
      error,
      onClose: close,
      onConfirm,
      ...(prompt.title === undefined ? {} : { title: prompt.title }),
      ...(prompt.description === undefined ? {} : { description: prompt.description }),
      ...(prompt.confirmLabel === undefined ? {} : { confirmLabel: prompt.confirmLabel }),
    },
  };
}
