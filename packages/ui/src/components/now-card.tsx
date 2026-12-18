/**
 * How a block, or a thing, is right now: the one place a panel shows live information.
 *
 * A card tinted from its top-left corner in its tone - the lane of the block, or what the fact
 * means (it holds, it does not, it is off, it cannot be read) - with an icon well, a small label
 * in capitals, the fact in a larger line and a note under it. A picture can follow across the
 * whole card: a threshold bar, a day, the sun's arc.
 *
 * Every other line of a panel is a setting; this is the only one that changes on its own, so it
 * is the only one with a ground of its own.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

/** What the card's tone means. */
export type NowCardTone = 'lane' | 'success' | 'neutral' | 'warning' | 'danger';

/** The colour each tone reads from: the lane's, or one of the meanings. */
const TONE_COLOUR: Readonly<Record<NowCardTone, string>> = {
  lane: '[--tone:var(--lane)]',
  success: '[--tone:var(--color-success)]',
  neutral: '[--tone:var(--color-foreground-subtle)]',
  warning: '[--tone:var(--color-warning)]',
  danger: '[--tone:var(--color-danger)]',
};

/** What the card needs. */
export type NowCardProps = {
  /** Its colour: the block's lane (`lane`, read from `--lane`), or what the fact means. */
  readonly tone: NowCardTone;

  /** The glyph in its well, an `AppIcon` of 19px. */
  readonly icon: ReactNode;

  /** What the fact is: "Right now", "Next", "Last call". */
  readonly label: string;

  /** The fact: "Front door is Closed", "Tomorrow at 07:30". */
  readonly value: ReactNode;

  /** A line under it saying what the fact means for the block. */
  readonly note?: ReactNode;

  /** A picture across the card under the words: a threshold bar, a day, the sun's arc. */
  readonly children?: ReactNode;

  /** Whether a screen reader is told when the fact changes. */
  readonly isLive?: boolean;
};

/**
 * Renders the card.
 *
 * @param props - See {@link NowCardProps}.
 * @returns The card.
 */
export function NowCard(props: NowCardProps) {
  const { tone, icon, label, value, note, children, isLive = false } = props;

  return (
    <section
      aria-live={isLive ? 'polite' : undefined}
      aria-label={label}
      className={cn(
        TONE_COLOUR[tone],
        // Read by the panel section after it, which then drops its hairline.
        'now-card',
        // What its pictures read: a darker track, the tone for their marks, the card's ground.
        '[--now-ground:var(--color-surface-raised)] [--now-mark:var(--tone)] [--now-track:rgb(5_6_12/0.45)]',
        'mx-4 mt-0.5 mb-3 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1',
        'rounded-2xl py-3.5 pr-3.5 pl-3',
        'bg-[radial-gradient(130%_150%_at_0%_0%,color-mix(in_srgb,var(--tone)_20%,transparent),color-mix(in_srgb,var(--tone)_5%,transparent)_62%,transparent),var(--color-surface-raised)]',
        'shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--tone)_28%,transparent),var(--shadow-edge)]',
      )}
    >
      <span className="flex size-10 items-center justify-center rounded-tile bg-[color-mix(in_srgb,var(--tone)_22%,transparent)] text-[var(--tone)] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--tone)_32%,transparent)]">
        {icon}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-mono text-[10.5px] font-medium tracking-[0.09em] text-[color-mix(in_srgb,var(--tone)_72%,var(--color-foreground))] uppercase">
          {label}
        </span>
        <span className="text-[17px]/[1.25] font-medium tracking-[-0.015em] text-foreground">
          {value}
        </span>
        {note === undefined ? null : (
          <span className="mt-0.5 text-[12.5px]/[1.45] text-foreground-muted">{note}</span>
        )}
      </div>
      {children === undefined ? null : <div className="col-span-full mt-2">{children}</div>}
    </section>
  );
}
