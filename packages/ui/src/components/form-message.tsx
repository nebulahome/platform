/**
 * A line under a form that says how it went: what failed (danger, read out at once), what worked
 * (success) or a quiet note (muted). Long errors belong in a card of their own, not here.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

/** The colour of each tone. */
const TONE_CLASSES = {
  danger: 'text-danger',
  warning: 'text-warning',
  success: 'text-success',
  muted: 'text-foreground-muted',
} as const;

/** What a form message needs. */
export type FormMessageProps = {
  /** What to say. */
  readonly children: ReactNode;

  /** Danger is an alert, read out as it appears; the others are a status. */
  readonly tone?: keyof typeof TONE_CLASSES;

  /** A glyph before the words. */
  readonly icon?: ReactNode;

  /** The element it is: a paragraph, or a span inside a line. */
  readonly as?: 'p' | 'span';

  /** Layout only. */
  readonly className?: string | undefined;
};

/**
 * Renders a form's message.
 *
 * @param props - See {@link FormMessageProps}.
 * @returns The message.
 */
export function FormMessage(props: FormMessageProps) {
  const { children, tone = 'danger', icon, as: Element = 'p', className } = props;

  return (
    <Element
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'text-ui',
        TONE_CLASSES[tone],
        icon === undefined ? undefined : 'flex items-center gap-2',
        className,
      )}
    >
      {icon}
      {children}
    </Element>
  );
}
