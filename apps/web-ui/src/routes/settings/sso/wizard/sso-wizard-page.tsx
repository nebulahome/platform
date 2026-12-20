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
import { useNavigate, useSearchParams } from 'react-router';

import type { SsoProviderKind } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  FormMessage,
  Note,
  SetupSteps,
  toast,
  type SetupStep,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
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

  /** Toggles between OIDC and LDAP protocols while resetting protocol-specific drafts. */
  const switchProtocol = (): void => {
    const nextKind: SsoProviderKind = isLdap ? 'oidc' : 'ldap';

    setState(createInitialWizardState(nextKind));
    setSubmitError(null);
  };

  const allowedLdapGroups = state.groups.filter((group) => group.policy !== 'blocked').length;
  const isConnectIncomplete = isLdap
    ? state.serverUrl.trim().length < 8 ||
      state.bindDn.trim().length === 0 ||
      state.baseDn.trim().length === 0
    : state.issuer.trim().length < 8 || state.clientId.trim().length === 0;
  const isNextDisabled =
    (state.step === 1 && isConnectIncomplete) ||
    (state.step === 3 && isLdap && allowedLdapGroups === 0);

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
      allowLocalCredentials: false,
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
          confirmLabel: isSwitchMode
            ? t('settings.sso.wizard.activateAndSwitch', 'Activate and switch')
            : t('settings.sso.wizard.activateSso', 'Activate SSO'),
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
      }}
      actions={
        <>
          <Button variant="ghost" size="compact" onClick={switchProtocol}>
            {t('settings.sso.wizard.changeProtocol', 'Change protocol')}
          </Button>
          <Button
            variant="bare"
            size="compact"
            onClick={() => {
              void navigate('/settings/people/sso');
            }}
          >
            {t('common.cancel', 'Cancel')}
          </Button>
        </>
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
                '{{provider}} stays live and serving users until you click Activate and switch on the final step.',
                { provider: currentProvider.label },
              )}
        </Note>
      ) : null}

      <SetupSteps steps={steps} current={state.step} />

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
            <AppIcon id="chevron-left" size={15} />
            {t('common.back', 'Back')}
          </Button>
        ) : null}
        <span className="grow" />
        {state.step < 3 ? (
          <Button
            disabled={isNextDisabled}
            onClick={() => {
              updateState({ step: state.step + 1 });
            }}
          >
            {t('settings.sso.wizard.continue', 'Continue')}
            <AppIcon id="arrow-right" size={15} />
          </Button>
        ) : (
          <Button isBusy={confirm.isPending} disabled={isNextDisabled} onClick={handleActivate}>
            <AppIcon id="power" size={15} />
            {isSwitchMode
              ? t('settings.sso.wizard.activateAndSwitch', 'Activate and switch')
              : t('settings.sso.wizard.activateSso', 'Activate SSO')}
          </Button>
        )}
      </div>

      <PasswordConfirmModal {...confirm.modalProps} />
    </SettingsPage>
  );
}
