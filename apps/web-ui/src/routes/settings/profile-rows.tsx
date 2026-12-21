/**
 * Who you are, and the two things about it you can change.
 *
 * Rows rather than a panel of their own: they sit with the second factor under one Account
 * heading, because from where a person stands their name, their password and their authenticator
 * are three facts about the same thing. They were three separate boxes and reading them meant
 * deciding, three times, whether the next box was still about you.
 *
 * Editing the profile and changing the password stay separate acts behind separate dialogs, and
 * that is the API's shape as much as this page's: `PATCH /users/:userId` has no password field
 * at all, because changing a credential is not the same kind of event as correcting a name and
 * belongs in the audit trail as itself.
 *
 * The current password is asked for even though you are already signed in. An access token left
 * open on a shared machine should not be enough to take the account over permanently.
 */
import { useState, type SubmitEventHandler } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import {
  AppIcon,
  Badge,
  Button,
  Chip,
  FormMessage,
  IconWell,
  Modal,
  Note,
  Pill,
  TextField,
  toast,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Avatar } from '@/components/avatar';
import { PasswordField } from '@/components/password-field';
import { apiRequest } from '@/lib/api-client';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';
import { isPasswordAcceptable } from '@/lib/password-rules';
import { roleName } from '@/lib/role-names';
import { AvatarPicker } from '@/routes/settings/avatar-picker';
import { HeroCard, SettingsRow } from '@/routes/settings/settings-ui';
import { changePassword, updateUser } from '@/settings/api';

/** Which dialog is open, if any. */
type OpenDialog = 'profile' | 'password' | 'local-password' | null;

/** What the rows need. */
type ProfileRowsProps = {
  /** Which row: who you are, the linked SSO identity, or the password under Security. */
  readonly part: 'profile' | 'sso' | 'password';
};

/**
 * Sets a hybrid local backup password for an SSO-linked account after a fresh SSO sign-in.
 *
 * @param newPassword - Chosen backup password satisfying the platform password policy.
 */
async function setLocalBackupPassword(newPassword: string): Promise<void> {
  await apiRequest('/users/me/local-password', z.undefined(), {
    method: 'POST',
    body: { newPassword },
  });
}

/**
 * Renders the identity row, SSO link row, or password row, and the dialogs behind them.
 *
 * @param props - See {@link ProfileRowsProps}.
 * @returns The row.
 */
export function ProfileRows(props: ProfileRowsProps) {
  const { t } = useTranslation();
  const { part } = props;
  const user = useSession((state) => state.user);
  const refreshUser = useSession((state) => state.refreshUser);
  const signOut = useSession((state) => state.signOut);
  const [open, setOpen] = useState<OpenDialog>(null);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [needsFreshSso, setNeedsFreshSso] = useState(false);
  // Set when the owner turned hybrid off after this session read it; the session says it otherwise.
  const [hybridTurnedOff, setHybridTurnedOff] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [isBusy, setBusy] = useState(false);

  if (user === undefined) {
    return null;
  }

  const sso = user.sso ?? null;
  const hasLocalPassword = user.hasLocalPassword !== false;
  const hybridDisabled = sso !== null && (!sso.allowLocalCredentials || hybridTurnedOff);
  const isProfileFromDirectory = sso?.profileFromDirectory === true;
  const userEmail = user.email ?? null;
  const passwordsMismatch = confirmPassword !== '' && newPassword !== confirmPassword;

  /**
   * Closes whichever dialog is open and forgets what was typed into it.
   */
  const close = (): void => {
    setOpen(null);
    setError(undefined);
    setNeedsFreshSso(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  /**
   * Saves the profile.
   *
   * @param event - The submit event, whose default navigation is prevented.
   */
  const onSubmitProfile: SubmitEventHandler<HTMLFormElement> = (event): void => {
    event.preventDefault();

    if (isProfileFromDirectory) {
      return;
    }

    setError(undefined);
    setBusy(true);

    void (async (): Promise<void> => {
      try {
        // An empty email field means "leave it alone", not "clear it". Clearing an address is a
        // deliberate act and this form has no way to express it, so it must not do it by
        // accident to anyone who opens the dialog and presses save.
        await updateUser(user.id, { displayName, ...(email === '' ? {} : { email }) });
        await refreshUser();
        close();
        toast.success({ title: t('settings.profile.updated', 'Profile updated') });
      } catch (cause: unknown) {
        setError(toMessage(cause));
      } finally {
        setBusy(false);
      }
    })();
  };

  /**
   * Changes the password.
   *
   * @param event - The submit event, whose default navigation is prevented.
   */
  const onSubmitPassword: SubmitEventHandler<HTMLFormElement> = (event): void => {
    event.preventDefault();
    setError(undefined);
    setBusy(true);

    void (async (): Promise<void> => {
      try {
        await changePassword(currentPassword, newPassword);
        close();
        toast.success({
          title: t('settings.password.changedTitle', 'Password changed'),
          message: t(
            'settings.password.othersSignedIn',
            'Your other sessions are still signed in.',
          ),
        });
      } catch (cause: unknown) {
        setError(toMessage(cause));
      } finally {
        setBusy(false);
      }
    })();
  };

  /**
   * Sets a hybrid local backup password for an SSO-only account.
   *
   * @param event - The submit event, whose default navigation is prevented.
   */
  const onSubmitLocalPassword: SubmitEventHandler<HTMLFormElement> = (event): void => {
    event.preventDefault();

    if (newPassword !== confirmPassword) {
      return;
    }

    setError(undefined);
    setNeedsFreshSso(false);
    setBusy(true);

    void (async (): Promise<void> => {
      try {
        await setLocalBackupPassword(newPassword);
        await refreshUser();
        close();
        toast.success({
          title: t('settings.password.localBackupSet', 'Local backup password set'),
          message: t(
            'settings.password.localBackupSetNote',
            'You can now also sign in with your local backup password.',
          ),
        });
      } catch (cause: unknown) {
        if (isApiError(cause) && cause.details['reason'] === 'fresh_sso_login_required') {
          setNeedsFreshSso(true);
        } else if (isApiError(cause) && cause.status === 409) {
          setHybridTurnedOff(true);
          close();
          void refreshUser();
        } else {
          setError(toMessage(cause));
        }
      } finally {
        setBusy(false);
      }
    })();
  };

  if (part === 'profile') {
    return (
      <>
        <HeroCard
          leading={
            <Avatar
              displayName={user.displayName}
              avatarUrl={user.avatarUrl}
              size="medium"
              tone={user.role === 'owner' ? 'owner' : 'auto'}
              toneSeed={user.id}
            />
          }
          title={
            <>
              <span className="text-subhead">{user.displayName}</span>
              <Badge tone="accent">{roleName(user.role)}</Badge>
            </>
          }
          subtitle={
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-ui-sm">
              <span className="font-mono">@{user.username}</span>
              {userEmail === null || userEmail === '' ? null : (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{userEmail}</span>
                </>
              )}
              {sso === null ? null : (
                <Chip
                  size="small"
                  tone={sso.status === 'reverify' ? 'warning' : 'primary'}
                  icon={<AppIcon id="shield-check" size={11} />}
                >
                  {t('settings.profile.linkedTo', 'Linked to {{provider}}', {
                    provider: sso.providerLabel,
                  })}
                </Chip>
              )}
            </span>
          }
          actions={
            <Button
              variant="ghost"
              onClick={() => {
                setDisplayName(user.displayName);
                setEmail(isProfileFromDirectory ? (userEmail ?? '') : '');
                setError(undefined);
                setOpen('profile');
              }}
            >
              {t('settings.profile.edit', 'Edit profile')}
            </Button>
          }
        />

        <Modal
          isOpen={open === 'profile'}
          onClose={close}
          title={t('settings.profile.edit', 'Edit profile')}
          description={t(
            'settings.profile.editNote',
            'Your username cannot be changed; it is what the audit trail records.',
          )}
          footer={
            <>
              <Button variant="ghost" onClick={close}>
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                type="submit"
                form="profile-form"
                isBusy={isBusy}
                disabled={isProfileFromDirectory}
              >
                {t('common.save', 'Save')}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-5">
            <AvatarPicker
              userId={user.id}
              displayName={user.displayName}
              avatarUrl={user.avatarUrl}
              onChanged={refreshUser}
            />

            {sso?.profileFromDirectory ? (
              <Note tone="neutral">
                {t(
                  'settings.profile.managedByProvider',
                  'Your name and email are managed by {{provider}} and synced automatically.',
                  { provider: sso.providerLabel },
                )}
              </Note>
            ) : null}

            <form
              id="profile-form"
              className="flex flex-col gap-4"
              onSubmit={onSubmitProfile}
              noValidate
            >
              <TextField
                label={t('settings.profile.displayName', 'Display name')}
                value={displayName}
                disabled={isProfileFromDirectory}
                onChange={(event) => {
                  setDisplayName(event.target.value);
                }}
                required
              />

              <TextField
                label={t('settings.profile.email', 'Email')}
                type="email"
                value={email}
                disabled={isProfileFromDirectory}
                hint={
                  isProfileFromDirectory
                    ? undefined
                    : t(
                        'settings.profile.emailHint',
                        'Optional, and used for nothing but recognising you. Leave it blank to keep what is there.',
                      )
                }
                onChange={(event) => {
                  setEmail(event.target.value);
                }}
              />

              {error === undefined ? null : <FormMessage as="span">{error}</FormMessage>}
            </form>
          </div>
        </Modal>
      </>
    );
  }

  if (part === 'sso') {
    if (sso === null) {
      return null;
    }

    const needsReverify = sso.status === 'reverify';
    const needsRelink = sso.status === 'relink';
    const isOff = sso.status === 'disabled';

    return (
      <SettingsRow
        searchId="sso"
        leading={
          <IconWell
            size={36}
            tone={needsReverify || needsRelink ? 'warning' : isOff ? 'neutral' : 'primary'}
          >
            <AppIcon id="shield-check" size={17} />
          </IconWell>
        }
        title={t('settings.profile.ssoTitle', 'Single sign-on')}
        note={
          needsReverify
            ? t(
                'settings.profile.ssoReverifyNote',
                '{{provider}} · Linked by the house owner. Sign in again via SSO to re-verify your account.',
                { provider: sso.providerLabel },
              )
            : t('settings.profile.ssoLinkedNote', '{{provider}} · Linked by the house owner', {
                provider: sso.providerLabel,
              })
        }
        control={
          <Pill
            size="small"
            tone={needsReverify || needsRelink ? 'warning' : isOff ? 'neutral' : 'success'}
          >
            {needsReverify
              ? t('settings.profile.ssoReverify', 'Re-verify needed')
              : needsRelink
                ? t('settings.profile.ssoRelink', 'Waiting for the owner')
                : isOff
                  ? t('settings.profile.ssoOff', 'Turned off')
                  : t('settings.profile.ssoLinked', 'Linked')}
          </Pill>
        }
      />
    );
  }

  if (sso !== null && !hasLocalPassword) {
    return (
      <>
        <SettingsRow
          searchId="password"
          leading={
            <IconWell size={36} tone={open === 'local-password' ? 'primary' : 'neutral'}>
              <AppIcon id="key-round" size={17} />
            </IconWell>
          }
          title={t('settings.password.title', 'Password')}
          note={
            hybridDisabled
              ? t(
                  'settings.password.managedByProvider',
                  'Managed by {{provider}}. Local backup passwords are turned off by the house owner.',
                  { provider: sso.providerLabel },
                )
              : t(
                  'settings.password.ssoOnlyNote',
                  'Optional local backup password for signing in alongside {{provider}}.',
                  { provider: sso.providerLabel },
                )
          }
          control={
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              {hybridDisabled ? (
                <Chip size="small" tone="quiet">
                  {t('settings.password.managedBySso', 'Managed by SSO')}
                </Chip>
              ) : (
                <>
                  <Chip size="small" tone="quiet">
                    {t('settings.password.notSet', 'Not set')}
                  </Chip>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setError(undefined);
                      setNeedsFreshSso(false);
                      setNewPassword('');
                      setConfirmPassword('');
                      setOpen('local-password');
                    }}
                  >
                    {t('settings.password.setLocalBackup', 'Set local password')}
                  </Button>
                </>
              )}
            </div>
          }
        />

        <Modal
          isOpen={open === 'local-password'}
          onClose={close}
          title={t('settings.password.setLocalBackup', 'Set local password')}
          description={t(
            'settings.password.localBackupDesc',
            'Add a backup password so you can also sign in with the standard password form.',
          )}
          footer={
            <>
              <Button variant="ghost" onClick={close}>
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                type="submit"
                form="local-password-form"
                isBusy={isBusy}
                disabled={!isPasswordAcceptable(newPassword) || newPassword !== confirmPassword}
              >
                {t('settings.password.saveLocalBackup', 'Save password')}
              </Button>
            </>
          }
        >
          <form
            id="local-password-form"
            className="flex flex-col gap-4"
            onSubmit={onSubmitLocalPassword}
            noValidate
          >
            {needsFreshSso ? (
              <Note tone="warning">
                <span className="flex flex-col items-start gap-2">
                  {t(
                    'settings.password.freshSsoRequired',
                    'Sign in via {{provider}} within the last 10 minutes before setting a local backup password.',
                    { provider: sso.providerLabel },
                  )}
                  <Button
                    variant="ghost"
                    size="compact"
                    onClick={() => {
                      void signOut();
                    }}
                  >
                    {t('settings.password.signInAgain', 'Sign out and sign in again')}
                  </Button>
                </span>
              </Note>
            ) : null}

            <PasswordField
              label={t('settings.password.new', 'New password')}
              autoComplete="new-password"
              value={newPassword}
              onChange={setNewPassword}
              required
            />

            <PasswordField
              label={t('settings.password.confirm', 'Confirm password')}
              autoComplete="new-password"
              hasRules={false}
              value={confirmPassword}
              onChange={setConfirmPassword}
              error={
                passwordsMismatch
                  ? t('settings.password.mismatch', 'Passwords do not match.')
                  : undefined
              }
              required
            />

            {error === undefined ? null : <FormMessage as="span">{error}</FormMessage>}
          </form>
        </Modal>
      </>
    );
  }

  return (
    <>
      <SettingsRow
        searchId="password"
        leading={
          <IconWell size={36} tone={sso === null ? 'primary' : 'success'}>
            <AppIcon id="key-round" size={17} />
          </IconWell>
        }
        title={t('settings.password.title', 'Password')}
        // The row's own note stays whatever else has happened: it says what a password has to be,
        // which is still true after one was changed. A confirmation is an extra line, not a
        // replacement for the explanation the row exists to give.
        note={
          sso === null
            ? t('settings.password.note', 'At least twelve characters, and no other rules.')
            : t(
                'settings.password.hybridNote',
                'Local backup password active alongside {{provider}}. At least twelve characters.',
                { provider: sso.providerLabel },
              )
        }
        control={
          <Button
            variant="ghost"
            onClick={() => {
              setError(undefined);
              setOpen('password');
            }}
          >
            {t('settings.password.change', 'Change password')}
          </Button>
        }
      />

      <Modal
        isOpen={open === 'password'}
        onClose={close}
        title={t('settings.password.change', 'Change password')}
        description={t(
          'settings.password.changeNote',
          'Length is the only axis that costs an attacker anything, so length is the only thing asked for.',
        )}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              form="password-form"
              isBusy={isBusy}
              disabled={!isPasswordAcceptable(newPassword)}
            >
              {t('settings.password.changeIt', 'Change it')}
            </Button>
          </>
        }
      >
        <form
          id="password-form"
          className="flex flex-col gap-4"
          onSubmit={onSubmitPassword}
          noValidate
        >
          <PasswordField
            label={t('settings.password.current', 'Current password')}
            autoComplete="current-password"
            hasRules={false}
            value={currentPassword}
            onChange={setCurrentPassword}
            required
          />

          <PasswordField
            label={t('settings.password.new', 'New password')}
            autoComplete="new-password"
            value={newPassword}
            onChange={setNewPassword}
            required
          />

          {error === undefined ? null : <FormMessage as="span">{error}</FormMessage>}
        </form>
      </Modal>
    </>
  );
}
