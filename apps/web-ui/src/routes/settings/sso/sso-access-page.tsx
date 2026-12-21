/**
 * Settings > People > SSO > Access (`/settings/people/sso/access`).
 *
 * Manages the multi-group access policy matrix (`Blocked` / `Approve` / `Auto-create`) and the
 * OIDC `defaultAccessPolicy` toggle (`Restrict sign-in by group`). Enforces D2 rules: LDAP always
 * keeps `defaultAccessPolicy === 'blocked'` and requires at least one allowed group.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoAccessPolicy, SsoAccessView, SsoDefaultAccessPolicy } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  FormMessage,
  GroupLabel,
  IconWell,
  Note,
  SaveBar,
  Switch,
  toast,
} from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { UnsavedGuard } from '@/lib/use-unsaved-guard';
import { SettingsCard, SettingsPage, SettingsRow } from '@/routes/settings/settings-ui';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import { SsoAccessMatrix, type AccessMatrixGroup } from '@/routes/settings/sso/sso-access-matrix';
import { fetchSsoAccess, SETTINGS_QUERY_KEYS, updateSsoAccess } from '@/settings/api';

/** Editable access policy draft. */
type AccessDraft = {
  readonly defaultAccessPolicy: SsoDefaultAccessPolicy;
  readonly groups: readonly AccessMatrixGroup[];
};

/**
 * Merges configured access rules with provider-known groups so unconfigured groups can be set.
 *
 * @param view - Loaded server access policy view.
 * @returns Initial editable draft.
 */
function draftFromAccessView(view: SsoAccessView): AccessDraft {
  const byLower = new Map<string, AccessMatrixGroup>();

  for (const group of view.groups) {
    byLower.set(group.groupName.toLowerCase(), {
      groupName: group.groupName,
      policy: group.policy,
      memberCount: group.seenMemberCount,
    });
  }

  for (const known of view.knownGroups) {
    const key = known.name.toLowerCase();
    const existing = byLower.get(key);

    if (existing === undefined) {
      byLower.set(key, {
        groupName: known.name,
        policy: 'blocked',
        memberCount: known.memberCount,
      });
    } else if (existing.memberCount === 0 && known.memberCount > 0) {
      byLower.set(key, { ...existing, memberCount: known.memberCount });
    }
  }

  return {
    defaultAccessPolicy: view.kind === 'ldap' ? 'blocked' : view.defaultAccessPolicy,
    groups: [...byLower.values()],
  };
}

/**
 * Counts policy differences between the saved draft and the current draft.
 *
 * @param base - Initial draft.
 * @param current - Active draft.
 * @returns Number of modified settings/rows.
 */
function countAccessChanges(base: AccessDraft, current: AccessDraft): number {
  let count = base.defaultAccessPolicy === current.defaultAccessPolicy ? 0 : 1;
  const baseMap = new Map(
    base.groups.map((group) => [group.groupName.toLowerCase(), group.policy]),
  );

  for (const group of current.groups) {
    if (baseMap.get(group.groupName.toLowerCase()) !== group.policy) {
      count += 1;
    }
  }

  return count;
}

/**
 * Renders the SSO Access policy matrix sub-page.
 *
 * @returns The access settings page.
 */
export function SsoAccessPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const [draft, setDraft] = useState<AccessDraft | null>(null);
  const [isAdding, setAdding] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const accessQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.ssoAccess,
    queryFn: signalled(fetchSsoAccess),
  });

  const view = accessQuery.data;

  if (accessQuery.isPending) {
    return (
      <SettingsPage
        path="/settings/people/sso"
        sub={{
          title: t('settings.sso.nav.access', 'Access'),
          description: t(
            'settings.sso.access.pageDesc',
            'Control which groups can sign in and whether new accounts need approval.',
          ),
          icon: 'sliders-horizontal',
        }}
      >
        <p className="py-8 text-center text-ui-sm text-foreground-subtle">
          {t('common.loading', 'Loading…')}
        </p>
      </SettingsPage>
    );
  }

  if (accessQuery.isError || view === undefined) {
    return (
      <SettingsPage
        path="/settings/people/sso"
        sub={{
          title: t('settings.sso.nav.access', 'Access'),
          description: t(
            'settings.sso.access.pageDesc',
            'Control which groups can sign in and whether new accounts need approval.',
          ),
          icon: 'sliders-horizontal',
        }}
      >
        <Note tone="danger">{toMessage(accessQuery.error)}</Note>
      </SettingsPage>
    );
  }

  const isLdap = view.kind === 'ldap';
  const base = draftFromAccessView(view);
  const current = draft ?? base;
  const restrictByGroup = isLdap || current.defaultAccessPolicy === 'blocked';
  const changeCount = draft === null ? 0 : countAccessChanges(base, current);
  const allowedCount = current.groups.filter((group) => group.policy !== 'blocked').length;
  const autoPeople = current.groups
    .filter((group) => group.policy === 'auto')
    .reduce((sum, group) => sum + group.memberCount, 0);
  const approvePeople = current.groups
    .filter((group) => group.policy === 'approve')
    .reduce((sum, group) => sum + group.memberCount, 0);
  const isLdapMissingAllowed = isLdap && allowedCount === 0;

  /**
   * Updates one group's policy inside the draft.
   *
   * @param groupName - Group name to update.
   * @param policy - New access policy.
   */
  const handlePolicyChange = (groupName: string, policy: SsoAccessPolicy): void => {
    const active = draft ?? base;

    setDraft({
      ...active,
      groups: active.groups.map((group) =>
        group.groupName === groupName ? { ...group, policy } : group,
      ),
    });
    setSaveError(null);
  };

  /**
   * Appends a new pre-configured group defaulting to `approve`.
   *
   * @param groupName - Group name to add.
   */
  const handleAddGroup = (groupName: string): void => {
    const active = draft ?? base;

    setDraft({
      ...active,
      groups: [...active.groups, { groupName, policy: 'approve', memberCount: 0 }],
    });
    setSaveError(null);
  };

  /** Persists the access policy matrix behind owner re-authentication. */
  const handleSave = (): void => {
    if (isLdapMissingAllowed) {
      return;
    }

    setSaveError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          const updated = await updateSsoAccess({
            defaultAccessPolicy: isLdap ? 'blocked' : current.defaultAccessPolicy,
            groups: current.groups.map((group) => ({
              groupName: group.groupName,
              policy: group.policy,
            })),
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          });

          queryClient.setQueryData(SETTINGS_QUERY_KEYS.ssoAccess, updated);
          await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso });
          setDraft(null);
          toast.success({
            title: t('settings.sso.access.saved', 'Access policy saved'),
          });
        },
        {
          title: t('settings.sso.access.confirmTitle', 'Save access policy'),
          description: t(
            'settings.sso.access.confirmDesc',
            'Enter your owner password to update who can sign in with SSO.',
          ),
        },
      )
      .catch((failure: unknown) => {
        setSaveError(toMessage(failure));
      });
  };

  return (
    <SettingsPage
      path="/settings/people/sso"
      sub={{
        title: t('settings.sso.nav.access', 'Access'),
        description: t(
          'settings.sso.access.pageDesc',
          'Control which groups can sign in and whether new accounts need approval.',
        ),
        icon: 'sliders-horizontal',
      }}
    >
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
                  const active = draft ?? base;

                  setDraft({
                    ...active,
                    defaultAccessPolicy: isRestricted ? 'blocked' : 'approve',
                  });
                  setSaveError(null);
                }}
              />
            }
          />
        </SettingsCard>
      )}

      {!restrictByGroup ? (
        <Note tone="accent">
          <strong className="font-medium">
            {t('settings.sso.access.manualTitle', 'Manual approval active for everyone.')}
          </strong>{' '}
          {t(
            'settings.sso.access.manualBody',
            'Without group filtering, Nebula never creates accounts automatically. Every new person waits in Users for you to approve or decline.',
          )}
        </Note>
      ) : (
        <section className="flex flex-col gap-3">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-4 px-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <GroupLabel as="h3">{t('settings.sso.access.groupsSection', 'Groups')}</GroupLabel>
              <span className="text-caption text-foreground-subtle">
                {t(
                  'settings.sso.access.groupsSummary',
                  '· {{allowed}} allowed ({{auto}} auto-create, {{approve}} approve)',
                  {
                    allowed: autoPeople + approvePeople,
                    auto: autoPeople,
                    approve: approvePeople,
                  },
                )}
              </span>
            </div>
            {isAdding ? null : (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setAdding(true);
                }}
              >
                <AppIcon id="plus" size={14} />
                {t('settings.sso.roles.addGroup', 'Add group')}
              </Button>
            )}
          </div>
          <SsoAccessMatrix
            groups={current.groups}
            onPolicyChange={handlePolicyChange}
            onAddGroup={handleAddGroup}
            isAdding={isAdding}
            onAddingChange={setAdding}
            footTone={isLdapMissingAllowed ? 'warning' : undefined}
            footNote={
              isLdapMissingAllowed
                ? t(
                    'settings.sso.access.ldapRequiresGroup',
                    'Allow at least one group (Approve or Auto-create) for LDAP sign-in.',
                  )
                : t(
                    'settings.sso.access.footNote',
                    'Approve queues first-time sign-ins in Users. Auto-create creates the account immediately, except when username or email matches an existing local account.',
                  )
            }
          />
        </section>
      )}

      {saveError === null ? null : <FormMessage>{saveError}</FormMessage>}

      {changeCount > 0 ? (
        <SaveBar
          count={changeCount}
          isBusy={confirm.isPending}
          isSaveDisabled={isLdapMissingAllowed}
          onDiscard={() => {
            setDraft(null);
            setSaveError(null);
            setAdding(false);
          }}
          onSave={handleSave}
        />
      ) : null}

      <PasswordConfirmModal {...confirm.modalProps} />
      <UnsavedGuard
        isDirty={changeCount > 0}
        note={t(
          'settings.sso.unsaved.access',
          'Your changes to who can come in are not saved yet.',
        )}
      />
    </SettingsPage>
  );
}
