/**
 * An icon in a rounded square: the mark at the head of a row, a card, a dialog. The square's
 * colour is the icon's at a low alpha, or the raised surface for a neutral one.
 *
 * The curve follows the size, so a small well sits in a chip's curve and a large one in a card's:
 * 26 and 28 a chip, 32 and 36 a field, 40 and 44 a tile, 48 an inner card.
 *
 * A well can also be drawn in a tag colour (`tagColor`, which wins over `tone`), solid (the chosen
 * row of a picker), dashed and empty (a "No room" row), and round (an entity, beside the square
 * wells of devices).
 */
import { cva, type VariantProps } from 'class-variance-authority';
import type { ReactNode } from 'react';

import type { TagColor } from '@nebulahome/contracts';

import { cn } from '../lib/cn.js';
import { TAG_TINT_CLASSES } from '../lib/tag-colors.js';

const well = cva('flex shrink-0 items-center justify-center', {
  variants: {
    size: {
      26: 'size-6.5 rounded-chip',
      28: 'size-7 rounded-chip',
      32: 'size-8 rounded-field',
      36: 'size-9 rounded-field',
      40: 'size-10 rounded-tile',
      44: 'size-11 rounded-tile',
      48: 'size-12 rounded-inner',
    },
    tone: {
      neutral: 'bg-surface-raised text-foreground-muted',
      primary: 'bg-primary/14 text-primary',
      success: 'bg-success/14 text-success',
      warning: 'bg-warning/14 text-warning',
      danger: 'bg-danger/14 text-danger',
      cyan: 'bg-cyan/14 text-cyan',
      violet: 'bg-violet/14 text-violet',
      thread: 'bg-thread/14 text-thread',
      bluetooth: 'bg-bluetooth/14 text-bluetooth',
      infrared: 'bg-infrared/14 text-infrared',
      serial: 'bg-serial/14 text-serial',
      solid: 'bg-primary text-primary-foreground',
    },
    look: {
      soft: '',
      framed: 'border border-border-strong',
      dashed: 'border border-dashed border-border-strong bg-transparent',
    },
    shape: { square: '', round: 'rounded-full' },
  },
  defaultVariants: { size: 36, tone: 'neutral', look: 'soft', shape: 'square' },
});

/** What an icon well needs. */
export type IconWellProps = VariantProps<typeof well> & {
  /** The icon, or a short mark (a letter, a count). */
  readonly children: ReactNode;

  /**
   * A tag colour to draw it in: a faint fill and the glyph in the colour, the border too when
   * `framed`. Wins over `tone`.
   */
  readonly tagColor?: TagColor | undefined;

  /**
   * Whether what it stands for is at work now: a ring in its tone pulses round it (an automation
   * that is running). The words beside it say so; the ring only shows it.
   */
  readonly isBusy?: boolean;

  /** Layout only. */
  readonly className?: string | undefined;
};

/**
 * Renders an icon in its well.
 *
 * @param props - See {@link IconWellProps}.
 * @returns The well.
 */
export function IconWell(props: IconWellProps) {
  const { children, size, tone, look, shape, tagColor, isBusy = false, className } = props;

  return (
    <span
      className={cn(
        well({ size, tone: tagColor === undefined ? tone : null, look, shape }),
        tagColor === undefined ? null : TAG_TINT_CLASSES[tagColor],
        isBusy ? 'icon-well-busy relative' : null,
        className,
      )}
    >
      {children}
    </span>
  );
}
