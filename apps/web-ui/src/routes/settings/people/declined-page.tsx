/**
 * Declined SSO identities list (`Settings > People > Users > Declined`).
 *
 * Shows external identities that were rejected from the Approvals queue or deleted from Users so
 * SSO cannot automatically recreate them. Choosing `Allow again` clears the block.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button, Card, FormMessage, Note, toast } from '@nebulahome/ui';

import { Avatar } from '@/components/avatar';
import { toMessage } from '@/lib/error-message';
import { relativeTime } from '@/lib/format-time';
import { signalled } from '@/lib/signalled';
import { invalidatePeopleQueries, providerLabelOf } from '@/routes/settings/people/people-helpers';
import { SettingsPage } from '@/routes/settings/settings-ui';
import {
  allowSsoDeclinedAgain,
  fetchSsoDeclined,
  fetchSsoOverview,
  SETTINGS_QUERY_KEYS,
} from '@/settings/api';

/**
 * Renders the Declined identities management page.
 *
 * @returns The declined page.
 */
export function DeclinedPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    queryFn: signalled(fetchSsoOverview),
  });

  const declinedQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.ssoDeclined,
    queryFn: signalled(fetchSsoDeclined),
  });

  const providerLabel = providerLabelOf(
    overviewQuery.data,
    t('settings.sso.defaultProvider', 'Identity provider'),
  );
  const items = declinedQuery.data?.items ?? [];

  const allowMutation = useMutation({
    /**
     * Clears an identity's declined block so it can queue for approval again.
     *
     * @param identityId - Declined external identity id.
     */
    mutationFn: async (identityId: string) => {
      setPendingId(identityId);
      setError(null);
      await allowSsoDeclinedAgain(identityId);
    },
    /** Refreshes declined list and overview counts after unblocking. */
    onSuccess: async () => {
      await invalidatePeopleQueries(queryClient);
      toast.success({
        title: t('people.declined.allowedToast', 'Identity allowed again'),
        message: t(
          'people.declined.allowedDetail',
          'They can request access on their next sign-in.',
        ),
      });
    },
    /**
     * Shows refusal inline above the card.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      setError(toMessage(failure));
    },
    /** Clears per-row busy indicator. */
    onSettled: () => {
      setPendingId(null);
    },
  });

  return (
    <SettingsPage
      path="/settings/people/users"
      sub={{
        icon: 'user-x',
        title: t('people.declined.title', 'Declined'),
        description: t(
          'people.declined.subtitle',
          'People turned away or deleted here so SSO cannot recreate their account.',
        ),
      }}
    >
      <Note tone="accent">
        <span className="flex flex-col gap-0.5">
          <strong className="font-medium text-foreground">
            {t('people.declined.noteTitle', 'Blocked from automatic provisioning')}
          </strong>
          <span>
            {t(
              'people.declined.note',
              'Even if {{provider}} lets them authenticate, Nebula refuses access. Choosing Allow again clears the block so they can queue for approval next time.',
              { provider: providerLabel },
            )}
          </span>
        </span>
      </Note>

      {error === null ? null : <FormMessage>{error}</FormMessage>}

      {declinedQuery.isPending ? (
        <p className="py-8 text-center text-ui-sm text-foreground-subtle">
          {t('people.loading', 'Loading…')}
        </p>
      ) : declinedQuery.isError ? (
        <Note tone="danger">{toMessage(declinedQuery.error)}</Note>
      ) : (
        <Card edge="lit" padding="row">
          {items.length === 0 ? (
            <p className="py-6 text-center text-ui-sm text-foreground-subtle">
              {t('people.declined.empty', 'No declined identities.')}
            </p>
          ) : (
            items.map((item) => {
              const displayName =
                item.displayName ?? item.externalUsername ?? item.email ?? item.externalId;
              const reasonLabel =
                item.excludedReason === 'deleted'
                  ? t('people.declined.reasonDeleted', 'Deleted')
                  : t('people.declined.reasonRejected', 'Rejected');

              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3.5 first:border-t-0"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar
                      displayName={displayName}
                      tone="auto"
                      toneSeed={item.id}
                      isDim
                      isDecorative
                    />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-ui font-medium text-foreground-muted">
                        {displayName}
                      </span>
                      <span className="truncate text-caption text-foreground-subtle">
                        {item.email ?? item.externalUsername ?? item.externalId}
                        {' · '}
                        {reasonLabel}
                        {' · '}
                        {relativeTime(item.updatedAt)}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="compact"
                    isBusy={pendingId === item.id}
                    disabled={allowMutation.isPending && pendingId !== item.id}
                    onClick={() => {
                      allowMutation.mutate(item.id);
                    }}
                  >
                    {t('people.declined.allowAgain', 'Allow again')}
                  </Button>
                </div>
              );
            })
          )}
        </Card>
      )}
    </SettingsPage>
  );
}
