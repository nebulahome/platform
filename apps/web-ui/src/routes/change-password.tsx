/**
 * Mandatory password replacement screen at `/sign-in/change-password`.
 *
 * Rendered whenever the authenticated session carries `mustChangePassword: true` (for example
 * after an administrator password reset or turning SSO off with a one-time password). Per D10 the
 * API only permits `POST /users/me/password`, `GET /auth/session`, and `POST /auth/logout` until
 * the password is replaced.
 */
import { useState, type SubmitEventHandler } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Note } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { PasswordField } from '@/components/password-field';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';
import { isPasswordAcceptable } from '@/lib/password-rules';
import { changePassword } from '@/settings/api';

/**
 * Renders the mandatory password-change form inside `AuthLayout`.
 *
 * @returns The form.
 */
export function ChangePasswordForm() {
  const { t } = useTranslation();
  const onPasswordChanged = useSession((state) => state.onPasswordChanged);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentError, setCurrentError] = useState<string | undefined>(undefined);
  const [newError, setNewError] = useState<string | undefined>(undefined);
  const [confirmError, setConfirmError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | undefined>(undefined);
  const [isBusy, setBusy] = useState(false);

  /**
   * Validates the fields locally, submits `POST /users/me/password`, and refreshes the session so
   * the router lets the user into the app once `mustChangePassword` clears.
   *
   * @param event - Form submit event.
   */
  const onSubmit: SubmitEventHandler<HTMLFormElement> = (event): void => {
    event.preventDefault();
    setCurrentError(undefined);
    setNewError(undefined);
    setConfirmError(undefined);
    setFormError(undefined);

    let hasError = false;

    if (currentPassword.length === 0) {
      setCurrentError(
        t('auth.changePassword.currentRequired', 'Enter your current or temporary password.'),
      );
      hasError = true;
    }

    if (!isPasswordAcceptable(newPassword)) {
      setNewError(
        t('auth.changePassword.newInvalid', 'Choose a password that meets the requirement above.'),
      );
      hasError = true;
    } else if (newPassword === currentPassword && currentPassword.length > 0) {
      setNewError(
        t(
          'auth.changePassword.sameAsCurrent',
          'Choose a different password from your current one.',
        ),
      );
      hasError = true;
    }

    if (confirmPassword !== newPassword) {
      setConfirmError(t('auth.changePassword.mismatch', 'Passwords do not match.'));
      hasError = true;
    }

    if (hasError) {
      return;
    }

    setBusy(true);

    void (async (): Promise<void> => {
      try {
        await changePassword(currentPassword, newPassword);
        await onPasswordChanged();
      } catch (cause: unknown) {
        if (isApiError(cause) && (cause.code === 'AUTHENTICATION' || cause.status === 401)) {
          setCurrentError(toMessage(cause));
        } else {
          setFormError(toMessage(cause));
        }
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
      {formError === undefined ? null : <Note tone="danger">{formError}</Note>}

      <PasswordField
        label={t('auth.changePassword.current', 'Current or temporary password')}
        name="currentPassword"
        autoComplete="current-password"
        hasRules={false}
        required
        value={currentPassword}
        onChange={(value) => {
          setCurrentPassword(value);

          if (currentError !== undefined) {
            setCurrentError(undefined);
          }
        }}
        error={currentError}
      />

      <PasswordField
        label={t('auth.changePassword.new', 'New password')}
        name="newPassword"
        autoComplete="new-password"
        hasRules
        required
        value={newPassword}
        onChange={(value) => {
          setNewPassword(value);

          if (newError !== undefined) {
            setNewError(undefined);
          }
        }}
        error={newError}
      />

      <PasswordField
        label={t('auth.changePassword.confirm', 'Confirm new password')}
        name="confirmPassword"
        autoComplete="new-password"
        hasRules={false}
        required
        value={confirmPassword}
        onChange={(value) => {
          setConfirmPassword(value);

          if (confirmError !== undefined) {
            setConfirmError(undefined);
          }
        }}
        error={confirmError}
      />

      <Button type="submit" size="large" isBusy={isBusy}>
        {t('auth.changePassword.submit', 'Save & continue')}
      </Button>
    </form>
  );
}

/**
 * Footer escape hatch allowing the user to sign out instead of changing the password right now.
 *
 * @returns The sign-out button.
 */
export function ChangePasswordFooter() {
  const { t } = useTranslation();
  const signOut = useSession((state) => state.signOut);

  return (
    <button
      type="button"
      className="underline underline-offset-2 hover:text-foreground-muted"
      onClick={() => {
        void signOut();
      }}
    >
      {t('auth.changePassword.signOut', 'Sign out')}
    </button>
  );
}
