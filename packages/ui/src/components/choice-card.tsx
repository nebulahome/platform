/**
 * One choice of a list a person picks one of: its radio on the left, then what it is, then
 * anything about it on the right. A choice that cannot be taken is greyed with no radio, its
 * reason on the right.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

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
};

/**
 * Renders the choice.
 *
 * @param props - See {@link ChoiceCardProps}.
 * @returns The card.
 */
export function ChoiceCard(props: ChoiceCardProps) {
  const { isChosen, isDisabled = false, onSelect, children, trailing, extra } = props;

  return (
    <div
      className={cn(
        'flex flex-col rounded-inner border focus-within:shadow-focus',
        isChosen
          ? 'border-primary/70 bg-primary/8 ring-1 ring-primary/30'
          : 'border-border bg-surface hover:border-border-strong',
        isDisabled && 'opacity-55 hover:border-border',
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
        <span
          aria-hidden="true"
          className={cn(
            'flex size-4.5 shrink-0 items-center justify-center rounded-full border-[1.5px]',
            isDisabled ? 'invisible' : isChosen ? 'border-primary' : 'border-foreground-subtle',
          )}
        >
          {isChosen ? <span className="size-2 rounded-full bg-primary" /> : null}
        </span>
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
