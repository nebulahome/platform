/**
 * Setup Wizard Step 3 (`Test sign-in` for OIDC, `Directory` for LDAP).
 *
 * - OIDC: opens the in-place `OidcTestSignInModal` diagnostic handshake and summarizes verified
 *   claims, refresh-token presence, and detected groups.
 * - LDAP: calls `previewSsoLdap` to inspect organizational units, sample directory users, and
 *   detected groups, alongside a collapsible 6-field editable attribute mapping panel with
 *   `Reset to preset`.
 */
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LdapAttributeMapping, SsoTestSignInResult } from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  cn,
  Collapse,
  GroupLabel,
  Note,
  Pill,
  TextField,
  toast,
} from '@nebulahome/ui';

import { Avatar } from '@/components/avatar';
import { toMessage } from '@/lib/error-message';
import { SettingsCard, SettingsNote } from '@/routes/settings/settings-ui';
import { OidcTestSignInModal } from '@/routes/settings/sso/oidc-test-modal';
import { getLdapPreset } from '@/routes/settings/sso/sso-helpers';
import {
  mergeDiscoveredGroups,
  toWizardConfigInput,
  type WizardState,
} from '@/routes/settings/sso/wizard/wizard-state';
import { previewSsoLdap } from '@/settings/api';

/** Shared responsive 3-column key-value row layout. */
const KV_ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-t border-border py-3.5 first:border-t-0 sm:grid-cols-[168px_minmax(0,1fr)_auto]';

/** Number of directory users shown before expanding the preview card. */
const INITIAL_USERS_SHOWN = 3;

/** Props accepted by {@link StepVerify}. */
export type StepVerifyProps = {
  readonly state: WizardState;
  readonly onChange: (patch: Partial<WizardState>) => void;
};

/**
 * Renders Step 3 of the Setup Wizard.
 *
 * @param props - See {@link StepVerifyProps}.
 * @returns Verify step body.
 */
export function StepVerify(props: StepVerifyProps) {
  const { t } = useTranslation();
  const { state, onChange } = props;
  const [isTestModalOpen, setTestModalOpen] = useState(false);
  const [isAttrOpen, setAttrOpen] = useState(false);
  const [showAllUsers, setShowAllUsers] = useState(false);

  const ldapPreviewMutation = useMutation({
    /**
     * Fetches organizational units, sample users, and detected groups for the candidate LDAP config.
     *
     * @returns LDAP preview response.
     */
    mutationFn: async () => {
      const config = toWizardConfigInput(state);

      if (config.kind !== 'ldap') {
        throw new Error('Expected LDAP config');
      }

      return previewSsoLdap({
        config,
        useStoredSecrets: false,
        limit: 10,
      });
    },
    /**
     * Saves the preview and seeds Step 4 with discovered groups.
     *
     * @param preview - Preview response.
     */
    onSuccess: (preview) => {
      onChange({
        ldapPreview: preview,
        groups: mergeDiscoveredGroups(state.groups, preview.detectedGroups),
      });
    },
    /**
     * Reports a failed LDAP preview request.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      toast.error({
        title: t('settings.sso.wizard.previewFailed', 'Directory preview failed'),
        message: toMessage(failure),
      });
    },
  });

  if (state.kind === 'oidc') {
    const result = state.oidcTestResult;
    const providerLabel = state.label.trim() || t('settings.sso.wizard.ssoFallback', 'SSO');

    /**
     * Records the diagnostic result and folds discovered groups into Step 4.
     *
     * @param outcome - Completed OIDC dry-run diagnostic payload.
     */
    const handleResult = (outcome: SsoTestSignInResult): void => {
      onChange({
        oidcTestResult: outcome,
        groups:
          outcome.groups.length > 0
            ? mergeDiscoveredGroups(
                state.groups,
                outcome.groups.map((name) => ({ name, memberCount: 0, lastSeenAt: null })),
              )
            : state.groups,
      });
    };

    return (
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <GroupLabel as="h3">
              {t('settings.sso.wizard.verifyOidcHeading', '3 · Verify with your own account')}
            </GroupLabel>
            {result === null ? null : (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setTestModalOpen(true);
                }}
              >
                <AppIcon id="rotate-ccw" size={14} />
                {t('settings.sso.test.runAgain', 'Run again')}
              </Button>
            )}
          </div>

          {result === null ? (
            <SettingsCard className="py-6">
              <div className="flex flex-col items-center gap-3 text-center">
                <p className="max-w-md text-ui-sm text-foreground-muted">
                  {t(
                    'settings.sso.wizard.testIntro',
                    'Run a dry-run sign-in to confirm your issuer returns a valid ID token, refresh token, and group claims without creating any account.',
                  )}
                </p>
                <Button
                  onClick={() => {
                    setTestModalOpen(true);
                  }}
                >
                  <AppIcon id="flask-conical" size={15} />
                  {t('settings.sso.overview.testSignIn', 'Test sign-in')}
                </Button>
              </div>
            </SettingsCard>
          ) : result.status === 'passed' ? (
            <>
              <Note tone="success">
                {t(
                  'settings.sso.wizard.testOkNote',
                  'Test sign-in succeeded. Nothing was created or linked.',
                )}
              </Note>
              <SettingsCard>
                <div className={KV_ROW}>
                  <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                    {t('settings.sso.test.subject', 'Subject (sub)')}
                  </span>
                  <span className="min-w-0 truncate font-mono text-mono-caption text-foreground">
                    {result.sub ?? '-'}
                  </span>
                  <span className="flex shrink-0 items-center justify-end">
                    <Badge tone="neutral" size="small">
                      {t('settings.sso.test.immutable', 'Immutable')}
                    </Badge>
                  </span>
                </div>
                <div className={KV_ROW}>
                  <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                    {t('settings.sso.test.email', 'Email')}
                  </span>
                  <span className="min-w-0 truncate font-mono text-mono-caption text-foreground">
                    {result.email ?? '-'}
                  </span>
                  <span className="flex shrink-0 items-center justify-end">
                    {result.emailVerified === true ? (
                      <Pill tone="success" size="small">
                        {t('settings.sso.test.verified', 'Verified')}
                      </Pill>
                    ) : null}
                  </span>
                </div>
                <div className={KV_ROW}>
                  <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                    {t('settings.sso.test.groups', 'Groups claim')}
                  </span>
                  <span className="flex min-w-0 flex-wrap gap-1.5">
                    {result.groups.length > 0 ? (
                      result.groups.map((group) => (
                        <span
                          key={group}
                          className="inline-flex h-6 items-center rounded-chip border border-border bg-surface-raised px-2 font-mono text-caption text-foreground"
                        >
                          {group}
                        </span>
                      ))
                    ) : (
                      <span className="text-ui-sm text-foreground-subtle">
                        {t('settings.sso.test.noGroups', 'None returned')}
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true" />
                </div>
                <div className={KV_ROW}>
                  <span className="col-span-2 text-ui-sm text-foreground-subtle sm:col-span-1">
                    {t('settings.sso.test.refreshToken', 'Refresh token')}
                  </span>
                  <span className="min-w-0 text-ui-sm text-foreground">
                    {result.hasRefreshToken === true
                      ? t('settings.sso.test.refreshReceived', 'Received (offline_access)')
                      : t('settings.sso.test.refreshNotReturned', 'Not returned')}
                  </span>
                  <span className="flex shrink-0 items-center justify-end">
                    <Pill
                      tone={result.hasRefreshToken === true ? 'success' : 'danger'}
                      size="small"
                    >
                      {result.hasRefreshToken === true
                        ? t('settings.sso.test.refreshActive', 'Granted')
                        : t('settings.sso.test.refreshMissing', 'Required')}
                    </Pill>
                  </span>
                </div>
              </SettingsCard>
            </>
          ) : (
            <Note tone="danger">
              {result.error ??
                t(
                  'settings.sso.test.defaultError',
                  'The test sign-in did not complete. Check your redirect URI, client secret, and offline_access scope.',
                )}
            </Note>
          )}
        </section>

        <OidcTestSignInModal
          isOpen={isTestModalOpen}
          providerLabel={providerLabel}
          onClose={() => {
            setTestModalOpen(false);
          }}
          onResult={handleResult}
        />
      </div>
    );
  }

  const preset = getLdapPreset(state.ldapPreset);
  const preview = state.ldapPreview;
  const activeBranch =
    state.userSearchBase === ''
      ? state.baseDn
      : (state.userSearchBase.split(',')[0] ?? state.userSearchBase);
  const visibleUsers =
    preview === null
      ? []
      : showAllUsers
        ? preview.users
        : preview.users.slice(0, INITIAL_USERS_SHOWN);
  const totalFound = preview?.totalUsersEstimate ?? preview?.users.length ?? 0;
  const hiddenCount = Math.max(0, totalFound - visibleUsers.length);

  /**
   * Updates one LDAP attribute mapping field.
   *
   * @param key - Attribute key.
   * @param value - Directory attribute name.
   */
  const setAttr = (key: keyof LdapAttributeMapping, value: string): void => {
    onChange({
      ldapAttributes: {
        ...state.ldapAttributes,
        [key]: key === 'avatar' ? (value.trim() === '' ? null : value) : value,
      },
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <GroupLabel as="h3">
            {t('settings.sso.wizard.directoryHeading', '3 · Choose directory branch')}
          </GroupLabel>
          {preview === null ? null : (
            <Button
              variant="ghost"
              size="compact"
              isBusy={ldapPreviewMutation.isPending}
              onClick={() => {
                ldapPreviewMutation.mutate();
              }}
            >
              <AppIcon id="refresh-cw" size={14} />
              {t('settings.sso.wizard.refreshPreview', 'Refresh preview')}
            </Button>
          )}
        </div>

        {preview === null ? (
          <SettingsCard className="py-6">
            <div className="flex flex-col items-center gap-3 text-center">
              <p className="max-w-md text-ui-sm text-foreground-muted">
                {t(
                  'settings.sso.wizard.ldapPreviewIntro',
                  'Load organizational units, sample users, and detected groups to verify your Base DN and attribute mapping before turning on sync.',
                )}
              </p>
              <Button
                isBusy={ldapPreviewMutation.isPending}
                onClick={() => {
                  ldapPreviewMutation.mutate();
                }}
              >
                <AppIcon id="folder" size={15} />
                {t('settings.sso.wizard.loadPreview', 'Preview directory')}
              </Button>
            </div>
          </SettingsCard>
        ) : (
          <>
            <SettingsCard>
              <div className="flex items-center justify-between border-b border-border py-3 text-ui-sm text-foreground-muted">
                <span className="flex items-center gap-2 font-mono">
                  <AppIcon
                    id="chevron-down"
                    size={14}
                    className="shrink-0 text-foreground-subtle"
                  />
                  <AppIcon id="folder" size={15} className="shrink-0" />
                  {state.baseDn}
                </span>
                <span className="font-mono text-caption text-foreground-subtle tabular">
                  {preview.totalUsersEstimate === null
                    ? '-'
                    : t('settings.sso.wizard.usersFound', '{{count}} users', {
                        count: preview.totalUsersEstimate,
                      })}
                </span>
              </div>
              {preview.ous.map((ou) => {
                const isSelected = state.userSearchBase === ou.dn;

                return (
                  <button
                    key={ou.dn}
                    type="button"
                    onClick={() => {
                      onChange({ userSearchBase: isSelected ? '' : ou.dn });
                      setShowAllUsers(false);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 border-t border-border py-3 pl-6 text-left transition-colors hover:bg-surface-raised/60',
                      isSelected && 'text-primary',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2 font-mono text-ui-sm">
                      <AppIcon
                        id="chevron-right"
                        size={14}
                        className="shrink-0 text-foreground-subtle"
                      />
                      <AppIcon id="folder" size={14} className="shrink-0" />
                      <span className="truncate">{ou.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {ou.userCount === null ? null : (
                        <span className="font-mono text-caption text-foreground-subtle tabular">
                          {ou.userCount}
                        </span>
                      )}
                      {isSelected ? <AppIcon id="check" size={14} /> : null}
                    </span>
                  </button>
                );
              })}
              <SettingsNote isBleed icon={<AppIcon id="info" size={14} />}>
                {state.userSearchBase === ''
                  ? t(
                      'settings.sso.wizard.ouAllHint',
                      'Syncing the entire Base DN. Select an OU above to limit sync scope.',
                    )
                  : t('settings.sso.wizard.ouSelectedHint', 'Only {{dn}} will be synced.', {
                      dn: state.userSearchBase,
                    })}
              </SettingsNote>
            </SettingsCard>

            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <GroupLabel as="h3">
                  {t('settings.sso.wizard.usersInBranch', 'Users in {{branch}} · {{count}} found', {
                    branch: activeBranch,
                    count: totalFound,
                  })}
                </GroupLabel>
                {preview.users.length > INITIAL_USERS_SHOWN ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllUsers(!showAllUsers);
                    }}
                    className="text-caption font-medium text-primary transition-colors hover:text-primary-hover"
                  >
                    {showAllUsers
                      ? t('settings.sso.wizard.showFewer', 'Show fewer')
                      : t('settings.sso.wizard.showMore', 'Show more')}
                  </button>
                ) : null}
              </div>
              <SettingsCard>
                {preview.users.length === 0 ? (
                  <p className="py-4 text-center text-ui-sm text-foreground-subtle">
                    {t(
                      'settings.sso.wizard.noSampleUsers',
                      'No users returned for this search base.',
                    )}
                  </p>
                ) : (
                  visibleUsers.map((user) => (
                    <div
                      key={user.externalId}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2.75 first:border-t-0"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar
                          displayName={user.displayName ?? user.username ?? user.externalId}
                          size="small"
                          tone="auto"
                          isDim={user.isDisabled}
                        />
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-ui font-medium text-foreground">
                            {user.displayName ?? user.username ?? user.externalId}
                          </span>
                          <span className="truncate font-mono text-caption text-foreground-subtle">
                            {user.username ?? user.email ?? user.dn}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {user.groups.slice(0, 3).map((group) => (
                          <span
                            key={group}
                            className="inline-flex h-5.5 items-center rounded-chip border border-border bg-surface-raised px-2 font-mono text-micro text-foreground-muted"
                          >
                            {group}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
                {hiddenCount > 0 ? (
                  <SettingsNote isBleed>
                    {t('settings.sso.wizard.moreAccounts', {
                      count: hiddenCount,
                      branch: activeBranch,
                      defaultValue_one: 'and {{count}} more account in {{branch}}',
                      defaultValue_other: 'and {{count}} more accounts in {{branch}}',
                    })}
                  </SettingsNote>
                ) : null}
              </SettingsCard>
            </section>
          </>
        )}

        <SettingsCard className="py-3">
          <button
            type="button"
            aria-expanded={isAttrOpen}
            onClick={() => {
              setAttrOpen(!isAttrOpen);
            }}
            className="flex w-full items-center justify-between gap-3 py-1 text-left"
          >
            <span className="flex items-center gap-2 text-ui font-medium text-foreground">
              <AppIcon id={isAttrOpen ? 'chevron-down' : 'chevron-right'} size={15} />
              {t('settings.sso.wizard.attrHeading', 'Attribute mapping · {{preset}}', {
                preset: preset.label,
              })}
            </span>
            <span className="hidden truncate font-mono text-caption text-foreground-subtle sm:inline">
              {`${state.ldapAttributes.externalId}, ${state.ldapAttributes.username}, ${state.ldapAttributes.email}`}
            </span>
          </button>

          <Collapse
            isOpen={isAttrOpen}
            className="mt-4 flex flex-col gap-4 border-t border-border pt-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={t('settings.sso.wizard.attrId', 'Immutable ID')}
                value={state.ldapAttributes.externalId}
                onChange={(event) => {
                  setAttr('externalId', event.target.value);
                }}
                className="font-mono"
              />
              <TextField
                label={t('settings.sso.wizard.attrLogin', 'Login')}
                value={state.ldapAttributes.username}
                onChange={(event) => {
                  setAttr('username', event.target.value);
                }}
                className="font-mono"
              />
              <TextField
                label={t('settings.sso.wizard.attrEmail', 'Email')}
                value={state.ldapAttributes.email}
                onChange={(event) => {
                  setAttr('email', event.target.value);
                }}
                className="font-mono"
              />
              <TextField
                label={t('settings.sso.wizard.attrDisplayName', 'Display name')}
                value={state.ldapAttributes.displayName}
                onChange={(event) => {
                  setAttr('displayName', event.target.value);
                }}
                className="font-mono"
              />
              <TextField
                label={t('settings.sso.wizard.attrGroups', 'Groups')}
                value={state.ldapAttributes.groups}
                onChange={(event) => {
                  setAttr('groups', event.target.value);
                }}
                className="font-mono"
              />
              <TextField
                label={t('settings.sso.wizard.attrAvatar', 'Avatar photo')}
                value={state.ldapAttributes.avatar ?? ''}
                onChange={(event) => {
                  setAttr('avatar', event.target.value);
                }}
                className="font-mono"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-caption text-foreground-subtle">
                {t(
                  'settings.sso.wizard.attrPresetNote',
                  'Pre-filled from your {{preset}} preset.',
                  {
                    preset: preset.label,
                  },
                )}
              </span>
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  onChange({ ldapAttributes: { ...preset.attributes } });
                }}
              >
                <AppIcon id="rotate-ccw" size={13} />
                {t('settings.sso.wizard.resetPreset', 'Reset to preset')}
              </Button>
            </div>
          </Collapse>
        </SettingsCard>
      </section>
    </div>
  );
}
