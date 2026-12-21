/**
 * Setup Wizard Step 4 (`Access`).
 *
 * Configures the multi-group policy matrix (`Blocked` / `Approve` / `Auto-create`), OIDC
 * unlisted-group approval policy (auto-enabled for Google), collapsible local-account match
 * preview (`previewSsoMatches`), and the final owner safety note before activation.
 */
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoAccessPolicy } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Collapse,
  GroupLabel,
  IconWell,
  Note,
  Pill,
  Switch,
  toast,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { SettingsCard, SettingsRow } from '@/routes/settings/settings-ui';
import { SsoAccessMatrix } from '@/routes/settings/sso/sso-access-matrix';
import { toWizardConfigInput, type WizardState } from '@/routes/settings/sso/wizard/wizard-state';
import { previewSsoMatches } from '@/settings/api';

/** Props accepted by {@link StepAccess}. */
export type StepAccessProps = {
  readonly state: WizardState;
  readonly isSwitchMode: boolean;
  readonly onChange: (patch: Partial<WizardState>) => void;
};

/**
 * Renders Step 4 of the Setup Wizard.
 *
 * @param props - See {@link StepAccessProps}.
 * @returns Access step body.
 */
export function StepAccess(props: StepAccessProps) {
  const { t } = useTranslation();
  const { state, isSwitchMode, onChange } = props;
  const [isAddingGroup, setAddingGroup] = useState(false);
  const [isMatchesOpen, setMatchesOpen] = useState(false);

  const matchMutation = useMutation({
    /**
     * Queries local accounts that match identities in the candidate provider config.
     *
     * @returns Candidate matches and estimated counts.
     */
    mutationFn: async () =>
      previewSsoMatches({
        config: toWizardConfigInput(state),
        publicUrl: state.publicUrl.trim() || null,
        defaultAccessPolicy: state.kind === 'ldap' ? 'blocked' : state.defaultAccessPolicy,
        groups: state.groups.map((group) => ({
          groupName: group.groupName,
          policy: group.policy,
        })),
        useStoredSecrets: false,
      }),
    /**
     * Stores and expands the returned match preview.
     *
     * @param preview - Match preview response.
     */
    onSuccess: (preview) => {
      onChange({ matchPreview: preview });
      setMatchesOpen(true);
    },
    /**
     * Reports a failed match preview lookup.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      toast.error({
        title: t('settings.sso.wizard.matchesFailed', 'Could not preview local matches'),
        message: toMessage(failure),
      });
    },
  });

  const isLdap = state.kind === 'ldap';
  const isGoogle = !isLdap && state.oidcGuide === 'google';
  const restrictByGroup = isLdap || state.defaultAccessPolicy === 'blocked';
  const showMatrix = isLdap || (!isGoogle && restrictByGroup);
  const allowedCount = state.groups.filter((group) => group.policy !== 'blocked').length;
  const providerLabel =
    state.label.trim() ||
    (isLdap
      ? t('settings.sso.wizard.domainFallback', 'domain')
      : t('settings.sso.wizard.ssoFallback', 'SSO'));

  /**
   * Changes the access policy for one group row.
   *
   * @param groupName - Group to change.
   * @param policy - Desired policy.
   */
  const handlePolicyChange = (groupName: string, policy: SsoAccessPolicy): void => {
    onChange({
      groups: state.groups.map((group) =>
        group.groupName === groupName ? { ...group, policy } : group,
      ),
    });
  };

  /**
   * Adds a new pre-configured group defaulting to `approve`.
   *
   * @param groupName - New group name.
   */
  const handleAddGroup = (groupName: string): void => {
    onChange({
      groups: [...state.groups, { groupName, policy: 'approve', memberCount: 0 }],
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <GroupLabel as="h3">{t('settings.sso.wizard.accessHeading', '4 · Access')}</GroupLabel>
          {showMatrix && !isAddingGroup ? (
            <Button
              variant="ghost"
              size="compact"
              onClick={() => {
                setAddingGroup(true);
              }}
            >
              <AppIcon id="plus" size={14} />
              {t('settings.sso.roles.addGroup', 'Add group')}
            </Button>
          ) : null}
        </div>

        {isGoogle ? (
          <SettingsCard>
            <SettingsRow
              leading={
                <IconWell size={36} tone="warning">
                  <AppIcon id="user-round-check" size={17} />
                </IconWell>
              }
              title={t(
                'settings.sso.wizard.googleApproveTitle',
                'You approve every first-time sign-in',
              )}
              note={t(
                'settings.sso.wizard.googleApproveNote',
                'Google does not send group memberships, so new accounts queue in Users until you approve them. Auto-create is disabled.',
              )}
              control={
                <Pill tone="warning" size="small">
                  {t('settings.sso.wizard.approveEach', 'Approve each')}
                </Pill>
              }
            />
          </SettingsCard>
        ) : (
          <>
            {isLdap ? null : (
              <SettingsCard>
                <SettingsRow
                  leading={
                    <IconWell size={36} tone="primary">
                      <AppIcon id="users" size={17} />
                    </IconWell>
                  }
                  title={t('settings.sso.access.restrictTitle', 'Restrict sign-in by group')}
                  note={
                    restrictByGroup
                      ? t(
                          'settings.sso.access.restrictOnNote',
                          'Only groups set to Approve or Auto-create below can sign in.',
                        )
                      : t(
                          'settings.sso.access.restrictOffNote',
                          'Anyone allowed by your provider can sign in and waits in Users for your approval.',
                        )
                  }
                  control={
                    <Switch
                      label={t('settings.sso.access.restrictTitle', 'Restrict sign-in by group')}
                      isOn={restrictByGroup}
                      onChange={(isRestricted) => {
                        onChange({ defaultAccessPolicy: isRestricted ? 'blocked' : 'approve' });
                      }}
                    />
                  }
                />
              </SettingsCard>
            )}

            <Collapse isOpen={showMatrix}>
              <SsoAccessMatrix
                groups={state.groups}
                onPolicyChange={handlePolicyChange}
                onAddGroup={handleAddGroup}
                isAdding={isAddingGroup}
                onAddingChange={setAddingGroup}
                footTone={isLdap && allowedCount === 0 ? 'warning' : undefined}
                footNote={
                  isLdap && allowedCount === 0
                    ? t(
                        'settings.sso.access.ldapRequiresGroup',
                        'Allow at least one group (Approve or Auto-create) for LDAP sign-in.',
                      )
                    : t(
                        'settings.sso.wizard.rolesAfterNote',
                        'Roles and local backup passwords can be configured right after on the SSO page.',
                      )
                }
              />
            </Collapse>
          </>
        )}
      </section>

      <SettingsCard>
        <SettingsRow
          leading={
            <IconWell size={36} tone="primary">
              <AppIcon id="link" size={17} />
            </IconWell>
          }
          title={t('settings.sso.wizard.matchTitle', 'Preview local matches')}
          note={
            state.matchPreview === null
              ? t(
                  'settings.sso.wizard.matchNote',
                  'Check if any existing local accounts share a username or email before activating.',
                )
              : t(
                  'settings.sso.wizard.matchSummary',
                  '{{matches}} matching local account(s) · {{newUsers}} new account(s) would be queued or created.',
                  {
                    matches: state.matchPreview.matches.length,
                    newUsers: state.matchPreview.newUsersCount,
                  },
                )
          }
          control={
            <Button
              variant="ghost"
              size="compact"
              isBusy={matchMutation.isPending}
              onClick={() => {
                if (state.matchPreview !== null && isMatchesOpen) {
                  setMatchesOpen(false);
                } else {
                  matchMutation.mutate();
                }
              }}
            >
              {state.matchPreview !== null && isMatchesOpen
                ? t('settings.sso.wizard.hideMatches', 'Hide matches')
                : t('settings.sso.wizard.previewMatches', 'Preview matches')}
            </Button>
          }
        >
          <Collapse isOpen={isMatchesOpen && state.matchPreview !== null} className="pt-3">
            {state.matchPreview === null || state.matchPreview.matches.length === 0 ? (
              <p className="text-caption text-foreground-subtle">
                {t(
                  'settings.sso.wizard.noMatches',
                  'No existing local accounts match this provider preview.',
                )}
              </p>
            ) : (
              <div className="divide-y divide-border overflow-hidden rounded-inner border border-border bg-well">
                {state.matchPreview.matches.map((match) => (
                  <div
                    key={`${match.externalId}-${match.matchedUserId}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.75 text-ui-sm sm:grid-cols-[168px_minmax(0,1fr)_auto]"
                  >
                    <span className="col-span-2 truncate font-medium text-foreground sm:col-span-1">
                      {match.matchedDisplayName}
                    </span>
                    <span className="flex min-w-0 flex-wrap items-center gap-2 font-mono text-caption text-foreground-subtle">
                      <span>@{match.matchedUsername}</span>
                      <span aria-hidden="true">{'↔'}</span>
                      <span className="inline-flex h-5.5 items-center rounded-chip border border-border bg-surface-raised px-2 text-foreground">
                        {match.externalUsername ?? match.email ?? match.externalId}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center justify-end">
                      <Pill tone="success" size="small">
                        {match.matchBy === 'email'
                          ? t('settings.sso.wizard.matchEmail', 'Same email')
                          : t('settings.sso.wizard.matchUsername', 'Same username')}
                      </Pill>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Collapse>
        </SettingsRow>
      </SettingsCard>

      <Note tone="accent">
        <strong className="font-medium">
          {isLdap
            ? t(
                'settings.sso.wizard.ldapSignInPreviewTitle',
                '“Your {{provider}} account works here” appears on sign-in',
                { provider: providerLabel },
              )
            : t(
                'settings.sso.wizard.oidcSignInPreviewTitle',
                '“Continue with {{provider}}” appears on the sign-in page',
                { provider: providerLabel },
              )}
        </strong>{' '}
        {isSwitchMode
          ? t(
              'settings.sso.wizard.switchReadyBody',
              'Final confirmation revokes existing SSO sessions and moves previous identities to Relink. Your owner password always stays active.',
            )
          : t(
              'settings.sso.wizard.activateReadyBody',
              'Activating asks for your owner password. Your own password always stays active.',
            )}
      </Note>
    </div>
  );
}
