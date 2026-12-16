/**
 * One choice of a list a person picks one of: its radio on the left, then what it is, then
 * anything about it on the right. A choice that cannot be taken is greyed with no radio, its
 * reason on the right. The choices sit in {@link ChoiceCards}, which names them and moves between
 * them with the arrow keys.
 *
 * For choices that carry more than words - an icon, a signal, fields of their own, a heading between
 * two of them. A name with a line under it is a `RadioGroup` of cards.
 */
import type { KeyboardEvent, ReactNode, Ref } from 'react';

import { cn } from '../lib/cn.js';

import { RadioMark } from './radio-mark.js';

/** What the choice needs. */
export type ChoiceCardProps = {
  /** Whether it is the one picked. */
  readonly isChosen: boolean;

  /** Whether it cannot be picked. */
  readonly isDisabled?: boolean;

  /** Picks it. */
  readonly onSelect: () => void;

  /** What it is. */
  readonly children: ReactNode;

  /** What is said of it on the right. */
  readonly trailing?: ReactNode;

  /** The caller's classes, for its button. */
  readonly className?: string;

  /** Fields under the choice, shown while it is chosen: outside its button, in its card. */
  readonly extra?: ReactNode;

  /** Whether it lifts a little under the pointer: a card that starts something (onboarding). */
  readonly isLifted?: boolean;
};

/**
 * Renders the choice.
 *
 * @param props - See {@link ChoiceCardProps}.
 * @returns The card.
 */
export function ChoiceCard(props: ChoiceCardProps) {
  const {
    isChosen,
    isDisabled = false,
    onSelect,
    children,
    trailing,
    extra,
    isLifted = false,
  } = props;

  return (
    <div
      className={cn(
        'flex flex-col rounded-inner border focus-within:shadow-focus',
        isChosen
          ? 'border-primary/70 bg-primary/8 ring-1 ring-primary/30'
          : 'border-border bg-surface hover:border-border-strong',
        isDisabled && 'opacity-55 hover:border-border',
        isLifted &&
          'transition-[border-color,background-color,translate] duration-[140ms,140ms,200ms] ease-[ease,ease,cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5',
      )}
    >
      <button
        type="button"
        role="radio"
        aria-checked={isChosen}
        disabled={isDisabled}
        onClick={onSelect}
        className={cn(
          'flex w-full items-center gap-3.5 px-4 py-3 text-left focus-visible:outline-none',
          isDisabled && 'cursor-default',
          props.className,
        )}
      >
        <RadioMark isChosen={isChosen} {...(isDisabled ? { className: 'invisible' } : {})} />
        <span className="flex min-w-0 grow items-center gap-3">{children}</span>
        {trailing === undefined ? null : (
          <span className="flex shrink-0 items-center gap-3 text-ui-sm text-foreground-muted">
            {trailing}
          </span>
        )}
      </button>
      {isChosen && extra !== undefined ? <div className="px-4 pb-4 pl-12">{extra}</div> : null}
    </div>
  );
}

/** What the group needs. */
export type ChoiceCardsProps = {
  /** What is being chosen, read out with the group. */
  readonly label: string;

  /** The {@link ChoiceCard}s, or any buttons that are radios, and what stands between them. */
  readonly children: ReactNode;

  /** Layout only: a grid, a list that scrolls. */
  readonly className?: string;

  /** The group's element: for a list that scrolls its chosen choice into sight. */
  readonly ref?: Ref<HTMLDivElement>;
};

/** Where each arrow key goes among the choices. */
const STEPS: Readonly<Record<string, number>> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

/**
 * Renders the group: one under the other, unless the caller lays them out.
 *
 * @param props - See {@link ChoiceCardsProps}.
 * @returns The group.
 */
export function ChoiceCards(props: ChoiceCardsProps) {
  const { label, children, className, ref } = props;

  /**
   * Picks the next choice, or the one before, as a radio group does. A key pressed in a choice's
   * own fields is theirs.
   *
   * @param event - The key.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = STEPS[event.key];
    const choices = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'),
    ];
    const at = choices.findIndex((choice) => choice === event.target);

    if (step === undefined || at === -1) {
      return;
    }

    event.preventDefault();

    const next = choices[(at + step + choices.length) % choices.length];

    next?.focus();
    next?.click();
  };

  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={cn('flex flex-col gap-2 focus-visible:outline-none', className)}
    >
      {children}
    </div>
  );
}
