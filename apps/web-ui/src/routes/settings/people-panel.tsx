/**
 * People › Users (`/settings/people/users`): everyone with an account as a full-width list of
 * horizontal rows, plus owner-only triage banners for pending SSO approvals and post-switch
 * account relinking.
 *
 * Reading the list needs `user:read` and inviting needs `user:manage`, matching the API's split.
 * Clicking any row opens the dedicated person detail page (`/settings/people/users/:userId`).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEventHandler } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { UserView } from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  buttonFace,
  Card,
  cn,
  CopyButton,
  CountTag,
  FormMessage,
  IconButton,
  IconWell,
  Modal,
  ModalMark,
  Pill,
  SearchField,
  Segmented,
  SelectField,
  TextField,
  ToggleChip,
  toast,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Avatar, AvatarStack } from '@/components/avatar';
import { PasswordField } from '@/components/password-field';
import { toMessage } from '@/lib/error-message';
import { relativeTime } from '@/lib/format-time';
import { isPasswordAcceptable } from '@/lib/password-rules';
import { roleName } from '@/lib/role-names';
import { matchesQuery } from '@/lib/search-text';
import { signalled } from '@/lib/signalled';
import {
  generateTemporaryPassword,
  invalidatePeopleQueries,
  isSsoActive,
  providerLabelOf,
  userSignInSource,
} from '@/routes/settings/people/people-helpers';
import { RelinkBanner } from '@/routes/settings/people/relink-banner';
import { SecretCode, SettingsPage } from '@/routes/settings/settings-ui';
import {
  createUser,
  fetchRoles,
  fetchSsoApprovals,
  fetchSsoOverview,
  fetchUsers,
  SETTINGS_QUERY_KEYS,
} from '@/settings/api';

/** The tone each built-in role is shown in. Anything else is neutral. */
const ROLE_TONES: Readonly<Record<string, 'accent' | 'success' | 'neutral'>> = {
  owner: 'accent',
};

/** Inline filter chip values for the Users list. */
type PeopleSourceFilter = 'all' | 'sso' | 'local' | 'cant';

/**
 * Returns whether an account uses SSO or hybrid credentials.
 *
 * @param person - Account view from the API.
 * @returns True when linked to an external identity provider.
 */
function isSsoPerson(person: UserView): boolean {
  const source = userSignInSource(person);

  return source === 'sso' || source === 'both';
}

/**
 * Renders the people panel.
 *
 * @returns The panel.
 */
export function PeoplePanel() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const selfId = useSession((state) => state.user?.id);
  const isOwner = useSession((state) => state.user?.role === 'owner');
  const queryClient = useQueryClient();
  const canManage = can('user:manage');

  const [isInviteOpen, setInviteOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [passwordMode, setPasswordMode] = useState<'generated' | 'custom'>('generated');
  const [generatedPassword, setGeneratedPassword] = useState(() => generateTemporaryPassword());
  const [customPassword, setCustomPassword] = useState('');
  const [role, setRole] = useState('member');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<PeopleSourceFilter>('all');
  const [error, setError] = useState<string | undefined>(undefined);

  const users = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.users,
    queryFn: signalled(fetchUsers),
  });

  const roles = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.roles,
    queryFn: signalled(fetchRoles),
  });

  const ssoOverview = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    enabled: isOwner,
    queryFn: signalled(fetchSsoOverview),
  });

  const counts = ssoOverview.data?.counts ?? {
    linked: 0,
    pending: 0,
    conflicts: 0,
    declined: 0,
    relink: 0,
  };
  const pendingTotal = counts.pending + counts.conflicts;
  const ssoEnabled = isSsoActive(ssoOverview.data);
  const providerLabel = providerLabelOf(
    ssoOverview.data,
    t('settings.sso.defaultProvider', 'Identity provider'),
  );

  const approvalsPreview = useQuery({
    queryKey: [...SETTINGS_QUERY_KEYS.ssoApprovals, 'banner-preview'],
    enabled: isOwner && pendingTotal > 0,
    queryFn: signalled(async (signal) => fetchSsoApprovals({ status: 'all', limit: 3 }, signal)),
  });

  /** Closes the invite dialog and clears form drafts. */
  const closeInvite = (): void => {
    setInviteOpen(false);
    setUsername('');
    setDisplayName('');
    setEmail('');
    setPasswordMode('generated');
    setCustomPassword('');
    setError(undefined);
  };

  /** Opens the invite dialog with a fresh generated temporary password. */
  const openInvite = (): void => {
    setError(undefined);
    setRole('member');
    setPasswordMode('generated');
    setGeneratedPassword(generateTemporaryPassword());
    setCustomPassword('');
    setInviteOpen(true);
  };

  const inviteMutation = useMutation({
    /**
     * Creates a password-based account that must change its temporary password on first sign-in.
     */
    mutationFn: async (): Promise<void> => {
      const effectivePassword = passwordMode === 'generated' ? generatedPassword : customPassword;
      const trimmedEmail = email.trim();

      await createUser({
        username: username.trim(),
        displayName: displayName.trim(),
        ...(trimmedEmail === '' ? {} : { email: trimmedEmail }),
        password: effectivePassword,
        role,
        locale: null,
        timezone: 'UTC',
        mustChangePassword: true,
      });
    },

    /** Reloads lists, closes the modal, and confirms creation. */
    onSuccess: async (): Promise<void> => {
      await invalidatePeopleQueries(queryClient);
      toast.success({
        title: t('people.invite.createdToast', 'Account created'),
        message: t('people.invite.createdDetail', 'Share the temporary password privately.'),
      });
      closeInvite();
    },

    /**
     * Keeps the dialog open and reports the API error inline.
     *
     * @param cause - Error thrown by the API client.
     */
    onError: (cause: unknown): void => {
      setError(toMessage(cause));
    },
  });

  /**
   * Submits the invite form.
   *
   * @param event - Form submit event.
   */
  const onInvite: SubmitEventHandler<HTMLFormElement> = (event): void => {
    event.preventDefault();
    setError(undefined);
    inviteMutation.mutate();
  };

  const people = [...(users.data ?? [])].sort((left, right) =>
    left.displayName.localeCompare(right.displayName),
  );
  const sourceCounts = {
    all: people.length,
    sso: people.filter(isSsoPerson).length,
    local: people.filter((person) => !isSsoPerson(person)).length,
    cant: people.filter((person) => !person.isActive).length,
  };
  const shown = people.filter((person) => {
    if (sourceFilter === 'sso' && !isSsoPerson(person)) {
      return false;
    }

    if (sourceFilter === 'local' && isSsoPerson(person)) {
      return false;
    }

    if (sourceFilter === 'cant' && person.isActive) {
      return false;
    }

    return matchesQuery([person.displayName, person.username, person.email, person.role], search);
  });
  const roleNames = new Map((roles.data ?? []).map((entry) => [entry.key, entry.name]));
  const roleChoices = (roles.data ?? []).map((entry) => ({
    value: entry.key,
    label: roleName(entry.key, entry.name),
  }));

  const effectivePassword = passwordMode === 'generated' ? generatedPassword : customPassword;
  const canSubmitInvite =
    username.trim().length > 0 &&
    displayName.trim().length > 0 &&
    isPasswordAcceptable(effectivePassword);

  const hasConflicts = counts.conflicts > 0;
  const bannerSummaryParts: string[] = [];

  if (counts.pending > 0) {
    bannerSummaryParts.push(
      t('people.triage.readySummary', '{{count}} ready to approve', { count: counts.pending }),
    );
  }

  if (counts.conflicts > 0) {
    bannerSummaryParts.push(
      t('people.triage.conflictSummary', {
        count: counts.conflicts,
        defaultValue_one: '{{count}} conflict needs review',
        defaultValue_other: '{{count}} conflicts need review',
      }),
    );
  }

  bannerSummaryParts.push(providerLabel);

  const previewPeople = (approvalsPreview.data?.items ?? []).map((item) => ({
    id: item.id,
    displayName: item.displayName ?? item.externalUsername ?? item.email ?? item.externalId,
  }));

  const showDeclinedRow = isOwner && (counts.declined > 0 || ssoEnabled);

  return (
    <SettingsPage
      path="/settings/people/users"
      actions={
        canManage ? (
          <Button onClick={openInvite}>
            <AppIcon id="user-plus" size={15} />
            {t('settings.people.inviteUser', 'Invite user')}
          </Button>
        ) : undefined
      }
    >
      {isOwner && counts.relink > 0 ? <RelinkBanner providerLabel={providerLabel} /> : null}

      {isOwner && pendingTotal > 0 ? (
        <Link
          to="/settings/people/users/approvals"
          className={cn(
            'flex min-h-18 flex-wrap items-center gap-3.5 rounded-card border px-4.5 py-3.5 shadow-edge transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
            hasConflicts
              ? 'sso-triage-warn border-warning-line hover:border-warning/60'
              : 'border-border-strong bg-surface hover:border-primary/45',
          )}
        >
          <IconWell size={40} tone={hasConflicts ? 'warning' : 'primary'}>
            <AppIcon id="user-round-check" size={19} />
          </IconWell>
          <span className="flex min-w-0 flex-[1_1_200px] flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2 text-title font-medium text-foreground">
              <span>
                {t('people.triage.title', {
                  count: pendingTotal,
                  defaultValue_one: '{{count}} person waiting for approval',
                  defaultValue_other: '{{count}} people waiting for approval',
                })}
              </span>
              {hasConflicts ? (
                <Pill size="small" tone="warning">
                  {t('people.triage.conflictPill', {
                    count: counts.conflicts,
                    defaultValue_one: '{{count}} conflict',
                    defaultValue_other: '{{count}} conflicts',
                  })}
                </Pill>
              ) : null}
            </span>
            <span className="text-caption text-foreground-subtle">
              {bannerSummaryParts.join(' · ')}
            </span>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-3">
            {previewPeople.length > 0 ? (
              <AvatarStack people={previewPeople} max={3} size="xs" />
            ) : null}
            <span
              className={buttonFace({
                variant: 'soft',
                tone: hasConflicts ? 'warning' : 'primary',
                size: 'compact',
              })}
            >
              {t('people.triage.reviewQueue', 'Review queue')}
              <AppIcon id="chevron-right" size={14} />
            </span>
          </span>
        </Link>
      ) : null}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchField
            look="pill"
            label={t('settings.people.searchLabel', 'Search users')}
            placeholder={t('people.search.placeholder', 'Search people by name or @username…')}
            className="min-w-52 flex-1"
            value={search}
            onChange={setSearch}
          />
          <div className="flex flex-wrap items-center gap-1">
            <ToggleChip
              isOn={sourceFilter === 'all'}
              label={t('people.filter.all', 'All')}
              count={sourceCounts.all}
              onToggle={() => {
                setSourceFilter('all');
              }}
            />
            <ToggleChip
              isOn={sourceFilter === 'sso'}
              label={t('people.filter.sso', 'SSO')}
              count={sourceCounts.sso}
              onToggle={() => {
                setSourceFilter('sso');
              }}
            />
            <ToggleChip
              isOn={sourceFilter === 'local'}
              label={t('people.filter.local', 'Local only')}
              count={sourceCounts.local}
              onToggle={() => {
                setSourceFilter('local');
              }}
            />
            <ToggleChip
              isOn={sourceFilter === 'cant'}
              label={t('people.filter.cantSignIn', 'Can’t sign in')}
              count={sourceCounts.cant}
              onToggle={() => {
                setSourceFilter('cant');
              }}
            />
          </div>
        </div>

        {users.isError ? <FormMessage>{toMessage(users.error)}</FormMessage> : null}

        <Card edge="lit" padding="none" className="overflow-hidden">
          {users.isPending ? (
            <p className="px-4.5 py-6 text-ui text-foreground-subtle">
              {t('settings.people.reading', 'Reading the accounts…')}
            </p>
          ) : people.length > 0 && shown.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4.5 py-6">
              <p className="text-ui-sm text-foreground-subtle">
                {t('people.filter.noMatches', 'No people match this filter.')}
              </p>
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setSearch('');
                  setSourceFilter('all');
                }}
              >
                {t('people.filter.clear', 'Clear filters')}
              </Button>
            </div>
          ) : (
            <ul aria-label={t('settings.people.list', 'People')}>
              {shown.map((person) => {
                const source = userSignInSource(person);
                const isSso = source === 'sso' || source === 'both';
                const needsRelink = counts.relink > 0 && isSso && person.isActive;
                const isReverify = person.signIn?.sso?.status === 'reverify';
                const isDirOff = !person.isActive && person.deactivatedBy === 'directory';
                const pausedCount = person.pausedAutomationCount ?? 0;

                const sourceLabel =
                  source === 'sso'
                    ? providerLabel
                    : source === 'both'
                      ? t('people.source.hybrid', '{{provider}} + Password', {
                          provider: providerLabel,
                        })
                      : person.isTwoFactorEnabled
                        ? t('people.source.password2fa', 'Password + 2FA')
                        : t('people.source.password', 'Password');

                const lastSeen =
                  person.lastLoginAt === null
                    ? t('people.status.neverSignedIn', 'Never signed in')
                    : relativeTime(person.lastLoginAt);

                return (
                  <li key={person.id} className="border-t border-border first:border-t-0">
                    <Link
                      to={`/settings/people/users/${person.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-4.5 py-3.5 transition-colors hover:bg-surface-raised/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Avatar
                          displayName={person.displayName}
                          avatarUrl={person.avatarUrl}
                          size="small"
                          tone={person.role === 'owner' ? 'owner' : 'auto'}
                          toneSeed={person.id}
                          isDim={!person.isActive}
                          className="size-9.5"
                        />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span
                            className={cn(
                              'flex flex-wrap items-center gap-1.5 text-ui font-medium',
                              person.isActive ? 'text-foreground' : 'text-foreground-muted',
                            )}
                          >
                            <span className="truncate">{person.displayName}</span>
                            {person.id === selfId ? (
                              <Pill size="small" tone="accent">
                                {t('people.badge.you', 'You')}
                              </Pill>
                            ) : null}
                            {needsRelink ? (
                              <Pill size="small" tone="warning">
                                {t('people.status.needsLinking', 'Needs linking')}
                              </Pill>
                            ) : isReverify ? (
                              <Pill size="small" tone="warning">
                                {t('people.status.reverify', 'Re-verify needed')}
                              </Pill>
                            ) : isDirOff ? (
                              <Pill size="small" tone="warning">
                                {t('people.status.turnedOff', 'Turned off')}
                              </Pill>
                            ) : !person.isActive ? (
                              <Pill size="small" tone="neutral">
                                {t('people.status.signInRefused', 'Sign-in refused')}
                              </Pill>
                            ) : null}
                            {pausedCount > 0 ? (
                              <Pill size="small" tone="warning">
                                {t('people.status.pausedAutomations', 'Paused automations')}
                              </Pill>
                            ) : null}
                          </span>
                          <span className="truncate text-caption text-foreground-subtle">
                            <span className="font-mono">@{person.username}</span>
                            {' · '}
                            {lastSeen}
                          </span>
                        </span>
                      </span>

                      <span className="flex shrink-0 items-center gap-2.5">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-chip border px-2.5 py-1 text-caption whitespace-nowrap',
                            isSso
                              ? 'border-primary/30 bg-primary-soft text-foreground'
                              : 'border-border bg-surface-raised/70 text-foreground-muted',
                          )}
                        >
                          <AppIcon
                            id={isSso || person.isTwoFactorEnabled ? 'shield-check' : 'key-round'}
                            size={13}
                          />
                          {sourceLabel}
                        </span>
                        <Badge size="small" tone={ROLE_TONES[person.role] ?? 'neutral'}>
                          {roleName(person.role, roleNames.get(person.role))}
                        </Badge>
                        <AppIcon
                          id="chevron-right"
                          size={16}
                          className="shrink-0 text-foreground-subtle"
                        />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          {showDeclinedRow ? (
            <Link
              to="/settings/people/users/declined"
              className="flex items-center gap-3 border-t border-border bg-canvas/25 px-4.5 py-3 text-ui-sm text-foreground-muted transition-colors hover:bg-surface-raised/60 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            >
              <AppIcon id="user-x" size={16} className="shrink-0 text-foreground-subtle" />
              <span className="flex-1 font-medium">
                {t('people.declined.linkLabel', 'Declined')}
              </span>
              <CountTag>{counts.declined}</CountTag>
              <AppIcon id="chevron-right" size={16} className="shrink-0 text-foreground-subtle" />
            </Link>
          ) : null}
        </Card>
      </section>

      <Modal
        isOpen={isInviteOpen}
        onClose={closeInvite}
        layout="card"
        closesOnBackdrop={false}
        lead={
          <ModalMark>
            <AppIcon id="user-plus" size={20} />
          </ModalMark>
        }
        title={t('settings.people.inviteTitle', 'Invite someone')}
        description={t(
          'settings.people.inviteNote',
          'They sign in with the password you set here, and have to replace it the first time.',
        )}
        footer={
          <>
            <Button variant="ghost" onClick={closeInvite}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              form="invite-form"
              isBusy={inviteMutation.isPending}
              disabled={!canSubmitInvite}
            >
              {t('settings.people.createAccount', 'Create account')}
            </Button>
          </>
        }
      >
        <form id="invite-form" className="flex flex-col gap-4" onSubmit={onInvite} noValidate>
          <TextField
            label={t('settings.profile.displayName', 'Display name')}
            value={displayName}
            onChange={(event) => {
              setDisplayName(event.target.value);
            }}
            required
          />

          <TextField
            label={t('settings.people.username', 'Username')}
            value={username}
            hint={t(
              'firstRun.account.usernameHint',
              'Lower case letters, digits, dot, dash and underscore.',
            )}
            onChange={(event) => {
              setUsername(event.target.value);
            }}
            required
          />

          <TextField
            label={t('settings.profile.email', 'Email')}
            type="email"
            value={email}
            hint={t('people.invite.emailHint', 'Optional. Used to recognize this account.')}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />

          <div className="flex flex-col gap-2">
            <span className="text-caption font-medium text-foreground-muted">
              {t('people.invite.temporaryPassword', 'Temporary password')}
            </span>
            <Segmented
              label={t('people.invite.passwordMode', 'Password mode')}
              size="compact"
              isFilled
              value={passwordMode}
              options={[
                { value: 'generated', label: t('people.invite.autoGenerated', 'Auto-generated') },
                { value: 'custom', label: t('people.invite.custom', 'Custom') },
              ]}
              onChange={setPasswordMode}
            />
            {passwordMode === 'generated' ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <SecretCode className="grow">{generatedPassword}</SecretCode>
                  <CopyButton value={generatedPassword} />
                  <IconButton
                    label={t('people.invite.regeneratePassword', 'Generate another password')}
                    onClick={() => {
                      setGeneratedPassword(generateTemporaryPassword());
                    }}
                  >
                    <AppIcon id="refresh-cw" size={14} />
                  </IconButton>
                </div>
                <span className="text-caption text-foreground-subtle">
                  {t(
                    'people.invite.mustChangeHint',
                    'Generated automatically. Must be changed on first sign-in.',
                  )}
                </span>
              </div>
            ) : (
              <PasswordField
                label={t('settings.people.firstPassword', 'First password')}
                autoComplete="new-password"
                value={customPassword}
                onChange={setCustomPassword}
                required
              />
            )}
          </div>

          <SelectField
            label={t('settings.people.role', 'Role')}
            value={role}
            options={roleChoices}
            onChange={setRole}
          />

          {error === undefined ? null : <FormMessage as="span">{error}</FormMessage>}
        </form>
      </Modal>
    </SettingsPage>
  );
}
