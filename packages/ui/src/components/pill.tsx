/**
 * A status in sentence case with a coloured dot: "Running", "Update ready", "Offline". Used in
 * tables and detail heads where a badge's capitals would shout.
 *
 * The dot carries the tone and is never the only carrier: the word stays. Success is on, running
 * or healthy; warning is off, waiting or needs you; danger is failed.
 *
 * As the boards draw it, the word takes the tone too, and the three states that matter - success,
 * warning, danger - sit on their soft ground; neutral is `foreground-muted`: idle, stopped.
 *
 * Bare, it has no ground and no frame: the dot and the word as a line of text, under a tile's name.
 * There only what needs looking at takes its colour, and a line too long for its place is cut.
 */
import { cva } from 'class-variance-authority';
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';
import { TONE_DOT, type DotTone } from '../lib/tone-dot.js';

/** The word and its ground, for each tone. */
const WORD_CLASSES = {
  neutral: 'bg-foreground/4 text-foreground-muted',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  accent: 'bg-foreground/4 text-primary',
  cyan: 'bg-foreground/4 text-cyan',
} as const;

/** The word of a bare pill, for the tones that need looking at. */
const BARE_WORD_CLASSES: Readonly<Partial<Record<DotTone, string>>> = {
  warning: 'text-warning',
  danger: 'text-danger',
};

const pill = cva(
  'inline-flex shrink-0 items-center gap-1.5 rounded-pill border border-border-strong ' +
    'font-medium whitespace-nowrap',
  {
    variants: {
      size: {
        small: 'h-5.5 px-2 text-micro',
        medium: 'h-6 px-2.5 text-caption',
      },
    },
    defaultVariants: { size: 'medium' },
  },
);

/** What a pill can say. */
export type PillTone = DotTone;

/** How tall a pill is drawn. */
export type PillSize = 'small' | 'medium';

/** What a pill needs. */
export type PillProps = {
  /** What the dot says, beside the word. */
  readonly tone?: PillTone;

  /** How tall it sits; defaults to `medium`. */
  readonly size?: PillSize;

  /** `pill`, the default: framed, on its ground. `bare`: a line of text with its dot. */
  readonly look?: 'pill' | 'bare';

  /** Whether the dot pulses: something is being done. */
  readonly isBusy?: boolean;

  /** The status, in words. */
  readonly children: ReactNode;

  /** Anything extra for the outer element. */
  readonly className?: string;
};

/**
 * Renders a status pill.
 *
 * @param props - See {@link PillProps}.
 * @returns The pill.
 */
export function Pill(props: PillProps) {
  const {
    tone = 'neutral',
    size = 'medium',
    look = 'pill',
    isBusy = false,
    children,
    className,
  } = props;
  const dot = (
    <span
      aria-hidden="true"
      className={cn('size-1.5 shrink-0 rounded-full', TONE_DOT[tone], isBusy && 'animate-pulse')}
    />
  );

  return look === 'bare' ? (
    <span
      className={cn(
        'flex min-w-0 items-center gap-1.75',
        BARE_WORD_CLASSES[tone] ?? 'text-foreground-muted',
        className,
      )}
    >
      {dot}
      <span className="truncate">{children}</span>
    </span>
  ) : (
    <span className={cn(pill({ size }), WORD_CLASSES[tone], className)}>
      {dot}
      {children}
    </span>
  );
}
