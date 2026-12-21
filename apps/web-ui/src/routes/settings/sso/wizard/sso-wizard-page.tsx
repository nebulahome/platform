/**
 * 4-step SSO Setup & Switch Provider Wizard (`/settings/people/sso/setup`).
 *
 * Supports both initial setup (`?kind=oidc|ldap`) and non-disruptive provider switching
 * (`?mode=switch`), where the currently active provider stays live until the owner confirms
 * final activation (`switchSsoProvider` with `confirmPassword`).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';

import type { SsoProviderKind } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  buttonFace,
  FormMessage,
  Note,
  Segmented,
  SetupSteps,
  toast,
  type SetupStep,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { UnsavedGuard } from '@/lib/use-unsaved-guard';
import { SettingsPage } from '@/routes/settings/settings-ui';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import { StepAccess } from '@/routes/settings/sso/wizard/step-access';
import { StepConnect } from '@/routes/settings/sso/wizard/step-connect';
import { StepPrepare } from '@/routes/settings/sso/wizard/step-prepare';
import { StepVerify } from '@/routes/settings/sso/wizard/step-verify';
import {
  createInitialWizardState,
  toWizardConfigInput,
  type WizardState,
} from '@/routes/settings/sso/wizard/wizard-state';
import {
  activateSso,
  fetchSsoOverview,
  SETTINGS_QUERY_KEYS,
  switchSsoProvider,
} from '@/settings/api';

/**
 * Renders the 4-step SSO Setup and Switch Provider Wizard.
 *
 * @returns The wizard screen.
 */
export function SsoWizardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const isSwitchMode = params.get('mode') === 'switch';
  const initialKind: SsoProviderKind = params.get('kind') === 'ldap' ? 'ldap' : 'oidc';

  const [state, setState] = useState<WizardState>(() => createInitialWizardState(initialKind));
  const [submitError, setSubmitError] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    enabled: isSwitchMode,
    queryFn: signalled(fetchSsoOverview),
  });

  const currentProvider = overviewQuery.data?.provider ?? null;
  const isLdap = state.kind === 'ldap';
  const steps: readonly SetupStep[] = [
    { name: t('settings.sso.wizard.stepPrepare', 'Prepare') },
    { name: t('settings.sso.wizard.stepConnect', 'Connect') },
    {
      name: isLdap
        ? t('settings.sso.wizard.stepDirectory', 'Directory')
        : t('settings.sso.wizard.stepTest', 'Test sign-in'),
    },
    { name: t('settings.sso.wizard.stepAccess', 'Access') },
  ];

  /**
   * Patches wizard state cleanly while clearing any stale submit error.
   *
   * @param patch - Partial update.
   */
  const updateState = (patch: Partial<WizardState>): void => {
    setState((previous) => ({ ...previous, ...patch }));
    setSubmitError(null);
  };

  const allowedLdapGroups = state.groups.filter((group) => group.policy !== 'blocked').length;
  const isConnectIncomplete = isLdap
    ? state.serverUrl.trim().length < 8 ||
      state.bindDn.trim().length === 0 ||
      state.baseDn.trim().length === 0
    : state.issuer.trim().length < 8 || state.clientId.trim().length === 0;
  // The test proves Nebula can sign people in and keep checking them: OIDC needs a refresh token.
  const isVerified = isLdap
    ? state.ldapPreview !== null
    : state.oidcTestResult?.status === 'passed' && state.oidcTestResult.hasRefreshToken === true;
  const isNextDisabled =
    (state.step === 1 && isConnectIncomplete) ||
    (state.step === 2 && !isVerified) ||
    (state.step === 3 && isLdap && allowedLdapGroups === 0);
  const isDirty =
    JSON.stringify({ ...state, step: 0 }) !== JSON.stringify(createInitialWizardState(state.kind));
  const nextLabel =
    state.step === 0
      ? t('settings.sso.wizard.continueToConnect', 'Continue to connect')
      : state.step === 1
        ? isLdap
          ? t('settings.sso.wizard.chooseDirectory', 'Choose directory')
          : t('settings.sso.overview.testSignIn', 'Test sign-in')
        : t('settings.sso.wizard.continue', 'Continue');
  const activateLabel = isSwitchMode
    ? t('settings.sso.wizard.activateAndSwitch', 'Activate & switch')
    : isLdap
      ? t('settings.sso.wizard.turnOnLdap', 'Turn on LDAP')
      : t('settings.sso.wizard.turnOnSso', 'Turn on SSO');

  /** Executes initial activation or atomic provider cut-over behind owner re-auth. */
  const handleActivate = (): void => {
    setSubmitError(null);

    const payload = {
      label:
        state.label.trim() ||
        (isLdap
          ? t('settings.sso.wizard.domainFallback', 'domain')
          : t('settings.sso.wizard.ssoFallback', 'SSO')),
      publicUrl: state.publicUrl.trim() || null,
      config: toWizardConfigInput(state),
      defaultAccessPolicy: isLdap ? ('blocked' as const) : state.defaultAccessPolicy,
      groups: state.groups.map((group) => ({
        groupName: group.groupName,
        policy: group.policy,
      })),
      // Switching keeps the house's choice on local passwords; a first setup starts without.
      allowLocalCredentials: isSwitchMode && currentProvider?.allowLocalCredentials === true,
    };

    void confirm
      .run(
        async (confirmPassword) => {
          const body = {
            ...payload,
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          };

          if (isSwitchMode) {
            await switchSsoProvider(body);
          } else {
            await activateSso(body);
          }

          await Promise.all([
            queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso }),
            queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.ssoConnection }),
            queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.ssoAccess }),
            queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.ssoRoles }),
            queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.ssoRelink }),
          ]);

          toast.success({
            title: isSwitchMode
              ? t('settings.sso.wizard.switchedToast', 'Provider switched')
              : t('settings.sso.wizard.activatedToast', 'SSO activated'),
            message: t(
              'settings.sso.wizard.activatedDetail',
              '{{provider}} is now active on the sign-in screen.',
              { provider: payload.label },
            ),
          });
          void navigate('/settings/people/sso');
        },
        {
          title: isSwitchMode
            ? t('settings.sso.wizard.confirmSwitchTitle', 'Activate and switch provider?')
            : t('settings.sso.wizard.confirmActivateTitle', 'Activate single sign-on?'),
          description: t(
            'settings.sso.wizard.confirmActivateDesc',
            'Enter your owner password to enable {{provider}}. Your owner password always stays active.',
            { provider: payload.label },
          ),
          confirmLabel: activateLabel,
        },
      )
      .catch((failure: unknown) => {
        setSubmitError(toMessage(failure));
      });
  };

  return (
    <SettingsPage
      path="/settings/people/sso"
      sub={{
        title: isSwitchMode
          ? t('settings.sso.wizard.switchTitle', 'Switch SSO provider')
          : isLdap
            ? t('settings.sso.wizard.setupLdapTitle', 'Set up LDAP / Active Directory')
            : t('settings.sso.wizard.setupOidcTitle', 'Set up OpenID Connect'),
        description: t(
          'settings.sso.wizard.subtitle',
          'Your owner password always stays active, whatever happens.',
        ),
        icon: isLdap ? 'building-2' : 'shield-check',
      }}
      actions={
        <Link
          to="/settings/people/sso"
          className={buttonFace({ variant: 'bare', size: 'compact' })}
        >
          {t('common.cancel', 'Cancel')}
        </Link>
      }
    >
      {isSwitchMode ? (
        <Note tone="accent">
          {currentProvider === null
            ? t(
                'settings.sso.wizard.switchInfoGeneric',
                'Your current provider stays live and serving users until final activation.',
              )
            : t(
                'settings.sso.wizard.switchInfoNamed',
                '{{provider}} stays live and serving users until you click Activate & switch on the final step.',
                { provider: currentProvider.label },
              )}
        </Note>
      ) : null}

      <SetupSteps steps={steps} current={state.step} />

      {isSwitchMode && state.step === 0 ? (
        <Segmented<SsoProviderKind>
          label={t('settings.sso.wizard.switchKind', 'New provider speaks')}
          value={state.kind}
          onChange={(kind) => {
            setState(createInitialWizardState(kind));
            setSubmitError(null);
          }}
          options={[
            { value: 'oidc', label: t('settings.sso.wizard.kindOidc', 'OpenID Connect') },
            { value: 'ldap', label: t('settings.sso.wizard.kindLdap', 'LDAP / Active Directory') },
          ]}
        />
      ) : null}

      {state.step === 0 ? <StepPrepare state={state} onChange={updateState} /> : null}
      {state.step === 1 ? <StepConnect state={state} onChange={updateState} /> : null}
      {state.step === 2 ? <StepVerify state={state} onChange={updateState} /> : null}
      {state.step === 3 ? (
        <StepAccess state={state} isSwitchMode={isSwitchMode} onChange={updateState} />
      ) : null}

      {submitError === null ? null : <FormMessage>{submitError}</FormMessage>}

      <div className="flex items-center border-t border-border pt-4">
        {state.step > 0 ? (
          <Button
            variant="bare"
            onClick={() => {
              updateState({ step: state.step - 1 });
            }}
          >
            <AppIcon id="arrow-right" size={15} className="rotate-180" />
            {t('common.back', 'Back')}
          </Button>
        ) : null}
        <span className="grow" />
        {state.step === 2 && !isVerified ? (
          <span className="mr-3 text-caption text-foreground-subtle">
            {isLdap
              ? t('settings.sso.wizard.needPreview', 'Find people in the directory to continue.')
              : t(
                  'settings.sso.wizard.needTest',
                  'A test sign-in that returns a refresh token is needed to continue.',
                )}
          </span>
        ) : null}
        {state.step < 3 ? (
          <Button
            disabled={isNextDisabled}
            onClick={() => {
              updateState({ step: state.step + 1 });
            }}
          >
            {nextLabel}
            <AppIcon id="arrow-right" size={15} />
          </Button>
        ) : (
          <Button isBusy={confirm.isPending} disabled={isNextDisabled} onClick={handleActivate}>
            <AppIcon id="power" size={15} />
            {activateLabel}
          </Button>
        )}
      </div>

      <PasswordConfirmModal {...confirm.modalProps} />
      <UnsavedGuard
        isDirty={isDirty}
        note={t('settings.sso.unsaved.wizard', 'The provider’s setup is not turned on yet.')}
      />
    </SettingsPage>
  );
}
