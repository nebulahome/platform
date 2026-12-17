/**
 * A short fact in a colour, inline: "Router", "Same network", "Paired". Sentence case, no dot,
 * a frame and a ground in the tone at a low alpha.
 *
 * It is not a status (that is `Pill`, with its dot) nor a mono label in capitals (`Badge`).
 */
import { cva, type VariantProps } from 'class-variance-authority';
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

const chip = cva(
  'inline-flex items-center gap-1 rounded-pill border text-caption whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'border-border-strong text-foreground-muted',
        // On a raised ground, for a chip inside a button (a name suggested): its button lights it.
        quiet:
          'border-border bg-surface-raised text-foreground-muted transition-colors duration-120',
        primary: 'border-primary/45 bg-primary/10 text-primary',
        success: 'border-success/45 bg-success/10 text-success',
        warning: 'border-warning/45 bg-warning/10 text-warning',
        danger: 'border-danger/45 bg-danger/10 text-danger',
        cyan: 'border-cyan/45 bg-cyan/10 text-cyan',
        thread: 'border-thread/45 bg-thread/10 text-thread',
        bluetooth: 'border-bluetooth/45 bg-bluetooth/10 text-bluetooth',
        infrared: 'border-infrared/45 bg-infrared/10 text-infrared',
        serial: 'border-serial/45 bg-serial/10 text-serial',
      },
      size: {
        small: 'h-5 px-1.5',
        medium: 'h-5.5 px-2',
        large: 'h-8 gap-1.5 pr-2.75 pl-2.25 text-ui-sm',
      },
    },
    defaultVariants: { tone: 'neutral', size: 'medium' },
  },
);

/** What a chip needs. */
export type ChipProps = VariantProps<typeof chip> & {
  /** The words. */
  readonly children: ReactNode;

  /** A glyph before them. */
  readonly icon?: ReactNode;

  /** What it says in full, when the words are short. */
  readonly title?: string;
};

/**
 * Renders a chip.
 *
 * @param props - See {@link ChipProps}.
 * @returns The chip.
 */
export function Chip(props: ChipProps) {
  const { children, icon, tone, size, title } = props;

  return (
    <span title={title} className={cn(chip({ tone, size }))}>
      {icon}
      {children}
    </span>
  );
}
