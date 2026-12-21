/* eslint-disable jsx-a11y/no-autofocus -- This screen exists to be typed into: one field
   above the fold and nothing else to do on the page. Focusing it saves everyone a
   keystroke, and a screen reader announces the label as focus lands, which is the harm
   the rule guards against. */
/**
 * The sign-in screen.
 *
 * One decision worth naming: the failure message for bad credentials is whatever the API said,
 * and the API says the same thing for a wrong username and a wrong password on purpose. The
 * interface must never be more helpful than that - no "no such user" and no "use SSO instead"
 * hint on a failed password attempt, which would undo the anti-enumeration defence (D14).
 *
 * Sign-in methods (`GET /auth/methods`) load in the background so the password form is usable
 * immediately and gracefully degrades to local-only sign-in if the call fails.
 */
import { useEffect, useState, type SubmitEventHandler } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import {
  authFailureReasonSchema,
  type AuthFailureReason,
  type AuthMethodsResponse,
  type SsoStartRequest,
} from '@nebulahome/contracts';
import { AppIcon, Button, Note, TextField } from '@nebulahome/ui';

import {
  createSsoBrowserToken,
  fetchAuthMethods,
  startSsoLogin,
  writeSsoBrowserToken,
} from '@/auth/api';
import { useSession } from '@/auth/session-store';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';
import { RETURN_TO_PARAM, safeReturnTo } from '@/routes/return-to';

/** Notice rendered above the form for structured post-auth or outage failures. */
type LoginNotice = {
  readonly tone: 'accent' | 'warning' | 'danger';
  readonly message: string;
};

/**
 * Extracts a structured `details.reason` from an `ApiError` when it matches the contract union.
 *
 * @param cause - Anything thrown by a sign-in request.
 * @returns The validated failure reason, or undefined when none was present.
 */
function failureReasonOf(cause: unknown): AuthFailureReason | undefined {
  if (!isApiError(cause)) {
    return undefined;
  }

  const parsed = authFailureReasonSchema.safeParse(cause.details['reason']);

  return parsed.success ? parsed.data : undefined;
}

/**
 * Formats a non-API local error (for example missing Web Crypto) alongside API errors.
 *
 * @param cause - Anything thrown while starting OIDC sign-in.
 * @returns A readable message for the user.
 */
function startErrorMessage(cause: unknown): string {
  if (!isApiError(cause) && cause instanceof Error && cause.message.length > 0) {
    return cause.message;
  }

  return toMessage(cause);
}

/**
 * Renders the sign-in form and optional SSO entry point.
 *
 * The frame around it - the mark, the card, the heading - belongs to `AuthLayout`, which is
 * rendered once for the whole unauthenticated phase. A screen that brought its own frame would
 * be a new frame every time the screen changed, and a frame that is replaced cannot animate.
 *
 * @returns The form.
 */
export function SignInForm() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const signInWithPassword = useSession((state) => state.signInWithPassword);
  const [methods, setMethods] = useState<AuthMethodsResponse | undefined>(undefined);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [usernameError, setUsernameError] = useState<string | undefined>(undefined);
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<LoginNotice | undefined>(undefined);
  const [isBusy, setBusy] = useState(false);
  const [isSsoBusy, setSsoBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    void (async (): Promise<void> => {
      try {
        const answer = await fetchAuthMethods(controller.signal);

        if (!controller.signal.aborted) {
          setMethods(answer);
        }
      } catch {
        // Non-blocking: local password sign-in remains usable even when methods fail to load.
      }
    })();

    return (): void => {
      controller.abort();
    };
  }, []);

  const activeSso = methods?.sso ?? null;
  const providerLabel = activeSso?.label ?? t('auth.sso.defaultProvider', 'your identity provider');
  const isSsoUnreachable = activeSso !== null && !activeSso.isReachable;
  const showLdapHint = activeSso?.kind === 'ldap' && activeSso.isReachable;
  const showOidcButton = activeSso?.kind === 'oidc' && activeSso.buttonVisible;
  const ldapHintText =
    methods?.ldapHint !== undefined && methods.ldapHint.trim().length > 0
      ? methods.ldapHint
      : t('auth.signIn.ldapHint', 'Your {{provider}} domain account works here.', {
          provider: providerLabel,
        });

  /**
   * Maps a structured post-bind failure reason to its calm notice copy.
   *
   * @param reason - Validated reason returned after credentials were verified or during outage.
   * @returns The notice to display, or undefined for generic credential errors.
   */
  const noticeForReason = (reason: AuthFailureReason): LoginNotice | undefined => {
    switch (reason) {
      case 'pending_approval':
        return {
          tone: 'accent',
          message: t(
            'auth.signIn.pendingApproval',
            'Your sign-in worked, and the house owner now sees your request in Users. Try again once approved.',
          ),
        };
      case 'account_disabled':
        return {
          tone: 'warning',
          message: t(
            'auth.signIn.accountDisabled',
            'Your account is turned off for this house. Ask the house owner for help.',
          ),
        };
      case 'not_authorized':
        return {
          tone: 'danger',
          message: t(
            'auth.signIn.notAuthorized',
            'Your account is not in a group permitted to access this house.',
          ),
        };
      case 'provider_unreachable':
        return {
          tone: 'warning',
          message: t(
            'auth.signIn.providerUnreachable',
            '{{provider}} is not answering right now. Only the house owner and local accounts can sign in.',
            { provider: providerLabel },
          ),
        };
      case 'sso_error':
      case 'must_change_password':
      case 'password_confirmation_required':
      case 'fresh_sso_login_required':
        return undefined;
    }
  };

  /**
   * Sends the credentials.
   *
   * @param event - The submit event, whose default navigation is prevented.
   */
  const onSubmit: SubmitEventHandler<HTMLFormElement> = (event): void => {
    event.preventDefault();
    setUsernameError(undefined);
    setPasswordError(undefined);
    setNotice(undefined);

    const trimmedUsername = username.trim();

    if (trimmedUsername.length === 0) {
      setUsernameError(t('auth.signIn.usernameRequired', 'Enter your username.'));

      return;
    }

    if (password.length === 0) {
      setPasswordError(t('auth.signIn.passwordRequired', 'Enter your password.'));

      return;
    }

    setBusy(true);

    void (async (): Promise<void> => {
      try {
        // The store decides what happens next: signed in, two-factor challenge, or mandatory
        // password change, and the router follows it without extra work here.
        await signInWithPassword(trimmedUsername, password);
      } catch (cause: unknown) {
        const reason = failureReasonOf(cause);
        const mappedNotice = reason === undefined ? undefined : noticeForReason(reason);

        if (mappedNotice !== undefined) {
          setNotice(mappedNotice);
        } else {
          // Never hint at SSO on wrong/unknown credentials (D14 anti-enumeration).
          setPasswordError(toMessage(cause));
        }
      } finally {
        setBusy(false);
      }
    })();
  };

  /**
   * Begins an OIDC sign-in flow using a cookie-less browser-binding secret stored in
   * `sessionStorage` and redirects the browser to the identity provider.
   */
  const onStartSso = (): void => {
    if (isBusy || isSsoBusy || activeSso?.isReachable !== true) {
      return;
    }

    setUsernameError(undefined);
    setPasswordError(undefined);
    setNotice(undefined);
    setSsoBusy(true);

    void (async (): Promise<void> => {
      try {
        const { browserTokenHash } = await createSsoBrowserToken();
        const requested = searchParams.get(RETURN_TO_PARAM);
        const request: SsoStartRequest =
          requested === null
            ? { browserTokenHash }
            : { browserTokenHash, returnTo: safeReturnTo(requested) };
        const response = await startSsoLogin(request);

        globalThis.location.assign(response.authorizationUrl);
      } catch (cause: unknown) {
        writeSsoBrowserToken(null);
        const reason = failureReasonOf(cause);
        const mappedNotice = reason === undefined ? undefined : noticeForReason(reason);

        setNotice(
          mappedNotice ?? {
            tone: 'danger',
            message: startErrorMessage(cause),
          },
        );
        setSsoBusy(false);
      }
    })();
  };

  return (
    <div className="flex flex-col gap-5">
      {isSsoUnreachable ? (
        <Note tone="warning">
          {t(
            'auth.signIn.providerUnreachable',
            '{{provider}} is not answering right now. Only the house owner and local accounts can sign in.',
            { provider: providerLabel },
          )}
        </Note>
      ) : null}

      {notice === undefined ? null : <Note tone={notice.tone}>{notice.message}</Note>}

      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <TextField
          label={t('auth.signIn.username', 'Username')}
          name="username"
          autoComplete="username"
          autoFocus
          required
          value={username}
          onChange={(event) => {
            setUsername(event.target.value);

            if (usernameError !== undefined) {
              setUsernameError(undefined);
            }
          }}
          hint={
            showLdapHint ? (
              <span className="flex items-center gap-1.5">
                <AppIcon id="building-2" size={13} className="shrink-0" />
                <span>{ldapHintText}</span>
              </span>
            ) : undefined
          }
          error={usernameError}
        />

        <TextField
          label={t('auth.signIn.password', 'Password')}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);

            if (passwordError !== undefined) {
              setPasswordError(undefined);
            }
          }}
          error={passwordError}
        />

        <Button type="submit" size="large" isBusy={isBusy} disabled={isSsoBusy}>
          {t('auth.signIn.submit', 'Sign in')}
        </Button>
      </form>

      {showOidcButton ? (
        <>
          <div className="flex items-center gap-3 text-caption text-foreground-subtle">
            <span aria-hidden="true" className="h-px flex-1 bg-border" />
            <span>{t('auth.signIn.or', 'or')}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-border" />
          </div>

          <Button
            variant="soft"
            tone="primary"
            size="large"
            isBusy={isSsoBusy}
            disabled={isBusy || !activeSso.isReachable}
            onClick={onStartSso}
            className="max-w-full overflow-hidden"
          >
            <AppIcon id="shield-check" size={18} className="shrink-0 text-primary" />
            <span className="min-w-0 truncate">
              {t('auth.signIn.continueWith', 'Continue with {{provider}}', {
                provider: activeSso.label,
              })}
            </span>
          </Button>
        </>
      ) : null}
    </div>
  );
}
