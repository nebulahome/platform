/**
 * The small capitals over a group of things: "ACCOUNT", "STEP 3 OF 7", the name of a list's
 * section. Mono, the label step, uppercase - the interface raising its voice without raising its
 * size.
 *
 * It says what a group is; it is not a heading of the page. Its margins and padding are the
 * caller's, because they belong to the layout the label sits in.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

/** How a group label reads. */
const TONE_CLASSES = {
  subtle: 'text-foreground-subtle',
  muted: 'text-foreground-muted',
  success: 'text-success',

  /** In the colour of the automation lane it sits in, read from `--lane`: a branch's label. */
  lane: 'text-[var(--lane)]',
} as const;

/** What a group label can say it is. */
export type GroupLabelTone = keyof typeof TONE_CLASSES;

/** What a group label needs. */
export type GroupLabelProps = {
  /** The words. */
  readonly children: ReactNode;

  /** How loud it reads: subtle over most groups, muted where nothing else names it. */
  readonly tone?: GroupLabelTone;

  /** The element it is, for the markup around it: a legend in a fieldset, an item in a list. */
  readonly as?: 'span' | 'div' | 'p' | 'h2' | 'h3' | 'h4' | 'legend' | 'li' | 'dt' | 'th';

  /** Its id, when a group points at it with `aria-labelledby`. */
  readonly id?: string;

  /** Its role, when the element alone does not say it (`presentation` in a listbox). */
  readonly role?: string;

  /** Hidden from a screen reader, where the same words are said another way. */
  readonly 'aria-hidden'?: boolean | 'true';

  /** Layout only: margins, padding, placement. */
  readonly className?: string | undefined;
};

/**
 * Renders a group's label.
 *
 * @param props - See {@link GroupLabelProps}.
 * @returns The label.
 */
export function GroupLabel(props: GroupLabelProps) {
  const { children, tone = 'subtle', as: Element = 'span', className, ...rest } = props;

  return (
    <Element
      {...rest}
      className={cn('font-mono text-label uppercase', TONE_CLASSES[tone], className)}
    >
      {children}
    </Element>
  );
}
