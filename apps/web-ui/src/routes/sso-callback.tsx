/**
 * The OIDC callback and outcome screen at `/sign-in/sso`.
 *
 * The identity provider redirects to the API callback, which exchanges the authorization code,
 * stores the result under a short-lived single-use `flowId`, and sends the browser here with only
 * `?flow=<id>` (zero tokens in the URL). This screen consumes the matching `sessionStorage`
 * browser-binding secret, completes the flow once (guarded against React StrictMode double-mount),
 * and either hands the authenticated session to `useSession` or renders the matching outcome.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { create } from 'zustand';

import {
  SSO_OUTCOME_REASONS,
  type SsoCompleteResponse,
  type SsoOutcomeReason,
} from '@nebulahome/contracts';
import { AppIcon, Button, IconWell, Logo, Note } from '@nebulahome/ui';

import {
  completeSsoLogin,
  consumeSsoBrowserToken,
  createSsoBrowserToken,
  fetchAuthMethods,
  startSsoLogin,
  writeSsoBrowserToken,
} from '@/auth/api';
import { useSession } from '@/auth/session-store';
import { translate } from '@/i18n/messages';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';

/** Route path reserved for the OIDC browser hand-off callback. */
export const SSO_CALLBACK_PATH = '/sign-in/sso';

/** Schema validating optional `?reason=` query parameters without type assertions. */
const outcomeReasonSchema = z.enum(SSO_OUTCOME_REASONS);

/** UI state rendered by the callback card. */
export type SsoCallbackView =
  'completing' | 'pending' | 'disabled' | 'not-allowed' | 'unreachable' | 'error';

/** Heading state shared with `SessionRoutes` so the single persistent `AuthLayout` updates cleanly. */
type SsoCallbackHeadingState = {
  readonly view: SsoCallbackView;
  readonly providerLabel: string | null;
  readonly setView: (view: SsoCallbackView) => void;
  readonly setProviderLabel: (label: string | null) => void;
  readonly reset: () => void;
};

/** In-flight completion promises keyed by `flowId` to guard against React StrictMode double-mount. */
const inFlightCompletions = new Map<string, Promise<SsoCompleteResponse>>();

/** Store driving `AuthLayout`'s title and subtitle while `/sign-in/sso` is active. */
export const useSsoCallbackStore = create<SsoCallbackHeadingState>((set) => ({
  view: 'completing',
  providerLabel: null,
  /**
   * Updates the active callback view state.
   *
   * @param view - Callback view to show.
   */
  setView: (view: SsoCallbackView): void => {
    set({ view });
  },
  /**
   * Updates the active identity provider display name.
   *
   * @param providerLabel - Provider label, or null when unknown.
   */
  setProviderLabel: (providerLabel: string | null): void => {
    set({ providerLabel });
  },
  /** Resets the callback heading store to its initial loading state. */
  reset: (): void => {
    set({ view: 'completing', providerLabel: null });
  },
}));

/**
 * Returns the localized `AuthLayout` heading and subtitle for the active callback state.
 *
 * @param view - Current callback view state.
 * @param providerLabel - Active provider display name, when known.
 * @returns Title and subtitle strings for `AuthLayout`.
 */
export function ssoCallbackHeading(
  view: SsoCallbackView,
  providerLabel: string | null,
): { readonly title: string; readonly subtitle: string } {
  const provider =
    providerLabel !== null && providerLabel.trim().length > 0
      ? providerLabel
      : translate('auth.sso.defaultProvider', 'your identity provider');

  switch (view) {
    case 'completing':
      return {
        title: translate('auth.sso.completing.title', 'Finishing sign-in'),
        subtitle: translate(
          'auth.sso.completing.subtitle',
          'Verifying your identity with {{provider}}…',
          { provider },
        ),
      };
    case 'pending':
      return {
        title: translate('auth.sso.pending.title', 'Waiting for approval'),
        subtitle: translate(
          'auth.sso.pending.subtitle',
          '{{provider}} signed you in, and the house owner now sees your request in Users. Try again once approved.',
          { provider },
        ),
      };
    case 'disabled':
      return {
        title: translate('auth.sso.disabled.title', 'Account turned off'),
        subtitle: translate(
          'auth.sso.disabled.subtitle',
          'Your account is not currently allowed to sign in to this house. Ask the house owner or check your status with {{provider}}.',
          { provider },
        ),
      };
    case 'not-allowed':
      return {
        title: translate('auth.sso.notAllowed.title', 'Not authorized'),
        subtitle: translate(
          'auth.sso.notAllowed.subtitle',
          'Your {{provider}} account is not in a group permitted to access this house. Ask the house owner if you should have access.',
          { provider },
        ),
      };
    case 'unreachable':
      return {
        title: translate('auth.sso.unreachable.title', "{{provider}} isn't answering", {
          provider,
        }),
        subtitle: translate(
          'auth.sso.unreachable.subtitle',
          'Single sign-on is temporarily unavailable. If you are the house owner or have a local-only account, you can still sign in with your Nebula password.',
        ),
      };
    case 'error':
      return {
        title: translate('auth.sso.error.title', "Sign-in couldn't finish"),
        subtitle: translate(
          'auth.sso.error.subtitle',
          'The sign-in session expired, was cancelled, or could not be verified. Start a fresh sign-in to continue.',
        ),
      };
  }
}

/**
 * Returns the centered header visual rendered via `AuthLayout`'s `lead` slot for `/sign-in/sso`.
 *
 * @param view - Current callback view state.
 * @returns Animated brand mark while completing, or a toned icon well for outcome states.
 */
export function ssoCallbackLead(view: SsoCallbackView): ReactNode {
  switch (view) {
    case 'completing':
      return <Logo size={46} isWorking />;
    case 'pending':
      return (
        <IconWell size={44} tone="primary">
          <AppIcon id="hourglass" size={21} />
        </IconWell>
      );
    case 'disabled':
      return (
        <IconWell size={44} tone="warning">
          <AppIcon id="circle-slash" size={21} />
        </IconWell>
      );
    case 'not-allowed':
      return (
        <IconWell size={44} tone="danger">
          <AppIcon id="shield-off" size={21} />
        </IconWell>
      );
    case 'unreachable':
      return (
        <IconWell size={44} tone="danger">
          <AppIcon id="shield-alert" size={21} />
        </IconWell>
      );
    case 'error':
      return (
        <IconWell size={44} tone="danger">
          <AppIcon id="triangle-alert" size={21} />
        </IconWell>
      );
  }
}

/**
 * Maps a contract outcome reason onto the callback screen state.
 *
 * @param reason - Reason from `/auth/sso/complete` or a validated query parameter.
 * @returns The matching callback view state.
 */
function viewForReason(reason: SsoOutcomeReason): Exclude<SsoCallbackView, 'completing'> {
  switch (reason) {
    case 'pending_approval':
      return 'pending';
    case 'account_disabled':
      return 'disabled';
    case 'not_authorized':
      return 'not-allowed';
    case 'provider_unreachable':
      return 'unreachable';
    case 'sso_error':
      return 'error';
  }
}

/**
 * Reads an outcome reason carried in a caught `ApiError` when present.
 *
 * @param cause - Error thrown by `/auth/sso/complete`.
 * @returns Validated reason or undefined.
 */
function reasonFromError(cause: unknown): SsoOutcomeReason | undefined {
  if (!isApiError(cause)) {
    return undefined;
  }

  const parsed = outcomeReasonSchema.safeParse(cause.details['reason']);

  return parsed.success ? parsed.data : undefined;
}

/**
 * Completes a single-use `flowId` exactly once while concurrent StrictMode mounts share the
 * same in-flight promise.
 *
 * @param flowId - Flow identifier read from `?flow=`.
 * @returns The completion response, or an `sso_error` outcome when the browser secret is missing.
 */
function completeFlowOnce(flowId: string): Promise<SsoCompleteResponse> {
  const existing = inFlightCompletions.get(flowId);

  if (existing !== undefined) {
    return existing;
  }

  const browserToken = consumeSsoBrowserToken();

  if (browserToken === null || browserToken.length === 0) {
    return Promise.resolve({ status: 'outcome', reason: 'sso_error' });
  }

  const request = completeSsoLogin({ flowId, browserToken });
  /** Drops the settled promise from the in-flight map without creating unhandled rejections. */
  const release = (): void => {
    inFlightCompletions.delete(flowId);
  };

  inFlightCompletions.set(flowId, request);
  request.then(release, release);

  return request;
}

/**
 * Formats a non-API local error alongside API errors during a retry attempt.
 *
 * @param cause - Anything thrown while restarting OIDC sign-in.
 * @returns A readable message for the user.
 */
function retryErrorMessage(cause: unknown): string {
  if (!isApiError(cause) && cause instanceof Error && cause.message.length > 0) {
    return cause.message;
  }

  return toMessage(cause);
}

/**
 * Renders the OIDC hand-off progress and outcome states inside `AuthLayout`.
 *
 * @returns The callback view body.
 */
export function SsoCallback() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const completeSsoSession = useSession((state) => state.completeSsoSession);
  const view = useSsoCallbackStore((state) => state.view);
  const providerLabel = useSsoCallbackStore((state) => state.providerLabel);
  const setView = useSsoCallbackStore((state) => state.setView);
  const setProviderLabel = useSsoCallbackStore((state) => state.setProviderLabel);
  const resetHeading = useSsoCallbackStore((state) => state.reset);

  const [isRetrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | undefined>(undefined);
  const trimmedProvider =
    providerLabel !== null && providerLabel.trim().length > 0 ? providerLabel.trim() : null;

  useEffect(() => {
    const controller = new AbortController();

    void (async (): Promise<void> => {
      try {
        const methods = await fetchAuthMethods(controller.signal);

        if (!controller.signal.aborted && methods.sso !== null) {
          setProviderLabel(methods.sso.label);
        }
      } catch {
        // Non-blocking: generic wording stays in place when methods cannot be read.
      }
    })();

    return (): void => {
      controller.abort();
    };
  }, [setProviderLabel]);

  useEffect(() => {
    return (): void => {
      resetHeading();
    };
  }, [resetHeading]);

  const rawReason = searchParams.get('reason');
  const errorParam = searchParams.get('error');
  const flowId = searchParams.get('flow');

  useEffect(() => {
    const controller = new AbortController();

    if (rawReason !== null) {
      const parsedReason = outcomeReasonSchema.safeParse(rawReason);

      setView(parsedReason.success ? viewForReason(parsedReason.data) : 'error');

      return undefined;
    }

    if (errorParam !== null || flowId === null || flowId.trim().length === 0) {
      setView('error');

      return undefined;
    }

    setView('completing');

    void (async (): Promise<void> => {
      try {
        const response = await completeFlowOnce(flowId.trim());

        if (controller.signal.aborted) {
          return;
        }

        if (response.status === 'authenticated') {
          completeSsoSession(response);

          return;
        }

        setView(viewForReason(response.reason));
      } catch (cause: unknown) {
        if (controller.signal.aborted) {
          return;
        }

        const reason = reasonFromError(cause);

        setView(reason === undefined ? 'error' : viewForReason(reason));
      }
    })();

    return (): void => {
      controller.abort();
    };
  }, [rawReason, errorParam, flowId, completeSsoSession, setView]);

  /** Navigates back to the password sign-in form, replacing the callback URL in history. */
  const goToSignIn = (): void => {
    void navigate('/sign-in', { replace: true });
  };

  /** Starts a fresh OIDC authorization flow after a recoverable outage or error. */
  const retrySso = (): void => {
    if (isRetrying) {
      return;
    }

    setRetryError(undefined);
    setRetrying(true);

    void (async (): Promise<void> => {
      try {
        const { browserTokenHash } = await createSsoBrowserToken();
        const response = await startSsoLogin({ browserTokenHash });

        globalThis.location.assign(response.authorizationUrl);
      } catch (cause: unknown) {
        writeSsoBrowserToken(null);
        setRetryError(retryErrorMessage(cause));
        setRetrying(false);
      }
    })();
  };

  if (view === 'completing') {
    return (
      <p className="text-center text-caption text-foreground-subtle">
        {t('auth.sso.completing.hint', 'This usually takes a moment.')}
      </p>
    );
  }

  if (view === 'pending') {
    return (
      <div className="flex w-full flex-col items-center gap-4">
        {trimmedProvider === null ? null : (
          <div className="inline-flex max-w-full items-center gap-2 rounded-pill border border-border-strong bg-surface-raised px-3 py-1.5 text-caption text-foreground-muted">
            <AppIcon id="shield-check" size={14} className="shrink-0 text-primary" />
            <span className="truncate">{trimmedProvider}</span>
          </div>
        )}
        {retryError === undefined ? null : (
          <Note tone="danger" className="w-full text-left">
            {retryError}
          </Note>
        )}
        <div className="flex w-full flex-col gap-2">
          {/* Once the owner lets them in, signing in again is all it takes. */}
          <Button size="large" isBusy={isRetrying} onClick={retrySso}>
            <AppIcon id="refresh-cw" size={16} className="shrink-0" />
            {t('auth.sso.checkAgain', 'Check again')}
          </Button>
          <Button variant="ghost" size="large" disabled={isRetrying} onClick={goToSignIn}>
            {t('auth.sso.backToSignIn', 'Back to sign in')}
          </Button>
        </div>
      </div>
    );
  }

  if (view === 'disabled' || view === 'not-allowed') {
    return (
      <div className="flex w-full flex-col items-center gap-4">
        <Button variant="ghost" size="large" onClick={goToSignIn}>
          {t('auth.sso.backToSignIn', 'Back to sign in')}
        </Button>
      </div>
    );
  }

  if (view === 'unreachable') {
    return (
      <div className="flex w-full flex-col items-center gap-4">
        {retryError === undefined ? null : (
          <Note tone="danger" className="w-full text-left">
            {retryError}
          </Note>
        )}
        <div className="flex w-full flex-col gap-2">
          <Button size="large" isBusy={isRetrying} onClick={retrySso}>
            <AppIcon id="refresh-cw" size={16} className="shrink-0" />
            {t('auth.sso.tryAgain', 'Try again')}
          </Button>
          <Button variant="ghost" size="large" disabled={isRetrying} onClick={goToSignIn}>
            {t('auth.sso.signInWithLocalPassword', 'Sign in with local password')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col items-center gap-4">
      {retryError === undefined ? null : (
        <Note tone="danger" className="w-full text-left">
          {retryError}
        </Note>
      )}
      <div className="flex w-full flex-col gap-2">
        <Button size="large" isBusy={isRetrying} onClick={retrySso}>
          <AppIcon id="refresh-cw" size={16} className="shrink-0" />
          {t('auth.sso.tryAgain', 'Try again')}
        </Button>
        <Button variant="ghost" size="large" disabled={isRetrying} onClick={goToSignIn}>
          {t('auth.sso.backToSignIn', 'Back to sign in')}
        </Button>
      </div>
    </div>
  );
}
