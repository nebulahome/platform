/**
 * In-place diagnostic modal for dry-run OpenID Connect sign-in verification.
 *
 * Launches `startSsoTestSignIn`, opens the provider authorization URL in a separate window (with
 * an explicit fallback link if blocked by the browser), polls `fetchSsoTestSignInResult` until
 * completion, and presents verified claims, refresh-token presence, signing algorithm/`kid`, and
 * latency without modifying the current session or any account.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoTestSignInResult } from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  buttonFace,
  Button,
  Logo,
  Modal,
  ModalActions,
  ModalMark,
  Note,
  Pill,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { fetchSsoTestSignInResult, startSsoTestSignIn } from '@/settings/api';

/** Shared responsive 3-column key-value row layout. */
const KV_ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4.5 py-3 sm:grid-cols-[156px_minmax(0,1fr)_auto]';

/** Polling interval while waiting for the owner to complete the dry-run provider redirect. */
const POLL_INTERVAL_MS = 1_500;

/** Props accepted by {@link OidcTestSignInModal}. */
export type OidcTestSignInModalProps = {
  readonly isOpen: boolean;
  readonly providerLabel: string;
  readonly providerHost?: string;
  readonly onClose: () => void;
  readonly onResult?: (result: SsoTestSignInResult) => void;
};

/** Modal workflow phase. */
type Phase = 'idle' | 'starting' | 'waiting' | 'passed' | 'failed';

/**
 * Renders the dry-run OIDC diagnostic sign-in modal.
 *
 * @param props - See {@link OidcTestSignInModalProps}.
 * @returns The diagnostic dialog.
 */
export function OidcTestSignInModal(props: OidcTestSignInModalProps) {
  const { t } = useTranslation();
  const { isOpen, providerLabel, providerHost, onClose, onResult } = props;

  const [phase, setPhase] = useState<Phase>('idle');
  const [wasOpen, setWasOpen] = useState(isOpen);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const [result, setResult] = useState<SsoTestSignInResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeFlowRef = useRef<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const startedForOpenRef = useRef(false);

  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);

    if (!isOpen) {
      setPhase('idle');
      setAuthUrl(null);
      setResult(null);
      setError(null);
    }
  }

  /** Cancels any active polling timer or request. */
  const stopPolling = useCallback((): void => {
    activeFlowRef.current = null;

    if (pollTimerRef.current !== null) {
      globalThis.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  /**
   * Starts a fresh dry-run flow and begins polling for its result.
   */
  const startTest = useCallback(async (): Promise<void> => {
    stopPolling();
    setPhase('starting');
    setAuthUrl(null);
    setResult(null);
    setError(null);

    try {
      const started = await startSsoTestSignIn();

      activeFlowRef.current = started.flowId;
      setAuthUrl(started.authorizationUrl);
      setPhase('waiting');

      // Best-effort popup launch; the modal also keeps a direct link visible if blocked.
      globalThis.open(started.authorizationUrl, '_blank', 'noopener,noreferrer');

      /** Polls one time and reschedules while pending. */
      const poll = async (): Promise<void> => {
        const flowId = activeFlowRef.current;

        if (flowId === null) {
          return;
        }

        const controller = new AbortController();

        abortRef.current = controller;

        try {
          const outcome = await fetchSsoTestSignInResult(flowId, controller.signal);

          if (activeFlowRef.current !== flowId) {
            return;
          }

          if (outcome.status === 'pending') {
            pollTimerRef.current = globalThis.setTimeout(() => {
              void poll();
            }, POLL_INTERVAL_MS);

            return;
          }

          stopPolling();
          setResult(outcome);
          onResult?.(outcome);

          if (outcome.status === 'passed') {
            setPhase('passed');
          } else {
            setError(outcome.error);
            setPhase('failed');
          }
        } catch (failure: unknown) {
          if (controller.signal.aborted || activeFlowRef.current !== flowId) {
            return;
          }

          stopPolling();
          setError(toMessage(failure));
          setPhase('failed');
        }
      };

      pollTimerRef.current = globalThis.setTimeout(() => {
        void poll();
      }, POLL_INTERVAL_MS);
    } catch (failure: unknown) {
      stopPolling();
      setError(toMessage(failure));
      setPhase('failed');
    }
  }, [onResult, stopPolling]);

  useEffect(() => {
    if (isOpen && !startedForOpenRef.current) {
      startedForOpenRef.current = true;
      void Promise.resolve().then(async () => startTest());
    } else if (!isOpen) {
      startedForOpenRef.current = false;
      stopPolling();
    }
  }, [isOpen, startTest, stopPolling]);

  useEffect(
    () => () => {
      stopPolling();
    },
    [stopPolling],
  );

  const isWorking = phase === 'starting' || phase === 'waiting' || phase === 'idle';
  const title =
    phase === 'passed'
      ? t('settings.sso.test.passedTitle', 'Sign-in test passed')
      : phase === 'failed'
        ? t('settings.sso.test.failedTitle', 'Sign-in test failed')
        : t('settings.sso.test.runningTitle', 'Testing {{provider}}...', {
            provider: providerLabel,
          });
  const description =
    phase === 'passed' && result?.latencyMs !== null && result?.latencyMs !== undefined
      ? t('settings.sso.test.passedSub', '{{provider}} · {{ms}} ms · HTTPS & JWKS verified', {
          provider: providerLabel,
          ms: result.latencyMs,
        })
      : phase === 'passed'
        ? t('settings.sso.test.passedSubPlain', '{{provider}} · HTTPS & JWKS verified', {
            provider: providerLabel,
          })
        : t('settings.sso.test.waitingSub', 'Waiting for OIDC callback and verifying tokens');

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      description={description}
      size={isWorking ? 'small' : 'large'}
      layout="card"
      lead={
        <ModalMark
          tone={phase === 'passed' ? 'success' : phase === 'failed' ? 'danger' : 'primary'}
        >
          <AppIcon
            id={
              phase === 'passed'
                ? 'circle-check'
                : phase === 'failed'
                  ? 'circle-x'
                  : 'flask-conical'
            }
            size={20}
          />
        </ModalMark>
      }
      footer={
        <ModalActions>
          {isWorking ? null : (
            <span className="mr-auto text-caption text-foreground-subtle">
              {providerHost === undefined
                ? t('settings.sso.test.checkedNowPlain', 'Checked just now')
                : t('settings.sso.test.checkedNow', 'Checked just now · {{host}}', {
                    host: providerHost,
                  })}
            </span>
          )}
          {isWorking ? (
            <Button variant="bare" onClick={onClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  void startTest();
                }}
              >
                <AppIcon id="refresh-cw" size={14} />
                {t('settings.sso.test.runAgain', 'Run again')}
              </Button>
              <Button onClick={onClose}>{t('common.done', 'Done')}</Button>
            </>
          )}
        </ModalActions>
      }
    >
      {isWorking ? (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <Logo size={48} isWorking />
          <div className="flex flex-col gap-1">
            <p className="text-title font-medium text-foreground">
              {t('settings.sso.test.verifying', 'Verifying {{provider}} handshake', {
                provider: providerLabel,
              })}
            </p>
            <p className="text-ui-sm text-foreground-subtle">
              {t(
                'settings.sso.test.verifyingNote',
                'Exchanging authorization code (PKCE S256), validating signature, and checking refresh token.',
              )}
            </p>
          </div>
          {authUrl === null ? null : (
            <a
              href={authUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonFace({ variant: 'ghost', size: 'compact' })}
            >
              <AppIcon id="external-link" size={14} />
              {t('settings.sso.test.openWindow', 'Open sign-in window')}
            </a>
          )}
        </div>
      ) : phase === 'failed' ? (
        <div className="flex flex-col gap-4">
          <Note tone="danger">
            {error ??
              t(
                'settings.sso.test.defaultError',
                'The test sign-in did not complete. Check your redirect URI, client secret, and offline_access scope.',
              )}
          </Note>
          {result !== null && result.hasRefreshToken === false ? (
            <Note tone="warning">
              {t(
                'settings.sso.test.missingRefresh',
                'No refresh token was returned. Enable offline_access on your provider so Nebula can detect disabled accounts.',
              )}
            </Note>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-card border border-border bg-surface-raised">
            <dl className="divide-y divide-border">
              <div className={KV_ROW}>
                <dt className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                  {t('settings.sso.test.subject', 'Subject (sub)')}
                </dt>
                <dd className="min-w-0 truncate font-mono text-mono-ui text-foreground">
                  {result?.sub ?? '-'}
                </dd>
                <dd className="flex shrink-0 items-center justify-end">
                  <Badge tone="neutral" size="small">
                    {t('settings.sso.test.immutable', 'Immutable')}
                  </Badge>
                </dd>
              </div>
              <div className={KV_ROW}>
                <dt className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                  {t('settings.sso.test.email', 'Email')}
                </dt>
                <dd className="min-w-0 truncate font-mono text-mono-ui text-foreground">
                  {result?.email ?? '-'}
                </dd>
                <dd className="flex shrink-0 items-center justify-end">
                  {result?.emailVerified === true ? (
                    <Pill tone="success" size="small">
                      {t('settings.sso.test.verified', 'Verified')}
                    </Pill>
                  ) : result?.emailVerified === false ? (
                    <Pill tone="warning" size="small">
                      {t('settings.sso.test.unverified', 'Unverified')}
                    </Pill>
                  ) : null}
                </dd>
              </div>
              <div className={KV_ROW}>
                <dt className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                  {t('settings.sso.test.groups', 'Groups claim')}
                </dt>
                <dd className="flex min-w-0 flex-wrap gap-1.5">
                  {result !== null && result.groups.length > 0 ? (
                    result.groups.map((group) => (
                      <span
                        key={group}
                        className="inline-flex h-6 items-center rounded-chip border border-border bg-surface px-2 font-mono text-caption text-foreground"
                      >
                        {group}
                      </span>
                    ))
                  ) : (
                    <span className="text-ui-sm text-foreground-subtle">
                      {t('settings.sso.test.noGroups', 'None returned')}
                    </span>
                  )}
                </dd>
                <dd aria-hidden="true" />
              </div>
              <div className={KV_ROW}>
                <dt className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                  {t('settings.sso.test.refreshToken', 'Refresh token')}
                </dt>
                <dd className="min-w-0 text-ui-sm text-foreground">
                  {result?.hasRefreshToken === true
                    ? t('settings.sso.test.refreshReceived', 'Received (offline_access)')
                    : t('settings.sso.test.refreshNotReturned', 'Not returned')}
                </dd>
                <dd className="flex shrink-0 items-center justify-end">
                  {result?.hasRefreshToken === true ? (
                    <Pill tone="success" size="small">
                      {t('settings.sso.test.refreshActive', 'Granted')}
                    </Pill>
                  ) : (
                    <Pill tone="danger" size="small">
                      {t('settings.sso.test.refreshMissing', 'Required')}
                    </Pill>
                  )}
                </dd>
              </div>
              <div className={KV_ROW}>
                <dt className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                  {t('settings.sso.test.signingKey', 'Signing key')}
                </dt>
                <dd className="min-w-0 truncate font-mono text-mono-ui text-foreground">
                  {result?.signingAlg ?? '-'}
                  {result?.kid === null || result?.kid === undefined ? '' : ` · ${result.kid}`}
                </dd>
                <dd className="flex shrink-0 items-center justify-end">
                  <Pill tone="success" size="small">
                    {t('settings.sso.test.jwksOk', 'JWKS OK')}
                  </Pill>
                </dd>
              </div>
            </dl>
          </div>
          <Note tone="accent">
            {t(
              'settings.sso.test.dryRunNote',
              'Dry-run diagnostic only — your current session and existing Nebula accounts were not modified.',
            )}
          </Note>
        </div>
      )}
    </Modal>
  );
}
