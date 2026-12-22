/**
 * Inline warning banner shown on Users when previously linked accounts await relinking after a
 * provider switch (D6).
 *
 * Displays suggested matches with checkboxes, a profile-source toggle (`provider` vs `Local`),
 * unmatched notices, and a single owner-password-protected bulk `Link N accounts` action.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  Badge,
  Button,
  CheckMark,
  cn,
  FormMessage,
  IconWell,
  Loading,
  Pill,
  Segmented,
  toast,
} from '@nebulahome/ui';

import { Avatar } from '@/components/avatar';
import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { invalidatePeopleQueries } from '@/routes/settings/people/people-helpers';
import { HeroCard } from '@/routes/settings/settings-ui';
import {
  PasswordConfirmModal,
  usePasswordConfirm,
} from '@/routes/settings/sso/password-confirm-modal';
import { applySsoRelink, fetchSsoRelink, SETTINGS_QUERY_KEYS } from '@/settings/api';

/** Props accepted by {@link RelinkBanner}. */
export type RelinkBannerProps = {
  /** Active provider display label shown in headings and buttons. */
  readonly providerLabel: string;
};

/**
 * Renders the post-switch relink banner on `Settings > People > Users`.
 *
 * @param props - See {@link RelinkBannerProps}.
 * @returns The warning banner, or null when no identities await relinking.
 */
export function RelinkBanner(props: RelinkBannerProps) {
  const { t } = useTranslation();
  const { providerLabel } = props;
  const queryClient = useQueryClient();
  const confirm = usePasswordConfirm();

  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [profileWinner, setProfileWinner] = useState<'sso' | 'local'>('sso');
  const [error, setError] = useState<string | null>(null);

  const relinkQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.ssoRelink,
    queryFn: signalled(fetchSsoRelink),
  });

  const items = relinkQuery.data?.items ?? [];
  const total = relinkQuery.data?.total ?? items.length;

  if (relinkQuery.isPending) {
    return (
      <HeroCard
        tone="warning"
        leading={
          <IconWell size={40} tone="warning">
            <AppIcon id="unlink-2" size={19} />
          </IconWell>
        }
        title={
          <Loading
            size="line"
            label={t('people.relink.loading', 'Loading accounts waiting to be relinked…')}
          />
        }
      />
    );
  }

  if (relinkQuery.isError) {
    return <FormMessage>{toMessage(relinkQuery.error)}</FormMessage>;
  }

  if (items.length === 0) {
    return null;
  }

  const matched = items.filter((item) => item.matchedUser !== null);
  const selectedLinks = matched.flatMap((item) => {
    const isChecked = overrides.get(item.identityId) ?? true;

    if (!isChecked || item.matchedUser === null) {
      return [];
    }

    return [{ identityId: item.identityId, userId: item.matchedUser.id }];
  });

  /**
   * Toggles whether a matched candidate will be relinked in the bulk submit.
   *
   * @param identityId - Relink identity identifier.
   */
  const toggleItem = (identityId: string): void => {
    setOverrides((previous) => {
      const next = new Map(previous);
      const current = previous.get(identityId) ?? true;

      next.set(identityId, !current);

      return next;
    });
    setError(null);
  };

  /**
   * Describes how a relink candidate matched its local account.
   *
   * @param matchBy - Match method reported by the API.
   * @returns Localized match reason.
   */
  const matchReason = (matchBy: 'previous_link' | 'email' | 'username' | null): string => {
    if (matchBy === 'previous_link') {
      return t('people.relink.matchPrevious', 'previous link');
    }

    if (matchBy === 'email') {
      return t('people.relink.matchEmail', 'same email');
    }

    return t('people.relink.matchUsername', 'same username');
  };

  /** Commits the selected relinks behind owner password confirmation. */
  const handleRelink = (): void => {
    if (selectedLinks.length === 0) {
      return;
    }

    setError(null);

    void confirm
      .run(
        async (confirmPassword) => {
          await applySsoRelink({
            links: selectedLinks,
            keepProfile: profileWinner === 'sso',
            ...(confirmPassword === undefined ? {} : { confirmPassword }),
          });
          await invalidatePeopleQueries(queryClient);
          setOverrides(new Map());
          toast.success({
            title: t('people.relink.doneTitle', 'Accounts relinked'),
            message: t('people.relink.doneDetail', {
              count: selectedLinks.length,
              provider: providerLabel,
              defaultValue_one: '{{count}} account linked to {{provider}}.',
              defaultValue_other: '{{count}} accounts linked to {{provider}}.',
            }),
          });
        },
        {
          title: t('people.relink.confirmTitle', 'Relink accounts'),
          description: t(
            'people.relink.confirmDesc',
            'Enter your owner password to connect these accounts to {{provider}}.',
            { provider: providerLabel },
          ),
          confirmLabel: t('people.relink.confirmButton', 'Confirm and link'),
        },
      )
      .catch((failure: unknown) => {
        setError(toMessage(failure));
      });
  };

  return (
    <>
      <HeroCard
        tone="warning"
        leading={
          <IconWell size={40} tone="warning">
            <AppIcon id="unlink-2" size={19} />
          </IconWell>
        }
        title={
          <>
            <span>
              {t('people.relink.title', {
                count: total,
                provider: providerLabel,
                defaultValue_one: '{{count}} account needs linking to {{provider}}',
                defaultValue_other: '{{count}} accounts need linking to {{provider}}',
              })}
            </span>
            <Badge tone="warning" size="small">
              {t('people.relink.badge', 'Provider switched')}
            </Badge>
          </>
        }
        subtitle={t(
          'people.relink.subtitle',
          'Until relinked, these accounts cannot sign in with {{provider}}.',
          { provider: providerLabel },
        )}
      >
        <div className="mt-3 overflow-hidden rounded-inner border border-border bg-surface">
          {items.map((item) => {
            const matchedUser = item.matchedUser;
            const displayLabel =
              matchedUser?.displayName ??
              item.displayName ??
              item.externalUsername ??
              item.email ??
              item.externalId;

            if (matchedUser === null) {
              return (
                <div
                  key={item.identityId}
                  className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 opacity-75 first:border-t-0"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <CheckMark state={false} className="opacity-45" />
                    <Avatar
                      displayName={displayLabel}
                      tone="auto"
                      toneSeed={item.identityId}
                      isDim
                      isDecorative
                    />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-ui font-medium text-foreground-muted">
                        {displayLabel}
                      </span>
                      <span className="text-caption text-foreground-subtle">
                        {t(
                          'people.relink.noMatchHint',
                          'No matching local account found. Link manually from their page later.',
                        )}
                      </span>
                    </div>
                  </div>
                  <Pill tone="neutral" size="small">
                    {t('people.relink.noMatch', 'No match')}
                  </Pill>
                </div>
              );
            }

            const isChecked = overrides.get(item.identityId) ?? true;
            const externalHandle = item.externalUsername ?? item.email ?? item.externalId;

            return (
              <div
                key={item.identityId}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 first:border-t-0',
                  isChecked && 'bg-primary/4',
                )}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isChecked}
                  onClick={() => {
                    toggleItem(item.identityId);
                  }}
                  className="flex min-w-0 grow items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <CheckMark state={isChecked} />
                  <Avatar
                    displayName={matchedUser.displayName}
                    tone="auto"
                    toneSeed={matchedUser.id}
                    isDecorative
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-ui font-medium text-foreground">
                      {matchedUser.displayName}
                    </span>
                    <span className="truncate text-caption text-foreground-subtle">
                      <span className="font-mono">{externalHandle}</span>
                      {' · '}
                      {t('people.relink.inProvider', 'in {{provider}}', {
                        provider: providerLabel,
                      })}
                      {' · '}
                      {matchReason(item.matchBy)}
                    </span>
                  </span>
                </button>
                <Pill tone="success" size="small">
                  {t('people.relink.matchFound', 'Match found')}
                </Pill>
              </div>
            );
          })}
        </div>

        <div className="-mx-5 mt-4 -mb-4.5 flex flex-wrap items-center justify-between gap-3 rounded-b-card border-t border-border bg-well px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-ui-sm font-medium text-foreground-muted">
              {t('people.relink.keepProfile', 'Keep profile from:')}
            </span>
            <Segmented
              label={t('people.relink.keepProfileLabel', 'Keep profile from')}
              size="compact"
              value={profileWinner}
              options={[
                { value: 'sso', label: providerLabel },
                { value: 'local', label: t('people.relink.localAccounts', 'Local accounts') },
              ]}
              onChange={setProfileWinner}
            />
          </div>

          <Button
            disabled={selectedLinks.length === 0 || confirm.isPending}
            isBusy={confirm.isPending}
            onClick={handleRelink}
          >
            <AppIcon id="link" size={15} />
            {t('people.relink.linkAction', {
              count: selectedLinks.length,
              defaultValue_one: 'Link {{count}} account',
              defaultValue_other: 'Link {{count}} accounts',
            })}
          </Button>

          {error === null ? null : (
            <div className="w-full">
              <FormMessage>{error}</FormMessage>
            </div>
          )}
        </div>
      </HeroCard>

      <PasswordConfirmModal {...confirm.modalProps} />
    </>
  );
}
