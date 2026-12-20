/**
 * People > Users (`/settings/people/users`): everyone with an account, as cards, plus owner-only
 * triage banners for pending SSO approvals and post-switch account relinking.
 *
 * Reading the list needs `user:read` and inviting needs `user:manage`, matching the API's split.
 * Clicking any card opens the dedicated person detail page (`/settings/people/users/:userId`).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEventHandler } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import {
  AppIcon,
  Badge,
  Button,
  buttonFace,
  Chip,
  cn,
  CopyButton,
  CountTag,
  Facet,
  FormMessage,
  IconButton,
  IconWell,
  Modal,
  NoMatches,
  Pill,
  SearchField,
  Segmented,
  SelectField,
  TextField,
  toast,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Avatar, AvatarStack } from '@/components/avatar';
import { PasswordField } from '@/components/password-field';
import { toMessage } from '@/lib/error-message';
import { isPasswordAcceptable } from '@/lib/password-rules';
import { roleName } from '@/lib/role-names';
import { matchesQuery } from '@/lib/search-text';
import { signalled } from '@/lib/signalled';
import { useListState } from '@/lib/use-list-state';
import { OPEN_PEOPLE_FILTER, PEOPLE_FILTER_CODEC } from '@/library/list-filters';
import { facetChoices, FilterSheet } from '@/routes/library/filter-sheet';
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
  const [filter, setFilter] = useListState(PEOPLE_FILTER_CODEC);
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
  const shown = people.filter(
    (person) =>
      (filter.role === '' || person.role === filter.role) &&
      (filter.status === 'any' || (filter.status === 'active') === person.isActive) &&
      matchesQuery([person.displayName, person.username, person.email, person.role], filter.search),
  );
  const roleOptions = facetChoices(
    (roles.data ?? []).map((entry) => ({
      value: entry.key,
      label: roleName(entry.key, entry.name),
    })),
    filter.role,
    t('settings.people.anyRole', 'Any role'),
  );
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

  return (
    <SettingsPage
      path="/settings/people/users"
      actions={
        <>
          {isOwner && (counts.declined > 0 || ssoEnabled) ? (
            <Link
              to="/settings/people/users/declined"
              className={buttonFace({ variant: 'ghost', size: 'compact' })}
            >
              <AppIcon id="user-x" size={15} />
              <span>{t('people.declined.linkLabel', 'Declined')}</span>
              {counts.declined > 0 ? <CountTag>{counts.declined}</CountTag> : null}
            </Link>
          ) : null}
          {canManage ? (
            <Button size="compact" onClick={openInvite}>
              <AppIcon id="user-plus" size={15} />
              {t('settings.people.inviteUser', 'Invite a user')}
            </Button>
          ) : null}
        </>
      }
    >
      {isOwner && counts.relink > 0 ? <RelinkBanner providerLabel={providerLabel} /> : null}

      {isOwner && pendingTotal > 0 ? (
        <Link
          to="/settings/people/users/approvals"
          className={cn(
            'flex min-h-18 flex-wrap items-center gap-3.5 rounded-card border px-4.5 py-3.5 shadow-edge transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
            hasConflicts
              ? 'border-warning-line bg-warning-soft/55 hover:border-warning/60'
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
              {bannerSummaryParts.join(' - ')}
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

      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t('settings.people.searchLabel', 'Search users')}
          placeholder={t('settings.people.searchUsers', 'Search users')}
          className="w-65"
          value={filter.search}
          onChange={(search) => {
            setFilter({ ...filter, search });
          }}
        />
        <FilterSheet
          label={t('settings.people.narrow', 'Narrow the people')}
          count={Number(filter.role !== '') + Number(filter.status !== 'any')}
          onClear={() => {
            setFilter({ ...filter, role: '', status: 'any' });
          }}
        >
          <Facet title={t('settings.people.role', 'Role')}>
            <SelectField
              label={t('settings.people.role', 'Role')}
              isLabelHidden
              size="compact"
              options={roleOptions}
              value={filter.role}
              onChange={(value) => {
                setFilter({ ...filter, role: value });
              }}
            />
          </Facet>
          <Facet title={t('settings.people.account', 'Account')}>
            <Segmented
              label={t('settings.people.account', 'Account')}
              size="compact"
              className="self-start"
              options={[
                { value: 'any', label: t('common.any', 'Any') },
                { value: 'active', label: t('settings.people.active', 'Active') },
                { value: 'disabled', label: t('settings.people.disabled', 'Disabled') },
              ]}
              value={filter.status}
              onChange={(status) => {
                setFilter({ ...filter, status });
              }}
            />
          </Facet>
        </FilterSheet>
      </div>

      {users.isPending ? (
        <p className="text-ui text-foreground-subtle">
          {t('settings.people.reading', 'Reading the accounts...')}
        </p>
      ) : null}

      {users.isError ? <FormMessage>{toMessage(users.error)}</FormMessage> : null}

      {!users.isPending && people.length > 0 && shown.length === 0 ? (
        <NoMatches
          query={filter.search}
          onClear={() => {
            setFilter(OPEN_PEOPLE_FILTER);
          }}
        />
      ) : null}

      <ul
        aria-label={t('settings.people.list', 'People')}
        className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5"
      >
        {shown.map((person) => {
          const source = userSignInSource(person);
          const isSso = source === 'sso' || source === 'both';
          const isReverify = person.signIn?.sso?.status === 'reverify';
          const isDirOff = !person.isActive && person.deactivatedBy === 'directory';
          const pausedCount = person.pausedAutomationCount ?? 0;

          const sourceLabel =
            source === 'sso'
              ? providerLabel
              : source === 'both'
                ? t('people.source.hybrid', '{{provider}} + Password', { provider: providerLabel })
                : person.isTwoFactorEnabled
                  ? t('people.source.password2fa', 'Password + 2FA')
                  : t('people.source.password', 'Password');

          return (
            <li key={person.id} className="flex min-w-0">
              <Link
                to={`/settings/people/users/${person.id}`}
                className={cn(
                  'flex min-w-0 grow flex-col gap-3.5 rounded-card border border-border bg-surface px-4.5 py-4 shadow-edge transition-colors duration-150 hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                  !person.isActive && 'opacity-75',
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    displayName={person.displayName}
                    avatarUrl={person.avatarUrl}
                    tone={person.role === 'owner' ? 'owner' : 'auto'}
                    toneSeed={person.id}
                    isDim={!person.isActive}
                  />
                  <span className="flex min-w-0 grow flex-col gap-0.75">
                    <span className="flex flex-wrap items-center gap-1.5 text-ui font-medium text-foreground">
                      <span className="truncate">{person.displayName}</span>
                      {person.id === selfId ? (
                        <Pill size="small" tone="accent">
                          {t('people.badge.you', 'You')}
                        </Pill>
                      ) : null}
                    </span>
                    <span className="truncate font-mono text-caption text-foreground-subtle">
                      @{person.username}
                    </span>
                  </span>
                  <AppIcon
                    id="chevron-right"
                    size={16}
                    className="shrink-0 text-foreground-subtle"
                  />
                </div>

                {isReverify || !person.isActive || pausedCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isReverify ? (
                      <Pill size="small" tone="warning">
                        {t('people.status.reverify', 'Re-verify needed')}
                      </Pill>
                    ) : null}
                    {!person.isActive ? (
                      <Pill size="small" tone={isDirOff ? 'warning' : 'neutral'}>
                        {isDirOff
                          ? t('people.status.turnedOff', 'Turned off')
                          : t('settings.people.disabled', 'Disabled')}
                      </Pill>
                    ) : null}
                    {pausedCount > 0 ? (
                      <Pill size="small" tone="warning">
                        {t('people.status.pausedAutomations', 'Paused automations')}
                      </Pill>
                    ) : null}
                  </div>
                ) : null}

                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Badge size="small" tone={ROLE_TONES[person.role] ?? 'neutral'}>
                    {roleName(person.role, roleNames.get(person.role))}
                  </Badge>
                  <span className="grow" />
                  <Chip
                    size="small"
                    tone={isSso ? 'primary' : 'neutral'}
                    icon={
                      <AppIcon
                        id={isSso || person.isTwoFactorEnabled ? 'shield-check' : 'key-round'}
                        size={12}
                      />
                    }
                  >
                    {sourceLabel}
                  </Chip>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      <Modal
        isOpen={isInviteOpen}
        onClose={closeInvite}
        closesOnBackdrop={false}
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
