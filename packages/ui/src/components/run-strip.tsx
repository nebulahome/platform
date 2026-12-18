/**
 * The last runs of something as small bars, oldest at the left: done, skipped, failed, running.
 *
 * In an automation's row, twelve slots of 4px bars - a tall green one for a run that did what it
 * does, a short amber one for one its conditions stopped, a tall red one for one that failed, a
 * pulsing cyan one for the run going on now - and a dot for each slot not filled yet. In the run
 * dock over the tree each bar is a button that draws that run on the tree, the one drawn taller
 * and brighter than the rest. A run that has just appeared grows up from the baseline.
 */
import { useState } from 'react';

import type { AutomationRunResult } from '@nebulahome/contracts';

import { cn } from '../lib/cn.js';

/** How a bar reads: what the run came to, or that it is going on. */
type BarLook = 'done' | 'skipped' | 'failed' | 'running';

/**
 * What a run's result looks like as a bar.
 *
 * @param result - How it ended, or that it runs now.
 * @returns Its look.
 */
function lookOf(result: AutomationRunResult | 'running'): BarLook {
  switch (result) {
    case 'success': {
      return 'done';
    }
    case 'condition_not_met': {
      return 'skipped';
    }
    case 'running': {
      return 'running';
    }
    default: {
      return 'failed';
    }
  }
}

/** The colour of each look. */
const COLOURS: Readonly<Record<BarLook, string>> = {
  done: 'bg-success',
  skipped: 'bg-warning',
  failed: 'bg-danger',
  running: 'run-strip-live bg-cyan',
};

/** One run. */
export type RunStripRun = {
  readonly id: string;

  /** How it ended, or `running`. */
  readonly result: AutomationRunResult | 'running';

  /** Its line on hover: "Done · today 18:42". */
  readonly title: string;
};

/** What the strip needs. */
export type RunStripProps = {
  /** What it shows, to a screen reader: "Last runs of Goodnight". */
  readonly label: string;

  /** The runs, oldest first. */
  readonly runs: readonly RunStripRun[];

  /** How many slots a row shows, dots for those not filled: 12 by default. */
  readonly slots?: number;

  /** In a list's row (the default), or the run dock's strip of buttons. */
  readonly size?: 'row' | 'dock';

  /** The run drawn on the tree, in the dock. */
  readonly currentId?: string;

  /** Draws another run on the tree, in the dock. */
  readonly onPick?: (id: string) => void;
};

/**
 * Renders the strip.
 *
 * @param props - See {@link RunStripProps}.
 * @returns The strip.
 */
export function RunStrip(props: RunStripProps) {
  const { label, runs, slots = 12, size = 'row', currentId, onPick } = props;
  const ids = runs.map((run) => run.id);
  const idsKey = ids.join(' ');
  const [drawn, setDrawn] = useState<{
    readonly key: string;
    readonly ids: ReadonlySet<string>;
    readonly fresh: ReadonlySet<string>;
  }>(() => ({ key: idsKey, ids: new Set(ids), fresh: new Set() }));

  // Runs that appear after the first drawing grow in: the ones it had not drawn before.
  if (drawn.key !== idsKey) {
    setDrawn({
      key: idsKey,
      ids: new Set(ids),
      fresh: new Set(ids.filter((id) => !drawn.ids.has(id))),
    });
  }

  const fresh = drawn.fresh;

  if (size === 'dock') {
    return (
      <div role="group" aria-label={label} className="flex items-end">
        {runs.map((run) => {
          const look = lookOf(run.result);
          const isCurrent = run.id === currentId;

          return (
            <button
              key={run.id}
              type="button"
              title={run.title}
              aria-label={run.title}
              aria-current={isCurrent ? 'true' : undefined}
              onClick={() => {
                onPick?.(run.id);
              }}
              className="group/bar flex h-8.5 w-2.5 items-end justify-center rounded-[4px] pb-2"
            >
              <span
                className={cn(
                  'w-1 rounded-[2px] transition-[height,opacity] duration-240 ease-[cubic-bezier(0.16,1,0.3,1)]',
                  COLOURS[look],
                  isCurrent
                    ? cn('opacity-100', look === 'skipped' ? 'h-3' : 'h-5')
                    : cn(
                        look === 'skipped' ? 'h-2' : 'h-3.5',
                        look === 'failed' ? 'opacity-60' : 'opacity-35',
                        'group-hover/bar:opacity-85',
                      ),
                )}
              />
            </button>
          );
        })}
      </div>
    );
  }

  const empty = Math.max(0, slots - runs.length);

  return (
    <span role="img" aria-label={label} className="flex h-6.5 items-end gap-0.75 p-1.25">
      {Array.from({ length: empty }, (unused, index) => (
        <span key={`empty-${String(index)}`} className="h-1 w-1 rounded-[2px] bg-surface-high" />
      ))}
      {runs.slice(-slots).map((run) => {
        const look = lookOf(run.result);

        return (
          <span
            key={run.id}
            title={run.title}
            className={cn(
              'w-1 rounded-[2px]',
              COLOURS[look],
              look === 'skipped' ? 'h-2.25 opacity-70' : 'h-4',
              look === 'done' ? 'opacity-80' : undefined,
              fresh.has(run.id) ? 'run-strip-grow' : undefined,
            )}
          />
        );
      })}
    </span>
  );
}
