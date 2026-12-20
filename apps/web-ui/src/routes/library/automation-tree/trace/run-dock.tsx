/**
 * The dock of a run drawn on the tree (AT12, Appendix C §13.2): how the run went, when, what woke
 * it and how long it took, older and newer runs either side of the last runs' strip, and Exit. It
 * sits at the bottom, centred in the free room between the zoom island and the panel; where it
 * would touch either, the strip folds away and the arrows stay.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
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
import { useEditor } from '@/routes/library/automation-tree/editor-store';
import { useRunTrace } from '@/routes/library/automation-tree/trace/use-run-trace';

/** The room kept at the stage's edges. */
const EDGE = 16;

/** The room kept between the dock and the zoom island or the panel. */
const GAP = 12;

/** How many runs the dock's strip shows at most. */
const STRIP = 16;

/**
 * Renders the dock while a run is drawn.
 *
 * @param props - The runs, and the zoom island it keeps clear of.
 * @param props.runs - The automation's runs, newest first.
 * @param props.zoom - The zoom island, when it shows.
 * @returns The dock, or nothing.
 */
export function RunDock(props: {
  readonly runs: readonly AutomationRun[];
  readonly zoom: RefObject<HTMLElement | null>;
}) {
  const { runs, zoom } = props;
  const { t } = useTranslation();
  const trace = useRunTrace();
  const showRun = useEditor((state) => state.showRun);
  const isPanelOpen = useEditor((state) => state.selectedId !== null || state.overlay !== null);
  const panelWidth = useEditor((state) => state.panelWidth);
  const dock = useRef<HTMLDivElement>(null);
  const fullWidth = useRef(0);
  const [isSlim, setSlim] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [resized, setResized] = useState(0);

  useEffect(() => {
    /** Measures again once the window is resized. */
    const onResize = (): void => {
      setResized((count) => count + 1);
    };

    globalThis.addEventListener('resize', onResize);

    return () => {
      globalThis.removeEventListener('resize', onResize);
    };
  }, []);

  // Centred in the room between the zoom island and the panel; the strip folds away when the dock
  // as a whole would not fit there.
  useLayoutEffect(() => {
    const element = dock.current;
    const stage = element?.offsetParent;

    if (element === null || !(stage instanceof HTMLElement)) {
      return;
    }

    const width = stage.clientWidth;
    const zoomed = zoom.current;
    const from = zoomed === null ? EDGE : zoomed.offsetLeft + zoomed.offsetWidth + GAP;
    const to = isPanelOpen ? width - EDGE - panelWidth - GAP : width - EDGE;

    if (!isSlim) {
      fullWidth.current = element.offsetWidth;
    }

    const shouldSlim = fullWidth.current > to - from;

    if (shouldSlim !== isSlim) {
      setSlim(shouldSlim);
      return;
    }

    const own = element.offsetWidth;
    const centre = Math.max(
      from + own / 2,
      Math.min(to - own / 2, isPanelOpen ? (from + to) / 2 : width / 2),
    );
    const next = Math.round(centre);

    if (next !== left) {
      setLeft(next);
    }
  }, [zoom, isPanelOpen, panelWidth, isSlim, left, resized, trace?.index]);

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
      ref={dock}
      /* eslint-disable-next-line react/forbid-dom-props -- a centre measured from the zoom island
         and the panel each time either moves: a value no class can carry (RULES.md 15.3). */
      style={left === null ? undefined : { left }}
      className={cn(
        'absolute bottom-4 z-10 -translate-x-1/2',
        left === null
          ? 'left-1/2'
          : 'transition-[left] duration-420 ease-[cubic-bezier(0.16,1,0.3,1)]',
      )}
    >
      <Island
        label={t('automationTree.trace.label', 'Run trace')}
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
        {isSlim ? null : (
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
        )}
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
