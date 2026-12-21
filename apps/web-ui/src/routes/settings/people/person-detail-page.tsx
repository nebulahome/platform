/**
 * Dedicated Person Detail Page (`Settings > People > Users > :userId`).
 *
 * Replaces modal-only account editing with full lifecycle controls:
 * - Hero card showing avatar, role badge, active/disabled/reverify status, and sign-in source.
 * - Active Sign-in factor rows (SSO identity, Password, Two-factor) with Link/Unlink, Reset
 *   password, Remove hybrid password, and Reset 2FA actions.
 * - Paused automations warning card with bulk Transfer automations modal.
 * - Access & profile controls (read-only role when SSO-mapped, directory-block lock per D9,
 *   directory profile sync toggle, editable local profile + avatar picker).
 * - Account actions (Merge account for both SSO and local non-owner/non-service accounts per D12,
 *   Sign out everywhere, Delete account warning about Declined when SSO-linked).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';

import {
  AppIcon,
  Badge,
  Button,
  buttonFace,
  Chip,
  ConfirmDialog,
  FormMessage,
  IconWell,
  Note,
  Pill,
  Segmented,
  SelectField,
  Switch,
  TextField,
  toast,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Avatar } from '@/components/avatar';
import { toMessage } from '@/lib/error-message';
import { relativeTime } from '@/lib/format-time';
import { roleDescription, roleName } from '@/lib/role-names';
import { signalled } from '@/lib/signalled';
import { AvatarPicker } from '@/routes/settings/avatar-picker';
import {
  invalidatePeopleQueries,
  isSsoActive,
  isSsoUser,
  providerLabelOf,
  userSignInSource,
} from '@/routes/settings/people/people-helpers';
import {
  LinkSsoModal,
  MergeUserModal,
  ResetPasswordModal,
  TransferAutomationsModal,
  UnlinkSsoModal,
} from '@/routes/settings/people/person-modals';
import {
  HeroCard,
  SettingsNote,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from '@/routes/settings/settings-ui';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import {
  deleteUser,
  fetchRoles,
  fetchSsoOverview,
  fetchSsoRoles,
  fetchUser,
  fetchUsers,
  removeUserLocalPassword,
  resetUserTwoFactor,
  SETTINGS_QUERY_KEYS,
  signOutUserEverywhere,
  updateUser,
} from '@/settings/api';

/** Which modal dialog is open on the person detail page. */
type PersonModal =
  | 'none'
  | 'reset-password'
  | 'remove-hybrid-pw'
  | 'reset-2fa'
  | 'unlink-sso'
  | 'link-sso'
  | 'transfer-paused'
  | 'transfer-all'
  | 'merge'
  | 'delete';

/**
 * Renders the Person Detail Page for the `:userId` route parameter.
 *
 * @returns The detail page.
 */
export function PersonDetailPage() {
  const { t } = useTranslation();
  const { userId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const selfId = useSession((state) => state.user?.id);
  const isOwner = useSession((state) => state.user?.role === 'owner');
  const can = useSession((state) => state.can);
  const canManage = can('user:manage');

  const [modal, setModal] = useState<PersonModal>('none');
  const [draftName, setDraftName] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  const userQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.user(userId),
    enabled: userId !== '',
    queryFn: signalled(async (signal) => fetchUser(userId, signal)),
  });

  const usersQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.users,
    queryFn: signalled(fetchUsers),
  });

  const rolesQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.roles,
    queryFn: signalled(fetchRoles),
  });

  const overviewQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    enabled: isOwner,
    queryFn: signalled(fetchSsoOverview),
  });

  const ssoActive = isSsoActive(overviewQuery.data);

  const ssoRolesQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.ssoRoles,
    enabled: isOwner && ssoActive,
    queryFn: signalled(fetchSsoRoles),
  });

  const updateMutation = useMutation({
    /**
     * Patches the user account (profile, role, directory sync, or sign-in status).
     *
     * @param patch - Fields to update.
     * @returns Updated account view.
     */
    mutationFn: async (patch: Parameters<typeof updateUser>[1]) => updateUser(userId, patch),
    /**
     * Refreshes user detail and lists after update.
     *
     * @param updated - Updated account returned by the API.
     */
    onSuccess: async (updated) => {
      queryClient.setQueryData(SETTINGS_QUERY_KEYS.user(userId), updated);
      await invalidatePeopleQueries(queryClient, userId);
      setDraftName(null);
      setPageError(null);
      toast.success({
        title: t('people.detail.savedToast', 'Account updated'),
      });
    },
    /**
     * Surfaces server error inline on the page.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      setPageError(toMessage(failure));
    },
  });

  const signOutMutation = useMutation({
    /**
     * Signs the target user out of every active session and socket.
     *
     * @returns Completion promise.
     */
    mutationFn: async () => signOutUserEverywhere(userId),
    /** Displays confirmation toast. */
    onSuccess: () => {
      setPageError(null);
      toast.success({
        title: t('people.detail.signedOutToast', 'Signed out everywhere'),
        message: t(
          'people.detail.signedOutDetail',
          'All active sessions and sockets were revoked.',
        ),
      });
    },
    /**
     * Surfaces refusal inline.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      setPageError(toMessage(failure));
    },
  });

  const deleteMutation = useMutation({
    /**
     * Deletes the account (adding SSO-linked users to Declined server-side).
     *
     * @returns Completion promise.
     */
    mutationFn: async () => deleteUser(userId),
    /** Invalidates lists and returns to Users. */
    onSuccess: async () => {
      await invalidatePeopleQueries(queryClient);
      toast.success({
        title: t('people.detail.deletedToast', 'Account deleted'),
      });
      void navigate('/settings/people/users', { replace: true });
    },
    /**
     * Surfaces refusal inline.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      setPageError(toMessage(failure));
      setModal('none');
    },
  });

  if (userQuery.isPending) {
    return (
      <SettingsPage
        path="/settings/people/users"
        sub={{
          title: t('people.detail.loadingTitle', 'Account'),
          description: t('people.detail.loadingSubtitle', 'Loading account details…'),
        }}
      >
        <p className="py-8 text-center text-ui-sm text-foreground-subtle">
          {t('people.loading', 'Loading…')}
        </p>
      </SettingsPage>
    );
  }

  if (userQuery.isError) {
    return (
      <SettingsPage
        path="/settings/people/users"
        sub={{
          title: t('people.detail.loadingTitle', 'Account'),
          description: t('people.detail.errorSubtitle', 'Unable to load this account.'),
        }}
      >
        <Note tone="danger">{toMessage(userQuery.error)}</Note>
      </SettingsPage>
    );
  }

  const user = userQuery.data;
  const roles = rolesQuery.data ?? [];
  const allUsers = usersQuery.data ?? [];
  const providerLabel = providerLabelOf(
    overviewQuery.data,
    t('settings.sso.defaultProvider', 'Identity provider'),
  );
  const providerKind = overviewQuery.data?.provider?.kind ?? null;
  const hybridEnabled = overviewQuery.data?.provider?.allowLocalCredentials === true;

  const source = userSignInSource(user);
  const isSso = isSsoUser(user);
  const ssoInfo = user.signIn?.sso ?? null;
  const isReverify = ssoInfo?.status === 'reverify';
  const isOffDir = !user.isActive && user.deactivatedBy === 'directory';
  const isSelf = user.id === selfId;
  const isTargetOwner = user.role === 'owner';
  const isService = user.role === 'service';
  const profileSynced = isSso && (ssoInfo?.profileFromDirectory ?? true);
  const pausedCount = user.pausedAutomationCount ?? 0;
  const activeAutomationCount = user.activeAutomationCount ?? 0;

  const matchedRole = roles.find((entry) => entry.key === user.role);
  const roleLabel = roleName(user.role, matchedRole?.name);
  const mappedSsoGroups =
    ssoRolesQuery.data !== undefined && matchedRole !== undefined
      ? ssoRolesQuery.data.mappings
          .filter(
            (mapping) =>
              mapping.roleId === matchedRole.id &&
              (ssoInfo?.groups ?? []).includes(mapping.groupName),
          )
          .map((mapping) => mapping.groupName)
      : (matchedRole?.ssoGroups ?? []);
  const isRoleDrivenBySso = isSso && ssoActive && mappedSsoGroups.length > 0;
  const roleLocked = !canManage || isSelf || isTargetOwner || isRoleDrivenBySso;

  const effectiveDraftName = draftName ?? user.displayName;
  const nameChanged = effectiveDraftName.trim() !== '' && effectiveDraftName !== user.displayName;

  /** Confirms and removes a hybrid SSO user's local backup password. */
  const handleRemoveHybridPassword = (): void => {
    setModal('none');
    setPageError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          await removeUserLocalPassword(
            user.id,
            confirmPassword === undefined ? {} : { confirmPassword },
          );
          await invalidatePeopleQueries(queryClient, user.id);
          toast.success({
            title: t('people.detail.hybridRemovedToast', 'Local backup password removed'),
          });
        },
        {
          title: t('people.detail.removeHybridTitle', 'Remove local backup password'),
          description: t(
            'people.detail.removeHybridDesc',
            'Enter your owner password to remove @{{username}} backup password.',
            { username: user.username },
          ),
          confirmLabel: t('people.detail.removePassword', 'Remove password'),
        },
      )
      .catch((failure: unknown) => {
        setPageError(toMessage(failure));
      });
  };

  /** Confirms and resets another user's TOTP two-factor authentication. */
  const handleResetTwoFactor = (): void => {
    setModal('none');
    setPageError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          await resetUserTwoFactor(
            user.id,
            confirmPassword === undefined ? {} : { confirmPassword },
          );
          await invalidatePeopleQueries(queryClient, user.id);
          toast.success({
            title: t('people.detail.reset2faToast', 'Two-factor reset'),
          });
        },
        {
          title: t('people.detail.reset2faTitle', 'Reset two-factor'),
          description: t(
            'people.detail.reset2faDesc',
            'Enter your owner password to disable two-factor for @{{username}}.',
            { username: user.username },
          ),
          confirmLabel: t('people.detail.reset2faAction', 'Reset 2FA'),
        },
      )
      .catch((failure: unknown) => {
        setPageError(toMessage(failure));
      });
  };

  const tfaViaSso = isSso && providerKind === 'oidc';

  return (
    <SettingsPage
      path="/settings/people/users"
      sub={{
        title: user.displayName,
        description: '',
      }}
      isHeaderHidden
    >
      <HeroCard
        tone={isOffDir ? 'warning' : 'primary'}
        leading={
          <Avatar
            displayName={user.displayName}
            avatarUrl={user.avatarUrl}
            size="medium"
            tone={isTargetOwner ? 'owner' : 'auto'}
            toneSeed={user.id}
            isDim={!user.isActive}
          />
        }
        title={
          <>
            <span className="text-headline-sm">{user.displayName}</span>
            <Badge tone={isTargetOwner ? 'accent' : 'neutral'}>{roleLabel}</Badge>
            {isReverify ? (
              <Pill size="small" tone="warning">
                {t('people.status.reverify', 'Re-verify needed')}
              </Pill>
            ) : isOffDir ? (
              <Pill size="small" tone="warning">
                {t('people.status.turnedOffProvider', 'Turned off by provider')}
              </Pill>
            ) : !user.isActive ? (
              <Pill size="small" tone="neutral">
                {t('people.status.signInRefused', 'Sign-in refused')}
              </Pill>
            ) : (
              <Pill size="small" tone="success">
                {user.lastLoginAt === null
                  ? t('settings.people.neverSignedIn', 'never signed in')
                  : t('settings.people.lastSeenWhen', 'last seen {{when}}', {
                      when: relativeTime(user.lastLoginAt),
                    })}
              </Pill>
            )}
          </>
        }
        subtitle={
          <span>
            <span className="font-mono">@{user.username}</span>
            {user.email === null ? null : ` · ${user.email}`}
            {' · '}
            {isSso
              ? t('people.detail.linkedTo', 'linked to {{provider}}', { provider: providerLabel })
              : t('people.detail.localAccount', 'local account')}
          </span>
        }
      >
        {isOffDir ? (
          <Note tone="warning" className="mt-3">
            {t(
              'people.detail.directoryDisabledNotice',
              'Turned off in {{provider}}. Sessions, access tokens, and local passwords are revoked, and {{count}} automations are paused. Sign-in returns if re-enabled in {{provider}}, while automations stay paused until reviewed.',
              { provider: providerLabel, count: pausedCount },
            )}
          </Note>
        ) : null}
      </HeroCard>

      {pageError === null ? null : <FormMessage>{pageError}</FormMessage>}

      <SettingsSection label={t('people.detail.signInSection', 'Sign-in')}>
        {isSso ? (
          <SettingsRow
            leading={
              <IconWell size={36} tone={isOffDir || isReverify ? 'warning' : 'primary'}>
                <AppIcon id="shield-check" size={17} />
              </IconWell>
            }
            title={providerLabel}
            note={
              isReverify
                ? t(
                    'people.detail.reverifyNote',
                    'Refresh token expired or was revoked. Ask them to sign in again via {{provider}}.',
                    { provider: providerLabel },
                  )
                : isOffDir
                  ? t('people.detail.ssoDisabledNote', 'Disabled in {{provider}}.', {
                      provider: providerLabel,
                    })
                  : t('people.detail.ssoLinkedNote', '{{identity}} · {{verified}}', {
                      identity: ssoInfo?.email ?? ssoInfo?.externalUsername ?? user.username,
                      verified:
                        ssoInfo?.lastVerifiedAt == null
                          ? t('people.detail.notVerifiedYet', 'not verified yet')
                          : t('people.detail.verifiedWhen', 'verified {{when}}', {
                              when: relativeTime(ssoInfo.lastVerifiedAt),
                            }),
                    })
            }
            control={
              <>
                <Pill size="small" tone={isOffDir || isReverify ? 'warning' : 'success'}>
                  {isReverify
                    ? t('people.status.reverify', 'Re-verify needed')
                    : isOffDir
                      ? t('settings.people.disabled', 'Disabled')
                      : t('people.detail.linkedPill', 'Linked')}
                </Pill>
                {isOwner && ssoActive && !isTargetOwner ? (
                  <Button
                    variant="ghost"
                    size="compact"
                    onClick={() => {
                      setModal('unlink-sso');
                    }}
                  >
                    {t('people.detail.unlinkAction', 'Unlink…')}
                  </Button>
                ) : null}
              </>
            }
          />
        ) : isOwner && ssoActive && !isTargetOwner && !isService ? (
          <SettingsRow
            leading={
              <IconWell size={36} tone="neutral">
                <AppIcon id="link" size={17} />
              </IconWell>
            }
            title={providerLabel}
            note={t(
              'people.detail.notLinkedNote',
              'Not linked · signs in with a local Nebula password only.',
            )}
            control={
              <>
                <Pill size="small" tone="neutral">
                  {t('people.detail.notLinkedPill', 'Not linked')}
                </Pill>
                <Button
                  variant="soft"
                  tone="primary"
                  size="compact"
                  onClick={() => {
                    setModal('link-sso');
                  }}
                >
                  {t('people.detail.linkAction', 'Link…')}
                </Button>
              </>
            }
          />
        ) : null}

        <SettingsRow
          leading={
            <IconWell
              size={36}
              tone={source === 'sso' ? 'neutral' : !user.isActive ? 'warning' : 'success'}
            >
              <AppIcon id="key-round" size={17} />
            </IconWell>
          }
          title={
            source === 'both'
              ? t('people.detail.localBackupPassword', 'Local backup password')
              : t('people.detail.password', 'Password')
          }
          note={
            source === 'both'
              ? user.isActive
                ? t(
                    'people.detail.hybridActiveNote',
                    'Backup password active · paused automatically if {{provider}} goes offline.',
                    { provider: providerLabel },
                  )
                : t(
                    'people.detail.hybridBlockedNote',
                    'Backup password blocked while this account is turned off.',
                  )
              : source === 'sso'
                ? hybridEnabled
                  ? t(
                      'people.detail.hybridNotSetNote',
                      'Not set · can be added in Account & security after a fresh SSO sign-in.',
                    )
                  : t('people.detail.hybridDisabledNote', 'Disabled by house SSO password policy.')
                : isTargetOwner
                  ? t(
                      'people.detail.ownerPwNote',
                      'Local password · always stays active, even during a provider outage.',
                    )
                  : !user.isActive
                    ? t(
                        'people.detail.localSuspendedNote',
                        'Local password suspended while sign-in is refused.',
                      )
                    : t('people.detail.localActiveNote', 'Local Nebula password.')
          }
          control={
            <>
              <Pill
                size="small"
                tone={
                  source === 'sso'
                    ? 'neutral'
                    : isOffDir
                      ? 'warning'
                      : !user.isActive
                        ? 'neutral'
                        : 'success'
                }
              >
                {source === 'sso'
                  ? hybridEnabled
                    ? t('people.detail.notSetPill', 'Not set')
                    : t('settings.people.disabled', 'Disabled')
                  : isOffDir
                    ? t('people.detail.blockedPill', 'Blocked')
                    : !user.isActive
                      ? t('people.detail.suspendedPill', 'Suspended')
                      : t('settings.people.active', 'Active')}
              </Pill>
              {isSelf ? (
                <Link
                  to="/settings/account"
                  className={buttonFace({ variant: 'ghost', size: 'compact' })}
                >
                  {t('people.detail.manageSelf', 'Manage…')}
                </Link>
              ) : isOwner && !isService && source === 'both' ? (
                <Button
                  variant="danger"
                  size="compact"
                  onClick={() => {
                    setModal('remove-hybrid-pw');
                  }}
                >
                  {t('people.detail.removeAction', 'Remove…')}
                </Button>
              ) : isOwner && !isService && source === 'local' ? (
                <Button
                  variant="ghost"
                  size="compact"
                  onClick={() => {
                    setModal('reset-password');
                  }}
                >
                  {t('people.detail.resetAction', 'Reset…')}
                </Button>
              ) : null}
            </>
          }
        />

        <SettingsRow
          leading={
            <IconWell
              size={36}
              tone={
                tfaViaSso
                  ? user.isActive
                    ? 'primary'
                    : 'neutral'
                  : user.isTwoFactorEnabled
                    ? 'success'
                    : 'neutral'
              }
            >
              <AppIcon id="smartphone" size={17} />
            </IconWell>
          }
          title={t('settings.people.twoFactorTitle', 'Two-factor')}
          note={
            tfaViaSso
              ? user.isActive
                ? t('people.detail.tfaViaProvider', 'Handled by {{provider}} during sign-in.', {
                    provider: providerLabel,
                  })
                : t('people.detail.tfaPaused', 'Suspended while disabled in {{provider}}.', {
                    provider: providerLabel,
                  })
              : user.isTwoFactorEnabled
                ? t('people.detail.tfaEnabledNote', 'Authenticator app (TOTP) active.')
                : t('people.detail.tfaOffNote', 'Optional · can be set up from Account & security.')
          }
          control={
            <>
              <Pill
                size="small"
                tone={
                  tfaViaSso
                    ? user.isActive
                      ? 'accent'
                      : 'neutral'
                    : user.isTwoFactorEnabled
                      ? 'success'
                      : 'neutral'
                }
              >
                {tfaViaSso
                  ? user.isActive
                    ? t('people.detail.viaProviderPill', 'Via {{provider}}', {
                        provider: providerLabel,
                      })
                    : t('people.detail.pausedPill', 'Paused')
                  : user.isTwoFactorEnabled
                    ? t('people.detail.enabledPill', 'Enabled')
                    : t('people.detail.notSetPill', 'Not set')}
              </Pill>
              {isSelf ? (
                <Link
                  to="/settings/account"
                  className={buttonFace({ variant: 'ghost', size: 'compact' })}
                >
                  {t('people.detail.manageSelf', 'Manage…')}
                </Link>
              ) : isOwner && !tfaViaSso && user.isTwoFactorEnabled ? (
                <Button
                  variant="ghost"
                  size="compact"
                  onClick={() => {
                    setModal('reset-2fa');
                  }}
                >
                  {t('people.detail.reset2faButton', 'Reset 2FA…')}
                </Button>
              ) : null}
            </>
          }
        />

        {isTargetOwner ? (
          <SettingsNote icon={<AppIcon id="lock" size={14} />}>
            {t(
              'people.detail.ownerSafetyNote',
              'Owner accounts always keep a local password so you can never be locked out by an identity provider outage.',
            )}
          </SettingsNote>
        ) : null}
      </SettingsSection>

      {pausedCount > 0 ? (
        <HeroCard
          tone="warning"
          leading={
            <IconWell size={40} tone="warning">
              <AppIcon id="pause" size={19} />
            </IconWell>
          }
          title={t('people.detail.pausedCardTitle', {
            count: pausedCount,
            defaultValue_one: '{{count}} paused automation',
            defaultValue_other: '{{count}} paused automations',
          })}
          subtitle={t(
            'people.detail.pausedCardSubtitle',
            'Paused when this account was turned off. Transfer ownership or keep them paused until reviewed.',
          )}
          actions={
            canManage ? (
              <Button
                variant="soft"
                tone="warning"
                onClick={() => {
                  setModal('transfer-paused');
                }}
              >
                {t('people.detail.transferAction', 'Transfer automations…')}
              </Button>
            ) : undefined
          }
        />
      ) : null}

      <SettingsSection label={t('people.detail.accessProfileSection', 'Access & profile')}>
        <SettingsRow
          title={t('settings.people.role', 'Role')}
          note={
            isTargetOwner ? (
              t('people.detail.ownerRoleLocked', 'House owner role cannot be reassigned here.')
            ) : isSelf ? (
              t(
                'settings.people.ownRole',
                'Your own role is not yours to change; another administrator can.',
              )
            ) : isRoleDrivenBySso ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span>
                  {t('people.detail.roleMappedNote', 'Managed by {{provider}} group mapping.', {
                    provider: providerLabel,
                  })}
                </span>
                {mappedSsoGroups.map((groupName) => (
                  <Chip key={groupName} size="small" tone="primary">
                    <span className="font-mono">{groupName}</span>
                  </Chip>
                ))}
              </span>
            ) : matchedRole === undefined ? undefined : (
              roleDescription(matchedRole.key, matchedRole.description)
            )
          }
          control={
            roleLocked ? (
              <Pill size="small" tone="neutral">
                <AppIcon id="lock" size={11} />
                {roleLabel}
              </Pill>
            ) : (
              <SelectField
                label={t('settings.people.role', 'Role')}
                isLabelHidden
                value={user.role}
                options={roles.map((entry) => ({
                  value: entry.key,
                  label: roleName(entry.key, entry.name),
                }))}
                className="min-w-40"
                onChange={(nextRole) => {
                  updateMutation.mutate({ role: nextRole });
                }}
              />
            )
          }
        />

        <SettingsRow
          title={t('people.detail.canSignIn', 'Can sign in')}
          note={
            isOffDir
              ? t(
                  'people.detail.directoryBlockLock',
                  'Cannot be re-enabled here while turned off in {{provider}}.',
                  { provider: providerLabel },
                )
              : t(
                  'people.detail.canSignInNote',
                  'Turning sign-in off revokes sessions and tokens immediately and pauses automations while keeping history.',
                )
          }
          control={
            <Segmented
              label={t('people.detail.canSignIn', 'Can sign in')}
              size="compact"
              disabled={
                !canManage || isSelf || isTargetOwner || isOffDir || updateMutation.isPending
              }
              value={user.isActive ? 'allowed' : 'off'}
              options={[
                { value: 'allowed', label: t('settings.people.allowed', 'Allowed') },
                { value: 'off', label: t('people.detail.turnedOff', 'Turned off') },
              ]}
              onChange={(next) => {
                updateMutation.mutate({ isActive: next === 'allowed' });
              }}
            />
          }
        />

        {isSso ? (
          <SettingsRow
            title={t('people.detail.syncFromDirectory', 'Sync from directory')}
            note={
              profileSynced
                ? t(
                    'people.detail.syncOnNote',
                    'Name and email are kept in sync with {{provider}}.',
                    { provider: providerLabel },
                  )
                : t(
                    'people.detail.syncOffNote',
                    'Managed locally in Nebula · edits will not be overwritten by sync.',
                  )
            }
            control={
              <Switch
                label={t('people.detail.syncFromDirectory', 'Sync from directory')}
                isOn={profileSynced}
                disabled={!canManage || updateMutation.isPending}
                onChange={(checked) => {
                  updateMutation.mutate({ profileFromDirectory: checked });
                }}
              />
            }
          />
        ) : null}

        {canManage && !profileSynced ? (
          <div className="flex flex-col gap-4 border-t border-border py-4">
            <AvatarPicker
              userId={user.id}
              displayName={user.displayName}
              avatarUrl={user.avatarUrl}
              onChanged={async () => invalidatePeopleQueries(queryClient, user.id)}
            />
            <div className="flex flex-wrap items-end gap-3">
              <TextField
                label={t('settings.profile.displayName', 'Display name')}
                value={effectiveDraftName}
                onChange={(event) => {
                  setDraftName(event.target.value);
                }}
                className="min-w-60 flex-1"
              />
              <Button
                isBusy={updateMutation.isPending}
                disabled={!nameChanged}
                onClick={() => {
                  updateMutation.mutate({ displayName: effectiveDraftName.trim() });
                }}
              >
                <AppIcon id="check" size={14} />
                {t('people.detail.saveProfile', 'Save profile')}
              </Button>
            </div>
          </div>
        ) : null}

        {activeAutomationCount > 0 && canManage ? (
          <SettingsRow
            leading={
              <IconWell size={36} tone="neutral">
                <AppIcon id="zap" size={17} />
              </IconWell>
            }
            title={t('people.detail.activeAutosTitle', {
              count: activeAutomationCount,
              defaultValue_one: '{{count}} active automation',
              defaultValue_other: '{{count}} active automations',
            })}
            note={t(
              'people.detail.activeAutosNote',
              'If this account is turned off, active automations pause automatically.',
            )}
            control={
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setModal('transfer-all');
                }}
              >
                {t('people.detail.transferAction', 'Transfer automations…')}
              </Button>
            }
          />
        ) : null}
      </SettingsSection>

      {isOwner && !isSelf && !isTargetOwner && !isService ? (
        <SettingsSection label={t('people.detail.accountActionsSection', 'Danger zone')}>
          <SettingsRow
            title={t('people.detail.mergeTitle', 'Merge account')}
            note={t(
              'people.detail.mergeNote',
              'Combine two accounts into one, moving automations, calendars, dashboards, tokens, firewall rules, scenes, and aliases.',
            )}
            control={
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setModal('merge');
                }}
              >
                <AppIcon id="git-merge" size={14} />
                {t('people.detail.mergeAction', 'Merge account…')}
              </Button>
            }
          />

          <SettingsRow
            title={t('people.detail.signOutTitle', 'Sign out everywhere')}
            note={t(
              'people.detail.signOutNote',
              'Immediately ends every active browser session and socket connection for this account.',
            )}
            control={
              <Button
                variant="danger"
                size="compact"
                isBusy={signOutMutation.isPending}
                onClick={() => {
                  signOutMutation.mutate();
                }}
              >
                {t('people.detail.signOutAction', 'Sign out everywhere')}
              </Button>
            }
          />

          <SettingsRow
            title={t('settings.people.deleteAccount', 'Delete account')}
            note={
              isSso
                ? t(
                    'people.detail.deleteSsoNote',
                    'Adds this identity to Declined so {{provider}} cannot recreate the account.',
                    { provider: providerLabel },
                  )
                : t(
                    'people.detail.deleteLocalNote',
                    'Soft-deletes the account and revokes all sessions and tokens.',
                  )
            }
            control={
              <Button
                variant="danger"
                size="compact"
                onClick={() => {
                  setModal('delete');
                }}
              >
                {t('people.detail.deleteAction', 'Delete…')}
              </Button>
            }
          />
        </SettingsSection>
      ) : null}

      <ResetPasswordModal
        isOpen={modal === 'reset-password'}
        user={user}
        confirm={confirm}
        onClose={() => {
          setModal('none');
        }}
      />

      <UnlinkSsoModal
        isOpen={modal === 'unlink-sso'}
        user={user}
        providerLabel={providerLabel}
        confirm={confirm}
        onClose={() => {
          setModal('none');
        }}
      />

      <LinkSsoModal
        isOpen={modal === 'link-sso'}
        user={user}
        providerLabel={providerLabel}
        confirm={confirm}
        onClose={() => {
          setModal('none');
        }}
      />

      <TransferAutomationsModal
        isOpen={modal === 'transfer-paused'}
        user={user}
        candidates={allUsers}
        scope="paused"
        automationCount={pausedCount}
        onClose={() => {
          setModal('none');
        }}
      />

      <TransferAutomationsModal
        isOpen={modal === 'transfer-all'}
        user={user}
        candidates={allUsers}
        scope="all"
        automationCount={activeAutomationCount}
        onClose={() => {
          setModal('none');
        }}
      />

      <MergeUserModal
        isOpen={modal === 'merge'}
        user={user}
        candidates={allUsers}
        providerLabel={providerLabel}
        confirm={confirm}
        onClose={() => {
          setModal('none');
        }}
        onMerged={(winnerUserId) => {
          void navigate(`/settings/people/users/${winnerUserId}`, { replace: true });
        }}
      />

      <ConfirmDialog
        isOpen={modal === 'remove-hybrid-pw'}
        onClose={() => {
          setModal('none');
        }}
        title={t('people.detail.removeHybridConfirmTitle', 'Remove local backup password?')}
        description={t(
          'people.detail.removeHybridConfirmDesc',
          'Password sessions for {{name}} end immediately. Sign-in via {{provider}} stays unaffected.',
          { name: user.displayName, provider: providerLabel },
        )}
        confirmLabel={t('people.detail.removePassword', 'Remove password')}
        onConfirm={handleRemoveHybridPassword}
      />

      <ConfirmDialog
        isOpen={modal === 'reset-2fa'}
        onClose={() => {
          setModal('none');
        }}
        title={t('people.detail.reset2faConfirmTitle', 'Reset 2FA for {{name}}?', {
          name: user.displayName,
        })}
        description={t(
          'people.detail.reset2faConfirmDesc',
          'Removes their authenticator app and unused recovery codes. They can re-enrol from Account & security.',
        )}
        confirmLabel={t('people.detail.reset2faAction', 'Reset 2FA')}
        onConfirm={handleResetTwoFactor}
      />

      <ConfirmDialog
        isOpen={modal === 'delete'}
        onClose={() => {
          setModal('none');
        }}
        title={t('settings.people.deleteTitle', 'Delete this account?')}
        description={
          isSso
            ? t(
                'people.detail.deleteSsoConfirm',
                'Their sessions end immediately and they are added to Declined so {{provider}} cannot recreate this account. The audit trail keeps their name.',
                { provider: providerLabel },
              )
            : t(
                'settings.people.deleteNote',
                'Their sessions end immediately. The audit trail keeps their name, because a record that forgets who did something is not one.',
              )
        }
        confirmLabel={t('common.delete', 'Delete')}
        isBusy={deleteMutation.isPending}
        onConfirm={() => {
          deleteMutation.mutate();
        }}
      />

      <PasswordConfirmModal {...confirm.modalProps} />
    </SettingsPage>
  );
}
