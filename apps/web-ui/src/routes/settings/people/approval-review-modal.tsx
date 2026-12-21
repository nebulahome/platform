/**
 * Focused review and conflict-resolution modal for `Settings > People > Users > Approvals`.
 *
 * Supports sequential `1 / N` cycling across loaded queue items, editable normalized usernames for
 * new accounts, and `ChoiceCards` for conflict resolution (`Link to @user` requiring owner
 * password confirmation per D5, or `Create a separate account` without password re-entry).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoIdentityView } from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  Card,
  ChoiceCard,
  ChoiceCards,
  FormMessage,
  IconButton,
  IconWell,
  Modal,
  ModalActions,
  ModalMark,
  Pill,
  TextField,
  toast,
} from '@nebulahome/ui';

import { Avatar } from '@/components/avatar';
import { toMessage } from '@/lib/error-message';
import { relativeTime } from '@/lib/format-time';
import { roleName } from '@/lib/role-names';
import {
  invalidatePeopleQueries,
  isValidSsoUsername,
  normalizeUsername,
} from '@/routes/settings/people/people-helpers';
import type { UsePasswordConfirmResult } from '@/routes/settings/sso/password-confirm-modal';
import { approveSsoIdentity, declineSsoIdentity } from '@/settings/api';

/** Props accepted by {@link ApprovalReviewModal}. */
export type ApprovalReviewModalProps = {
  /** Currently loaded queue rows used for `1 / N` cycling. */
  readonly items: readonly SsoIdentityView[];

  /** Active identity id being reviewed; null closes the modal. */
  readonly activeId: string | null;

  /** Active SSO provider display name. */
  readonly providerLabel: string;

  /** Parent-managed password confirmation helper (rendered once outside this modal). */
  readonly confirm: UsePasswordConfirmResult;

  /** Selects another request id during cycling. */
  readonly onSelectId: (id: string) => void;

  /** Closes the modal. */
  readonly onClose: () => void;
};

/**
 * Renders the focused review modal keyed by the active identity id so local drafts reset cleanly.
 *
 * @param props - See {@link ApprovalReviewModalProps}.
 * @returns The dialog, or null when no item is active.
 */
export function ApprovalReviewModal(props: ApprovalReviewModalProps) {
  const { items, activeId, providerLabel, confirm, onSelectId, onClose } = props;

  if (activeId === null) {
    return null;
  }

  const index = items.findIndex((entry) => entry.id === activeId);
  const item = index >= 0 ? items[index] : undefined;

  if (item === undefined) {
    return null;
  }

  return (
    <ReviewDialogBody
      key={item.id}
      item={item}
      index={index}
      total={items.length}
      items={items}
      providerLabel={providerLabel}
      confirm={confirm}
      onSelectId={onSelectId}
      onClose={onClose}
    />
  );
}

/** Internal props for {@link ReviewDialogBody}. */
type ReviewDialogBodyProps = {
  readonly item: SsoIdentityView;
  readonly index: number;
  readonly total: number;
  readonly items: readonly SsoIdentityView[];
  readonly providerLabel: string;
  readonly confirm: UsePasswordConfirmResult;
  readonly onSelectId: (id: string) => void;
  readonly onClose: () => void;
};

/**
 * Computes the best initial username draft for an incoming SSO identity.
 *
 * @param item - Pending external identity.
 * @returns Normalized username suggestion.
 */
function initialUsernameFor(item: SsoIdentityView): string {
  const candidate =
    item.suggestedUsername ??
    item.externalUsername ??
    item.email?.split('@')[0] ??
    item.displayName ??
    '';

  return normalizeUsername(candidate);
}

/**
 * Renders the body and footer of the approval or conflict resolution dialog.
 *
 * @param props - See {@link ReviewDialogBodyProps}.
 * @returns The modal dialog.
 */
function ReviewDialogBody(props: ReviewDialogBodyProps) {
  const { t } = useTranslation();
  const { item, index, total, items, providerLabel, confirm, onSelectId, onClose } = props;
  const queryClient = useQueryClient();

  const conflictUser = item.conflictUser;
  const isConflict = conflictUser !== null;
  const displayName = item.displayName ?? item.externalUsername ?? item.email ?? item.externalId;
  const firstGroup = item.groups[0] ?? null;
  const assignedRoleLabel =
    item.assignedRole === null
      ? t('people.approvals.defaultRole', 'Default role')
      : roleName(item.assignedRole.key, item.assignedRole.name);

  const [username, setUsername] = useState(() => initialUsernameFor(item));
  const [conflictMode, setConflictMode] = useState<'link' | 'create_new'>('link');
  const [error, setError] = useState<string | null>(null);

  const usernameValid = isValidSsoUsername(username);
  const needsUsername = !isConflict || conflictMode === 'create_new';

  /**
   * Cycles to the previous or next item in the loaded approvals page.
   *
   * @param delta - `-1` for previous, `1` for next.
   */
  const cycle = (delta: -1 | 1): void => {
    if (total <= 1) {
      return;
    }

    const nextIndex = (index + delta + total) % total;
    const nextItem = items[nextIndex];

    if (nextItem !== undefined) {
      onSelectId(nextItem.id);
    }
  };

  /**
   * Advances to another item remaining on the page or closes if this was the last one.
   *
   * @param resolvedId - The identity id just approved or declined.
   */
  const advanceOrClose = (resolvedId: string): void => {
    const remaining = items.filter((entry) => entry.id !== resolvedId);

    if (remaining.length === 0) {
      onClose();

      return;
    }

    const next = remaining[Math.min(index, remaining.length - 1)] ?? remaining[0];

    if (next !== undefined) {
      onSelectId(next.id);
    } else {
      onClose();
    }
  };

  const approveMutation = useMutation({
    /**
     * Approves a ready identity or creates a separate account for a conflict without re-auth (D5).
     *
     * @returns Resolved user view.
     */
    mutationFn: async () =>
      approveSsoIdentity(item.id, {
        username,
        ...(isConflict ? { conflictResolution: 'create_new' as const } : {}),
      }),
    /**
     * Refreshes lists, shows feedback, and moves on to the next waiting item.
     *
     * @param createdUser - The newly created user returned by the API.
     */
    onSuccess: async (createdUser) => {
      await invalidatePeopleQueries(queryClient, createdUser.id);
      toast.success({
        title: t('people.approvals.approvedToast', 'Account approved'),
        message: t(
          'people.approvals.approvedDetail',
          '{{name}} can now sign in as @{{username}}.',
          {
            name: createdUser.displayName,
            username: createdUser.username,
          },
        ),
      });
      advanceOrClose(item.id);
    },
    /**
     * Displays server refusal inline inside the dialog.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      setError(toMessage(failure));
    },
  });

  const declineMutation = useMutation({
    /**
     * Declines the pending request (no password prompt per D5).
     *
     * @returns Completion promise.
     */
    mutationFn: async () => declineSsoIdentity(item.id),
    /** Refreshes lists, shows feedback, and advances or closes. */
    onSuccess: async () => {
      await invalidatePeopleQueries(queryClient);
      toast.success({
        title: t('people.approvals.declinedToast', 'Request declined'),
        message: t('people.approvals.declinedDetail', '{{name}} was moved to Declined.', {
          name: displayName,
        }),
      });
      advanceOrClose(item.id);
    },
    /**
     * Displays server refusal inline inside the dialog.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      setError(toMessage(failure));
    },
  });

  /** Submits the active approval or conflict resolution action. */
  const handleConfirm = (): void => {
    setError(null);

    if (isConflict && conflictMode === 'link') {
      void confirm
        .run(
          async (confirmPassword) => {
            const linkedUser = await approveSsoIdentity(item.id, {
              conflictResolution: 'link',
              linkUserId: conflictUser.id,
              ...(confirmPassword === undefined ? {} : { confirmPassword }),
            });

            await invalidatePeopleQueries(queryClient, linkedUser.id);
            toast.success({
              title: t('people.approvals.linkedToast', 'Account linked'),
              message: t(
                'people.approvals.linkedDetail',
                '@{{username}} can now sign in with {{provider}}.',
                { username: linkedUser.username, provider: providerLabel },
              ),
            });
            advanceOrClose(item.id);
          },
          {
            title: t('people.approvals.linkConfirmTitle', 'Link existing account'),
            description: t(
              'people.approvals.linkConfirmDesc',
              'Enter your owner password to link this identity to @{{username}}.',
              { username: conflictUser.username },
            ),
            confirmLabel: t('people.approvals.confirmLink', 'Confirm and link'),
          },
        )
        .catch((failure: unknown) => {
          setError(toMessage(failure));
        });

      return;
    }

    if (!usernameValid) {
      setError(
        t(
          'people.approvals.usernameInvalid',
          'Use 2-32 lowercase letters, digits, dot, dash, or underscore.',
        ),
      );

      return;
    }

    approveMutation.mutate();
  };

  const isBusy = approveMutation.isPending || declineMutation.isPending || confirm.isPending;

  const title = isConflict
    ? conflictUser.matchedBy === 'username'
      ? t('people.approvals.conflictUsernameTitle', 'Resolve username conflict')
      : t('people.approvals.conflictEmailTitle', 'Resolve email match')
    : t('people.approvals.approveTitle', 'Approve sign-in request');

  return (
    <Modal
      isOpen
      onClose={onClose}
      layout="card"
      size={isConflict ? 'large' : 'medium'}
      title={title}
      description={t('people.approvals.modalSubtitle', '{{name}} · {{provider}} · {{when}}', {
        name: displayName,
        provider: providerLabel,
        when: relativeTime(item.createdAt),
      })}
      lead={
        <ModalMark tone={isConflict ? 'warning' : 'primary'}>
          <AppIcon id={isConflict ? 'link' : 'user-round-check'} size={20} />
        </ModalMark>
      }
      trail={
        total > 1 ? (
          <div className="flex items-center gap-1">
            <span className="mr-1 font-mono text-caption text-foreground-subtle tabular">
              {`${String(index + 1)} / ${String(total)}`}
            </span>
            <IconButton
              size="small"
              label={t('people.approvals.prevRequest', 'Previous request')}
              onClick={() => {
                cycle(-1);
              }}
            >
              <AppIcon id="chevron-left" size={16} />
            </IconButton>
            <IconButton
              size="small"
              label={t('people.approvals.nextRequest', 'Next request')}
              onClick={() => {
                cycle(1);
              }}
            >
              <AppIcon id="chevron-right" size={16} />
            </IconButton>
          </div>
        ) : undefined
      }
      footer={
        <ModalActions
          start={
            <Button
              variant="danger"
              size="compact"
              disabled={isBusy}
              isBusy={declineMutation.isPending}
              onClick={() => {
                setError(null);
                declineMutation.mutate();
              }}
            >
              {t('people.approvals.decline', 'Decline')}
            </Button>
          }
        >
          <Button variant="bare" disabled={isBusy} onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            isBusy={approveMutation.isPending || confirm.isPending}
            disabled={isBusy || (needsUsername && !usernameValid)}
            onClick={handleConfirm}
          >
            <AppIcon id={isConflict && conflictMode === 'link' ? 'link' : 'check'} size={15} />
            {isConflict
              ? conflictMode === 'link'
                ? t('people.approvals.linkAccounts', 'Link accounts')
                : t('people.approvals.createAccount', 'Create account')
              : t('people.approvals.approveCreate', 'Approve and create')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-4">
        {isConflict ? (
          <>
            <Card className="divide-y divide-border bg-surface-raised">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <IconWell size={32} tone="primary">
                    <AppIcon id="shield-check" size={16} />
                  </IconWell>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-ui font-medium text-foreground">
                      {displayName}
                    </span>
                    <span className="truncate text-caption text-foreground-subtle">
                      {item.email ?? item.externalUsername ?? item.externalId}
                      {' · '}
                      {providerLabel}
                    </span>
                  </div>
                </div>
                <Badge tone="accent" size="small">
                  {t('people.approvals.incoming', 'Incoming')}
                </Badge>
              </div>

              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    displayName={conflictUser.displayName}
                    tone="auto"
                    toneSeed={conflictUser.id}
                    isDecorative
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-ui font-medium text-foreground">
                      {conflictUser.displayName}{' '}
                      <span className="font-mono text-caption font-normal text-foreground-subtle">
                        @{conflictUser.username}
                      </span>
                    </span>
                    <span className="truncate text-caption text-foreground-subtle">
                      {conflictUser.email ?? t('people.approvals.noEmail', 'No email')}
                      {' · '}
                      {roleName(conflictUser.role)}
                    </span>
                  </div>
                </div>
                <Badge tone="neutral" size="small">
                  {t('people.approvals.local', 'Local')}
                </Badge>
              </div>
            </Card>

            <ChoiceCards label={t('people.approvals.conflictChoice', 'Conflict resolution')}>
              <ChoiceCard
                isChosen={conflictMode === 'link'}
                onSelect={() => {
                  setConflictMode('link');
                  setError(null);
                }}
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-ui font-medium text-foreground">
                    {t('people.approvals.linkToUser', 'Link to @{{username}}', {
                      username: conflictUser.username,
                    })}
                  </span>
                  <span className="text-caption text-foreground-subtle">
                    {t(
                      'people.approvals.linkToUserNote',
                      'Same person: keeps everything in @{{username}} and enables {{provider}} sign-in. Requires your owner password.',
                      { username: conflictUser.username, provider: providerLabel },
                    )}
                  </span>
                </span>
              </ChoiceCard>

              <ChoiceCard
                isChosen={conflictMode === 'create_new'}
                onSelect={() => {
                  setConflictMode('create_new');
                  setError(null);
                }}
                extra={
                  <TextField
                    label={t('people.approvals.newUsername', 'Username')}
                    value={username}
                    className="font-mono"
                    hint={t(
                      'people.approvals.usernameHint',
                      'Lowercase letters, digits, dot, dash, or underscore. Fixed once created.',
                    )}
                    onChange={(event) => {
                      setUsername(normalizeUsername(event.target.value));
                      setError(null);
                    }}
                  />
                }
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-ui font-medium text-foreground">
                    {t('people.approvals.createSeparate', 'Create as new separate account')}
                  </span>
                  <span className="text-caption text-foreground-subtle">
                    {t(
                      'people.approvals.createSeparateNote',
                      'Different person: creates a brand-new account alongside @{{username}}.',
                      { username: conflictUser.username },
                    )}
                  </span>
                </span>
              </ChoiceCard>
            </ChoiceCards>
          </>
        ) : (
          <>
            <Card className="flex items-center justify-between gap-3 bg-surface-raised px-4 py-3.5">
              <div className="flex min-w-0 items-center gap-3.5">
                <Avatar displayName={displayName} tone="auto" toneSeed={item.id} isDecorative />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-ui font-medium text-foreground">
                    {displayName}
                  </span>
                  <span className="truncate text-caption text-foreground-subtle">
                    {item.email ?? item.externalUsername ?? item.externalId}
                  </span>
                </div>
              </div>
              <Badge tone="accent" size="small">
                {providerLabel}
              </Badge>
            </Card>

            <TextField
              label={t('people.approvals.nebulaUsername', 'Nebula username')}
              value={username}
              className="font-mono"
              hint={t(
                'people.approvals.usernameHint',
                'Lowercase letters, digits, dot, dash, or underscore. Fixed once created.',
              )}
              onChange={(event) => {
                setUsername(normalizeUsername(event.target.value));
                setError(null);
              }}
              required
            />

            <Card className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-ui font-medium text-foreground">
                  {t('settings.people.role', 'Role')}
                </span>
                <span className="flex flex-wrap items-center gap-1.5 text-caption text-foreground-subtle">
                  {firstGroup === null ? (
                    t('people.approvals.noGroupFallback', 'No mapped group; uses default role')
                  ) : (
                    <>
                      <span>{t('people.approvals.fromGroup', 'From group')}</span>
                      <span className="inline-flex h-5.5 items-center rounded-chip border border-border bg-surface-raised px-2 font-mono text-caption text-foreground">
                        {firstGroup}
                      </span>
                    </>
                  )}
                </span>
              </div>
              <Pill tone="neutral" size="small">
                <AppIcon id="lock" size={11} />
                {assignedRoleLabel}
              </Pill>
            </Card>
          </>
        )}

        {error === null ? null : <FormMessage>{error}</FormMessage>}
      </div>
    </Modal>
  );
}
