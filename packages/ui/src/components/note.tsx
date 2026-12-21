/**
 * A banner across the top of a page or a block: something to know before using what is under it.
 * The dashboard editor's "Everyone who uses Home sees the change" (`accent`); the automations'
 * "Nothing runs these yet" (`warning`); a failure that stops the page (`danger`).
 *
 * A soft ground of its colour with a 1px edge of the same, a glyph that says which kind it is, the
 * sentence, and room on the right for the one action it asks for.
 */
import type { ReactNode } from 'react';

import type { UiIconId } from '../icons/ui-set.js';
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';

/** What kind of thing the banner says; `success` for what a check found, ready to use. */
export type NoteTone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral';

/** The look of each kind. */
const TONES: Record<
  NoteTone,
  { readonly icon: UiIconId; readonly box: string; readonly glyph: string; readonly text?: string }
> = {
  accent: {
    icon: 'info',
    box: 'border-primary-ring bg-primary-soft',
    glyph: 'text-primary',
  },
  success: {
    icon: 'circle-check',
    box: 'border-success/30 bg-success-soft',
    glyph: 'text-success',
  },
  warning: {
    icon: 'triangle-alert',
    box: 'border-warning-line bg-warning-soft',
    glyph: 'text-warning',
  },
  danger: {
    icon: 'circle-x',
    box: 'border-danger-line bg-danger-soft',
    glyph: 'text-danger',
  },
  // A plain fact about what sits under it - a block a run never reached - with no alarm in it.
  neutral: {
    icon: 'info',
    box: 'border-border bg-surface-raised',
    glyph: 'text-foreground-subtle',
    text: 'text-foreground-muted',
  },
};

/** What a banner needs. */
export type NoteProps = {
  /** What kind of thing it says. */
  readonly tone: NoteTone;

  /** The sentence, with its first words in weight 500 when they name the fact. */
  readonly children: ReactNode;

  /** The one action it asks for. */
  readonly action?: ReactNode;

  /** `compact` for a banner nested inside a settings row or card. Defaults to `default`. */
  readonly size?: 'default' | 'compact';

  /** Anything extra for the outer element. */
  readonly className?: string;
};

/**
 * Renders a banner.
 *
 * @param props - See {@link NoteProps}.
 * @returns The banner.
 */
export function Note(props: NoteProps) {
  const { tone, children, action, size = 'default', className } = props;
  const isCompact = size === 'compact';
  const look = TONES[tone];

  return (
    <div
      role={tone === 'accent' || tone === 'neutral' ? 'note' : 'status'}
      className={cn(
        'flex flex-wrap items-center gap-y-2 rounded-inner border',
        isCompact ? 'gap-x-2.5 px-3 py-2.5' : 'gap-x-3 px-4 py-3',
        look.box,
        className,
      )}
    >
      <AppIcon id={look.icon} size={isCompact ? 14 : 16} className={cn('shrink-0', look.glyph)} />
      {/* A fixed basis keeps a long sentence beside its icon; only the action drops a line. */}
      <p
        className={cn(
          'min-w-0 grow basis-48',
          isCompact ? 'text-ui-sm' : 'text-ui',
          look.text ?? 'text-foreground',
        )}
      >
        {children}
      </p>
      {action}
    </div>
  );
}
