/**
 * The dock of a run drawn on the tree (AT12, Appendix C §13.2): how the run went, when, what woke
 * it and how long it took, older and newer runs either side of the last runs' strip, and Exit. It
 * sits at the bottom centre, above the save bar when that shows.
 */
import { useTranslation } from 'react-i18next';

import type { AutomationRun } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  cn,
  IconButton,
  IconWell,
  Island,
  IslandDivider,
  RunStrip,
} from '@nebulahome/ui';

import { formatDuration } from '@/lib/duration';
import { runDayTime } from '@/lib/format-time';
import { runOutcome } from '@/lib/run-outcome';
import { triggerLine } from '@/routes/library/automation/last-runs';
import { isDirty, useEditor } from '@/routes/library/automation-tree/editor-store';
import { useRunTrace } from '@/routes/library/automation-tree/trace/use-run-trace';

/** How many runs the dock's strip shows at most. */
const STRIP = 16;

/**
 * Renders the dock while a run is drawn.
 *
 * @param props - The runs.
 * @param props.runs - The automation's runs, newest first.
 * @returns The dock, or nothing.
 */
export function RunDock(props: { readonly runs: readonly AutomationRun[] }) {
  const { runs } = props;
  const { t } = useTranslation();
  const trace = useRunTrace();
  const showRun = useEditor((state) => state.showRun);
  const isChanged = useEditor(isDirty);

  if (trace === null) {
    return null;
  }

  const { run, index } = trace;
  const outcome = runOutcome(run.result);
  // The strip's window keeps the run shown inside it; the oldest at the left.
  const start = Math.max(0, Math.min(index - STRIP / 2, runs.length - STRIP));
  const shown = runs.slice(start, start + STRIP).toReversed();

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'absolute left-1/2 z-10 -translate-x-1/2 transition-[bottom] duration-360 ease-[cubic-bezier(0.16,1,0.3,1)]',
        isChanged ? 'bottom-18.5' : 'bottom-4',
      )}
    >
      <Island
        label={t('automationTree.trace.label', 'The run on the tree')}
        className="rounded-[18px] py-1.5 pr-1.5 pl-1.75"
      >
        <IconWell
          size={32}
          tone={
            outcome.tone === 'success' || outcome.tone === 'warning' || outcome.tone === 'danger'
              ? outcome.tone
              : 'neutral'
          }
        >
          <AppIcon
            id={outcome.tone === 'success' ? 'check' : outcome.tone === 'warning' ? 'minus' : 'x'}
            size={15}
          />
        </IconWell>
        <span className="flex min-w-0 flex-col pr-2.5 pl-1.5">
          <b className="text-ui-sm font-medium whitespace-nowrap">
            {outcome.label} · {runDayTime(new Date(run.time))}
          </b>
          <small className="text-caption whitespace-nowrap text-foreground-subtle">
            {triggerLine(run)}
            {run.durationMs === null ? '' : ` · ${formatDuration(run.durationMs)}`}
          </small>
        </span>
        <IslandDivider />
        <IconButton
          label={t('automationTree.trace.older', 'Older run')}
          title={t('automationTree.trace.older', 'Older run')}
          disabled={index >= runs.length - 1}
          onClick={() => {
            showRun(index + 1);
          }}
        >
          <AppIcon id="chevron-left" size={16} />
        </IconButton>
        <RunStrip
          size="dock"
          label={t('automationTree.trace.lastRuns', 'Last runs')}
          runs={shown.map((each) => ({
            id: each.id,
            result: each.result,
            title: `${runOutcome(each.result).label} · ${runDayTime(new Date(each.time))}`,
          }))}
          slots={shown.length}
          currentId={run.id}
          onPick={(id) => {
            const picked = runs.findIndex((each) => each.id === id);

            if (picked >= 0) {
              showRun(picked);
            }
          }}
        />
        <IconButton
          label={t('automationTree.trace.newer', 'Newer run')}
          title={t('automationTree.trace.newer', 'Newer run')}
          disabled={index === 0}
          onClick={() => {
            showRun(index - 1);
          }}
        >
          <AppIcon id="chevron-right" size={16} />
        </IconButton>
        <IslandDivider />
        <Button
          variant="bare"
          size="compact"
          title={t('automationTree.trace.exitTitle', 'Back to editing')}
          onClick={() => {
            showRun(null);
          }}
        >
          <AppIcon id="x" size={14} />
          {t('automationTree.trace.exit', 'Exit')}
        </Button>
      </Island>
    </div>
  );
}
