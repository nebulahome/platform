/**
 * An editor's History: its document's runs of the last day, week or month, newest first, grouped
 * by day, narrowed to one way they went. A run opens into what the editor makes of it. Older runs
 * come a page at a time while they are inside the period.
 */
import { useTranslation } from 'react-i18next';

import { Button, CanvasPanelHead, FieldShell, Loading, Segmented, useNow } from '@nebulahome/ui';

import { toMessage } from '@/lib/error-message';
import { runDay } from '@/lib/format-time';
import {
  NEWEST_RUN,
  useEditorShell,
  type HistoryDays,
} from '@/routes/library/editor/document-store';
import { RunRow } from '@/routes/library/editor/history/run-row';
import type { EditorRun, RunSource } from '@/routes/library/editor/history/run-source';

/** A day, in milliseconds. */
const DAY_MS = 86_400_000;

/** How often the period's start is read again, in milliseconds. */
const TICK_MS = 30_000;

/** What History's body and foot need. */
export type HistoryPanelProps<TRun extends EditorRun> = {
  readonly source: RunSource<TRun>;
};

/**
 * History's head: its title and the close button.
 *
 * @returns The head.
 */
export function HistoryPanelHead() {
  const { t } = useTranslation();
  const openOverlay = useEditorShell((state) => state.openOverlay);

  return (
    <CanvasPanelHead
      title={t('editor.history.title', 'History')}
      closeLabel={t('editor.panel.close', 'Close (Esc)')}
      onClose={() => {
        openOverlay(null);
      }}
    />
  );
}

/**
 * The runs History shows: those of its period, of the kind it is filtered to.
 *
 * @param source - The runs.
 * @returns Those shown, and whether older ones of the period are left.
 */
function useShownRuns<TRun extends EditorRun>(source: RunSource<TRun>) {
  const days = useEditorShell((state) => state.historyDays);
  const filter = useEditorShell((state) => state.historyFilter);
  const since = useNow(TICK_MS) - days * DAY_MS;
  const { runs, filters, hasMore } = source;
  const chosen = filters.find((each) => each.value === filter);
  const inPeriod = runs.filter((run) => run.time.getTime() >= since);

  return {
    chosen,
    shown: inPeriod.filter(chosen?.test ?? ((run) => source.isOnlyFiltered?.(run) !== true)),
    isMoreInPeriod: hasMore && inPeriod.length === runs.length && runs.length > 0,
  };
}

/**
 * History's foot, as the blocks' panels have theirs: how many runs it shows (and of what kind,
 * when filtered) at the left, the period at the right.
 *
 * @param props - See {@link HistoryPanelProps}.
 * @returns The foot.
 */
export function HistoryPanelFoot<TRun extends EditorRun>(props: HistoryPanelProps<TRun>) {
  const { t } = useTranslation();
  const days = useEditorShell((state) => state.historyDays);
  const setHistory = useEditorShell((state) => state.setHistory);
  const { shown, chosen } = useShownRuns(props.source);
  const count =
    props.source.countWords?.(shown.length) ??
    t('editor.history.count', {
      count: shown.length,
      defaultValue_one: '{{count}} run',
      defaultValue_other: '{{count}} runs',
    });

  return (
    <>
      <span className="text-ui-sm whitespace-nowrap text-foreground-subtle">
        {chosen === undefined ? count : `${count} · ${chosen.inCount}`}
      </span>
      <span className="grow" />
      <Segmented
        label={t('editor.history.period', 'Period')}
        size="compact"
        options={[
          { value: '1', label: t('editor.history.periodDay', '24 h') },
          { value: '7', label: t('editor.history.periodWeek', '7 days') },
          { value: '30', label: t('editor.history.periodMonth', '30 days') },
        ]}
        value={String(days)}
        onChange={(value) => {
          setHistory({ days: Number(value) as HistoryDays });
        }}
      />
    </>
  );
}

/**
 * History's body.
 *
 * @param props - See {@link HistoryPanelProps}.
 * @returns The body.
 */
export function HistoryPanelBody<TRun extends EditorRun>(props: HistoryPanelProps<TRun>) {
  const { source } = props;
  const { t } = useTranslation();
  const days = useEditorShell((state) => state.historyDays);
  const filter = useEditorShell((state) => state.historyFilter);
  const openRunId = useEditorShell((state) => state.openRunId);
  const openRun = useEditorShell((state) => state.openRun);
  const setHistory = useEditorShell((state) => state.setHistory);
  const { shown, isMoreInPeriod } = useShownRuns(source);
  const periodWords =
    days === 1
      ? t('editor.history.inDay', 'in the last 24 hours')
      : days === 7
        ? t('editor.history.inWeek', 'in the last 7 days')
        : t('editor.history.inMonth', 'in the last 30 days');
  const groups: { readonly day: string; readonly runs: TRun[] }[] = [];

  for (const run of shown) {
    const day = runDay(run.time);
    const last = groups.at(-1);

    if (last?.day === day) {
      last.runs.push(run);
    } else {
      groups.push({ day, runs: [run] });
    }
  }

  return (
    <>
      <div className="px-4.5 pb-3">
        <FieldShell label={t('editor.history.show', 'Show')} isLabelHidden>
          {() => (
            <Segmented
              label={t('editor.history.show', 'Show')}
              isFilled
              size="compact"
              options={[
                { value: 'all', label: t('editor.history.all', 'All') },
                ...source.filters.map(({ value, label }) => ({ value, label })),
              ]}
              value={filter}
              onChange={(value) => {
                setHistory({ filter: value });
              }}
            />
          )}
        </FieldShell>
      </div>
      <div className="border-t border-border">
        {source.notSaved !== undefined ? (
          <p className="p-4.5 text-ui-sm text-foreground-subtle">{source.notSaved}</p>
        ) : source.isPending ? (
          <Loading />
        ) : source.error != null ? (
          <p role="alert" className="p-4.5 text-ui-sm text-danger">
            {toMessage(source.error)}
          </p>
        ) : shown.length === 0 ? (
          <p className="p-4.5 text-ui-sm text-foreground-subtle">
            {t('editor.history.empty', 'No matching runs {{period}}.', {
              period: periodWords,
            })}
          </p>
        ) : (
          groups.map((group) => (
            <section key={group.day} aria-label={group.day}>
              <h3 className="px-4.5 pt-3 pb-1 text-caption font-medium text-foreground-muted">
                {group.day}
              </h3>
              <ul className="flex flex-col">
                {group.runs.map((run) => {
                  const isOpen =
                    openRunId === run.id || (openRunId === NEWEST_RUN && run === shown[0]);

                  return (
                    <RunRow
                      key={run.id}
                      time={run.time}
                      outcome={source.outcomeOf(run)}
                      line={source.errorOf?.(run) ?? source.lineOf(run)}
                      durationMs={run.durationMs}
                      isOpen={isOpen}
                      onToggle={() => {
                        openRun(isOpen ? null : run.id);
                      }}
                    >
                      {source.detailOf(run)}
                    </RunRow>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {isMoreInPeriod ? (
          <div className="p-4.5">
            <Button
              variant="bare"
              size="compact"
              isBusy={source.isLoadingMore}
              onClick={source.loadMore}
            >
              {t('editor.history.older', 'Show older')}
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
}
