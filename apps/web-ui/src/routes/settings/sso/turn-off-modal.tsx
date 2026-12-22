/**
 * Two-step modal for turning SSO off and converting selected linked accounts to local accounts.
 *
 * Step 1 loads `fetchSsoTurnOffPreview` so the owner sees each user's conversion outcome
 * (`Keeps hybrid password`, `Keeps LDAP password`, `Gets one-time password`, or `Stays turned
 * off`). Confirming requires owner re-authentication (5-minute grace via {@link usePasswordConfirm}).
 * Step 2 displays any generated one-time passwords exactly once using `SecretCode` + `CopyButton`.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoOneTimePasswordEntry, SsoTurnOffUserPreview } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  CheckMark,
  CopyButton,
  FormMessage,
  Loading,
  Modal,
  ModalActions,
  ModalMark,
  Note,
  Pill,
  toast,
} from '@nebulahome/ui';

import { Avatar } from '@/components/avatar';
import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { SecretCode } from '@/routes/settings/settings-ui';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import { fetchSsoTurnOffPreview, SETTINGS_QUERY_KEYS, turnOffSso } from '@/settings/api';

/** Props accepted by {@link TurnOffSsoModal}. */
export type TurnOffSsoModalProps = {
  readonly isOpen: boolean;
  readonly providerLabel: string;
  readonly onClose: () => void;
};

/**
 * Renders the Turn Off SSO conversion preview and one-time password handoff modal.
 *
 * @param props - See {@link TurnOffSsoModalProps}.
 * @returns The modal dialog pair (conversion dialog + re-auth modal).
 */
export function TurnOffSsoModal(props: TurnOffSsoModalProps) {
  const { t } = useTranslation();
  const { isOpen, providerLabel, onClose } = props;
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const [step, setStep] = useState<'select' | 'passwords'>('select');
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null);
  const [generatedPasswords, setGeneratedPasswords] = useState<SsoOneTimePasswordEntry[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const previewQuery = useQuery({
    queryKey: ['settings', 'sso', 'turn-off-preview'],
    enabled: isOpen && step === 'select',
    queryFn: signalled(fetchSsoTurnOffPreview),
  });

  const users = previewQuery.data?.users ?? [];
  const displayNameById = new Map(users.map((user) => [user.userId, user.displayName]));
  const effectiveSelected = selectedIds ?? new Set(users.map((user) => user.userId));

  /** Resets local state and closes the modal. */
  const handleClose = (): void => {
    setStep('select');
    setSelectedIds(null);
    setGeneratedPasswords([]);
    setSubmitError(null);
    onClose();
  };

  /**
   * Toggles whether a linked user converts to a local account.
   *
   * @param userId - User id to toggle.
   */
  const toggleUser = (userId: string): void => {
    const next = new Set(effectiveSelected);

    if (next.has(userId)) {
      next.delete(userId);
    } else {
      next.add(userId);
    }

    setSelectedIds(next);
  };

  /** Runs `turnOffSso` behind owner password confirmation. */
  const handleTurnOff = (): void => {
    setSubmitError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          const response = await turnOffSso({
            keepUserIds: [...effectiveSelected],
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          });

          // The passwords are in state before anything is read again, so they are shown once.
          if (response.oneTimePasswords.length > 0) {
            setGeneratedPasswords(response.oneTimePasswords);
            setStep('passwords');
          }

          await Promise.all([
            queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso }),
            queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.users }),
          ]);

          if (response.oneTimePasswords.length === 0) {
            toast.success({
              title: t('settings.sso.turnOff.doneToast', 'SSO turned off'),
              message: t(
                'settings.sso.turnOff.doneDetail',
                '{{kept}} account(s) converted to local sign-in.',
                { kept: response.keptUserCount },
              ),
            });
            handleClose();
          }
        },
        {
          title: t('settings.sso.turnOff.confirmTitle', 'Turn off SSO'),
          description: t(
            'settings.sso.turnOff.confirmDescription',
            'Enter your owner password to disable {{provider}} and convert selected accounts.',
            { provider: providerLabel },
          ),
          confirmLabel: t('settings.sso.turnOff.confirmAction', 'Confirm and turn off'),
        },
      )
      .catch((failure: unknown) => {
        setSubmitError(toMessage(failure));
      });
  };

  /**
   * Renders the conversion pill for one user row.
   *
   * @param user - Preview entry.
   * @param isChecked - Whether the owner kept this user active.
   * @returns Status pill describing the conversion path.
   */
  const outcomePill = (user: SsoTurnOffUserPreview, isChecked: boolean) => {
    if (!isChecked) {
      return (
        <Pill tone="neutral" size="small">
          {t('settings.sso.turnOff.staysOff', 'Stays off')}
        </Pill>
      );
    }

    if (user.conversionSource === 'existing_hybrid_password') {
      return (
        <Pill tone="success" size="small">
          {t('settings.sso.turnOff.keepsHybrid', 'Keeps local password')}
        </Pill>
      );
    }

    if (user.conversionSource === 'directory_password') {
      return (
        <Pill tone="success" size="small">
          {t('settings.sso.turnOff.keepsLdap', 'Keeps directory password')}
        </Pill>
      );
    }

    return (
      <Pill tone="warning" size="small">
        {t('settings.sso.turnOff.getsOtp', 'Gets temporary password')}
      </Pill>
    );
  };

  const allPasswordsText = generatedPasswords
    .map((entry) => `${entry.username}: ${entry.password}`)
    .join('\n');

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        size="large"
        layout="card"
        closesOnBackdrop={false}
        title={
          step === 'passwords'
            ? t('settings.sso.turnOff.otpTitle', 'One-time temporary passwords')
            : t('settings.sso.turnOff.title', 'Turn off SSO')
        }
        description={
          step === 'passwords'
            ? t(
                'settings.sso.turnOff.otpSub',
                'Shown only this once · mandatory change on first sign-in',
              )
            : t(
                'settings.sso.turnOff.sub',
                '{{provider}} · choose who converts to a local account',
                {
                  provider: providerLabel,
                },
              )
        }
        lead={
          <ModalMark tone={step === 'passwords' ? 'warning' : 'danger'}>
            <AppIcon id={step === 'passwords' ? 'key-round' : 'power'} size={20} />
          </ModalMark>
        }
        footer={
          <ModalActions>
            {step === 'passwords' ? (
              <>
                <span className="mr-auto flex items-center gap-1.5 text-caption text-warning">
                  <AppIcon id="eye-off" size={14} />
                  {t('settings.sso.turnOff.shownOnce', 'Cannot be shown again after closing')}
                </span>
                <CopyButton
                  value={allPasswordsText}
                  label={t('settings.sso.turnOff.copyAll', 'Copy all')}
                />
                <Button onClick={handleClose}>{t('common.done', 'Done')}</Button>
              </>
            ) : (
              <>
                <span className="mr-auto text-caption text-foreground-subtle">
                  {previewQuery.data === undefined
                    ? null
                    : t(
                        'settings.sso.turnOff.selectedCount',
                        '{{selected}} of {{total}} selected',
                        {
                          selected: effectiveSelected.size,
                          total: users.length,
                        },
                      )}
                </span>
                <Button variant="bare" onClick={handleClose}>
                  {t('common.cancel', 'Cancel')}
                </Button>
                <Button
                  variant="danger"
                  isBusy={confirm.isPending}
                  // Without the list nobody would be converted, and nobody would have said so.
                  disabled={previewQuery.data === undefined}
                  onClick={handleTurnOff}
                >
                  {previewQuery.data === undefined
                    ? t('settings.sso.danger.turnOffTitle', 'Turn off SSO')
                    : t('settings.sso.turnOff.submit', 'Turn off and convert {{count}}', {
                        count: effectiveSelected.size,
                      })}
                </Button>
              </>
            )}
          </ModalActions>
        }
      >
        {step === 'passwords' ? (
          <div className="flex flex-col gap-4">
            <Note tone="warning">
              {t(
                'settings.sso.turnOff.otpWarning',
                'Share each password privately. Nebula does not store plaintext passwords, so closing this window hides them permanently.',
              )}
            </Note>
            <div className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface-raised">
              {generatedPasswords.map((entry) => {
                const displayName = displayNameById.get(entry.userId) ?? entry.username;

                return (
                  <div
                    key={entry.userId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar displayName={displayName} size="small" tone="auto" />
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="flex flex-wrap items-baseline gap-1.5 text-ui font-medium text-foreground">
                          <span>{displayName}</span>
                          <span className="font-mono text-caption font-normal text-foreground-subtle">
                            @{entry.username}
                          </span>
                        </span>
                        <SecretCode className="py-1.5 text-mono-caption">
                          {entry.password}
                        </SecretCode>
                      </div>
                    </div>
                    <CopyButton value={entry.password} />
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-ui-sm text-foreground-subtle">
              {t(
                'settings.sso.turnOff.intro',
                'Selected accounts convert into local Nebula accounts and keep their data. Unselected accounts stay turned off until SSO is re-enabled.',
              )}
            </p>
            {previewQuery.isError ? (
              <FormMessage>{toMessage(previewQuery.error)}</FormMessage>
            ) : previewQuery.isPending ? (
              <Loading />
            ) : users.length === 0 ? (
              <Note tone="neutral">
                {t(
                  'settings.sso.turnOff.noUsers',
                  'No linked SSO accounts need conversion. Turning off SSO takes effect immediately.',
                )}
              </Note>
            ) : (
              <div className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface-raised">
                {users.map((user) => {
                  const isChecked = effectiveSelected.has(user.userId);

                  return (
                    <button
                      key={user.userId}
                      type="button"
                      role="checkbox"
                      aria-checked={isChecked}
                      onClick={() => {
                        toggleUser(user.userId);
                      }}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-high"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <CheckMark state={isChecked} />
                        <Avatar
                          displayName={user.displayName}
                          size="small"
                          tone="auto"
                          isDim={!isChecked}
                        />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-ui font-medium text-foreground">
                            {user.displayName}
                          </span>
                          <span className="truncate font-mono text-caption text-foreground-subtle">
                            @{user.username}
                          </span>
                        </span>
                      </span>
                      {outcomePill(user, isChecked)}
                    </button>
                  );
                })}
              </div>
            )}
            {submitError === null ? null : <FormMessage>{submitError}</FormMessage>}
          </div>
        )}
      </Modal>
      {confirm.modalProps.isOpen ? <PasswordConfirmModal {...confirm.modalProps} /> : null}
    </>
  );
}
