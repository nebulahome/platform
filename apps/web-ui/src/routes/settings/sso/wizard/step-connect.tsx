/**
 * Setup Wizard Step 2 (`Connect`).
 *
 * Collects OIDC discovery/client credentials or LDAP encrypted bind details, offers the custom
 * Root CA upload modal (`CaCertModal`), renders a live sign-in preview well under the label field,
 * and shows a quiet checklist card when `testSsoConnection` succeeds.
 */
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LdapSecurityMode } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  cn,
  Collapse,
  GroupLabel,
  IconWell,
  Note,
  Segmented,
  Switch,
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
 * Extracts a display host from a URL string without throwing on partial input.
 *
 * @param raw - Candidate issuer or server URL.
 * @returns Host segment or trimmed raw string.
 */
function hostOf(raw: string): string {
  try {
    return new URL(raw).host;
  } catch {
    return raw.trim();
  }
}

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
  const isOidcPlainHttp = !isLdap && state.issuer.trim().toLowerCase().startsWith('http://');
  const defaultPort = isLdap ? getLdapPreset(state.ldapPreset).defaultPort : 443;
  const activePort = state.security === 'ldaps' ? defaultPort : 389;
  const testResult = state.connectionTest;
  const isTestOk = testResult?.ok === true;
  const isTestFailed = testResult !== null && !testResult.ok;
  const certInfo =
    testResult?.kind === 'oidc' ? testResult.discovery?.certificate : testResult?.ldap?.certificate;
  const targetHost = hostOf(isLdap ? state.serverUrl : state.issuer);

  const caWellClass =
    state.customCaPem !== null
      ? 'border-success/40 bg-success-soft'
      : isTestFailed
        ? 'border-danger-line bg-danger-soft'
        : 'border-border-strong bg-well';

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <GroupLabel as="h3">
            {isLdap
              ? t('settings.sso.wizard.connectLdapHeading', '2 · Connect LDAP directory')
              : t('settings.sso.wizard.connectOidcHeading', '2 · Connect OpenID Connect')}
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
                  size="large"
                  label={t('settings.sso.connection.serverUrl', 'Server URL')}
                  value={state.serverUrl}
                  onChange={(event) => {
                    onChange({ serverUrl: event.target.value, connectionTest: null });
                  }}
                  placeholder={t(
                    'settings.sso.wizard.ldapUrlPlaceholder',
                    'ldaps://dc1.home.lan:{{port}}',
                    { port: activePort },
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

                <div className="flex flex-col gap-1.5">
                  <span className="text-caption font-medium text-foreground-muted">
                    {t('settings.sso.ca.ldapTitle', 'Domain Root CA certificate')}
                  </span>
                  <div
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-3 rounded-inner border border-dashed px-3.5 py-3',
                      caWellClass,
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <IconWell
                        size={32}
                        tone={
                          state.customCaPem !== null
                            ? 'success'
                            : isTestFailed
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        <AppIcon id="file-text" size={16} />
                      </IconWell>
                      <div className="flex min-w-0 flex-col">
                        <span className="text-ui-sm font-medium text-foreground">
                          {state.customCaPem !== null
                            ? t('settings.sso.ca.customLoadedTitle', 'Custom Root CA attached')
                            : isTestFailed
                              ? t('settings.sso.ca.requiredTitle', 'Internal Root CA required')
                              : t('settings.sso.ca.usingSystemTitle', 'Using system CA store')}
                        </span>
                        <span className="text-caption text-foreground-subtle">
                          {state.customCaPem !== null
                            ? certInfo === null || certInfo === undefined
                              ? t(
                                  'settings.sso.ca.pinnedHint',
                                  'Pinned exclusively for TLS verification of this provider.',
                                )
                              : t('settings.sso.wizard.certValidUntil', 'Valid until {{date}}', {
                                  date: formatShortDate(certInfo.validTo, i18n.language),
                                })
                            : t(
                                'settings.sso.ca.optionalHint',
                                'Upload a Root CA (.pem) if your provider uses a private certificate.',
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
                </div>

                <TextField
                  size="large"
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
                  size="large"
                  label={t('settings.sso.connection.bindPassword', 'Service account password')}
                  value={state.bindPassword}
                  onChange={(bindPassword) => {
                    onChange({ bindPassword, connectionTest: null });
                  }}
                  autoComplete="off"
                  hasRules={false}
                />
                <TextField
                  size="large"
                  label={t('settings.sso.connection.baseDn', 'Base DN')}
                  value={state.baseDn}
                  onChange={(event) => {
                    onChange({ baseDn: event.target.value, ldapPreview: null });
                  }}
                  placeholder={t('settings.sso.wizard.baseDnPlaceholder', 'DC=home,DC=lan')}
                  className="font-mono"
                />
                <TextField
                  size="large"
                  label={t('settings.sso.connection.ldapLabel', 'Directory name shown on sign-in')}
                  value={state.label}
                  onChange={(event) => {
                    onChange({ label: event.target.value });
                  }}
                  placeholder={t('settings.sso.wizard.ldapLabelPlaceholder', 'Home domain')}
                />
                <div className="flex flex-col items-center gap-2.5 rounded-inner border border-border bg-well px-4 py-3.5 text-center">
                  <GroupLabel>
                    {t('settings.sso.wizard.liveHintPreview', 'Live sign-in hint preview')}
                  </GroupLabel>
                  <span className="inline-flex items-center gap-1.5 text-ui-sm text-primary">
                    <AppIcon id="building-2" size={14} />
                    {t('settings.sso.wizard.ldapPreviewHint', 'Your {{label}} account works here', {
                      label:
                        state.label.trim() || t('settings.sso.wizard.domainFallback', 'domain'),
                    })}
                  </span>
                </div>
              </>
            ) : (
              <>
                <TextField
                  size="large"
                  label={t('settings.sso.connection.issuer', 'Issuer URL')}
                  value={state.issuer}
                  onChange={(event) => {
                    onChange({ issuer: event.target.value, connectionTest: null });
                  }}
                  placeholder={t(
                    'settings.sso.wizard.issuerPlaceholder',
                    'https://sso.home.lan/realms/home',
                  )}
                  hint={
                    isOidcPlainHttp && !state.allowInsecureHttp
                      ? t(
                          'settings.sso.connection.httpHintEnable',
                          'Enable Allow HTTP below to connect to an http:// issuer on your LAN.',
                        )
                      : undefined
                  }
                  className="font-mono"
                />
                <div className="flex flex-col rounded-inner border border-border bg-well px-3.5 py-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-ui-sm font-medium text-foreground">
                        {t('settings.sso.connection.allowHttpTitle', 'Allow HTTP (LAN only)')}
                      </span>
                      <span className="text-caption text-foreground-subtle">
                        {t(
                          'settings.sso.connection.allowHttpNote',
                          'Allow unencrypted http:// issuer URLs for local-network providers without TLS.',
                        )}
                      </span>
                    </div>
                    <Switch
                      label={t('settings.sso.connection.allowHttpTitle', 'Allow HTTP (LAN only)')}
                      isOn={state.allowInsecureHttp}
                      onChange={(allowInsecureHttp) => {
                        onChange({ allowInsecureHttp, connectionTest: null });
                      }}
                    />
                  </div>
                  <Collapse isOpen={state.allowInsecureHttp} className="pt-3">
                    <Note tone="warning" size="compact">
                      {t(
                        'settings.sso.connection.allowHttpWarning',
                        'Tokens and credentials will travel unencrypted between NebulaHome and your provider. Use HTTPS if traffic crosses untrusted networks.',
                      )}
                    </Note>
                  </Collapse>
                </div>
                <TextField
                  size="large"
                  label={t('settings.sso.connection.clientId', 'Client ID')}
                  value={state.clientId}
                  onChange={(event) => {
                    onChange({ clientId: event.target.value, connectionTest: null });
                  }}
                  placeholder={t('settings.sso.wizard.clientIdPlaceholder', 'nebula-home')}
                  className="font-mono"
                />
                <PasswordField
                  size="large"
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
                  size="large"
                  label={t('settings.sso.connection.oidcLabel', 'Name on the sign-in button')}
                  value={state.label}
                  onChange={(event) => {
                    onChange({ label: event.target.value });
                  }}
                  placeholder={t('settings.sso.wizard.oidcLabelPlaceholder', 'Home SSO')}
                />
                <div className="flex flex-col items-center gap-2.5 rounded-inner border border-border bg-well px-4 py-3.5 text-center">
                  <GroupLabel>
                    {t('settings.sso.wizard.liveButtonPreview', 'Live sign-in button preview')}
                  </GroupLabel>
                  <span className="inline-flex min-h-10 min-w-56 items-center justify-center gap-2 rounded-pill border border-primary/55 bg-primary-soft px-4 text-ui-sm font-medium text-foreground">
                    <AppIcon id="shield-check" size={16} className="text-primary" />
                    {t('settings.sso.wizard.oidcPreviewButton', 'Continue with {{label}}', {
                      label: state.label.trim() || t('settings.sso.wizard.ssoFallback', 'SSO'),
                    })}
                  </span>
                </div>
              </>
            )}
          </div>
        </SettingsCard>

        {isTestFailed ? (
          <Note
            tone="danger"
            action={
              <div className="flex flex-wrap items-center gap-2">
                {isOidcPlainHttp ? null : (
                  <Button
                    variant="ghost"
                    size="compact"
                    onClick={() => {
                      setCaOpen(true);
                    }}
                  >
                    <AppIcon id="file-text" size={14} />
                    {t('settings.sso.ca.uploadRootPem', 'Upload Root CA (.pem)')}
                  </Button>
                )}
                <Button
                  variant="bare"
                  size="compact"
                  isBusy={testMutation.isPending}
                  onClick={() => {
                    testMutation.mutate();
                  }}
                >
                  <AppIcon id="refresh-cw" size={13} />
                  {t('settings.sso.connection.retry', 'Retry')}
                </Button>
              </div>
            }
          >
            {testResult.error ??
              t(
                'settings.sso.connection.testError',
                'Could not reach the identity provider. Check the URL and TLS certificate.',
              )}
          </Note>
        ) : isTestOk ? (
          <Card radius="card" padding="medium" className="bg-well">
            <ul className="flex flex-col gap-2 text-ui-sm text-foreground">
              <li className="flex items-center gap-2.5">
                <span
                  className={cn(
                    'flex size-5 shrink-0 items-center justify-center rounded-full',
                    isOidcPlainHttp
                      ? 'bg-warning-soft text-warning'
                      : 'bg-success-soft text-success',
                  )}
                >
                  <AppIcon id={isOidcPlainHttp ? 'triangle-alert' : 'check'} size={12} />
                </span>
                <span>
                  {isOidcPlainHttp
                    ? t('settings.sso.wizard.checkHttp', 'Reached {{host}} over HTTP ({{ms}} ms)', {
                        host: targetHost || '-',
                        ms: testResult.latencyMs,
                      })
                    : t(
                        'settings.sso.wizard.checkTls',
                        'Reached {{host}} over verified TLS ({{ms}} ms)',
                        {
                          host: targetHost || '-',
                          ms: testResult.latencyMs,
                        },
                      )}
                  {certInfo === null || certInfo === undefined
                    ? null
                    : ` · ${t('settings.sso.wizard.certValidUntil', 'Valid until {{date}}', {
                        date: formatShortDate(certInfo.validTo, i18n.language),
                      })}`}
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                  <AppIcon id="check" size={12} />
                </span>
                <span>
                  {isLdap
                    ? t(
                        'settings.sso.wizard.checkLdapBind',
                        'Service bind succeeded on port {{port}}',
                        { port: activePort },
                      )
                    : t(
                        'settings.sso.wizard.checkOidcIssuer',
                        'Discovery issuer matches configured URL',
                      )}
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                  <AppIcon id="check" size={12} />
                </span>
                <span>
                  {isLdap
                    ? t(
                        'settings.sso.wizard.checkLdapReadOnly',
                        'Referrals disabled · read-only directory queries ready',
                      )
                    : t('settings.sso.wizard.checkOidcJwks', 'Asymmetric JWKS signing keys loaded')}
                </span>
              </li>
              {isLdap ? null : (
                <li className="flex items-center gap-2.5 text-foreground-subtle">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-raised text-foreground-subtle">
                    <AppIcon id="minus" size={12} />
                  </span>
                  <span>
                    {t(
                      'settings.sso.wizard.checkOidcNext',
                      'Client secret and refresh token are checked in the next step',
                    )}
                  </span>
                </li>
              )}
            </ul>
          </Card>
        ) : null}

        {isLdap ? null : (
          <Card radius="card" className="overflow-hidden">
            <button
              type="button"
              aria-expanded={isAdvancedOpen}
              onClick={() => {
                setAdvancedOpen(!isAdvancedOpen);
              }}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-raised/60"
            >
              <AppIcon
                id={isAdvancedOpen ? 'chevron-down' : 'chevron-right'}
                size={16}
                className="shrink-0 text-foreground-subtle"
              />
              <span className="flex min-w-0 flex-col">
                <span className="text-ui font-medium text-foreground">
                  {t('settings.sso.connection.advancedOptions', 'Advanced options')}
                </span>
                <span className="text-caption text-foreground-subtle">
                  {t(
                    'settings.sso.connection.advancedSub',
                    'Custom scopes, groups claim name, custom Root CA certificate',
                  )}
                </span>
              </span>
            </button>
            <Collapse isOpen={isAdvancedOpen}>
              <div className="flex flex-col gap-4 border-t border-border bg-well px-4 py-4">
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
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-inner border border-dashed border-border-strong px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <AppIcon
                      id="file-text"
                      size={16}
                      className={
                        state.customCaPem === null ? 'text-foreground-subtle' : 'text-success'
                      }
                    />
                    <span className="text-ui-sm text-foreground">
                      {state.customCaPem === null
                        ? t('settings.sso.ca.noneUploaded', 'No custom Root CA uploaded')
                        : t('settings.sso.ca.customLoadedTitle', 'Custom Root CA attached')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {state.customCaPem === null ? null : (
                      <Button
                        variant="bare"
                        size="compact"
                        onClick={() => {
                          onChange({ customCaPem: null, connectionTest: null });
                        }}
                      >
                        {t('common.remove', 'Remove')}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="compact"
                      onClick={() => {
                        setCaOpen(true);
                      }}
                    >
                      {state.customCaPem === null
                        ? t('settings.sso.ca.uploadButton', 'Upload .pem')
                        : t('settings.sso.ca.replaceButton', 'Replace')}
                    </Button>
                  </div>
                </div>
              </div>
            </Collapse>
          </Card>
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
