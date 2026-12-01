/**
 * The mark before a dialog's title: a glyph in a 44px square on its colour's ground, framed in the
 * same colour. Passed to `Modal` as `lead`.
 *
 * Neutral is a raised square with the glyph in the primary colour: a dialog about something,
 * rather than one that warns. A tag's colour paints it for a thing the owner coloured.
 */
import type { ReactNode } from 'react';

import type { TagColor } from '@nebulahome/contracts';

import { cn } from '../lib/cn.js';
import { TAG_TINT_CLASSES } from '../lib/tag-colors.js';

/** The ground, the frame and the glyph of each tone. */
const TONE_CLASSES = {
  neutral: 'border-border-strong bg-surface-raised text-primary',
  primary: 'border-primary/40 bg-primary/12 text-primary',
  success: 'border-success/40 bg-success-soft text-success',
  warning: 'border-warning/40 bg-warning/12 text-warning',
  danger: 'border-danger/40 bg-danger/12 text-danger',
} as const;

/** What a dialog's mark can say. */
export type ModalMarkTone = keyof typeof TONE_CLASSES;

/** What a dialog's mark needs. */
export type ModalMarkProps = {
  /** The glyph. */
  readonly children: ReactNode;

  /** What the dialog is: about something, a creation, a success, a warning, a removal. */
  readonly tone?: ModalMarkTone;

  /** A tag's colour instead of a tone, for something the owner coloured. */
  readonly tagColor?: TagColor;
};

/**
 * Renders a dialog's mark.
 *
 * @param props - See {@link ModalMarkProps}.
 * @returns The mark.
 */
export function ModalMark(props: ModalMarkProps) {
  const { children, tone = 'neutral', tagColor } = props;

  return (
    <span
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-tile border',
        tagColor === undefined ? TONE_CLASSES[tone] : TAG_TINT_CLASSES[tagColor],
      )}
    >
      {children}
    </span>
  );
}
