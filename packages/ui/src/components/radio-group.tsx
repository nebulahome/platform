/**
 * One choice of a few, each with a line saying what it means: how a list is sorted, what an alias
 * reads when a source is missing.
 *
 * Native radios, visually hidden, under the kit's ring ({@link RadioMark}): the inputs keep the
 * keyboard and the group's arrow keys. The whole row is the control; the ring is its picture, so it
 * is hidden from a screen reader.
 *
 * Two looks: lines, one under the other, and cards - a bordered card a choice, lit when chosen -
 * for a choice that weighs more, such as which times of a repeating event a change is for. A line
 * may carry a control at its end (a repeat that ends On a date, After a number of times): it sits
 * beside the row's label, not inside it, so pressing it never presses the radio. A card may carry a
 * reading at its end instead, inside it ("3 rooms"): part of the choice, so pressing it picks it.
 *
 * Small cards are the tight list of a form (which floor a room is on): 46 px rows 4 px apart, on
 * the raised ground, with their label read like a field's.
 */
import { useId, type ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { FIELD_LABEL_CLASSES } from './field-shell.js';
import { GroupLabel } from './group-label.js';
import { RadioMark } from './radio-mark.js';

/** One choice. */
export type RadioOption<TValue extends string> = {
  /** What choosing it stores. */
  readonly value: TValue;

  /** What it says. */
  readonly label: ReactNode;

  /** A line under it: what it means. */
  readonly note?: ReactNode;

  /** A control at the end of the row, which belongs with the choice: a day, a count. */
  readonly trail?: ReactNode;

  /** A quiet reading at the end of the row, inside it: how many rooms a floor has. */
  readonly meta?: ReactNode;
};

/** What the group needs. */
export type RadioGroupProps<TValue extends string> = {
  /** What is being chosen, read out with the group. */
  readonly label: string;

  /** Whether the label is drawn or only announced. */
  readonly isLabelHidden?: boolean;

  /** The choices, in order. */
  readonly options: readonly RadioOption<TValue>[];

  /** The one chosen. */
  readonly value: TValue;

  /** Called with the one chosen. */
  readonly onChange: (value: TValue) => void;

  /** Lines, one under the other (the default), or a card a choice. */
  readonly look?: 'lines' | 'cards';

  /** Cards only: medium (the default) or small, the tight list of a form. */
  readonly size?: 'medium' | 'small';

  /** How the label reads: a group's small capitals (the default), or a field's label. */
  readonly labelLook?: 'group' | 'field';

  /** Layout of the list of choices alone, not its label: a height it scrolls in. */
  readonly listClassName?: string;

  /** Anything extra for the outer element. */
  readonly className?: string;
};

/**
 * Renders the group.
 *
 * @param props - See {@link RadioGroupProps}.
 * @returns The group.
 */
export function RadioGroup<TValue extends string>(props: RadioGroupProps<TValue>) {
  const {
    label,
    isLabelHidden = false,
    options,
    value,
    onChange,
    look = 'lines',
    size = 'medium',
    labelLook = 'group',
  } = props;
  const name = useId();
  const isCards = look === 'cards';
  const isSmall = isCards && size === 'small';

  return (
    <fieldset className={cn('flex flex-col', props.className)}>
      {labelLook === 'field' ? (
        <legend className={cn('mb-2', FIELD_LABEL_CLASSES, isLabelHidden && 'sr-only')}>
          {label}
        </legend>
      ) : (
        <GroupLabel as="legend" className={cn('mb-1.5', isLabelHidden ? 'sr-only' : undefined)}>
          {label}
        </GroupLabel>
      )}
      <div
        className={cn(
          'flex flex-col',
          isSmall ? 'gap-1' : isCards ? 'gap-2.5' : 'gap-1',
          props.listClassName,
        )}
      >
        {options.map((option) => {
          const isChosen = option.value === value;
          const row = (
            <label
              key={option.value}
              className={cn(
                'flex cursor-pointer text-ui',
                isSmall
                  ? 'min-h-11.5 items-center gap-3 rounded-tile border pr-3.5 pl-3 transition-colors duration-120'
                  : isCards
                    ? 'items-start gap-3 rounded-inner border px-4 py-3.5 transition-colors'
                    : 'items-start gap-2.5 rounded-field px-1 py-1.5',
                isSmall &&
                  (isChosen
                    ? 'border-[color-mix(in_srgb,var(--color-primary)_70%,var(--color-border-strong))] bg-primary-soft'
                    : 'border-border bg-surface-raised hover:bg-surface-high'),
                isCards &&
                  !isSmall &&
                  (isChosen
                    ? 'border-primary/60 bg-primary/7'
                    : 'border-border bg-well hover:border-border-strong'),
                option.trail === undefined ? undefined : 'min-w-0 grow',
              )}
            >
              <input
                type="radio"
                name={name}
                className="peer sr-only"
                checked={isChosen}
                onChange={() => {
                  onChange(option.value);
                }}
              />
              <RadioMark
                isChosen={isChosen}
                size={isSmall ? 'large' : 'medium'}
                className={cn(
                  !isSmall && 'mt-0.5',
                  'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary',
                )}
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={cn('text-foreground', isCards && 'font-medium')}>
                  {option.label}
                </span>
                {option.note === undefined ? null : (
                  <span
                    className={cn(
                      'text-foreground-subtle',
                      isCards ? 'text-caption' : 'text-ui-sm',
                    )}
                  >
                    {option.note}
                  </span>
                )}
              </span>
              {option.meta === undefined ? null : (
                <span className="ml-auto shrink-0 text-ui-sm text-foreground-muted tabular">
                  {option.meta}
                </span>
              )}
            </label>
          );

          return option.trail === undefined ? (
            row
          ) : (
            <div key={option.value} className="flex items-center gap-3">
              {row}
              <div className="shrink-0">{option.trail}</div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
