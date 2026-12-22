/**
 * Settings › System › Logs: what went wrong, every line, and the lines as they come.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { LOG_PROBLEMS_MAXIMUM, type LogSummary } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  iconButtonFace,
  IconButton,
  Loading,
  NoMatches,
  Note,
  RowList,
  SearchField,
  Segmented,
  toast,
  type PickerSection,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { FilterPicker } from '@/components/filter-picker';
import { LogViewer } from '@/components/log-viewer';
import { numberFormat } from '@/i18n/formatters';
import { text } from '@/i18n/messages';
import { toMessage } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import { useDebounced } from '@/lib/use-debounced';
import { useListState } from '@/lib/use-list-state';
import {
  downloadLogs,
  fetchLogSummary,
  fetchLogTail,
  LOG_QUERY_KEYS,
  sourceKey,
  type LogSelection,
} from '@/logs/api';
import {
  isNarrowed,
  LOG_CODEC,
  LOG_VIEWS,
  PROBLEM_LEVELS,
  WHOLE_LOG,
  type LogFilter,
} from '@/logs/log-filters';
import { useSourceNames, VIEW_NAMES, type NameSource } from '@/logs/log-text';
import { LogsLines } from '@/routes/settings/logs/logs-lines';
import { LogsSummary } from '@/routes/settings/logs/logs-summary';
import { ProblemRow } from '@/routes/settings/logs/problem-row';
import { RecordingNote } from '@/routes/settings/logs/recording';
import { SettingsPage } from '@/routes/settings/settings-ui';

/** How long after the last letter a search is asked, in milliseconds. */
const SEARCH_DELAY_MS = 300;

/** How often what went wrong is read again, in milliseconds. */
const REFRESH_MS = 15_000;

/**
 * The sources the menu lists, by what they are.
 *
 * @param sources - The sources, each with how many of its lines are problems.
 * @param nameOf - Names a source.
 * @param headings - What each group is called.
 * @returns The groups, each by name.
 */
function sectionsOf(
  sources: LogSummary['sources'],
  nameOf: NameSource,
  headings: Readonly<Record<'integration' | 'package' | 'service', string>>,
): PickerSection[] {
  return (['integration', 'package', 'service'] as const).map((kind) => ({
    id: kind,
    heading: headings[kind],
    options: sources
      .filter((source) =>
        kind === 'service'
          ? source.kind === 'service' || source.kind === 'browser'
          : source.kind === kind,
      )
      .map((source) => ({
        value: sourceKey(source),
        label: nameOf(source),
        lead: null,
        ...(source.problems === 0 ? {} : { meta: numberFormat().format(source.problems) }),
      }))
      .toSorted((a, b) => a.label.localeCompare(b.label)),
  }));
}

/**
 * What the API is asked for: the filter, with a search that waits for the typing to end.
 *
 * @param filter - The filter.
 * @param q - The search.
 * @returns The selection.
 */
function selectionOf(filter: LogFilter, q: string): LogSelection {
  const { period, from, to, sources, instance, trace, levels, view } = filter;

  return {
    period,
    from,
    to,
    // A level chosen among all the lines may be none of the two that are problems.
    levels: view === 'problems' ? PROBLEM_LEVELS.filter((level) => levels.includes(level)) : levels,
    sources,
    instance,
    trace,
    q,
  };
}

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function LogsPage() {
  const { t } = useTranslation();
  const canReadSettings = useSession((state) => state.can('settings:read'));
  const nameOf = useSourceNames();
  const [filter, setFilter] = useListState(LOG_CODEC);
  const [isDownloading, setDownloading] = useState(false);
  const selection = selectionOf(filter, useDebounced(filter.q.trim(), SEARCH_DELAY_MS));
  const summary = useQuery({
    queryKey: [...LOG_QUERY_KEYS.summary, selection],

    /**
     * Reads the chart, its legend, the sources and what went wrong.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The summary.
     */
    queryFn: async ({ signal }) => fetchLogSummary(selection, signal),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
  const recording = summary.data?.recording ?? null;
  const open = summary.data?.problems.find((problem) => problem.fingerprint === filter.open);
  const isSaidByRow =
    filter.view === 'problems' &&
    recording !== null &&
    open !== undefined &&
    sourceKey(open.source) === sourceKey(recording);

  /**
   * Changes part of the filter.
   *
   * @param change - What changes.
   */
  const change = (change: Partial<LogFilter>): void => {
    setFilter({ ...filter, ...change });
  };

  // A stretch the period has moved past shows nothing, and nothing would say why.
  const first = summary.data?.bars[0];
  const isPast =
    first !== undefined && filter.to !== '' && Date.parse(filter.to) <= first.from.getTime();

  useEffect(() => {
    if (isPast) {
      setFilter({ ...filter, from: '', to: '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the stretch falls behind, once
  }, [isPast]);

  /** Shows everything again, in the view and the period looked at. */
  const reset = (): void => {
    setFilter({ ...WHOLE_LOG, view: filter.view, period: filter.period });
  };

  /** Saves the lines shown, and those not loaded yet, as text. */
  const download = (): void => {
    setDownloading(true);
    downloadLogs(
      filter.view === 'problems' && selection.levels.length === 0
        ? { ...selection, levels: PROBLEM_LEVELS }
        : selection,
    )
      .catch((error: unknown) => {
        toast.error({
          title: t('logs.downloadFailed', 'Could not download the log'),
          message: toMessage(error),
        });
      })
      .finally(() => {
        setDownloading(false);
      });
  };

  return (
    <SettingsPage
      path="/settings/system/logs"
      actions={
        <>
          <IconButton
            label={t('logs.downloadAll', 'Download the log')}
            variant="raised"
            size="large"
            disabled={isDownloading}
            onClick={download}
          >
            <AppIcon id="download" size={16} />
          </IconButton>
          {canReadSettings ? (
            <Link
              to="/settings/system/logs/settings"
              aria-label={t('logs.settings.title', 'Log settings')}
              title={t('logs.settings.title', 'Log settings')}
              className={iconButtonFace({ variant: 'raised', size: 'large' })}
            >
              <AppIcon id="sliders-horizontal" size={16} />
            </Link>
          ) : null}
        </>
      }
    >
      {summary.isError ? <Note tone="danger">{toMessage(summary.error)}</Note> : null}
      {summary.data === undefined ? null : (
        <LogsSummary summary={summary.data} filter={filter} onChange={change} />
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Segmented
            label={t('logs.view', 'What to show')}
            size="toolbar"
            className="max-sm:w-full"
            options={LOG_VIEWS.map((view) => ({ value: view, label: text(VIEW_NAMES[view]) }))}
            value={filter.view}
            onChange={(view) => {
              // Live is the lines as they come: only the sources narrow it.
              setFilter(
                view === 'live'
                  ? { ...WHOLE_LOG, view, period: filter.period, sources: filter.sources }
                  : {
                      ...filter,
                      view,
                      open: '',
                      levels:
                        view === 'problems'
                          ? PROBLEM_LEVELS.filter((level) => filter.levels.includes(level))
                          : filter.levels,
                    },
              );
            }}
          />
          {filter.view === 'live' ? (
            <span className="grow" />
          ) : (
            <SearchField
              look="box"
              size="medium"
              className="min-w-0 flex-1 basis-36 max-sm:basis-full"
              placeholder={t('logs.searchAll', 'Search the log')}
              value={filter.q}
              onChange={(q) => {
                change({ q });
              }}
            />
          )}
          <FilterPicker
            label={t('logs.sources', 'Sources')}
            searchLabel={t('logs.findSource', 'Find a source')}
            sections={sectionsOf(summary.data?.sources ?? [], nameOf, {
              integration: t('logs.groups.integrations', 'Integrations'),
              package: t('logs.groups.packages', 'Packages'),
              service: 'Nebula',
            })}
            chosen={{
              mode: 'multiple',
              values: filter.sources,
              none: t('logs.allSources', 'All sources'),
            }}
            onChange={(sources) => {
              change({ sources });
            }}
          />
        </div>
        {isNarrowed(filter) && filter.view !== 'live' ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button variant="bare" size="compact" onClick={reset}>
              {t('common.showEverything', 'Show everything')}
            </Button>
            {/* What no control of the page shows: a device or a piece of work a link came for. */}
            {filter.instance === '' ? null : (
              <span className="text-ui-sm text-foreground-subtle">
                {t('logs.ofDevice', 'Only {{name}}', { name: filter.instance })}
              </span>
            )}
            {filter.trace === '' ? null : (
              <span className="text-ui-sm text-foreground-subtle">
                {t('logs.ofTrace', 'Only what one action did')}
              </span>
            )}
          </div>
        ) : null}
      </div>

      {recording === null || isSaidByRow ? null : <RecordingNote recording={recording} />}

      {filter.view === 'live' ? (
        <LogViewer
          title={t('logs.views.live', 'Live')}
          fileName="nebula-logs"
          queryKey={[...LOG_QUERY_KEYS.tail, filter.sources]}
          nameSource={nameOf}
          read={async (tail, since, signal) => fetchLogTail(filter.sources, tail, since, signal)}
        />
      ) : null}

      {filter.view === 'lines' ? (
        <LogsLines
          selection={selection}
          isGraphWaiting={isWaiting(summary)}
          onClear={isNarrowed(filter) ? reset : undefined}
        />
      ) : null}

      {/* The live view has a wait of its own, and so have the lines. */}
      {filter.view === 'problems' && isWaiting(summary) ? <Loading size="page" /> : null}

      {filter.view !== 'problems' || summary.data === undefined ? null : summary.data.problems
          .length === 0 ? (
        isNarrowed(filter) ? (
          <Card>
            <NoMatches
              query={filter.q}
              isInPanel
              message={t('logs.noProblems', 'No problem with these filters.')}
              onClear={reset}
              clearLabel={t('common.showEverything', 'Show everything')}
            />
          </Card>
        ) : null
      ) : (
        <RowList>
          {summary.data.problems.map((problem) => (
            <ProblemRow
              key={problem.fingerprint}
              problem={problem}
              recording={recording}
              isOpen={filter.open === problem.fingerprint}
              onToggle={() => {
                change({ open: filter.open === problem.fingerprint ? '' : problem.fingerprint });
              }}
              onShow={change}
            />
          ))}
        </RowList>
      )}

      {filter.view === 'problems' && summary.data?.problems.length === LOG_PROBLEMS_MAXIMUM ? (
        <p className="px-1 text-caption text-foreground-subtle">
          {t('logs.onlyNewest', 'Only the {{count}} newest are here.', {
            count: LOG_PROBLEMS_MAXIMUM,
          })}
        </p>
      ) : null}

      <Link
        to="/settings/data/retention"
        className="self-end px-1 text-caption text-primary hover:text-primary-hover"
      >
        {t('common.howLongKept', 'How long it is kept')}
      </Link>
    </SettingsPage>
  );
}
