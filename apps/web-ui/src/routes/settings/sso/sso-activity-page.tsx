/**
 * Settings > People > SSO > Activity (`/settings/people/sso/activity`).
 *
 * Three cards, newest news last: whether the provider answered over the last 24 hours (a sentence
 * and the 72-slot strip), how many sign-ins went through it on each of the last 7 days, and the
 * log in words, grouped by day, with Everything / Problems / Accounts and Load more.
 */
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import {
  SSO_HEALTH_ACTIVITY_BARS,
  type SsoActivityEntry,
  type SsoActivityFilter,
  type SsoHealthSample,
  type SsoSignInDay,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  buttonFace,
  Card,
  cn,
  Loading,
  Note,
  Segmented,
  toast,
} from '@nebulahome/ui';

import { Loaded } from '@/components/loaded';
import { toMessage } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { signalled } from '@/lib/signalled';
import { SettingsPage, SettingsSection } from '@/routes/settings/settings-ui';
import { describeActivity } from '@/routes/settings/sso/sso-activity-text';
import { formatShortDate, formatShortTime } from '@/routes/settings/sso/sso-helpers';
import { FULL_SLOT_MS, placeBySlot, UptimeStrip } from '@/routes/settings/sso/uptime-strip';
import { fetchSsoActivity, fetchSsoOverview, SETTINGS_QUERY_KEYS, syncSso } from '@/settings/api';

/** Page size requested per cursor fetch. */
const ACTIVITY_PAGE_SIZE = 25;

/** Dot fill class for each kind of log row. */
const DOT = {
  info: 'bg-success',
  waiting: 'bg-warning',
  warning: 'bg-warning',
  error: 'bg-danger',
} as const;

/**
 * Says in one sentence how the provider answered over the strip's 24 hours.
 *
 * @param slots - The strip's slots, oldest first.
 * @param unreachableSince - When the current outage began, or null.
 * @param provider - The provider's name.
 * @param language - The reader's language.
 * @param t - The translator.
 * @returns The sentence.
 */
function answersHeadline(
  slots: readonly (SsoHealthSample | null)[],
  unreachableSince: Date | string | null,
  provider: string,
  language: string,
  t: TFunction,
): string {
  if (unreachableSince !== null) {
    return t(
      'settings.sso.activity.headline.down',
      '{{provider}} stopped answering at {{time}}. People who sign in with it are signed out after 5 minutes.',
      { provider, time: formatShortTime(unreachableSince, language) },
    );
  }

  const firstIndex = slots.findIndex((slot) => slot !== null);
  const first = slots[firstIndex];

  if (first === undefined || first === null) {
    return t(
      'settings.sso.activity.headline.none',
      'Nebula is waiting for the first answers from {{provider}}.',
      { provider },
    );
  }

  const gaps = slots.filter(
    (slot): slot is SsoHealthSample => slot !== null && slot.status !== 'up',
  );
  const lastGap = gaps.at(-1);

  if (lastGap === undefined) {
    return firstIndex === 0
      ? t('settings.sso.activity.headline.allDay', '{{provider}} answered all day.', { provider })
      : t(
          'settings.sso.activity.headline.since',
          '{{provider}} answered every time since {{time}}.',
          {
            provider,
            time: formatShortTime(first.bucketAt, language),
          },
        );
  }

  return gaps.length === 1
    ? t(
        'settings.sso.activity.headline.oneGap',
        '{{provider}} answered all day, apart from one gap at {{time}}.',
        { provider, time: formatShortTime(lastGap.bucketAt, language) },
      )
    : t(
        'settings.sso.activity.headline.gaps',
        '{{provider}} answered all day, apart from {{count}} gaps, the last at {{time}}.',
        { provider, count: gaps.length, time: formatShortTime(lastGap.bucketAt, language) },
      );
}

/**
 * Names the day a log row falls on: today, yesterday or its date.
 *
 * @param value - The row's moment.
 * @param now - The current moment.
 * @param language - The reader's language.
 * @param t - The translator.
 * @returns The day's name.
 */
function dayLabel(value: Date | string, now: Date, language: string, t: TFunction): string {
  const day = new Date(value).toDateString();

  if (day === now.toDateString()) {
    return t('settings.sso.activity.today', 'Today');
  }

  if (day === new Date(now.getTime() - 86_400_000).toDateString()) {
    return t('settings.sso.activity.yesterday', 'Yesterday');
  }

  return formatShortDate(value, language);
}

/** What {@link SignInBars} needs. */
type SignInBarsProps = {
  /** The last 7 days, oldest first. */
  readonly days: readonly SsoSignInDay[];

  /** The reader's language, for the weekday names. */
  readonly language: string;

  /** The sentence the bars picture, read out in their place. */
  readonly label: string;
};

/**
 * Draws one column per day: sign-ins that went through, and refused ones stacked on top, with the
 * day's total over it and its weekday under it.
 *
 * @param props - See {@link SignInBarsProps}.
 * @returns The bars.
 */
function SignInBars(props: SignInBarsProps) {
  const { days, language, label } = props;
  const most = Math.max(1, ...days.map((day) => day.succeeded + day.failed));
  // The day strings are calendar days: read at noon UTC, any zone names the same weekday.
  const weekday = new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' });

  return (
    <div role="img" aria-label={label} className="grid grid-cols-7 gap-2 sm:gap-3">
      {days.map((day, index) => {
        const total = day.succeeded + day.failed;
        const isToday = index === days.length - 1;

        return (
          <div
            key={day.day}
            aria-hidden="true"
            className="flex min-w-0 flex-col items-center gap-1.5"
          >
            <span
              className={cn(
                'text-caption tabular',
                total === 0 ? 'text-foreground-subtle' : 'text-foreground-muted',
              )}
            >
              {total}
            </span>
            <div className="flex h-16 w-full max-w-10 flex-col justify-end overflow-hidden rounded-[3px] bg-foreground/4">
              {total === 0 ? null : (
                <>
                  <span
                    className="block w-full bg-danger/80"
                    /* eslint-disable-next-line react/forbid-dom-props -- a day's height is its
                       count, read from the data. */
                    style={{ height: `${String((day.failed / most) * 100)}%` }}
                  />
                  <span
                    className="block w-full bg-success/70"
                    /* eslint-disable-next-line react/forbid-dom-props -- a day's height is its
                       count, read from the data. */
                    style={{ height: `${String((day.succeeded / most) * 100)}%` }}
                  />
                </>
              )}
            </div>
            <span
              className={cn(
                'text-caption',
                isToday ? 'font-medium text-foreground' : 'text-foreground-subtle',
              )}
            >
              {weekday.format(new Date(`${day.day}T12:00:00Z`))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** What {@link ActivityLine} needs. */
export type ActivityLineProps = {
  /** The entry. */
  readonly entry: SsoActivityEntry;

  /** The provider's name as the house calls it. */
  readonly provider: string;

  /** Whether a rule separates it from the row above. */
  readonly hasRule: boolean;
};

/**
 * One row of the SSO log: its time, a dot for how it went, and what happened in words, with the
 * provider's error under a failure and Review on someone waiting.
 *
 * @param props - See {@link ActivityLineProps}.
 * @returns The row.
 */
export function ActivityLine(props: ActivityLineProps) {
  const { entry, provider, hasRule } = props;
  const { t, i18n } = useTranslation();
  const said = describeActivity(entry, provider, t);
  const dot = said.needsReview === true ? DOT.waiting : DOT[entry.severity];

  return (
    <div
      className={cn('flex items-start gap-3.5 py-3.5', hasRule ? 'border-t border-border' : null)}
    >
      <span className="min-w-11 shrink-0 pt-0.5 font-mono text-caption whitespace-nowrap text-foreground-subtle tabular">
        {formatShortTime(entry.occurredAt, i18n.language)}
      </span>
      <span aria-hidden="true" className={cn('mt-1.5 size-2 shrink-0 rounded-full', dot)} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <span
          className={cn(
            'text-ui-sm leading-relaxed',
            entry.severity === 'error' ? 'text-danger' : 'text-foreground',
          )}
        >
          {said.text}
        </span>
        {said.meta === undefined ? null : (
          <span className="text-caption text-foreground-muted">{said.meta}</span>
        )}
        {said.needsReview === true ? (
          <Link
            to="/settings/people/users/approvals"
            className={buttonFace({ variant: 'soft', size: 'compact' })}
          >
            {t('settings.sso.activity.review', 'Review')}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Renders the SSO Activity sub-page.
 *
 * @returns The activity page.
 */
export function SsoActivityPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<SsoActivityFilter>('all');
  const now = new Date();

  const overviewQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sso,
    queryFn: signalled(fetchSsoOverview),
  });
  const provider =
    overviewQuery.data?.provider?.label ?? t('settings.sso.activity.theProvider', 'The provider');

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
    // The answers and the sign-ins come with the log: narrowing it does not take them away.
    placeholderData: keepPreviousData,
  });

  const syncMutation = useMutation({
    mutationFn: syncSso,
    /** Refreshes cached activity and overview data after a manual check. */
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sso });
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
  const slots = placeBySlot(firstPage?.buckets ?? [], now, FULL_SLOT_MS, SSO_HEALTH_ACTIVITY_BARS);
  const headline = answersHeadline(
    slots,
    firstPage?.unreachableSince ?? null,
    provider,
    i18n.language,
    t,
  );
  const signIns = firstPage?.signIns ?? [];
  const succeeded = signIns.reduce((sum, day) => sum + day.succeeded, 0);
  const failed = signIns.reduce((sum, day) => sum + day.failed, 0);
  const signInsHeadline =
    succeeded + failed === 0
      ? t('settings.sso.activity.signIns.none', 'No one signed in with {{provider}} this week.', {
          provider,
        })
      : t(
          'settings.sso.activity.signIns.total',
          'Sign-ins this week: {{succeeded}} went through, {{failed}} refused.',
          { succeeded, failed },
        );

  /**
   * Draws one log row, with the day's name above the first row of each day.
   *
   * @param entry - The entry.
   * @param index - Its place in the list.
   * @returns The row.
   */
  const renderEntry = (entry: SsoActivityEntry, index: number) => {
    const previous = entries[index - 1];
    const day = dayLabel(entry.occurredAt, now, i18n.language, t);
    const isNewDay =
      previous === undefined || dayLabel(previous.occurredAt, now, i18n.language, t) !== day;

    return (
      <div key={entry.id}>
        {isNewDay ? (
          <div className="border-t border-border pt-3.5 pb-1 text-caption font-medium text-foreground-subtle first:border-t-0">
            {day}
          </div>
        ) : null}
        <ActivityLine entry={entry} provider={provider} hasRule={!isNewDay} />
      </div>
    );
  };

  return (
    <SettingsPage
      path="/settings/people/sso"
      sub={{
        title: t('settings.sso.nav.activity', 'Activity'),
        description: t(
          'settings.sso.activity.pageLine',
          'Whether {{provider}} answers, who signed in, and what it changed here.',
          { provider },
        ),
        icon: 'clock',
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
      {activityQuery.isError && firstPage !== undefined ? (
        <Note tone="danger">{toMessage(activityQuery.error)}</Note>
      ) : null}

      {isWaiting(activityQuery) ? (
        <Loading size="page" />
      ) : (
        <>
          {firstPage === undefined ? null : (
            <>
              <SettingsSection
                label={t('settings.sso.activity.answersHeading', 'Last 24 hours')}
                isBare
              >
                <Card edge="lit" className="flex flex-col gap-3.5 p-5">
                  <span className="text-ui font-medium text-foreground">{headline}</span>
                  <UptimeStrip buckets={firstPage.buckets} size="full" now={now} label={headline} />
                  <div className="flex items-center justify-between text-caption text-foreground-subtle">
                    <span>{t('settings.sso.activity.axis24', '24h ago')}</span>
                    <span>{t('settings.sso.activity.axis18', '18h')}</span>
                    <span>{t('settings.sso.activity.axis12', '12h')}</span>
                    <span>{t('settings.sso.activity.axis6', '6h')}</span>
                    <span>{t('settings.sso.activity.axisNow', 'now')}</span>
                  </div>
                  <p className="text-caption text-foreground-subtle">
                    {t(
                      'settings.sso.activity.askNote',
                      'Nebula asks once a minute. Only 5 minutes in a row without an answer sign people out.',
                    )}
                  </p>
                </Card>
              </SettingsSection>

              <SettingsSection
                label={t('settings.sso.activity.signInsHeading', 'Sign-ins · last 7 days')}
                isBare
              >
                <Card edge="lit" className="flex flex-col gap-4 p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
                    <span className="text-ui font-medium text-foreground">{signInsHeadline}</span>
                    <span className="flex items-center gap-3 text-caption whitespace-nowrap text-foreground-subtle">
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden="true" className="size-2 rounded-full bg-success/70" />
                        {t('settings.sso.activity.signIns.through', 'Went through')}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden="true" className="size-2 rounded-full bg-danger/80" />
                        {t('settings.sso.activity.signIns.refused', 'Refused')}
                      </span>
                    </span>
                  </div>
                  {signIns.length === 0 ? null : (
                    <SignInBars days={signIns} language={i18n.language} label={signInsHeadline} />
                  )}
                </Card>
              </SettingsSection>
            </>
          )}

          <SettingsSection
            label={t('settings.sso.activity.logHeading', 'Log')}
            action={
              <Segmented<SsoActivityFilter>
                size="compact"
                label={t('settings.sso.activity.logHeading', 'Log')}
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: t('settings.sso.activity.filterAll', 'Everything') },
                  {
                    value: 'problems',
                    label: t('settings.sso.activity.filterProblems', 'Problems'),
                  },
                  {
                    value: 'accounts',
                    label: t('settings.sso.activity.filterAccounts', 'Accounts'),
                  },
                ]}
              />
            }
            isBare
          >
            <Loaded query={activityQuery}>
              {() =>
                entries.length === 0 ? (
                  <Card className="p-6 text-center text-ui-sm text-foreground-subtle">
                    {t('settings.sso.activity.empty', 'No activity entries match this filter yet.')}
                  </Card>
                ) : (
                  <Card edge="lit" padding="row">
                    {entries.map(renderEntry)}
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
                )
              }
            </Loaded>
          </SettingsSection>
        </>
      )}
    </SettingsPage>
  );
}
