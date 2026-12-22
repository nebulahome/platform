/**
 * A notice in a page: what happens, then what still works and the one thing to do. A coloured
 * card with its glyph in a well: cyan for what is only said, green for what went right, amber for
 * what needs doing, red for what stopped, the interface's own colour for work under way that asks
 * nothing of anybody. A status for a screen reader, or a note when it only informs.
 */
import type { ReactNode } from 'react';

import type { UiIconId } from '../icons/ui-set.js';
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';

/** The card and the glyph's well of each tone. */
const TONE_CLASSES = {
  info: { card: 'border-tag-cyan/40 bg-tag-cyan/6', well: 'bg-tag-cyan/14 text-tag-cyan' },
  success: { card: 'border-success/40 bg-success-soft', well: 'bg-success-soft text-success' },
  warning: { card: 'border-warning-line bg-warning-soft', well: 'bg-warning-soft text-warning' },
  danger: { card: 'border-danger-line bg-danger-soft', well: 'bg-danger-soft text-danger' },
  primary: { card: 'border-primary/30 bg-primary-soft', well: 'bg-primary-soft text-primary' },
} as const;

/** What a callout needs. */
export type CalloutProps = (
  | {
      /** Its glyph. */
      readonly icon: UiIconId;
    }
  | {
      /** A drawing in the glyph's place, with a face of its own. */
      readonly mark: ReactNode;
    }
) & {
  /** What it says by its colour. */
  readonly tone: keyof typeof TONE_CLASSES;

  /** What happens. */
  readonly title: ReactNode;

  /** What still works, what to do. */
  readonly children?: ReactNode;

  /** Its buttons, at the end of the line; under the words where there is no room beside them. */
  readonly action?: ReactNode;

  /** Under all of it, as wide as the card: what a button of `action` unfolds. */
  readonly footer?: ReactNode;
};

/**
 * Renders a callout.
 *
 * @param props - See {@link CalloutProps}.
 * @returns The callout.
 */
export function Callout(props: CalloutProps) {
  const { tone, title, children, action, footer } = props;
  const look = TONE_CLASSES[tone];
  const mark =
    'mark' in props ? (
      props.mark
    ) : (
      <span
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-field',
          look.well,
        )}
      >
        <AppIcon id={props.icon} className="size-4.5" />
      </span>
    );
  const words = (
    <>
      <span className="text-ui font-medium text-foreground">{title}</span>
      {children}
    </>
  );

  return (
    <section
      role={tone === 'info' ? 'note' : 'status'}
      className={cn('rounded-card border px-4.5 py-4', look.card)}
    >
      <div className="flex items-start gap-3.5">
        {mark}
        {action === undefined ? (
          <div className="flex min-w-0 grow flex-col gap-2">{words}</div>
        ) : (
          <div className="flex min-w-0 grow flex-wrap items-center gap-x-3.5 gap-y-2.5">
            <div className="flex min-w-0 grow basis-52 flex-col gap-0.5">{words}</div>
            <div className="flex shrink-0 items-center gap-2">{action}</div>
          </div>
        )}
      </div>
      {footer}
    </section>
  );
}
