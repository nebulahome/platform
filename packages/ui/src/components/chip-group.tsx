/**
 * A row of choices where each one sends a command: a fan's speed, a mode. A radio group of buttons
 * in a pill, the chosen one raised.
 *
 * Not `Segmented`: that is a radio group of real radios, where an arrow key makes the next one the
 * choice. Here each choice is sent to a device, and arrowing across would send them all; a choice
 * is only made by pressing it.
 */
import { cn } from '../lib/cn.js';

/** One choice. */
export type ChipGroupOption = {
  /** What it sends. */
  readonly value: string;

  /** What it says. */
  readonly label: string;
};

/** What a chip group needs. */
export type ChipGroupProps = {
  /** What the choices are of, for a screen reader. */
  readonly label: string;

  /** The choices, in order. */
  readonly options: readonly ChipGroupOption[];

  /** The chosen one, or none. */
  readonly value: string | null;

  /** Called with a choice when a different one is pressed. */
  readonly onChange: (value: string) => void;

  /** Whether nothing can be chosen now. */
  readonly disabled?: boolean;

  /** Layout only: how it sits in its row. */
  readonly className?: string | undefined;
};

/**
 * Renders the choices.
 *
 * @param props - See {@link ChipGroupProps}.
 * @returns The group.
 */
export function ChipGroup(props: ChipGroupProps) {
  const { label, options, value, onChange, disabled = false, className } = props;

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        'flex gap-1 rounded-pill border border-border-strong bg-surface p-1 transition-opacity duration-200',
        disabled && 'opacity-40',
        className,
      )}
    >
      {options.map((option) => {
        const isChosen = option.value === value;

        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isChosen}
            disabled={disabled}
            className={cn(
              'flex h-7 min-w-0 flex-1 items-center justify-center truncate rounded-pill px-1.5 text-ui-sm whitespace-nowrap',
              'transition-colors duration-200 disabled:cursor-default',
              isChosen
                ? 'bg-surface-high font-medium text-foreground'
                : 'text-foreground-muted hover:enabled:text-foreground',
            )}
            onClick={() => {
              if (!isChosen) {
                onChange(option.value);
              }
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
