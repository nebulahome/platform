/**
 * What happened, one step under the other: a mark in the step's tone, what it did, and a line under
 * it when there is more to say. An automation's run and the lines that led to a problem are both.
 */
import type { ReactNode } from 'react';

import { cn } from '@nebulahome/ui';

/** How a step went. */
export type StepTone = 'success' | 'warning' | 'danger' | 'neutral';

/** The colour of a step's mark. */
const TONE_CLASSES: Readonly<Record<StepTone, string>> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  neutral: 'text-foreground-subtle',
};

/** One step. */
export type Step = {
  readonly key: string;
  readonly tone: StepTone;

  /** What it did. */
  readonly line: ReactNode;

  /** More about it; red when it is why the step failed. */
  readonly detail?: { readonly text: string; readonly isFailure: boolean } | undefined;
};

/**
 * Renders the steps.
 *
 * @param props - The steps.
 * @param props.steps - The steps, first to last.
 * @returns The list.
 */
export function StepList(props: { readonly steps: readonly Step[] }) {
  return (
    <ol className="flex flex-col gap-1.5">
      {props.steps.map((step) => (
        <li key={step.key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          <span
            aria-hidden="true"
            className={cn('mt-1.5 size-1.5 rounded-full bg-current', TONE_CLASSES[step.tone])}
          />
          <span className="flex min-w-0 flex-col">
            <span className="text-caption text-foreground">{step.line}</span>
            {step.detail === undefined ? null : (
              <span
                className={cn(
                  'text-caption break-words',
                  step.detail.isFailure ? 'text-danger' : 'text-foreground-subtle',
                )}
              >
                {step.detail.text}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
