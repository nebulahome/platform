/**
 * Settings > People > SSO > Connection (`/settings/people/sso/connection`).
 *
 * Defaults to a clean read-only 3-column key-value spec sheet with a separate `Checks` card below.
 * Clicking `Edit connection` switches into the full editable form with `SaveBar` and owner
 * password confirmation.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  LdapSecurityMode,
  SsoConnectionView,
  SsoProviderConfigInput,
  SsoTestConnectionResponse,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  Card,
  Chip,
  Collapse,
  CopyButton,
  FormMessage,
  IconWell,
  Note,
  Pill,
  SaveBar,
  Segmented,
  Switch,
  TextField,
  toast,
} from '@nebulahome/ui';

import { PasswordField } from '@/components/password-field';
import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { UnsavedGuard } from '@/lib/use-unsaved-guard';
import { SettingsPage, SettingsRow, SettingsSection } from '@/routes/settings/settings-ui';
import { CaCertModal } from '@/routes/settings/sso/ca-cert-modal';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import {
  callbackUrlFor,
  formatShortDate,
  parseScopes,
  providerHostOf,
} from '@/routes/settings/sso/sso-helpers';
import {
  fetchSsoConnection,
  SETTINGS_QUERY_KEYS,
  syncSso,
  testSsoConnection,
  updateSsoConnection,
} from '@/settings/api';

/** Shared responsive 3-column key-value row layout. */
const KV_ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-t border-border py-3.5 first:border-t-0 sm:grid-cols-[168px_minmax(0,1fr)_auto]';

/** Mutable form draft synchronized with the loaded {@link SsoConnectionView}. */
type ConnectionDraft = {
  readonly label: string;
  readonly publicUrl: string;
  readonly customCaPem: string | null;
  readonly issuer: string;
  readonly allowInsecureHttp: boolean;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly scopes: string;
  readonly groupsClaim: string;
  readonly serverUrl: string;
  readonly security: LdapSecurityMode;
  readonly bindDn: string;
  readonly bindPassword: string;
  readonly baseDn: string;
  readonly nestedGroups: boolean;
  readonly hint: string;
};

/**
 * Builds an editable form draft from a loaded connection record (secrets start empty).
 *
 * @param view - Server connection payload.
 * @returns Initial draft.
 */
function draftFromView(view: SsoConnectionView): ConnectionDraft {
  if (view.config.kind === 'oidc') {
    return {
      label: view.label,
      publicUrl: view.publicUrl ?? '',
      customCaPem: view.config.customCaPem,
      issuer: view.config.issuer,
      allowInsecureHttp: view.config.allowInsecureHttp,
      clientId: view.config.clientId,
      clientSecret: '',
      scopes: view.config.scopes.join(' '),
      groupsClaim: view.config.groupsClaim,
      serverUrl: '',
      security: 'ldaps',
      bindDn: '',
      bindPassword: '',
      baseDn: '',
      nestedGroups: false,
      hint: '',
    };
  }

  return {
    label: view.label,
    publicUrl: view.publicUrl ?? '',
    customCaPem: view.config.customCaPem,
    issuer: '',
    allowInsecureHttp: false,
    clientId: '',
    clientSecret: '',
    scopes: '',
    groupsClaim: '',
    serverUrl: view.config.serverUrl,
    security: view.config.security,
    bindDn: view.config.bindDn,
    bindPassword: '',
    baseDn: view.config.baseDn,
    nestedGroups: view.config.nestedGroups,
    hint: view.config.hint ?? '',
  };
}

/**
 * Converts a connection draft into a write payload matching {@link SsoProviderConfigInput}.
 *
 * @param view - Original masked connection view (provides immutable fields like presets).
 * @param draft - Current edited draft.
 * @returns Provider configuration input with blank secrets omitted.
 */
function buildConfigInput(view: SsoConnectionView, draft: ConnectionDraft): SsoProviderConfigInput {
  if (view.config.kind === 'oidc') {
    const parsedScopes = parseScopes(draft.scopes);

    return {
      kind: 'oidc',
      issuer: draft.issuer.trim(),
      clientId: draft.clientId.trim(),
      ...(draft.clientSecret.length > 0 ? { clientSecret: draft.clientSecret } : {}),
      scopes: parsedScopes.length > 0 ? parsedScopes : [...view.config.scopes],
      groupsClaim: draft.groupsClaim.trim() || view.config.groupsClaim,
      usernameClaim: view.config.usernameClaim,
      emailClaim: view.config.emailClaim,
      displayNameClaim: view.config.displayNameClaim,
      customCaPem: draft.customCaPem,
      allowInsecureHttp: draft.allowInsecureHttp,
      isGoogleProvider: view.config.isGoogleProvider,
    };
  }

  return {
    kind: 'ldap',
    preset: view.config.preset,
    serverUrl: draft.serverUrl.trim(),
    security: draft.security,
    bindDn: draft.bindDn.trim(),
    ...(draft.bindPassword.length > 0 ? { bindPassword: draft.bindPassword } : {}),
    baseDn: draft.baseDn.trim(),
    userSearchBase: view.config.userSearchBase,
    groupSearchBase: view.config.groupSearchBase,
    userFilter: view.config.userFilter,
    groupFilter: view.config.groupFilter,
    nestedGroups: draft.nestedGroups,
    attributes: { ...view.config.attributes },
    customCaPem: draft.customCaPem,
    hint: draft.hint.trim() || null,
  };
}

/**
 * Renders the SSO Connection sub-page.
 *
 * @returns The connection settings screen.
 */
export function SsoConnectionPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const [isEditing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ConnectionDraft | null>(null);
  const [isCaOpen, setCaOpen] = useState(false);
  const [isAdvancedOpen, setAdvancedOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<SsoTestConnectionResponse | null>(null);

  const connectionQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.ssoConnection,
    queryFn: signalled(fetchSsoConnection),
  });

  const testMutation = useMutation({
    /**
     * Probes the current or edited connection settings using stored secrets when left blank.
     *
     * @param view - Loaded server connection view.
     * @returns Probe diagnostic outcome.
     */
    mutationFn: async (view: SsoConnectionView) => {
      const current = draft ?? draftFromView(view);
      const hasNewSecret =
        view.config.kind === 'oidc'
          ? current.clientSecret.length > 0
          : current.bindPassword.length > 0;

      return testSsoConnection({
        config: buildConfigInput(view, current),
        publicUrl: current.publicUrl.trim() || null,
        useStoredSecrets: !hasNewSecret,
      });
    },
    /**
     * Stores the latest connection diagnostic result.
     *
     * @param result - Probe response.
     */
    onSuccess: (result) => {
      setTestResult(result);
    },
    /**
     * Displays a toast when the connection probe throws.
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

  const syncMutation = useMutation({
    mutationFn: syncSso,
    /** Refreshes overview health state after a manual sync. */
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso });
      toast.success({
        title: t('settings.sso.sync.done', 'Sync complete'),
        message: t('settings.sso.sync.doneDetail', 'Provider reachability and accounts checked.'),
      });
    },
    /**
     * Reports a failed manual sync attempt.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      toast.error({
        title: t('settings.sso.sync.failed', 'Check failed'),
        message: toMessage(failure),
      });
    },
  });

  const view = connectionQuery.data;

  if (connectionQuery.isPending) {
    return (
      <SettingsPage
        path="/settings/people/sso"
        sub={{
          title: t('settings.sso.nav.connection', 'Connection'),
          description: t('settings.sso.connection.pageDesc', 'Provider endpoints and TLS trust.'),
          icon: 'plug',
        }}
      >
        <p className="py-8 text-center text-ui-sm text-foreground-subtle">
          {t('common.loading', 'Loading…')}
        </p>
      </SettingsPage>
    );
  }

  if (connectionQuery.isError || view === undefined) {
    return (
      <SettingsPage
        path="/settings/people/sso"
        sub={{
          title: t('settings.sso.nav.connection', 'Connection'),
          description: t('settings.sso.connection.pageDesc', 'Provider endpoints and TLS trust.'),
          icon: 'plug',
        }}
      >
        <Note tone="danger">{toMessage(connectionQuery.error)}</Note>
      </SettingsPage>
    );
  }

  const base = draftFromView(view);
  const current = draft ?? base;
  const isDirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(base);
  const isOidc = view.config.kind === 'oidc';
  const host = providerHostOf(view.config);
  const redirectUri =
    current.publicUrl.trim().length > 0
      ? callbackUrlFor(current.publicUrl)
      : (view.redirectUri ?? '');

  /**
   * Updates one or more fields on the connection draft.
   *
   * @param patch - Partial draft update.
   */
  const updateDraft = (patch: Partial<ConnectionDraft>): void => {
    setDraft((previous) => ({ ...(previous ?? base), ...patch }));
    setSaveError(null);
  };

  /** Discards edits and returns to the read-only specification sheet. */
  const cancelEditing = (): void => {
    setDraft(null);
    setSaveError(null);
    setEditing(false);
  };

  /** Saves edited connection settings behind owner re-authentication. */
  const handleSave = (): void => {
    setSaveError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          const updated = await updateSsoConnection({
            label: current.label.trim(),
            publicUrl: current.publicUrl.trim() || null,
            config: buildConfigInput(view, current),
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          });

          queryClient.setQueryData(SETTINGS_QUERY_KEYS.ssoConnection, updated);
          await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso });
          setDraft(null);
          setEditing(false);
          toast.success({
            title: t('settings.sso.connection.saved', 'Connection saved'),
          });
        },
        {
          title: t('settings.sso.connection.confirmTitle', 'Save connection changes'),
          description: t(
            'settings.sso.connection.confirmDesc',
            'Enter your owner password to update provider connection settings.',
          ),
        },
      )
      .catch((failure: unknown) => {
        setSaveError(toMessage(failure));
      });
  };

  const caInfo = view.config.customCaInfo;

  return (
    <SettingsPage
      path="/settings/people/sso"
      sub={{
        title: t('settings.sso.nav.connection', 'Connection'),
        description: t('settings.sso.connection.sub', 'How Nebula connects to {{provider}}.', {
          provider: view.label,
        }),
        icon: 'plug',
      }}
      actions={
        isEditing ? (
          <Button variant="bare" size="compact" onClick={cancelEditing}>
            {t('settings.sso.connection.cancelEditing', 'Cancel editing')}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="compact"
            onClick={() => {
              setEditing(true);
            }}
          >
            <AppIcon id="pencil" size={14} />
            {t('settings.sso.connection.editConnection', 'Edit connection')}
          </Button>
        )
      }
    >
      {testResult === null ? null : (
        <Note tone={testResult.ok ? 'success' : 'danger'}>
          {testResult.ok
            ? t('settings.sso.connection.testOk', 'Verified connection to {{host}} in {{ms}} ms.', {
                host,
                ms: testResult.latencyMs,
              })
            : (testResult.error ??
              t(
                'settings.sso.connection.testError',
                'Could not reach the identity provider. Check the URL and TLS certificate.',
              ))}
        </Note>
      )}

      <SettingsSection
        label={
          isOidc
            ? t('settings.sso.protocols.oidcTitle', 'OpenID Connect (OIDC)')
            : t('settings.sso.protocols.ldapTitle', 'LDAP / Active Directory')
        }
      >
        {isEditing ? (
          <div className="flex flex-col gap-4 py-4">
            <TextField
              label={
                isOidc
                  ? t('settings.sso.connection.oidcLabel', 'Name on the sign-in button')
                  : t('settings.sso.connection.ldapLabel', 'Directory name shown on sign-in')
              }
              value={current.label}
              onChange={(event) => {
                updateDraft({ label: event.target.value });
              }}
            />

            {isOidc ? (
              <>
                <TextField
                  label={t('settings.sso.connection.publicUrl', 'Nebula public URL')}
                  value={current.publicUrl}
                  onChange={(event) => {
                    updateDraft({ publicUrl: event.target.value });
                  }}
                  hint={t(
                    'settings.sso.connection.publicUrlHint',
                    'Used to build the OIDC redirect URI registered with your provider.',
                  )}
                  className="font-mono"
                />
                {redirectUri === '' ? null : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-field border border-border bg-surface-raised px-3 py-2.5">
                    <div className="min-w-0">
                      <span className="block text-caption text-foreground-subtle">
                        {t('settings.sso.wizard.redirectUri', 'Redirect URI')}
                      </span>
                      <span className="block truncate font-mono text-mono-caption text-foreground">
                        {redirectUri}
                      </span>
                    </div>
                    <CopyButton value={redirectUri} />
                  </div>
                )}
                <TextField
                  label={t('settings.sso.connection.issuer', 'Issuer URL')}
                  value={current.issuer}
                  onChange={(event) => {
                    updateDraft({ issuer: event.target.value });
                  }}
                  className="font-mono"
                />
                <SettingsRow
                  title={t('settings.sso.connection.allowHttpTitle', 'Allow HTTP (LAN only)')}
                  note={t(
                    'settings.sso.connection.allowHttpNote',
                    'Allow unencrypted http:// issuer URLs for local-network providers without TLS.',
                  )}
                  control={
                    <Switch
                      label={t('settings.sso.connection.allowHttpTitle', 'Allow HTTP (LAN only)')}
                      isOn={current.allowInsecureHttp}
                      onChange={(allowInsecureHttp) => {
                        updateDraft({ allowInsecureHttp });
                      }}
                    />
                  }
                >
                  <Collapse isOpen={current.allowInsecureHttp} className="pt-2.5">
                    <Note tone="warning" size="compact">
                      {t(
                        'settings.sso.connection.allowHttpWarning',
                        'Tokens and credentials will travel unencrypted between NebulaHome and your provider. Use HTTPS if traffic crosses untrusted networks.',
                      )}
                    </Note>
                  </Collapse>
                </SettingsRow>
                <TextField
                  label={t('settings.sso.connection.clientId', 'Client ID')}
                  value={current.clientId}
                  onChange={(event) => {
                    updateDraft({ clientId: event.target.value });
                  }}
                  className="font-mono"
                />
                <PasswordField
                  label={t('settings.sso.connection.clientSecret', 'Client secret')}
                  value={current.clientSecret}
                  onChange={(value) => {
                    updateDraft({ clientSecret: value });
                  }}
                  autoComplete="off"
                  hasRules={false}
                  placeholder={t(
                    'settings.sso.connection.secretPlaceholder',
                    'Leave blank to keep stored secret',
                  )}
                  hint={t(
                    'settings.sso.connection.secretSealedHint',
                    'Stored sealed at rest. Enter a value only to rotate it.',
                  )}
                />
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
                      value={current.scopes}
                      onChange={(event) => {
                        updateDraft({ scopes: event.target.value });
                      }}
                      className="font-mono"
                    />
                    <TextField
                      label={t('settings.sso.connection.groupsClaim', 'Groups claim')}
                      value={current.groupsClaim}
                      onChange={(event) => {
                        updateDraft({ groupsClaim: event.target.value });
                      }}
                      className="font-mono"
                    />
                  </Collapse>
                </div>
              </>
            ) : (
              <>
                <TextField
                  label={t('settings.sso.connection.serverUrl', 'Server URL')}
                  value={current.serverUrl}
                  onChange={(event) => {
                    updateDraft({ serverUrl: event.target.value });
                  }}
                  className="font-mono"
                />
                <div className="flex flex-col gap-1.5">
                  <span className="text-caption font-medium text-foreground-muted">
                    {t('settings.sso.connection.encryption', 'Encryption')}
                  </span>
                  <Segmented<LdapSecurityMode>
                    label={t('settings.sso.connection.encryption', 'Encryption')}
                    value={current.security}
                    isFilled
                    onChange={(security) => {
                      updateDraft({ security });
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
                  value={current.bindDn}
                  onChange={(event) => {
                    updateDraft({ bindDn: event.target.value });
                  }}
                  className="font-mono"
                />
                <PasswordField
                  label={t('settings.sso.connection.bindPassword', 'Service account password')}
                  value={current.bindPassword}
                  onChange={(value) => {
                    updateDraft({ bindPassword: value });
                  }}
                  autoComplete="off"
                  hasRules={false}
                  placeholder={t(
                    'settings.sso.connection.secretPlaceholder',
                    'Leave blank to keep stored secret',
                  )}
                />
                <TextField
                  label={t('settings.sso.connection.baseDn', 'Base DN')}
                  value={current.baseDn}
                  onChange={(event) => {
                    updateDraft({ baseDn: event.target.value });
                  }}
                  className="font-mono"
                />
                <TextField
                  label={t('settings.sso.connection.ldapHint', 'Sign-in hint')}
                  value={current.hint}
                  onChange={(event) => {
                    updateDraft({ hint: event.target.value });
                  }}
                  placeholder={t(
                    'settings.sso.connection.ldapHintPlaceholder',
                    'Shown under the username field on sign-in',
                  )}
                />
                <SettingsRow
                  title={t('settings.sso.connection.nestedGroups', 'Resolve nested groups')}
                  note={t(
                    'settings.sso.connection.nestedGroupsNote',
                    'Includes indirect memberships using Active Directory chain matching.',
                  )}
                  control={
                    <Switch
                      label={t('settings.sso.connection.nestedGroups', 'Resolve nested groups')}
                      isOn={current.nestedGroups}
                      onChange={(nestedGroups) => {
                        updateDraft({ nestedGroups });
                      }}
                    />
                  }
                />
              </>
            )}

            <SettingsRow
              leading={
                <IconWell size={36} tone={current.customCaPem === null ? 'neutral' : 'success'}>
                  <AppIcon id="file-text" size={17} />
                </IconWell>
              }
              title={t('settings.sso.ca.rowTitle', 'Custom Root CA')}
              note={
                current.customCaPem === null
                  ? t('settings.sso.ca.usingSystem', 'Using the system CA certificate store.')
                  : (caInfo?.subject ??
                    t('settings.sso.ca.customLoaded', 'Custom Root CA bundle configured.'))
              }
              control={
                <div className="flex items-center gap-2">
                  {current.customCaPem === null ? (
                    <Badge tone="neutral" size="small">
                      {t('settings.sso.ca.systemBadge', 'System')}
                    </Badge>
                  ) : (
                    <Pill tone="success" size="small">
                      {t('settings.sso.ca.trusted', 'Trusted')}
                    </Pill>
                  )}
                  <Button
                    variant="ghost"
                    size="compact"
                    onClick={() => {
                      setCaOpen(true);
                    }}
                  >
                    {current.customCaPem === null
                      ? t('settings.sso.ca.uploadButton', 'Upload .pem')
                      : t('settings.sso.ca.manageButton', 'Manage')}
                  </Button>
                </div>
              }
            />
            {saveError === null ? null : <FormMessage>{saveError}</FormMessage>}
          </div>
        ) : view.config.kind === 'ldap' ? (
          <>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.connection.serverKey', 'Server')}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate font-mono text-mono-caption text-foreground">
                  {view.config.serverUrl}
                </span>
                <Badge tone="accent" size="small">
                  {view.config.security === 'starttls'
                    ? t('settings.sso.connection.modeStarttls', 'StartTLS')
                    : t('settings.sso.connection.modeLdaps', 'LDAPS')}
                </Badge>
              </span>
              <span className="flex shrink-0 items-center justify-end">
                <CopyButton value={view.config.serverUrl} />
              </span>
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.connection.directoryBranch', 'Directory branch')}
              </span>
              <span className="min-w-0 truncate font-mono text-mono-caption text-foreground">
                {view.config.userSearchBase ?? view.config.baseDn}
              </span>
              <span className="flex shrink-0 items-center justify-end">
                <CopyButton value={view.config.userSearchBase ?? view.config.baseDn} />
              </span>
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.wizard.reqServiceAccount', 'Service account')}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate font-mono text-mono-caption text-foreground">
                  {view.config.bindDn}
                </span>
                <Chip size="small" tone="quiet" icon={<AppIcon id="lock" size={11} />}>
                  {t('settings.sso.connection.passwordSealed', 'Sealed')}
                </Chip>
              </span>
              <span aria-hidden="true" />
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.ca.rowTitle', 'Custom Root CA')}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-2 text-ui-sm text-foreground">
                {view.config.customCaPem === null ? (
                  <span className="text-foreground-subtle">
                    {t('settings.sso.ca.usingSystem', 'Using the system CA certificate store.')}
                  </span>
                ) : (
                  <>
                    <span className="truncate font-mono text-mono-caption">
                      {caInfo?.subject ??
                        t('settings.sso.ca.customLoaded', 'Custom Root CA bundle configured.')}
                    </span>
                    {caInfo === null ? null : (
                      <span className="text-caption text-foreground-subtle">
                        {t('settings.sso.wizard.certValidUntil', 'Valid until {{date}}', {
                          date: formatShortDate(caInfo.validTo, i18n.language),
                        })}
                      </span>
                    )}
                  </>
                )}
              </span>
              <span className="flex shrink-0 items-center justify-end">
                {view.config.customCaPem === null ? (
                  <Badge tone="neutral" size="small">
                    {t('settings.sso.ca.systemBadge', 'System')}
                  </Badge>
                ) : (
                  <Pill tone="success" size="small">
                    {t('settings.sso.ca.trusted', 'Trusted')}
                  </Pill>
                )}
              </span>
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.connection.ldapHint', 'Sign-in hint')}
              </span>
              <span className="min-w-0 text-ui-sm text-foreground">
                {view.config.hint ??
                  t('settings.sso.wizard.ldapPreviewHint', 'Your {{label}} account works here', {
                    label: view.label,
                  })}
              </span>
              <span aria-hidden="true" />
            </div>
          </>
        ) : (
          <>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.connection.issuer', 'Issuer URL')}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate font-mono text-mono-caption text-foreground">
                  {view.config.issuer}
                </span>
                {view.config.allowInsecureHttp && view.config.issuer.startsWith('http://') ? (
                  <Chip
                    size="small"
                    tone="warning"
                    icon={<AppIcon id="triangle-alert" size={11} />}
                  >
                    {t('settings.sso.connection.httpLanBadge', 'HTTP (LAN)')}
                  </Chip>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center justify-end">
                <CopyButton value={view.config.issuer} />
              </span>
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.connection.clientId', 'Client ID')}
              </span>
              <span className="min-w-0 truncate font-mono text-mono-caption text-foreground">
                {view.config.clientId}
              </span>
              <span className="flex shrink-0 items-center justify-end">
                <CopyButton value={view.config.clientId} />
              </span>
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.connection.clientSecret', 'Client secret')}
              </span>
              <span className="flex min-w-0 items-center gap-2">
                <Chip size="small" tone="quiet" icon={<AppIcon id="lock" size={11} />}>
                  {t('settings.sso.connection.passwordSealed', 'Sealed')}
                </Chip>
              </span>
              <span aria-hidden="true" />
            </div>
            {redirectUri === '' ? null : (
              <div className={KV_ROW}>
                <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                  {t('settings.sso.wizard.redirectUri', 'Redirect URI')}
                </span>
                <span className="min-w-0 truncate font-mono text-mono-caption text-foreground">
                  {redirectUri}
                </span>
                <span className="flex shrink-0 items-center justify-end">
                  <CopyButton value={redirectUri} />
                </span>
              </div>
            )}
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.connection.signInButtonKey', 'Sign-in button')}
              </span>
              <span className="min-w-0 text-ui-sm text-foreground">
                {t('settings.sso.wizard.oidcPreviewButton', 'Continue with {{label}}', {
                  label: view.label,
                })}
              </span>
              <span aria-hidden="true" />
            </div>
            <div className={KV_ROW}>
              <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                {t('settings.sso.ca.rowTitle', 'Custom Root CA')}
              </span>
              <span className="min-w-0 truncate text-ui-sm text-foreground">
                {view.config.customCaPem === null
                  ? t('settings.sso.ca.usingSystem', 'Using the system CA certificate store.')
                  : (caInfo?.subject ??
                    t('settings.sso.ca.customLoaded', 'Custom Root CA bundle configured.'))}
              </span>
              <span className="flex shrink-0 items-center justify-end">
                {view.config.customCaPem === null ? (
                  <Badge tone="neutral" size="small">
                    {t('settings.sso.ca.systemBadge', 'System')}
                  </Badge>
                ) : (
                  <Pill tone="success" size="small">
                    {t('settings.sso.ca.trusted', 'Trusted')}
                  </Pill>
                )}
              </span>
            </div>
          </>
        )}
      </SettingsSection>

      <SettingsSection
        label={t('settings.sso.connection.checksHeading', 'Checks')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="compact"
              isBusy={testMutation.isPending}
              onClick={() => {
                testMutation.mutate(view);
              }}
            >
              <AppIcon id="flask-conical" size={14} />
              {t('settings.sso.connection.testButton', 'Test connection')}
            </Button>
            <Button
              variant="ghost"
              size="compact"
              isBusy={syncMutation.isPending}
              onClick={() => {
                syncMutation.mutate();
              }}
            >
              <AppIcon id="refresh-cw" size={14} />
              {t('settings.sso.overview.syncNow', 'Sync now')}
            </Button>
          </div>
        }
        isBare
      >
        <Card radius="card" padding="medium" className="bg-well">
          <ul className="flex flex-col gap-2 text-ui-sm text-foreground">
            <li className="flex items-center gap-2.5">
              {view.config.kind === 'oidc' &&
              view.config.allowInsecureHttp &&
              view.config.issuer.startsWith('http://') ? (
                <>
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning">
                    <AppIcon id="triangle-alert" size={12} />
                  </span>
                  <span>
                    {t(
                      'settings.sso.connection.checkHttp',
                      'Reached {{host}} over HTTP (LAN only)',
                      {
                        host,
                      },
                    )}
                  </span>
                </>
              ) : (
                <>
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                    <AppIcon id="check" size={12} />
                  </span>
                  <span>
                    {t('settings.sso.connection.checkTls', 'Reached {{host}} over verified TLS', {
                      host,
                    })}
                  </span>
                </>
              )}
            </li>
            <li className="flex items-center gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                <AppIcon id="check" size={12} />
              </span>
              <span>
                {isOidc
                  ? t(
                      'settings.sso.connection.checkOidcDiscovery',
                      'Discovery issuer matches and asymmetric JWKS keys verified',
                    )
                  : t(
                      'settings.sso.connection.checkLdapBind',
                      'Read-only service bind and paged search configured',
                    )}
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                <AppIcon id="check" size={12} />
              </span>
              <span>
                {isOidc
                  ? t(
                      'settings.sso.connection.checkOidcRefresh',
                      'Refresh token monitoring enabled (offline_access)',
                    )
                  : t(
                      'settings.sso.connection.checkLdapSchedule',
                      'Referrals disabled · 15-minute sync schedule active',
                    )}
              </span>
            </li>
          </ul>
        </Card>
      </SettingsSection>

      {isEditing && isDirty ? (
        <SaveBar
          count={1}
          isBusy={confirm.isPending}
          onDiscard={() => {
            setDraft(null);
            setSaveError(null);
          }}
          onSave={handleSave}
        />
      ) : null}

      <CaCertModal
        key={isCaOpen ? 'ca-open' : 'ca-closed'}
        isOpen={isCaOpen}
        currentPem={current.customCaPem}
        currentInfo={caInfo}
        protocol={view.config.kind}
        onClose={() => {
          setCaOpen(false);
        }}
        onSave={(pem) => {
          updateDraft({ customCaPem: pem });
        }}
      />
      <PasswordConfirmModal {...confirm.modalProps} />
      <UnsavedGuard
        isDirty={isEditing && isDirty}
        note={t(
          'settings.sso.unsaved.connection',
          'Your changes to the connection are not saved yet.',
        )}
      />
    </SettingsPage>
  );
}
