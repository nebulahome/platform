/**
 * The automation's History (Appendix C §7.3): its runs of the last day, week or month, newest
 * first, grouped by day, narrowed to Done, Skipped or Failed. A run opens into the last blocks it
 * ran - the one that did not answer marked - why it failed or was skipped, and Show on the tree,
 * which draws it there. Older runs come a page at a time while they are inside the period.
 */
import { useTranslation } from 'react-i18next';

import type { AutomationAction, AutomationRun } from '@nebulahome/contracts';
import {
  AppIcon,
  BlockNode,
  BlockStatus,
  Button,
  CanvasPanelHead,
  FieldShell,
  Note,
  Segmented,
} from '@nebulahome/ui';

import { runDay } from '@/lib/format-time';
import { getBlock } from '@/library/block-path';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { RunRow } from '@/routes/library/automation/last-runs';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import {
  useEditor,
  type HistoryDays,
  type HistoryFilter,
} from '@/routes/library/automation-tree/editor-store';
import { useHouseNow } from '@/routes/library/automation-tree/panel/now/use-house-now';
import { useAutomationRuns } from '@/routes/library/automation-tree/trace/use-run-trace';
import { CONTROL_KINDS, labelForKind } from '@/routes/library/editor-choices';

/** How many of the blocks a run ran its row opens into. */
const SHOWN_STEPS = 4;

/** How many failed or skipped members are listed under one history step. */
const SHOWN_MEMBER_ISSUES = 5;

/** A day, in milliseconds. */
const DAY_MS = 86_400_000;

/** Which results each filter keeps. */
const FILTERS: Readonly<Record<Exclude<HistoryFilter, 'all'>, readonly AutomationRun['result'][]>> =
  {
    done: ['success'],
    skipped: ['condition_not_met'],
    failed: ['failed', 'timeout'],
  };

/**
 * History's head: its title, the period, and the close button.
 *
 * @returns The head.
 */
export function HistoryPanelHead() {
  const { t } = useTranslation();
  const openOverlay = useEditor((state) => state.openOverlay);

  return (
    <CanvasPanelHead
      title={t('automationTree.history.title', 'History')}
      closeLabel={t('automationTree.panel.close', 'Close (Esc)')}
      onClose={() => {
        openOverlay(null);
      }}
    />
  );
}

/**
 * What a run's row opens into: the last blocks it ran, why it failed or was skipped, and Show on
 * the tree.
 *
 * @param props - The run and its place in the runs.
 * @param props.run - The run.
 * @param props.index - Its place, 0 the newest.
 * @returns The content.
 */
function RunDetail(props: { readonly run: AutomationRun; readonly index: number }) {
  const { run, index } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const draft = useEditor((state) => state.draft);
  const showRun = useEditor((state) => state.showRun);
  const steps = run.trace
    .filter((step) => step.kind === 'action' && !CONTROL_KINDS.has(step.type))
    .slice(-SHOWN_STEPS);
  const isSkipped = run.result === 'condition_not_met';
  const reason =
    run.error ?? run.trace.find((step) => step.result === 'false')?.detail ?? undefined;

  return (
    <div className="flex flex-col gap-2 bg-surface-raised/70 pt-1 pr-3.5 pb-3.5 pl-9.5">
      {steps.map((step, at) => {
        const block = getBlock(draft, step.path) as AutomationAction | undefined;
        const face = block?.type === step.type ? faceOf(block, 'action', house.names) : null;
        const kind = face?.kind ?? labelForKind('action', step.type);
        const firstEntity = step.entities?.[0];
        const fallbackSummary =
          firstEntity === undefined
            ? kind
            : (step.entities?.length ?? 0) > 1
              ? `${house.names.entity(firstEntity.entityId) ?? firstEntity.entityId} +${String((step.entities?.length ?? 0) - 1)}`
              : (house.names.entity(firstEntity.entityId) ?? firstEntity.entityId);
        const summary = face?.summary ?? fallbackSummary;
        const isFailed = step.result === 'failed' || step.result === 'timeout';
        const memberIssues = (step.entities ?? []).filter(
          (entry) => entry.result === 'failed' || entry.result === 'skipped',
        );
        const shownIssues = memberIssues.slice(0, SHOWN_MEMBER_ISSUES);
        const hiddenCount = memberIssues.length - shownIssues.length;

        return (
          // Steps have no id of their own; a run's trace never changes.
          // eslint-disable-next-line react/no-array-index-key
          <div key={at} className="flex flex-col gap-1">
            <BlockNode
              size="row"
              isNested
              lane={face?.lane ?? 'then'}
              glyph={<AppIcon id={face?.glyph ?? 'circle-dot'} size={14} />}
              kind={kind}
              summary={summary}
              label={`${kind}: ${summary}`}
              statuses={
                <BlockStatus tone={isFailed ? 'danger' : 'success'}>
                  {isFailed
                    ? t('automationTree.history.noAnswer', 'No answer')
                    : t('automationTree.history.done', 'Done')}
                </BlockStatus>
              }
              onSelect={() => {
                showRun(index);
              }}
            />
            {shownIssues.length === 0 ? null : (
              <ul className="flex flex-col gap-0.5 pl-6 text-caption text-foreground-subtle">
                {shownIssues.map((entry) => {
                  const name = house.names.entity(entry.entityId) ?? entry.entityId;

                  return (
                    <li
                      key={`${entry.entityId}-${entry.result ?? ''}`}
                      className={entry.result === 'failed' ? 'text-danger' : undefined}
                    >
                      {entry.result === 'skipped'
                        ? t('automationTree.history.lacks', '{{name}} · lacks {{capabilities}}', {
                            name,
                            capabilities: entry.detail ?? '',
                          })
                        : `${name} · ${entry.error ?? entry.detail ?? ''}`}
                    </li>
                  );
                })}
                {hiddenCount > 0 ? (
                  <li>
                    {t('automationTree.history.more', '+{{count}} more', { count: hiddenCount })}
                  </li>
                ) : null}
              </ul>
            )}
          </div>
        );
      })}
      {reason === undefined || run.result === 'success' ? null : (
        <Note tone={isSkipped ? 'neutral' : 'danger'}>
          {isSkipped
            ? t('automationTree.history.skippedNote', 'Condition not met: {{reason}}.', {
                reason: reason.charAt(0).toLowerCase() + reason.slice(1),
              })
            : reason}
        </Note>
      )}
      <Button
        variant="ghost"
        size="compact"
        className="self-start"
        onClick={() => {
          showRun(index);
        }}
      >
        <AppIcon id="workflow" size={14} />
        {t('automationTree.history.showOnTree', 'Show on tree')}
      </Button>
    </div>
  );
}

/**
 * The runs History shows: those of its period, of the kind it is filtered to.
 *
 * @param automationId - The automation; none while it is new.
 * @returns The runs read so far, those shown, and whether older ones of the period are left.
 */
function useHistoryRuns(automationId: string | undefined) {
  const days = useEditor((state) => state.historyDays);
  const filter = useEditor((state) => state.historyFilter);
  const runs = useAutomationRuns(automationId);
  const { now } = useHouseNow();
  const since = now.getTime() - days * DAY_MS;
  const all = runs.data?.pages.flatMap((page) => page.items) ?? [];
  const inPeriod = all.filter((run) => new Date(run.time).getTime() >= since);
  const shown = inPeriod.filter((run) => filter === 'all' || FILTERS[filter].includes(run.result));
  const isMoreInPeriod = runs.hasNextPage && inPeriod.length === all.length && all.length > 0;

  return { runs, all, shown, isMoreInPeriod };
}

/**
 * History's foot, as the blocks' panels have theirs: how many runs it shows (and of what kind,
 * when filtered) at the left, the period at the right.
 *
 * @param props - The automation.
 * @param props.automationId - Its id; none while it is new.
 * @returns The foot.
 */
export function HistoryPanelFoot(props: { readonly automationId: string | undefined }) {
  const { automationId } = props;
  const { t } = useTranslation();
  const days = useEditor((state) => state.historyDays);
  const filter = useEditor((state) => state.historyFilter);
  const setHistory = useEditor((state) => state.setHistory);
  const { shown } = useHistoryRuns(automationId);
  const kinds: Readonly<Record<Exclude<HistoryFilter, 'all'>, string>> = {
    done: t('automationTree.history.doneLower', 'done'),
    skipped: t('automationTree.history.skippedLower', 'skipped'),
    failed: t('automationTree.history.failedLower', 'failed'),
  };
  const count = t('automationTree.history.count', {
    count: shown.length,
    defaultValue_one: '{{count}} run',
    defaultValue_other: '{{count}} runs',
  });

  return (
    <>
      <span className="text-ui-sm whitespace-nowrap text-foreground-subtle">
        {filter === 'all' ? count : `${count} · ${kinds[filter]}`}
      </span>
      <span className="grow" />
      <Segmented
        label={t('automationTree.history.period', 'Period')}
        size="compact"
        options={[
          { value: '1', label: t('automationTree.history.periodDay', '24 h') },
          { value: '7', label: t('automationTree.history.periodWeek', '7 days') },
          { value: '30', label: t('automationTree.history.periodMonth', '30 days') },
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
 * @param props - The automation.
 * @param props.automationId - Its id; none while it is new.
 * @returns The body.
 */
export function HistoryPanelBody(props: { readonly automationId: string | undefined }) {
  const { automationId } = props;
  const { t } = useTranslation();
  const days = useEditor((state) => state.historyDays);
  const filter = useEditor((state) => state.historyFilter);
  const openRunIndex = useEditor((state) => state.openRunIndex);
  const openRun = useEditor((state) => state.openRun);
  const setHistory = useEditor((state) => state.setHistory);
  const { runs, all, shown, isMoreInPeriod } = useHistoryRuns(automationId);
  const periodWords =
    days === 1
      ? t('automationTree.history.inDay', 'in the last 24 hours')
      : days === 7
        ? t('automationTree.history.inWeek', 'in the last 7 days')
        : t('automationTree.history.inMonth', 'in the last 30 days');
  const groups: { readonly day: string; readonly runs: AutomationRun[] }[] = [];

  for (const run of shown) {
    const day = runDay(new Date(run.time));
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
        <FieldShell label={t('automationTree.history.show', 'Show')} isLabelHidden>
          {() => (
            <Segmented
              label={t('automationTree.history.show', 'Show')}
              isFilled
              size="compact"
              options={[
                { value: 'all', label: t('automationTree.history.all', 'All') },
                { value: 'done', label: t('automationTree.history.done', 'Done') },
                { value: 'skipped', label: t('automationTree.history.skipped', 'Skipped') },
                { value: 'failed', label: t('automationTree.history.failed', 'Failed') },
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
        {automationId === undefined ? (
          <p className="p-4.5 text-ui-sm text-foreground-subtle">
            {t('automationTree.history.notSaved', 'Not run yet: save the automation first.')}
          </p>
        ) : runs.isPending ? (
          <p className="p-4.5 text-ui-sm text-foreground-subtle">
            {t('library.library.reading', 'Loading…')}
          </p>
        ) : shown.length === 0 ? (
          <p className="p-4.5 text-ui-sm text-foreground-subtle">
            {t('automationTree.history.empty', 'No matching runs {{period}}.', {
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
                  const index = all.indexOf(run);

                  return (
                    <RunRow
                      key={run.id}
                      run={run}
                      isOpen={openRunIndex === index}
                      onToggle={() => {
                        openRun(openRunIndex === index ? -1 : index);
                      }}
                    >
                      <RunDetail run={run} index={index} />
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
              isBusy={runs.isFetchingNextPage}
              onClick={() => {
                void runs.fetchNextPage();
              }}
            >
              {t('automationTree.history.older', 'Show older')}
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
}
