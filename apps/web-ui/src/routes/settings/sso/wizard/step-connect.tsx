/**
 * Setup Wizard Step 2 (`Connect`).
 *
 * Collects OIDC discovery/client credentials or LDAP encrypted bind details, offers the custom
 * Root CA upload modal (`CaCertModal`), and runs live `testSsoConnection` verification.
 */
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LdapSecurityMode } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Collapse,
  GroupLabel,
  IconWell,
  Note,
  Pill,
  Segmented,
  TextField,
  toast,
} from '@nebulahome/ui';

import { PasswordField } from '@/components/password-field';
import { toMessage } from '@/lib/error-message';
import { SettingsCard } from '@/routes/settings/settings-ui';
import { CaCertModal } from '@/routes/settings/sso/ca-cert-modal';
import { formatShortDate, getLdapPreset } from '@/routes/settings/sso/sso-helpers';
import { toWizardConfigInput, type WizardState } from '@/routes/settings/sso/wizard/wizard-state';
import { testSsoConnection } from '@/settings/api';

/** Props accepted by {@link StepConnect}. */
export type StepConnectProps = {
  readonly state: WizardState;
  readonly onChange: (patch: Partial<WizardState>) => void;
};

/**
 * Renders Step 2 of the Setup Wizard.
 *
 * @param props - See {@link StepConnectProps}.
 * @returns Connect step body.
 */
export function StepConnect(props: StepConnectProps) {
  const { t, i18n } = useTranslation();
  const { state, onChange } = props;
  const [isCaOpen, setCaOpen] = useState(false);
  const [isAdvancedOpen, setAdvancedOpen] = useState(false);

  const testMutation = useMutation({
    /**
     * Probes the candidate wizard provider configuration without storing secrets yet.
     *
     * @returns Probe diagnostic outcome.
     */
    mutationFn: async () =>
      testSsoConnection({
        config: toWizardConfigInput(state),
        publicUrl: state.publicUrl.trim() || null,
        useStoredSecrets: false,
      }),
    /**
     * Saves the diagnostic result into wizard state.
     *
     * @param result - Probe response.
     */
    onSuccess: (result) => {
      onChange({ connectionTest: result });
    },
    /**
     * Displays a toast when the connection probe fails.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      toast.error({
        title: t('settings.sso.connection.testFailed', 'Connection test failed'),
        message: toMessage(failure),
      });
    },
  });

  const isLdap = state.kind === 'ldap';
  const defaultPort = isLdap ? getLdapPreset(state.ldapPreset).defaultPort : 443;
  const certInfo =
    state.connectionTest?.kind === 'oidc'
      ? state.connectionTest.discovery?.certificate
      : state.connectionTest?.ldap?.certificate;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <GroupLabel as="h3">
            {isLdap
              ? t('settings.sso.wizard.connectLdapHeading', 'Connect LDAP directory')
              : t('settings.sso.wizard.connectOidcHeading', 'Connect OpenID Connect')}
          </GroupLabel>
          <Button
            variant="ghost"
            size="compact"
            isBusy={testMutation.isPending}
            onClick={() => {
              testMutation.mutate();
            }}
          >
            <AppIcon id="refresh-cw" size={14} />
            {isLdap
              ? t('settings.sso.wizard.testBind', 'Test bind')
              : t('settings.sso.connection.testButton', 'Test connection')}
          </Button>
        </div>

        <SettingsCard className="py-5">
          <div className="flex flex-col gap-4">
            {isLdap ? (
              <>
                <TextField
                  label={t('settings.sso.connection.serverUrl', 'Server URL')}
                  value={state.serverUrl}
                  onChange={(event) => {
                    onChange({ serverUrl: event.target.value, connectionTest: null });
                  }}
                  placeholder={t(
                    'settings.sso.wizard.ldapUrlPlaceholder',
                    'ldaps://dc1.home.lan:{{port}}',
                    { port: state.security === 'ldaps' ? defaultPort : 389 },
                  )}
                  className="font-mono"
                />
                <div className="flex flex-col gap-1.5">
                  <span className="text-caption font-medium text-foreground-muted">
                    {t('settings.sso.connection.encryption', 'Encryption')}
                  </span>
                  <Segmented<LdapSecurityMode>
                    label={t('settings.sso.connection.encryption', 'Encryption')}
                    value={state.security}
                    isFilled
                    onChange={(security) => {
                      const nextPrefix = security === 'ldaps' ? 'ldaps://' : 'ldap://';
                      const replaced = state.serverUrl.replace(/^ldaps?:\/\//iu, nextPrefix);

                      onChange({
                        security,
                        serverUrl: replaced.startsWith('ldap') ? replaced : nextPrefix,
                        connectionTest: null,
                      });
                    }}
                    options={[
                      { value: 'ldaps', label: t('settings.sso.connection.modeLdaps', 'LDAPS') },
                      {
                        value: 'starttls',
                        label: t('settings.sso.connection.modeStarttls', 'StartTLS'),
                      },
                    ]}
                  />
                </div>
                <TextField
                  label={t('settings.sso.connection.bindDn', 'Service account DN')}
                  value={state.bindDn}
                  onChange={(event) => {
                    onChange({ bindDn: event.target.value, connectionTest: null });
                  }}
                  placeholder={t(
                    'settings.sso.wizard.bindDnPlaceholder',
                    'cn=svc-nebula,dc=home,dc=lan',
                  )}
                  className="font-mono"
                />
                <PasswordField
                  label={t('settings.sso.connection.bindPassword', 'Service account password')}
                  value={state.bindPassword}
                  onChange={(bindPassword) => {
                    onChange({ bindPassword, connectionTest: null });
                  }}
                  autoComplete="off"
                  hasRules={false}
                />
                <TextField
                  label={t('settings.sso.connection.baseDn', 'Base DN')}
                  value={state.baseDn}
                  onChange={(event) => {
                    onChange({ baseDn: event.target.value, ldapPreview: null });
                  }}
                  placeholder={t('settings.sso.wizard.baseDnPlaceholder', 'DC=home,DC=lan')}
                  className="font-mono"
                />
                <TextField
                  label={t('settings.sso.connection.ldapLabel', 'Directory name shown on sign-in')}
                  value={state.label}
                  onChange={(event) => {
                    onChange({ label: event.target.value });
                  }}
                  placeholder={t('settings.sso.wizard.ldapLabelPlaceholder', 'Home domain')}
                />
              </>
            ) : (
              <>
                <TextField
                  label={t('settings.sso.connection.issuer', 'Issuer URL')}
                  value={state.issuer}
                  onChange={(event) => {
                    onChange({ issuer: event.target.value, connectionTest: null });
                  }}
                  placeholder={t(
                    'settings.sso.wizard.issuerPlaceholder',
                    'https://sso.home.lan/realms/home',
                  )}
                  className="font-mono"
                />
                <TextField
                  label={t('settings.sso.connection.clientId', 'Client ID')}
                  value={state.clientId}
                  onChange={(event) => {
                    onChange({ clientId: event.target.value, connectionTest: null });
                  }}
                  placeholder={t('settings.sso.wizard.clientIdPlaceholder', 'nebula-home')}
                  className="font-mono"
                />
                <PasswordField
                  label={t('settings.sso.connection.clientSecret', 'Client secret')}
                  value={state.clientSecret}
                  onChange={(clientSecret) => {
                    onChange({ clientSecret, connectionTest: null });
                  }}
                  autoComplete="off"
                  hasRules={false}
                  hint={t('settings.sso.wizard.secretSealedHint', 'Sealed at rest once activated.')}
                />
                <TextField
                  label={t('settings.sso.connection.oidcLabel', 'Name on the sign-in button')}
                  value={state.label}
                  onChange={(event) => {
                    onChange({ label: event.target.value });
                  }}
                  placeholder={t('settings.sso.wizard.oidcLabelPlaceholder', 'Home SSO')}
                />
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-inner border border-dashed border-border-strong bg-surface-raised/50 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <IconWell size={32} tone={state.customCaPem === null ? 'neutral' : 'success'}>
                  <AppIcon id="file-text" size={16} />
                </IconWell>
                <div className="flex min-w-0 flex-col">
                  <span className="text-ui-sm font-medium text-foreground">
                    {state.customCaPem === null
                      ? t('settings.sso.ca.usingSystemTitle', 'Using system CA store')
                      : t('settings.sso.ca.customLoadedTitle', 'Custom Root CA attached')}
                  </span>
                  <span className="text-caption text-foreground-subtle">
                    {state.customCaPem === null
                      ? t(
                          'settings.sso.ca.optionalHint',
                          'Upload a Root CA (.pem) if your provider uses a private certificate.',
                        )
                      : t(
                          'settings.sso.ca.pinnedHint',
                          'Pinned exclusively for TLS verification of this provider.',
                        )}
                  </span>
                </div>
              </div>
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setCaOpen(true);
                }}
              >
                {state.customCaPem === null
                  ? t('settings.sso.ca.uploadButton', 'Upload .pem')
                  : t('settings.sso.ca.manageButton', 'Manage')}
              </Button>
            </div>

            {isLdap ? null : (
              <div>
                <button
                  type="button"
                  aria-expanded={isAdvancedOpen}
                  onClick={() => {
                    setAdvancedOpen(!isAdvancedOpen);
                  }}
                  className="flex items-center gap-2 text-ui-sm font-medium text-foreground-muted transition-colors hover:text-foreground"
                >
                  <AppIcon id={isAdvancedOpen ? 'chevron-down' : 'chevron-right'} size={15} />
                  {t('settings.sso.connection.advancedOptions', 'Advanced options')}
                </button>
                <Collapse isOpen={isAdvancedOpen} className="mt-3 flex flex-col gap-4">
                  <TextField
                    label={t('settings.sso.connection.scopes', 'Scopes')}
                    value={state.scopes}
                    onChange={(event) => {
                      onChange({ scopes: event.target.value });
                    }}
                    className="font-mono"
                  />
                  <TextField
                    label={t('settings.sso.connection.groupsClaim', 'Groups claim')}
                    value={state.groupsClaim}
                    onChange={(event) => {
                      onChange({ groupsClaim: event.target.value });
                    }}
                    className="font-mono"
                  />
                </Collapse>
              </div>
            )}

            <div className="flex flex-col items-center gap-2 rounded-inner border border-border bg-canvas px-4 py-4">
              <span className="font-mono text-micro tracking-wider text-foreground-subtle uppercase">
                {t('settings.sso.wizard.livePreview', 'Live preview')}
              </span>
              {isLdap ? (
                <span className="inline-flex items-center gap-1.5 text-ui-sm text-primary">
                  <AppIcon id="building-2" size={14} />
                  {t('settings.sso.wizard.ldapPreviewHint', 'Your {{label}} account works here', {
                    label: state.label.trim() || t('settings.sso.wizard.domainFallback', 'domain'),
                  })}
                </span>
              ) : (
                <span className="inline-flex h-10 min-w-56 items-center justify-center gap-2 rounded-pill border border-border-strong bg-surface px-4 text-ui font-medium text-foreground">
                  <AppIcon id="shield-check" size={16} className="text-primary" />
                  {t('settings.sso.wizard.oidcPreviewButton', 'Continue with {{label}}', {
                    label: state.label.trim() || t('settings.sso.wizard.ssoFallback', 'SSO'),
                  })}
                </span>
              )}
            </div>
          </div>
        </SettingsCard>

        {state.connectionTest === null ? null : state.connectionTest.ok ? (
          <Note tone="success">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {t('settings.sso.wizard.testPassed', 'Verified over TLS in {{ms}} ms.', {
                  ms: state.connectionTest.latencyMs,
                })}
              </span>
              {certInfo === null || certInfo === undefined ? null : (
                <Pill tone="success" size="small">
                  {t('settings.sso.wizard.certValidUntil', 'Valid until {{date}}', {
                    date: formatShortDate(certInfo.validTo, i18n.language),
                  })}
                </Pill>
              )}
            </div>
          </Note>
        ) : (
          <Note tone="danger">
            {state.connectionTest.error ??
              t(
                'settings.sso.connection.testError',
                'Could not reach the identity provider. Check the URL and TLS certificate.',
              )}
          </Note>
        )}
      </section>

      <CaCertModal
        key={isCaOpen ? 'wiz-ca-open' : 'wiz-ca-closed'}
        isOpen={isCaOpen}
        currentPem={state.customCaPem}
        currentInfo={certInfo}
        protocol={state.kind}
        onClose={() => {
          setCaOpen(false);
        }}
        onSave={(customCaPem) => {
          onChange({ customCaPem, connectionTest: null });
        }}
      />
    </div>
  );
}
