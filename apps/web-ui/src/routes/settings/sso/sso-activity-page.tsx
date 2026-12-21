/**
 * Settings > People > SSO > Activity (`/settings/people/sso/activity`).
 *
 * Displays the 72-bar 24-hour reachability strip (`UptimeStrip size="full"`), outage status,
 * `ToggleChip` log filters (`Everything` / `Problems` / `Accounts`), cursor-paginated activity
 * entries with `Load more`, and a manual `Sync now` button.
 */
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { SsoActivityFilter, SsoActivitySeverity } from '@nebulahome/contracts';
import { AppIcon, Button, Card, cn, Note, Pill, ToggleChip, toast } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { signalled } from '@/lib/signalled';
import { SettingsPage, SettingsSection } from '@/routes/settings/settings-ui';
import { formatShortTime } from '@/routes/settings/sso/sso-helpers';
import { UptimeStrip } from '@/routes/settings/sso/uptime-strip';
import { fetchSsoActivity, SETTINGS_QUERY_KEYS, syncSso } from '@/settings/api';

/** Page size requested per cursor fetch. */
const ACTIVITY_PAGE_SIZE = 25;

/** Dot fill class for each activity entry severity. */
const SEVERITY_DOT: Readonly<Record<SsoActivitySeverity, string>> = {
  info: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-danger',
};

/**
 * Renders the SSO Activity & Reachability sub-page.
 *
 * @returns The activity page.
 */
export function SsoActivityPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<SsoActivityFilter>('all');

  const activityQuery = useInfiniteQuery({
    queryKey: [...SETTINGS_QUERY_KEYS.ssoActivity, filter],
    initialPageParam: undefined as string | undefined,
    /**
     * Fetches one cursor-paginated slice of SSO activity.
     *
     * @param context - Query context provided by TanStack Query.
     * @param context.pageParam - Opaque cursor for the requested page.
     * @param context.signal - Abort signal for request cancellation.
     * @returns Activity response page.
     */
    queryFn: ({ pageParam, signal }) =>
      signalled((abortSignal) =>
        fetchSsoActivity(
          {
            filter,
            limit: ACTIVITY_PAGE_SIZE,
            ...(pageParam === undefined ? {} : { cursor: pageParam }),
          },
          abortSignal,
        ),
      )({ signal }),
    /**
     * Extracts the cursor for the next activity page.
     *
     * @param lastPage - Previous response page.
     * @returns Next cursor token, when available.
     */
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });

  const syncMutation = useMutation({
    mutationFn: syncSso,
    /** Refreshes cached activity and overview data after a manual check. */
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.ssoActivity }),
        queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso }),
      ]);
      toast.success({
        title: t('settings.sso.sync.done', 'Sync complete'),
        message: t('settings.sso.sync.doneDetail', 'Provider reachability and accounts checked.'),
      });
    },
    /**
     * Reports a failed manual sync attempt.
     *
     * @param failure - Error thrown by the API client.
     */
    onError: (failure: unknown) => {
      toast.error({
        title: t('settings.sso.sync.failed', 'Check failed'),
        message: toMessage(failure),
      });
    },
  });

  const firstPage = activityQuery.data?.pages[0];
  const entries = activityQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const buckets = firstPage?.buckets ?? [];
  const uptimePercent = firstPage?.uptimePercent24h ?? null;
  const unreachableSince = firstPage?.unreachableSince ?? null;
  const isOutage = unreachableSince !== null;

  return (
    <SettingsPage
      path="/settings/people/sso"
      sub={{
        title: t('settings.sso.nav.activity', 'Activity'),
        description: t(
          'settings.sso.activity.pageDesc',
          'Reachability probes and sanitized sync log for your identity provider.',
        ),
      }}
      actions={
        <Button
          variant="ghost"
          size="compact"
          isBusy={syncMutation.isPending}
          onClick={() => {
            syncMutation.mutate();
          }}
        >
          <AppIcon id="refresh-cw" size={14} />
          {t('settings.sso.overview.syncNow', 'Sync now')}
        </Button>
      }
    >
      <SettingsSection
        label={t('settings.sso.activity.reachabilityHeading', 'Reachability - last 24 hours')}
        action={
          <span className="text-caption text-foreground-subtle tabular">
            {isOutage
              ? t('settings.sso.status.unreachable', 'Unreachable')
              : uptimePercent === null
                ? t('settings.sso.activity.noUptime', 'Collecting reachability samples')
                : t('settings.sso.activity.uptimeValue', '{{percent}}% uptime', {
                    percent: uptimePercent.toFixed(1),
                  })}
          </span>
        }
        isBare
      >
        <Card edge="lit" className="flex flex-col gap-3.5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-ui font-medium text-foreground">
              {isOutage
                ? t(
                    'settings.sso.activity.outageHeadline',
                    'Provider stopped answering at {{time}} - SSO and hybrid logins are blocked.',
                    { time: formatShortTime(unreachableSince, i18n.language) },
                  )
                : t(
                    'settings.sso.activity.healthyHeadline',
                    'Nebula checks reachability every minute across 20-minute buckets.',
                  )}
            </span>
            <Pill tone={isOutage ? 'danger' : 'success'} size="small">
              {isOutage
                ? t('settings.sso.activity.outagePill', 'Outage active')
                : t('settings.sso.activity.probePill', '1 min probes')}
            </Pill>
          </div>

          <UptimeStrip buckets={buckets} size="full" />

          <div className="flex items-center justify-between font-mono text-micro text-foreground-subtle">
            <span>{t('settings.sso.activity.axis24', '24h ago')}</span>
            <span>{t('settings.sso.activity.axis18', '18h')}</span>
            <span>{t('settings.sso.activity.axis12', '12h')}</span>
            <span>{t('settings.sso.activity.axis6', '6h')}</span>
            <span>{t('settings.sso.activity.axisNow', 'now')}</span>
          </div>

          <p className="text-caption text-foreground-subtle">
            {t(
              'settings.sso.activity.graceHint',
              'Only 5 consecutive failed minutes trigger a sign-out for SSO users.',
            )}
          </p>
        </Card>
      </SettingsSection>

      <SettingsSection
        label={t('settings.sso.activity.logHeading', 'Log')}
        action={
          <div className="flex flex-wrap items-center gap-1">
            <ToggleChip
              isOn={filter === 'all'}
              label={t('settings.sso.activity.filterAll', 'Everything')}
              onToggle={() => {
                setFilter('all');
              }}
            />
            <ToggleChip
              isOn={filter === 'problems'}
              label={t('settings.sso.activity.filterProblems', 'Problems')}
              onToggle={() => {
                setFilter('problems');
              }}
            />
            <ToggleChip
              isOn={filter === 'accounts'}
              label={t('settings.sso.activity.filterAccounts', 'Accounts')}
              onToggle={() => {
                setFilter('accounts');
              }}
            />
          </div>
        }
        isBare
      >
        {activityQuery.isError ? (
          <Note tone="danger">{toMessage(activityQuery.error)}</Note>
        ) : activityQuery.isPending ? (
          <Card className="p-6 text-center text-ui-sm text-foreground-subtle">
            {t('common.loading', 'Loading…')}
          </Card>
        ) : entries.length === 0 ? (
          <Card className="p-6 text-center text-ui-sm text-foreground-subtle">
            {t('settings.sso.activity.empty', 'No activity entries match this filter yet.')}
          </Card>
        ) : (
          <Card edge="lit" padding="row">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-start gap-3 border-t border-border py-3.5 first:border-t-0"
              >
                <span className="w-12 shrink-0 pt-0.5 font-mono text-caption text-foreground-subtle tabular">
                  {formatShortTime(entry.occurredAt, i18n.language)}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 size-2 shrink-0 rounded-full',
                    SEVERITY_DOT[entry.severity],
                  )}
                />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className={cn(
                      'text-ui-sm',
                      entry.severity === 'error' ? 'font-medium text-danger' : 'text-foreground',
                    )}
                  >
                    {entry.summary}
                  </span>
                  <span className="font-mono text-micro text-foreground-subtle">
                    {entry.action}
                    {entry.targetUsername === null ? '' : ` - @${entry.targetUsername}`}
                  </span>
                </div>
              </div>
            ))}
            {activityQuery.hasNextPage ? (
              <div className="flex justify-center border-t border-border py-3">
                <Button
                  variant="ghost"
                  size="compact"
                  isBusy={activityQuery.isFetchingNextPage}
                  onClick={() => {
                    void activityQuery.fetchNextPage();
                  }}
                >
                  {t('settings.sso.activity.loadMore', 'Load more')}
                </Button>
              </div>
            ) : null}
          </Card>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
