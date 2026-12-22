/**
 * A few choices as chips, any number of them on at once: the states a condition accepts, the
 * months a time fires in.
 *
 * The weekday picker's look, for any list short enough to read at a glance. Each chip is a
 * checkbox hidden behind its label, so the keyboard and a screen reader get the control they
 * expect. A chip may lead with a mark of its own (a calendar model's token), and the chips may
 * hold one choice at most: pressing another moves it, pressing the one on lets it go.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { CheckGlyph } from './check-mark.js';

/** One chip. */
export type ChipChoice = {
  readonly value: string;
  readonly label: string;

  /** A mark before the label: a model's token. */
  readonly leading?: ReactNode;

  /** A line under the label: the part of a device it is. The chips then stand in two columns. */
  readonly note?: string;

  /** Tooltip text rendered on the chip. */
  readonly title?: string;
};

/** What the chips need. */
export type ChoiceChipsProps = {
  /** What the group is, to a screen reader. */
  readonly label: string;

  /** The chips, in order. */
  readonly options: readonly ChipChoice[];

  /** The ones on. */
  readonly value: readonly string[];

  /** Called with the ones on now, in the chips' order. */
  readonly onChange: (value: string[]) => void;

  readonly className?: string;

  /** Whether a chosen chip shows a tick, as the board's rooms do. */
  readonly hasCheck?: boolean;

  /** Whether the chips only show what is on, for somebody who may not change it. */
  readonly isDisabled?: boolean;

  /** Whether one chip at most is on: an event's model. */
  readonly isSingle?: boolean;

  /** Visual treatment for chosen chips: `neutral` (default) or `exclude` (dashed strike-through). */
  readonly tone?: 'neutral' | 'exclude';
};

/**
 * Renders the chips.
 *
 * @param props - See {@link ChoiceChipsProps}.
 * @returns The chips.
 */
export function ChoiceChips(props: ChoiceChipsProps) {
  const {
    label,
    options,
    value,
    onChange,
    className,
    hasCheck = false,
    isSingle = false,
    isDisabled = false,
    tone = 'neutral',
  } = props;
  const isExclude = tone === 'exclude';
  const isTall = options.some((option) => option.note !== undefined);

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(isTall ? 'grid grid-cols-2 gap-1.5' : 'flex flex-wrap gap-1.5', className)}
    >
      {options.map((option) => {
        const isChosen = value.includes(option.value);

        return (
          <label
            key={option.value}
            title={option.title}
            className={cn(
              'flex items-center border text-ui',
              isTall ? 'min-h-11.5 min-w-0 rounded-field py-1.5' : 'h-control-sm rounded-chip',
              isTall && option.leading !== undefined ? 'px-2.5' : 'px-3',
              isDisabled ? 'cursor-default opacity-60' : 'press cursor-pointer',
              option.leading !== undefined && (isTall ? 'gap-2' : 'gap-1.75 pl-1.25'),
              isChosen
                ? isExclude
                  ? 'border-dashed border-border-strong bg-transparent text-foreground-subtle line-through'
                  : // Chosen reads in the colour of the lane it sits in (N-Blocks-*), the accent elsewhere.
                    'border-[color-mix(in_srgb,var(--lane,var(--color-primary))_60%,transparent)] bg-[color-mix(in_srgb,var(--lane,var(--color-primary))_14%,transparent)] text-foreground'
                : 'border-border-strong text-foreground-muted hover:text-foreground',
            )}
          >
            <input
              type="checkbox"
              disabled={isDisabled}
              checked={isChosen}
              className="sr-only"
              onChange={() => {
                onChange(
                  isSingle
                    ? isChosen
                      ? []
                      : [option.value]
                    : options
                        .map((one) => one.value)
                        .filter((one) => (one === option.value ? !isChosen : value.includes(one))),
                );
              }}
            />
            {hasCheck && !isExclude ? (
              // Kept, and its room with it: the tick draws in as the chip makes room for it.
              <span
                className={cn(
                  'flex shrink-0 overflow-hidden transition-[width,margin] duration-180',
                  isChosen ? 'mr-1.5 w-3' : 'w-0',
                )}
              >
                <CheckGlyph size={12} isShown={isChosen} />
              </span>
            ) : null}
            {option.leading === undefined ? null : (
              <span className={cn('flex shrink-0', isExclude && isChosen && 'opacity-40')}>
                {option.leading}
              </span>
            )}
            {isTall ? (
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-ui-sm font-medium">{option.label}</span>
                {option.note === undefined ? null : (
                  <span className="truncate text-caption text-foreground-subtle no-underline">
                    {option.note}
                  </span>
                )}
              </span>
            ) : (
              option.label
            )}
          </label>
        );
      })}
    </div>
  );
}
