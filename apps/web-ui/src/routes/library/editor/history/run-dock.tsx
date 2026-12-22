/**
 * The dock of a run drawn over the document (AT12, Appendix C §13.2): how the run went, when, what
 * started it and how long it took, older and newer runs either side of the last runs' strip, and
 * Exit. It sits at the bottom, centred in the free room between what stands at the bottom left (a
 * tree's zoom island) and the panel; where it would touch either, the strip folds away and the
 * arrows stay. On a phone it stands on the bar, as wide.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  Button,
  cn,
  IconButton,
  IconWell,
  Island,
  IslandDivider,
  RunStrip,
  useIsPhone,
} from '@nebulahome/ui';

import { formatDuration } from '@/lib/duration';
import { runDayTime } from '@/lib/format-time';
import { useEditorShell } from '@/routes/library/editor/document-store';
import type { EditorRun, RunSource } from '@/routes/library/editor/history/run-source';

/** The room kept at the stage's edges. */
const EDGE = 16;

/** The room kept between the dock and what stands at its left, or the panel. */
const GAP = 12;

/** How many runs the dock's strip shows at most. */
const STRIP = 16;

/**
 * Renders the dock while a run is drawn.
 *
 * @param props - The runs, and what it keeps clear of.
 * @param props.source - The document's runs.
 * @param props.beside - What stands at the bottom left, when something does.
 * @returns The dock, or nothing.
 */
export function RunDock<TRun extends EditorRun>(props: {
  readonly source: RunSource<TRun>;
  readonly beside?: RefObject<HTMLElement | null>;
}) {
  const { source, beside } = props;
  const { runs, isFetching } = source;
  const { t } = useTranslation();
  const traceId = useEditorShell((state) => state.traceId);
  const index = runs.findIndex((run) => run.id === traceId);
  const showRun = useEditorShell((state) => state.showRun);
  const isPanelOpen = useEditorShell(
    (state) => state.selectedId !== null || state.overlay !== null,
  );
  const panelWidth = useEditorShell((state) => state.panelWidth);
  const isPhone = useIsPhone();
  const dock = useRef<HTMLDivElement>(null);
  const fullWidth = useRef(0);
  const [isSlim, setSlim] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [resized, setResized] = useState(0);
  const isGone = traceId !== null && index === -1 && !isFetching;

  // A run no longer among those read is not left drawn, with no way out of it.
  useEffect(() => {
    if (isGone) {
      showRun(null);
    }
  }, [isGone, showRun]);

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

  // Centred in the room between what stands at its left and the panel; the strip folds away when the dock
  // as a whole would not fit there.
  useLayoutEffect(() => {
    const element = dock.current;
    const stage = element?.offsetParent;

    if (element === null || !(stage instanceof HTMLElement)) {
      return;
    }

    const width = stage.clientWidth;
    const atLeft = beside?.current ?? null;
    // With nothing at its left, clear of the app's rail, which stands over the stage's edge.
    const rail = Number.parseFloat(getComputedStyle(element).getPropertyValue('--rail-inset')) || 0;
    const from = atLeft === null ? rail + EDGE : atLeft.offsetLeft + atLeft.offsetWidth + GAP;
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
  }, [beside, isPanelOpen, panelWidth, isSlim, left, resized, index]);

  const run = runs[index];

  if (run === undefined) {
    return null;
  }

  /**
   * Draws a run beside the one drawn.
   *
   * @param at - Its place, 0 the newest.
   */
  const showAt = (at: number): void => {
    showRun(runs[at]?.id ?? null);
  };

  const outcome = source.outcomeOf(run);
  // The strip's window keeps the run shown inside it; the oldest at the left.
  const start = Math.max(0, Math.min(index - STRIP / 2, runs.length - STRIP));
  const shown = runs.slice(start, start + STRIP).toReversed();

  return (
    <div
      role="status"
      aria-live="polite"
      ref={dock}
      /* eslint-disable-next-line react/forbid-dom-props -- a centre measured from what stands
         beside it each time either moves: a value no class can carry (RULES.md 15.3). */
      style={left === null || isPhone ? undefined : { left }}
      className={cn(
        'absolute z-10',
        isPhone
          ? // Above the bar, as wide.
            'right-2.5 bottom-20.5 left-[calc(var(--rail-inset,0px)+10px)]'
          : 'bottom-4 -translate-x-1/2',
        isPhone
          ? undefined
          : left === null
            ? 'left-1/2'
            : 'transition-[left] duration-420 ease-[cubic-bezier(0.16,1,0.3,1)]',
      )}
    >
      <Island
        label={t('editor.trace.label', 'Run trace')}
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
        <span className="flex min-w-0 grow flex-col pr-2.5 pl-1.5">
          <b className="truncate text-ui-sm font-medium">
            {isPhone ? outcome.label : `${outcome.label} · ${runDayTime(run.time)}`}
          </b>
          <small className="truncate text-caption text-foreground-subtle">
            {/* On a phone the time stands here, where nothing cuts it: it tells the runs apart. */}
            {[
              ...(isPhone ? [runDayTime(run.time)] : []),
              source.lineOf(run),
              ...(run.durationMs === null ? [] : [formatDuration(run.durationMs)]),
            ].join(' · ')}
          </small>
        </span>
        <IslandDivider />
        <IconButton
          label={t('editor.trace.older', 'Older run')}
          title={t('editor.trace.older', 'Older run')}
          disabled={index >= runs.length - 1}
          onClick={() => {
            showAt(index + 1);
          }}
        >
          <AppIcon id="chevron-left" size={16} />
        </IconButton>
        {isSlim || isPhone ? null : (
          <RunStrip
            size="dock"
            label={t('editor.trace.lastRuns', 'Last runs')}
            runs={shown.map((each) => ({
              id: each.id,
              result: source.barOf(each),
              title: `${source.outcomeOf(each).label} · ${runDayTime(each.time)}`,
            }))}
            slots={shown.length}
            currentId={run.id}
            onPick={showRun}
          />
        )}
        <IconButton
          label={t('editor.trace.newer', 'Newer run')}
          title={t('editor.trace.newer', 'Newer run')}
          disabled={index === 0}
          onClick={() => {
            showAt(index - 1);
          }}
        >
          <AppIcon id="chevron-right" size={16} />
        </IconButton>
        <IslandDivider />
        <Button
          variant="bare"
          size="compact"
          title={t('editor.trace.exitTitle', 'Back to editing')}
          onClick={() => {
            showRun(null);
          }}
        >
          <AppIcon id="x" size={14} />
          <span className="max-sm:sr-only">{t('editor.trace.exit', 'Exit')}</span>
        </Button>
      </Island>
    </div>
  );
}
