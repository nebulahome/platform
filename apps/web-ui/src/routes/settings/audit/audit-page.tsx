/**
 * Settings › People › Audit trail: who did what in this house, day by day.
 */
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import {
  AUDIT_ACTOR_SYSTEM,
  AUDIT_ACTOR_UNKNOWN,
  AUDIT_PERIODS,
  AUDIT_VIEWS,
  type AuditPeriod,
  type AuditView,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  IconButton,
  IconWell,
  NoMatches,
  Note,
  SearchField,
  Segmented,
  toast,
  type PickerOption,
} from '@nebulahome/ui';

import {
  AUDIT_QUERY_KEYS,
  downloadAuditCsv,
  fetchAuditActors,
  fetchAuditEntries,
} from '@/audit/api';
import { AUDIT_CODEC, EVERY_ENTRY, isNarrowed } from '@/audit/audit-filters';
import { Avatar } from '@/components/avatar';
import { FilterPicker } from '@/components/filter-picker';
import { defineMessage, text, type Message } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { useDebounced } from '@/lib/use-debounced';
import { useListState } from '@/lib/use-list-state';
import { byDay } from '@/library/device-activity';
import { AuditRow } from '@/routes/settings/audit/audit-row';
import { SettingsPage, SettingsSection } from '@/routes/settings/settings-ui';

/** What each view is called. */
const VIEW_NAMES: Readonly<Record<AuditView, Message>> = {
  all: defineMessage('audit.views.all', 'All'),
  changes: defineMessage('audit.views.changes', 'Changes'),
  signins: defineMessage('audit.views.signins', 'Sign-ins'),
  refused: defineMessage('audit.views.refused', 'Refused'),
};

/** What each period is called. */
const PERIOD_NAMES: Readonly<Record<AuditPeriod, Message>> = {
  today: defineMessage('audit.periods.today', 'Today'),
  '7d': defineMessage('audit.periods.week', '7 days'),
  '30d': defineMessage('audit.periods.month', '30 days'),
  all: defineMessage('audit.periods.all', 'Always'),
};

/** How long after the last letter a search is asked, in milliseconds. */
const SEARCH_DELAY_MS = 300;

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function AuditPage() {
  const { t } = useTranslation();
  const [filter, setFilter] = useListState(AUDIT_CODEC);
  const [openId, setOpenId] = useState<string | null>(null);
  const [isDownloading, setDownloading] = useState(false);
  const selection = { ...filter, q: useDebounced(filter.q.trim(), SEARCH_DELAY_MS) };

  const actors = useQuery({
    queryKey: [...AUDIT_QUERY_KEYS.actors, filter.period],

    /**
     * Reads who can be chosen.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns Who.
     */
    queryFn: async ({ signal }) => fetchAuditActors(filter.period, signal),
    placeholderData: keepPreviousData,
  });
  const list = useInfiniteQuery({
    queryKey: [...AUDIT_QUERY_KEYS.entries, selection],
    initialPageParam: undefined as string | undefined,

    /**
     * Reads one page of entries.
     *
     * @param context - What TanStack Query provides.
     * @param context.pageParam - Where the page starts.
     * @param context.signal - Cancels the request.
     * @returns The page.
     */
    queryFn: async ({ pageParam, signal }) => fetchAuditEntries(selection, pageParam, signal),

    /**
     * Where the next page starts.
     *
     * @param page - The last page read.
     * @returns Its cursor; undefined at the end.
     */
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
  });
  const days = byDay(list.data?.pages.flatMap((page) => page.items) ?? []);
  const people = (actors.data ?? []).map((actor): PickerOption => {
    const isPerson = actor.key !== AUDIT_ACTOR_SYSTEM && actor.key !== AUDIT_ACTOR_UNKNOWN;

    return {
      value: actor.key,
      label: isPerson
        ? actor.name
        : actor.key === AUDIT_ACTOR_SYSTEM
          ? 'Nebula'
          : t('audit.nobodyKnown', 'Never signed in'),
      lead: isPerson ? (
        <Avatar
          displayName={actor.name}
          avatarUrl={actor.avatarUrl}
          toneSeed={actor.key}
          size="xs"
          isDecorative
        />
      ) : (
        <IconWell size={26} shape="round">
          <AppIcon id={actor.key === AUDIT_ACTOR_SYSTEM ? 'house' : 'user-x'} size={13} />
        </IconWell>
      ),
    };
  });

  /** Shows every entry again. */
  const reset = (): void => {
    setFilter(EVERY_ENTRY);
  };

  /** Saves the entries shown, and those not loaded yet, as CSV. */
  const download = (): void => {
    setDownloading(true);
    downloadAuditCsv(selection)
      .catch((error: unknown) => {
        toast.error({
          title: t('audit.downloadFailed', 'Could not download the audit trail'),
          message: toMessage(error),
        });
      })
      .finally(() => {
        setDownloading(false);
      });
  };

  return (
    <SettingsPage
      path="/settings/people/audit"
      actions={
        <IconButton
          label={t('audit.download', 'Download as CSV')}
          variant="raised"
          size="large"
          disabled={isDownloading}
          onClick={download}
        >
          <AppIcon id="download" size={16} />
        </IconButton>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Segmented
            label={t('audit.view', 'What to show')}
            size="toolbar"
            className="max-sm:w-full"
            options={AUDIT_VIEWS.map((view) => ({ value: view, label: text(VIEW_NAMES[view]) }))}
            value={filter.view}
            onChange={(view) => {
              setFilter({ ...filter, view });
            }}
          />
          <SearchField
            look="box"
            size="medium"
            className="min-w-0 flex-1 basis-44 max-sm:basis-full"
            placeholder={t('audit.search', 'Search the audit trail')}
            value={filter.q}
            onChange={(q) => {
              setFilter({ ...filter, q });
            }}
          />
          <FilterPicker
            label={t('audit.when', 'When')}
            sections={[
              {
                id: 'periods',
                options: AUDIT_PERIODS.map((period) => ({
                  value: period,
                  label: text(PERIOD_NAMES[period]),
                  lead: null,
                })),
              },
            ]}
            chosen={{ mode: 'single', value: filter.period }}
            onChange={([period]) => {
              setFilter({
                ...filter,
                period: AUDIT_PERIODS.find((each) => each === period) ?? EVERY_ENTRY.period,
              });
            }}
          />
          <FilterPicker
            label={t('audit.who', 'Who')}
            sections={[{ id: 'people', options: people }]}
            chosen={{
              mode: 'multiple',
              values: filter.actors,
              none: t('audit.anyone', 'Anyone'),
            }}
            onChange={(chosen) => {
              setFilter({ ...filter, actors: chosen });
            }}
          />
        </div>
        {isNarrowed(filter) ? (
          <Button variant="bare" size="compact" className="self-start" onClick={reset}>
            {t('common.showEverything', 'Show everything')}
          </Button>
        ) : null}
      </div>

      {list.isError ? <Note tone="danger">{toMessage(list.error)}</Note> : null}

      {list.isPending ? (
        <p className="text-ui text-foreground-subtle">{t('common.loading', 'Loading…')}</p>
      ) : null}

      {list.isSuccess && days.length === 0 ? (
        <Card>
          <NoMatches
            query={filter.q}
            isInPanel
            message={t('audit.none', 'No entry with these filters.')}
            {...(isNarrowed(filter)
              ? { onClear: reset, clearLabel: t('common.showEverything', 'Show everything') }
              : {})}
          />
        </Card>
      ) : null}

      {days.map(({ day, lines }) => (
        <SettingsSection key={day} label={day}>
          {lines.map((entry) => (
            <AuditRow
              key={entry.id}
              entry={entry}
              isOpen={openId === entry.id}
              onToggle={() => {
                setOpenId(openId === entry.id ? null : entry.id);
              }}
            />
          ))}
        </SettingsSection>
      ))}

      <div className="flex min-h-8 items-center justify-between gap-4 px-1">
        {list.hasNextPage ? (
          <Button
            variant="bare"
            size="compact"
            isBusy={list.isFetchingNextPage}
            onClick={() => {
              void list.fetchNextPage();
            }}
          >
            {t('audit.older', 'Load older entries')}
          </Button>
        ) : (
          <span />
        )}
        <Link
          to="/settings/data/retention"
          className="text-caption text-primary hover:text-primary-hover"
        >
          {t('common.howLongKept', 'How long it is kept')}
        </Link>
      </div>
    </SettingsPage>
  );
}
