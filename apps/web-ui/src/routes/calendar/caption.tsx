/**
 * A short note under a group of the calendar's settings or a dialog's fields: a glyph that says
 * what it is about (a lock, a link, the Wi-Fi), then a quiet line.
 */
import type { ReactNode } from 'react';

import { AppIcon, cn, type UiIconId } from '@nebulahome/ui';

/** What a caption needs. */
export type CaptionProps = {
  /** The glyph before the line. */
  readonly icon: UiIconId;

  /** The line. */
  readonly children: ReactNode;

  /** Layout only: margins, padding. */
  readonly className?: string | undefined;
};

/**
 * Renders a caption.
 *
 * @param props - See {@link CaptionProps}.
 * @returns The caption.
 */
export function Caption(props: CaptionProps) {
  return (
    <span
      className={cn('flex items-center gap-2 text-caption text-foreground-subtle', props.className)}
    >
      <AppIcon id={props.icon} size={14} className="shrink-0" />
      {props.children}
    </span>
  );
}
