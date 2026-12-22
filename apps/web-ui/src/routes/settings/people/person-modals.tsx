/**
 * Modals supporting `PersonDetailPage`:
 * - `ResetPasswordModal`: owner-confirmed reset returning a one-time password shown once.
 * - `UnlinkSsoModal`: owner-confirmed single-user unlink (D4), showing a one-time password only
 *   when no hybrid backup password exists.
 * - `LinkSsoModal`: links a local account to an awaiting pending/conflict/relink SSO identity.
 * - `TransferAutomationsModal`: transfers paused or all automations to an active resident.
 * - `MergeUserModal`: merges any two non-owner, non-service accounts (D12) with live resource
 *   preview (`previewUserMerge`) and stacked `ChoiceCards`.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { UserView } from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  Card,
  ChoiceCard,
  ChoiceCards,
  CopyButton,
  FormMessage,
  Loading,
  Modal,
  ModalActions,
  ModalMark,
  Note,
  SelectField,
  Switch,
  toast,
} from '@nebulahome/ui';

import { Avatar } from '@/components/avatar';
import { Loaded, type LoadedProps } from '@/components/loaded';
import { toMessage } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { roleName } from '@/lib/role-names';
import { signalled } from '@/lib/signalled';
import { invalidatePeopleQueries, isSsoUser } from '@/routes/settings/people/people-helpers';
import { SecretCode } from '@/routes/settings/settings-ui';
import type { UsePasswordConfirmResult } from '@/routes/settings/sso/password-confirm-modal';
import {
  fetchSsoApprovals,
  fetchSsoRelink,
  linkUserSso,
  mergeUsers,
  previewUserMerge,
  resetUserPassword,
  transferUserAutomations,
  unlinkUserSso,
} from '@/settings/api';

/** Props shared by modals triggered from {@link PersonDetailPage}. */
type BaseModalProps = {
  readonly isOpen: boolean;
  readonly user: UserView;
  readonly onClose: () => void;
};

/** The accounts to choose from, as they are read. */
type CandidatesQuery = LoadedProps<readonly UserView[]>['query'];

/** Props accepted by {@link ResetPasswordModal}. */
export type ResetPasswordModalProps = BaseModalProps & {
  readonly confirm: UsePasswordConfirmResult;
};

/**
 * Resets a local or hybrid user's password to a generated one-time password shown exactly once.
 *
 * @param props - See {@link ResetPasswordModalProps}.
 * @returns The dialog.
 */
export function ResetPasswordModal(props: ResetPasswordModalProps) {
  const { t } = useTranslation();
  const { isOpen, user, confirm, onClose } = props;
  const queryClient = useQueryClient();
  const [oneTimePassword, setOneTimePassword] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Clears generated secret from component state and closes. */
  const handleClose = (): void => {
    setOneTimePassword(null);
    setError(null);
    onClose();
  };

  /** Runs `resetUserPassword` behind owner password confirmation. */
  const handleReset = (): void => {
    setError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          const result = await resetUserPassword(
            user.id,
            confirmPassword === undefined ? {} : { confirmPassword },
          );

          await invalidatePeopleQueries(queryClient, user.id);
          setOneTimePassword(result.oneTimePassword);
        },
        {
          title: t('people.resetPassword.confirmTitle', 'Confirm password reset'),
          description: t(
            'people.resetPassword.confirmDesc',
            'Enter your owner password to generate a one-time password for @{{username}}.',
            { username: user.username },
          ),
          confirmLabel: t('people.resetPassword.action', 'Reset password'),
        },
      )
      .catch((failure: unknown) => {
        setError(toMessage(failure));
      });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      closesOnBackdrop={oneTimePassword === null}
      layout="card"
      size="small"
      title={
        oneTimePassword === null
          ? t('people.resetPassword.title', 'Reset password for {{name}}?', {
              name: user.displayName,
            })
          : t('people.resetPassword.readyTitle', 'One-time password ready')
      }
      description={t(
        'people.resetPassword.subtitle',
        '@{{username}} - mandatory change on sign-in',
        {
          username: user.username,
        },
      )}
      lead={
        <ModalMark tone="warning">
          <AppIcon id="key-round" size={20} />
        </ModalMark>
      }
      footer={
        oneTimePassword === null ? (
          <ModalActions>
            <Button variant="bare" disabled={confirm.isPending} onClick={handleClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button isBusy={confirm.isPending} onClick={handleReset}>
              {t('people.resetPassword.submit', 'Generate and sign out')}
            </Button>
          </ModalActions>
        ) : (
          <ModalActions
            start={
              <span className="inline-flex items-center gap-1.5 text-caption text-foreground-subtle">
                <AppIcon id="eye-off" size={14} />
                {t('people.resetPassword.shownOnce', 'Shown once')}
              </span>
            }
          >
            <Button onClick={handleClose}>{t('common.done', 'Done')}</Button>
          </ModalActions>
        )
      }
    >
      {oneTimePassword === null ? (
        <div className="flex flex-col gap-3">
          <p className="text-ui-sm text-foreground-muted">
            {t(
              'people.resetPassword.body',
              'All active sessions for {{name}} are revoked immediately. Nebula generates a one-time password shown only once, which must be changed on next sign-in.',
              { name: user.displayName },
            )}
          </p>
          {error === null ? null : <FormMessage>{error}</FormMessage>}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-ui-sm text-foreground-muted">
            {t(
              'people.resetPassword.shareNote',
              'Share this password privately with {{name}}. It cannot be viewed again after closing.',
              { name: user.displayName },
            )}
          </p>
          <div className="flex items-center gap-2">
            <SecretCode className="grow">{oneTimePassword}</SecretCode>
            <CopyButton value={oneTimePassword} />
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Props accepted by {@link UnlinkSsoModal}. */
export type UnlinkSsoModalProps = BaseModalProps & {
  readonly providerLabel: string;
  readonly confirm: UsePasswordConfirmResult;
};

/**
 * Unlinks a user from SSO while keeping them active locally (D4).
 *
 * @param props - See {@link UnlinkSsoModalProps}.
 * @returns The dialog.
 */
export function UnlinkSsoModal(props: UnlinkSsoModalProps) {
  const { t } = useTranslation();
  const { isOpen, user, providerLabel, confirm, onClose } = props;
  const queryClient = useQueryClient();
  const hasHybridPassword = user.signIn?.source === 'both';

  const [oneTimePassword, setOneTimePassword] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Clears generated secret and closes. */
  const handleClose = (): void => {
    setOneTimePassword(null);
    setError(null);
    onClose();
  };

  /** Executes `unlinkUserSso` behind owner password confirmation. */
  const handleUnlink = (): void => {
    setError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          const response = await unlinkUserSso(
            user.id,
            confirmPassword === undefined ? {} : { confirmPassword },
          );

          await invalidatePeopleQueries(queryClient, user.id);

          if (response.oneTimePassword !== undefined) {
            setOneTimePassword(response.oneTimePassword);

            return;
          }

          toast.success({
            title: t('people.unlink.doneTitle', 'Account unlinked'),
            message: t(
              'people.unlink.doneHybridDetail',
              '{{name}} keeps their existing local password.',
              { name: user.displayName },
            ),
          });
          handleClose();
        },
        {
          title: t('people.unlink.confirmTitle', 'Unlink from {{provider}}', {
            provider: providerLabel,
          }),
          description: t(
            'people.unlink.confirmDesc',
            'Enter your owner password to convert @{{username}} into a local account.',
            { username: user.username },
          ),
          confirmLabel: t('people.unlink.submit', 'Convert to local'),
        },
      )
      .catch((failure: unknown) => {
        setError(toMessage(failure));
      });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      closesOnBackdrop={oneTimePassword === null}
      layout="card"
      size="small"
      title={
        oneTimePassword === null
          ? t('people.unlink.title', 'Unlink {{name}} from {{provider}}?', {
              name: user.displayName,
              provider: providerLabel,
            })
          : t('people.unlink.passwordTitle', 'One-time password generated')
      }
      description={t('people.unlink.subtitle', 'Converts @{{username}} to a local Nebula account', {
        username: user.username,
      })}
      lead={
        <ModalMark tone="warning">
          <AppIcon id="unlink-2" size={20} />
        </ModalMark>
      }
      footer={
        oneTimePassword === null ? (
          <ModalActions>
            <Button variant="bare" disabled={confirm.isPending} onClick={handleClose}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button isBusy={confirm.isPending} onClick={handleUnlink}>
              {t('people.unlink.submit', 'Convert to local')}
            </Button>
          </ModalActions>
        ) : (
          <ModalActions
            start={
              <span className="inline-flex items-center gap-1.5 text-caption text-foreground-subtle">
                <AppIcon id="eye-off" size={14} />
                {t('people.resetPassword.shownOnce', 'Shown once')}
              </span>
            }
          >
            <Button onClick={handleClose}>{t('common.done', 'Done')}</Button>
          </ModalActions>
        )
      }
    >
      {oneTimePassword === null ? (
        <div className="flex flex-col gap-3">
          <p className="text-ui-sm text-foreground-muted">
            {t(
              'people.unlink.body',
              'All SSO sessions for {{name}} are revoked immediately, and their profile and role become locally managed. They are not added to Declined.',
              { name: user.displayName },
            )}
          </p>
          {hasHybridPassword ? (
            <Note tone="success">
              {t(
                'people.unlink.keepsHybrid',
                'Keeps existing local password: {{name}} can sign in immediately with their current backup password.',
                { name: user.displayName },
              )}
            </Note>
          ) : (
            <Note tone="warning">
              {t(
                'people.unlink.generatesPw',
                'A unique one-time password will be generated and displayed once after unlinking.',
              )}
            </Note>
          )}
          {error === null ? null : <FormMessage>{error}</FormMessage>}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-ui-sm text-foreground-muted">
            {t(
              'people.unlink.sharePw',
              'Share this one-time password privately with {{name}}. It must be changed on next sign-in and cannot be viewed again.',
              { name: user.displayName },
            )}
          </p>
          <div className="flex items-center gap-2">
            <SecretCode className="grow">{oneTimePassword}</SecretCode>
            <CopyButton value={oneTimePassword} />
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Props accepted by {@link LinkSsoModal}. */
export type LinkSsoModalProps = BaseModalProps & {
  readonly providerLabel: string;
  readonly confirm: UsePasswordConfirmResult;
};

/**
 * Links an existing local user account to a queued or relink SSO identity (D5, D12).
 *
 * @param props - See {@link LinkSsoModalProps}.
 * @returns The dialog.
 */
export function LinkSsoModal(props: LinkSsoModalProps) {
  const { t } = useTranslation();
  const { isOpen, user, providerLabel, confirm, onClose } = props;
  const queryClient = useQueryClient();

  const [selectedIdentityId, setSelectedIdentityId] = useState('');
  const [profileFromDirectory, setProfileFromDirectory] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const approvalsQuery = useQuery({
    queryKey: ['settings', 'sso', 'approvals', 'link-candidates'],
    enabled: isOpen,
    queryFn: signalled(async (signal) => fetchSsoApprovals({ status: 'all', limit: 50 }, signal)),
  });

  const relinkQuery = useQuery({
    queryKey: ['settings', 'sso', 'relink', 'link-candidates'],
    enabled: isOpen,
    queryFn: signalled(fetchSsoRelink),
  });

  const options = [
    ...(relinkQuery.data?.items ?? []).map((item) => ({
      value: item.identityId,
      label: `${item.displayName ?? item.externalUsername ?? item.email ?? item.externalId} (${item.email ?? item.externalUsername ?? item.externalId})`,
    })),
    ...(approvalsQuery.data?.items ?? []).map((item) => ({
      value: item.id,
      label: `${item.displayName ?? item.externalUsername ?? item.email ?? item.externalId} (${item.email ?? item.externalUsername ?? item.externalId})`,
    })),
  ];

  const effectiveId = selectedIdentityId !== '' ? selectedIdentityId : (options[0]?.value ?? '');
  const isReading = isWaiting(approvalsQuery, relinkQuery);
  const readError = approvalsQuery.error ?? relinkQuery.error;

  /** Resets local draft and closes. */
  const handleClose = (): void => {
    setSelectedIdentityId('');
    setProfileFromDirectory(true);
    setError(null);
    onClose();
  };

  /** Executes `linkUserSso` behind owner password confirmation. */
  const handleLink = (): void => {
    if (effectiveId === '') {
      return;
    }

    setError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          await linkUserSso(user.id, {
            identityId: effectiveId,
            profileFromDirectory,
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          });
          await invalidatePeopleQueries(queryClient, user.id);
          toast.success({
            title: t('people.link.doneTitle', 'Account linked'),
            message: t(
              'people.link.doneDetail',
              '@{{username}} can now sign in with {{provider}}.',
              { username: user.username, provider: providerLabel },
            ),
          });
          handleClose();
        },
        {
          title: t('people.link.confirmTitle', 'Link to {{provider}}', {
            provider: providerLabel,
          }),
          description: t(
            'people.link.confirmDesc',
            'Enter your owner password to link @{{username}} to the selected identity.',
            { username: user.username },
          ),
          confirmLabel: t('people.link.submit', 'Link account'),
        },
      )
      .catch((failure: unknown) => {
        setError(toMessage(failure));
      });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      layout="card"
      size="medium"
      title={t('people.link.title', 'Link {{name}} to {{provider}}', {
        name: user.displayName,
        provider: providerLabel,
      })}
      description={t(
        'people.link.subtitle',
        'Connects local @{{username}} to an awaiting identity in {{provider}}.',
        { username: user.username, provider: providerLabel },
      )}
      lead={
        <ModalMark tone="primary">
          <AppIcon id="link" size={20} />
        </ModalMark>
      }
      footer={
        <ModalActions>
          <Button variant="bare" disabled={confirm.isPending} onClick={handleClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            isBusy={confirm.isPending}
            disabled={effectiveId === '' || isReading}
            onClick={handleLink}
          >
            <AppIcon id="link" size={15} />
            {t('people.link.submit', 'Link account')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-4">
        {isReading ? (
          <Loading />
        ) : options.length === 0 ? (
          // What could not be read may have had one waiting.
          readError === null ? (
            <Note tone="neutral">
              {t(
                'people.link.empty',
                'No unlinked SSO identities are waiting right now. Have the person sign in once with {{provider}} to appear here.',
                { provider: providerLabel },
              )}
            </Note>
          ) : null
        ) : (
          <>
            <SelectField
              label={t('people.link.identityLabel', 'Identity in {{provider}}', {
                provider: providerLabel,
              })}
              value={effectiveId}
              options={options}
              onChange={setSelectedIdentityId}
            />

            <div className="flex items-center justify-between gap-4 rounded-inner border border-border px-4 py-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-ui-sm font-medium text-foreground">
                  {t('people.link.syncProfile', 'Sync name and email from {{provider}}', {
                    provider: providerLabel,
                  })}
                </span>
                <span className="text-caption text-foreground-subtle">
                  {t(
                    'people.link.syncProfileHint',
                    'Turn off to keep the local display name and email stored in Nebula.',
                  )}
                </span>
              </div>
              <Switch
                label={t('people.link.syncProfile', 'Sync name and email from {{provider}}', {
                  provider: providerLabel,
                })}
                isOn={profileFromDirectory}
                onChange={setProfileFromDirectory}
              />
            </div>

            <Note tone="accent">
              {t(
                'people.link.note',
                'All dashboards, automations, and history stay intact. Local backup password access follows the house hybrid policy.',
              )}
            </Note>
          </>
        )}

        {readError === null ? null : <FormMessage>{toMessage(readError)}</FormMessage>}
        {error === null ? null : <FormMessage>{error}</FormMessage>}
      </div>
    </Modal>
  );
}

/** Props accepted by {@link TransferAutomationsModal}. */
export type TransferAutomationsModalProps = BaseModalProps & {
  readonly candidates: CandidatesQuery;
  readonly scope: 'paused' | 'all';
  readonly automationCount: number;
};

/**
 * Transfers paused or all automations created by one user to another active resident.
 *
 * @param props - See {@link TransferAutomationsModalProps}.
 * @returns The dialog.
 */
export function TransferAutomationsModal(props: TransferAutomationsModalProps) {
  const { t } = useTranslation();
  const { isOpen, user, candidates, scope, automationCount, onClose } = props;
  const queryClient = useQueryClient();

  const [targetUserId, setTargetUserId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const eligible = (candidates.data ?? []).filter(
    (entry) => entry.id !== user.id && entry.isActive && entry.role !== 'service',
  );
  const effectiveTarget =
    targetUserId !== '' && eligible.some((entry) => entry.id === targetUserId)
      ? targetUserId
      : (eligible[0]?.id ?? '');

  const transferMutation = useMutation({
    /**
     * Executes the automation ownership transfer.
     *
     * @returns Transfer result summary.
     */
    mutationFn: async () =>
      transferUserAutomations(user.id, {
        targetUserId: effectiveTarget,
        scope,
      }),
    /**
     * Refreshes user detail and lists, shows feedback, and closes.
     *
     * @param result - Transfer result returned by the API.
     */
    onSuccess: async (result) => {
      await invalidatePeopleQueries(queryClient, user.id);
      const recipient = eligible.find((entry) => entry.id === result.targetUserId);

      toast.success({
        title: t('people.transfer.doneTitle', 'Automations transferred'),
        message: t('people.transfer.doneDetail', {
          count: result.transferredCount,
          name: recipient?.displayName ?? t('people.transfer.newOwnerFallback', 'new owner'),
          defaultValue_one: '{{count}} automation moved to {{name}}.',
          defaultValue_other: '{{count}} automations moved to {{name}}.',
        }),
      });
      setError(null);
      onClose();
    },
    /**
     * Reports server refusal inline.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      setError(toMessage(failure));
    },
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      layout="card"
      size="small"
      title={t('people.transfer.title', {
        count: automationCount,
        defaultValue_one: 'Transfer {{count}} automation',
        defaultValue_other: 'Transfer {{count}} automations',
      })}
      description={
        scope === 'paused'
          ? t('people.transfer.subtitlePaused', 'Move paused automations away from {{name}}', {
              name: user.displayName,
            })
          : t('people.transfer.subtitleAll', 'Move ownership away from {{name}}', {
              name: user.displayName,
            })
      }
      lead={
        <ModalMark tone={scope === 'paused' ? 'warning' : 'primary'}>
          <AppIcon id="zap" size={20} />
        </ModalMark>
      }
      footer={
        <ModalActions>
          <Button variant="bare" disabled={transferMutation.isPending} onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            isBusy={transferMutation.isPending}
            disabled={effectiveTarget === ''}
            onClick={() => {
              setError(null);
              transferMutation.mutate();
            }}
          >
            {t('people.transfer.submit', {
              count: automationCount,
              defaultValue_one: 'Transfer {{count}} automation',
              defaultValue_other: 'Transfer {{count}} automations',
            })}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-ui-sm text-foreground-muted">
          {scope === 'paused'
            ? t(
                'people.transfer.bodyPaused',
                'Automations remain paused after transfer so nothing triggers unexpectedly until reviewed.',
              )
            : t(
                'people.transfer.bodyAll',
                'Schedules and triggers stay intact under the new owner.',
              )}
        </p>

        <Loaded query={candidates}>
          {() =>
            eligible.length === 0 ? (
              <Note tone="warning">
                {t('people.transfer.noTargets', 'No other active accounts are available.')}
              </Note>
            ) : (
              <SelectField
                label={t('people.transfer.newOwner', 'New owner')}
                value={effectiveTarget}
                options={eligible.map((entry) => ({
                  value: entry.id,
                  label: `${entry.displayName} (@${entry.username})`,
                }))}
                onChange={setTargetUserId}
              />
            )
          }
        </Loaded>

        {error === null ? null : <FormMessage>{error}</FormMessage>}
      </div>
    </Modal>
  );
}

/** Props accepted by {@link MergeUserModal}. */
export type MergeUserModalProps = BaseModalProps & {
  readonly candidates: CandidatesQuery;
  readonly providerLabel: string;
  readonly confirm: UsePasswordConfirmResult;
  readonly onMerged: (winnerUserId: string) => void;
};

/**
 * Merges two non-owner, non-service user accounts transactionally with resource preview (D12).
 *
 * @param props - See {@link MergeUserModalProps}.
 * @returns The dialog.
 */
export function MergeUserModal(props: MergeUserModalProps) {
  const { t } = useTranslation();
  const { isOpen, user, candidates, providerLabel, confirm, onClose, onMerged } = props;
  const queryClient = useQueryClient();

  const [otherUserId, setOtherUserId] = useState('');
  const [keepCurrent, setKeepCurrent] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const eligible = (candidates.data ?? []).filter(
    (entry) => entry.id !== user.id && entry.role !== 'owner' && entry.role !== 'service',
  );
  const effectiveOther =
    eligible.find((entry) => entry.id === otherUserId) ?? eligible[0] ?? undefined;

  // Map the chosen pair into the API's `ssoUserId` / `localUserId` contract fields.
  const currentIsSso = isSsoUser(user);
  const otherIsSso = effectiveOther !== undefined && isSsoUser(effectiveOther);
  const ssoUserId = !currentIsSso && otherIsSso ? effectiveOther.id : user.id;
  const localUserId =
    effectiveOther === undefined ? '' : ssoUserId === user.id ? effectiveOther.id : user.id;
  const winnerUserId =
    effectiveOther === undefined ? user.id : keepCurrent ? user.id : effectiveOther.id;
  const winner: 'sso' | 'local' = winnerUserId === ssoUserId ? 'sso' : 'local';

  const previewQuery = useQuery({
    queryKey: ['settings', 'users', 'merge-preview', ssoUserId, localUserId, winner],
    enabled: isOpen && effectiveOther !== undefined,
    queryFn: signalled(async () =>
      previewUserMerge({
        ssoUserId,
        localUserId,
        winner,
      }),
    ),
  });

  const preview = previewQuery.data;
  const loserSummary =
    preview === undefined ? undefined : winner === 'sso' ? preview.localUser : preview.ssoUser;
  const winnerSummary =
    preview === undefined ? undefined : winner === 'sso' ? preview.ssoUser : preview.localUser;

  /** Resets selections and closes. */
  const handleClose = (): void => {
    setOtherUserId('');
    setKeepCurrent(true);
    setError(null);
    onClose();
  };

  /** Executes `mergeUsers` behind owner password confirmation. */
  const handleMerge = (): void => {
    if (effectiveOther === undefined) {
      return;
    }

    setError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          const result = await mergeUsers({
            ssoUserId,
            localUserId,
            winner,
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          });

          await invalidatePeopleQueries(queryClient, result.winnerUserId);
          toast.success({
            title: t('people.merge.doneTitle', 'Accounts merged'),
            message: t(
              'people.merge.doneDetail',
              'Combined resources now belong to @{{username}}.',
              {
                username: keepCurrent ? user.username : effectiveOther.username,
              },
            ),
          });
          handleClose();
          onMerged(result.winnerUserId);
        },
        {
          title: t('people.merge.confirmTitle', 'Confirm account merge'),
          description: t(
            'people.merge.confirmDesc',
            'Merging is irreversible. Enter your owner password to continue.',
          ),
          confirmLabel: t('people.merge.submit', 'Merge accounts'),
        },
      )
      .catch((failure: unknown) => {
        setError(toMessage(failure));
      });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      layout="card"
      size="large"
      title={t('people.merge.title', 'Merge two accounts')}
      description={
        effectiveOther === undefined
          ? t('people.merge.subtitleNone', 'Combine two accounts into one.')
          : t('people.merge.subtitle', 'Combine @{{first}} with @{{second}}', {
              first: user.username,
              second: effectiveOther.username,
            })
      }
      lead={
        <ModalMark tone="warning">
          <AppIcon id="git-merge" size={20} />
        </ModalMark>
      }
      footer={
        <ModalActions
          start={
            <span className="inline-flex items-center gap-1.5 text-caption text-danger">
              <AppIcon id="triangle-alert" size={14} />
              {t('people.merge.irreversible', 'Irreversible - asks owner password')}
            </span>
          }
        >
          <Button variant="bare" disabled={confirm.isPending} onClick={handleClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            variant="danger"
            isBusy={confirm.isPending}
            disabled={
              effectiveOther === undefined || previewQuery.isPending || previewQuery.isError
            }
            onClick={handleMerge}
          >
            {t('people.merge.submit', 'Merge accounts')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-4">
        <Loaded query={candidates}>
          {() =>
            eligible.length === 0 ? (
              <Note tone="neutral">
                {t('people.merge.noCandidates', 'No other eligible accounts exist to merge with.')}
              </Note>
            ) : (
              <>
                <SelectField
                  label={t('people.merge.otherAccount', 'Merge with account')}
                  value={effectiveOther?.id ?? ''}
                  options={eligible.map((entry) => ({
                    value: entry.id,
                    label: `${entry.displayName} (@${entry.username})`,
                  }))}
                  onChange={(nextId) => {
                    setOtherUserId(nextId);
                    setError(null);
                  }}
                />

                {effectiveOther === undefined ? null : (
                  <div className="flex flex-col gap-2">
                    <span className="text-caption font-medium text-foreground-muted">
                      {t(
                        'people.merge.winnerLabel',
                        'Keep profile, 2FA, and per-user permissions from',
                      )}
                    </span>
                    <ChoiceCards label={t('people.merge.winnerChoice', 'Account to keep')}>
                      <ChoiceCard
                        isChosen={keepCurrent}
                        onSelect={() => {
                          setKeepCurrent(true);
                        }}
                      >
                        <Avatar
                          displayName={user.displayName}
                          tone="auto"
                          toneSeed={user.id}
                          isDecorative
                        />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="flex flex-wrap items-center gap-2 text-ui font-medium text-foreground">
                            <span>
                              {t('people.merge.keepHandle', 'Keep @{{username}}', {
                                username: user.username,
                              })}
                            </span>
                            <Badge tone={currentIsSso ? 'accent' : 'neutral'} size="small">
                              {currentIsSso ? providerLabel : t('people.merge.localBadge', 'Local')}
                            </Badge>
                          </span>
                          <span className="truncate text-caption text-foreground-subtle">
                            {user.displayName}
                            {' - '}
                            {user.email ?? t('people.approvals.noEmail', 'No email')}
                            {' - '}
                            {roleName(user.role)}
                          </span>
                        </span>
                      </ChoiceCard>

                      <ChoiceCard
                        isChosen={!keepCurrent}
                        onSelect={() => {
                          setKeepCurrent(false);
                        }}
                      >
                        <Avatar
                          displayName={effectiveOther.displayName}
                          tone="auto"
                          toneSeed={effectiveOther.id}
                          isDim
                          isDecorative
                        />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="flex flex-wrap items-center gap-2 text-ui font-medium text-foreground">
                            <span>
                              {t('people.merge.keepHandle', 'Keep @{{username}}', {
                                username: effectiveOther.username,
                              })}
                            </span>
                            <Badge tone={otherIsSso ? 'accent' : 'neutral'} size="small">
                              {otherIsSso ? providerLabel : t('people.merge.localBadge', 'Local')}
                            </Badge>
                          </span>
                          <span className="truncate text-caption text-foreground-subtle">
                            {effectiveOther.displayName}
                            {' - '}
                            {effectiveOther.email ?? t('people.approvals.noEmail', 'No email')}
                            {' - '}
                            {roleName(effectiveOther.role)}
                          </span>
                        </span>
                      </ChoiceCard>
                    </ChoiceCards>
                  </div>
                )}

                {previewQuery.isPending ? (
                  <Loading
                    size="line"
                    label={t('people.merge.loadingPreview', 'Calculating moved resources...')}
                  />
                ) : previewQuery.isError ? (
                  <FormMessage>{toMessage(previewQuery.error)}</FormMessage>
                ) : preview === undefined ? null : (
                  <Card className="flex flex-col gap-2 bg-surface-raised p-4">
                    <span className="font-mono text-label tracking-wider text-foreground-subtle uppercase">
                      {t('people.merge.afterHeading', 'After merging')}
                    </span>
                    <ul className="list-disc space-y-1.5 pl-5 text-ui-sm text-foreground-muted">
                      <li>
                        {t(
                          'people.merge.summaryWinner',
                          'One account survives: @{{winner}} ({{name}}).',
                          {
                            winner: winnerSummary?.username ?? '',
                            name: winnerSummary?.displayName ?? '',
                          },
                        )}
                      </li>
                      <li>
                        {t(
                          'people.merge.summaryResources',
                          'Moves from @{{loser}}: {{automations}} automations, {{calendars}} calendars, {{dashboards}} dashboards, {{accessTokens}} access tokens, {{firewallRules}} firewall rules, {{scenes}} scenes, {{aliases}} aliases.',
                          {
                            loser: loserSummary?.username ?? '',
                            automations: preview.loserResources.automations,
                            calendars: preview.loserResources.calendars,
                            dashboards: preview.loserResources.dashboards,
                            accessTokens: preview.loserResources.accessTokens,
                            firewallRules: preview.loserResources.firewallRules,
                            scenes: preview.loserResources.scenes,
                            aliases: preview.loserResources.aliases,
                          },
                        )}
                      </li>
                      <li>
                        {t(
                          'people.merge.summaryPermissions',
                          'Per-user permissions and 2FA come strictly from @{{winner}}.',
                          { winner: winnerSummary?.username ?? '' },
                        )}
                      </li>
                      <li>
                        {t(
                          'people.merge.summaryAudit',
                          '@{{loser}} is soft-deleted and signed out; audit history stays untouched.',
                          { loser: loserSummary?.username ?? '' },
                        )}
                      </li>
                    </ul>
                  </Card>
                )}
              </>
            )
          }
        </Loaded>

        {error === null ? null : <FormMessage>{error}</FormMessage>}
      </div>
    </Modal>
  );
}
