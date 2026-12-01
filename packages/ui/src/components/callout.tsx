/**
 * A notice in a page: what happens, then what still works and the one thing to do. A coloured
 * card with its glyph in a well: cyan for what is only said, green for what went right, amber for
 * what needs doing, red for what stopped. A status for a screen reader, or a note when it only
 * informs.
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
} as const;

/** What a callout needs. */
export type CalloutProps = {
  /** What it says by its colour. */
  readonly tone: keyof typeof TONE_CLASSES;

  /** Its glyph. */
  readonly icon: UiIconId;

  /** What happens. */
  readonly title: ReactNode;

  /** What still works, what to do. */
  readonly children?: ReactNode;
};

/**
 * Renders a callout.
 *
 * @param props - See {@link CalloutProps}.
 * @returns The callout.
 */
export function Callout(props: CalloutProps) {
  const { tone, icon, title, children } = props;
  const look = TONE_CLASSES[tone];

  return (
    <section
      role={tone === 'info' ? 'note' : 'status'}
      className={cn('flex items-start gap-3.5 rounded-card border px-4.5 py-4', look.card)}
    >
      <span
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-field',
          look.well,
        )}
      >
        <AppIcon id={icon} className="size-4.5" />
      </span>
      <div className="flex min-w-0 grow flex-col gap-2">
        <span className="text-ui font-medium text-foreground">{title}</span>
        {children}
      </div>
    </section>
  );
}
