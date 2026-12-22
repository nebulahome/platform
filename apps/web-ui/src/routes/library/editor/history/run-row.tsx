/**
 * One run in a list: how it went and when, what started it, how long it took. It opens into what
 * the list gives it.
 */
import type { ReactNode } from 'react';

import { AppIcon, cn, Collapse, StatusDot } from '@nebulahome/ui';

import { formatDuration } from '@/lib/duration';
import { absoluteTime, runMoment } from '@/lib/format-time';
import type { RunOutcome } from '@/lib/run-outcome';

/** What a run's row needs. */
export type RunRowProps = {
  readonly time: Date;
  readonly outcome: RunOutcome;

  /** Under it: what started it, or why it failed. */
  readonly line: string;

  /** How long it took; null while it is not known. */
  readonly durationMs: number | null;

  readonly isOpen: boolean;
  readonly onToggle: () => void;

  /** What it opens into; null for one that says it all in its line. */
  readonly children: ReactNode;
};

/**
 * Renders the row.
 *
 * @param props - See {@link RunRowProps}.
 * @returns The row.
 */
export function RunRow(props: RunRowProps) {
  const { time, outcome, line, durationMs, isOpen, onToggle, children } = props;

  const said = (
    <>
      <StatusDot isBare tone={outcome.tone} title={outcome.word} />
      <span className="flex min-w-0 grow flex-col">
        <span
          className={cn(
            'text-ui-sm',
            outcome.tone === 'danger' ? 'text-danger' : 'text-foreground',
          )}
        >
          {outcome.word} {runMoment(time)}
        </span>
        <span className="truncate text-caption text-foreground-subtle">{line}</span>
      </span>
    </>
  );

  if (children === null) {
    return (
      <li
        title={absoluteTime(time)}
        className="flex items-center gap-2.5 border-b border-border px-5.5 py-3 last:border-b-0"
      >
        {said}
      </li>
    );
  }

  return (
    <li className="border-b border-border last:border-b-0">
      <button
        type="button"
        aria-expanded={isOpen}
        title={absoluteTime(time)}
        onClick={onToggle}
        className="flex w-full items-center gap-2.5 px-5.5 py-3 text-left transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised focus-visible:outline-none"
      >
        {said}
        <span className="shrink-0 font-mono text-mono-caption text-foreground-subtle">
          {durationMs === null ? '' : formatDuration(durationMs)}
        </span>
        <AppIcon
          id="chevron-right"
          size={13}
          className={cn(
            'shrink-0 text-foreground-subtle transition-transform duration-200',
            isOpen && 'rotate-90',
          )}
        />
      </button>
      <Collapse isOpen={isOpen}>{children}</Collapse>
    </li>
  );
}
