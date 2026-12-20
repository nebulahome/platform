/**
 * A number moved a step at a time: a minus, the figure, a plus.
 *
 * For a value a person nudges rather than sweeps - a thermostat's target, which is set half a
 * degree at a time and never dragged from 7 to 30. The figure is large because it is the thing
 * being set, and the buttons stop at the ends of the range rather than wrapping or refusing
 * after the fact.
 *
 * The group is a `spinbutton` to a screen reader, which is what it is: arrow keys on the figure
 * step it too, and the reader hears "21.5 °C" rather than "21.5".
 */
import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { IconButton } from './icon-button.js';

/** What a stepper needs. */
export type StepperProps = {
  /** What it sets. */
  readonly label: string;

  /** Where it stands. */
  readonly value: number;

  /** The lowest value. */
  readonly min: number;

  /** The highest value. */
  readonly max: number;

  /** How far one press moves it. */
  readonly step: number;

  /** The value as a person reads it: `21.5 °C`. */
  readonly format: (value: number) => string;

  /** Called with the next value. */
  readonly onChange: (value: number) => void;

  /** Whether it can be moved at all. */
  readonly disabled?: boolean;

  /** Anything extra for the outer element. */
  readonly className?: string;

  /**
   * How large: the device control's big figure, or the editors' field-sized one (N-Blocks-Actions),
   * which sits in a form among 38px fields and shows its own label above it.
   */
  readonly size?: 'large' | 'field';

  /**
   * The figure is a box the number can be typed in (a whole number: digits, `-` or `−`); the
   * arrows still step it. A typed number in range is handed to `onChange`.
   */
  readonly isTypeable?: boolean;

  /** Every text typed in the box, valid or not, for a caller that explains what is wrong. */
  readonly onText?: (text: string) => void;

  /** Hides the visual label above a field-sized stepper while keeping its accessible name. */
  readonly isLabelHidden?: boolean;
};

/** A whole number as typed: an optional minus (either sign) and digits. */
const TYPED_NUMBER = /^[-\u2212]?\d+$/u;

/**
 * Reads a typed whole number.
 *
 * @param text - As typed.
 * @returns The number, or null when it is not one.
 */
export function readTypedNumber(text: string): number | null {
  const trimmed = text.trim();

  return TYPED_NUMBER.test(trimmed) ? Number(trimmed.replace('\u2212', '-')) : null;
}

/**
 * Moves a value one step, held inside its range and on its grid.
 *
 * Rounded to the step so that 0.1 + 0.2 never shows as 0.30000000000000004 after a few presses.
 *
 * @param value - Where it stands.
 * @param direction - `1` up, `-1` down.
 * @param bounds - The range and the step.
 * @param bounds.min - The lowest value.
 * @param bounds.max - The highest value.
 * @param bounds.step - How far one press moves it.
 * @returns The next value.
 */
export function stepValue(
  value: number,
  direction: 1 | -1,
  bounds: { readonly min: number; readonly max: number; readonly step: number },
): number {
  const next = Math.round((value + direction * bounds.step) / bounds.step) * bounds.step;
  const decimals = (String(bounds.step).split('.')[1] ?? '').length;

  return Number(Math.min(bounds.max, Math.max(bounds.min, next)).toFixed(decimals));
}

/**
 * Renders a stepper.
 *
 * @param props - See {@link StepperProps}.
 * @returns The stepper.
 */
export function Stepper(props: StepperProps) {
  const { t } = useTranslation();
  const {
    label,
    value,
    min,
    max,
    step,
    format,
    onChange,
    disabled = false,
    className,
    size = 'large',
    isTypeable = false,
    onText,
    isLabelHidden = false,
  } = props;
  const [typed, setTyped] = useState({ value, text: format(value) });

  // Moved from outside (a button, the caller): the box shows the new value.
  if (typed.value !== value) {
    setTyped({ value, text: format(value) });
  }
  const isField = size === 'field';
  // In a field the two buttons fit its 38px height.
  const button = isField ? 'size-7.5' : undefined;
  const bounds = { min, max, step };

  /**
   * Steps the value from the keyboard, as a spinbutton does.
   *
   * @param event - The key.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (disabled) {
      return;
    }

    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      event.preventDefault();
      onChange(stepValue(value, 1, bounds));
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      event.preventDefault();
      onChange(stepValue(value, -1, bounds));
    } else if (isTypeable) {
      // Home and End move the caret in a box.
    } else if (event.key === 'Home') {
      event.preventDefault();
      onChange(min);
    } else if (event.key === 'End') {
      event.preventDefault();
      onChange(max);
    }
  };

  const control = (
    <div
      className={cn(
        'flex items-center',
        isField
          ? 'h-control-field justify-between gap-1 rounded-tile bg-surface-raised px-1'
          : 'gap-4',
        isTypeable &&
          'border border-border-strong focus-within:border-primary focus-within:shadow-focus',
        isField ? undefined : className,
      )}
    >
      <IconButton
        variant="raised"
        size="large"
        label={t('ui.stepper.lower', 'Lower {{label}}', { label })}
        className={button}
        disabled={disabled || value <= min}
        onClick={() => {
          onChange(stepValue(value, -1, bounds));
        }}
      >
        <AppIcon id="minus" size={16} />
      </IconButton>
      {isTypeable ? (
        <input
          type="text"
          inputMode="numeric"
          role="spinbutton"
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={format(value)}
          disabled={disabled}
          value={typed.text}
          autoComplete="off"
          className="w-full min-w-0 bg-transparent text-center text-ui font-semibold text-foreground tabular outline-none"
          onKeyDown={onKeyDown}
          onChange={(event) => {
            const text = event.target.value;
            const number = readTypedNumber(text);

            onText?.(text);

            if (number !== null && number >= min && number <= max) {
              setTyped({ value: number, text });
              onChange(number);
            } else {
              setTyped({ value, text });
            }
          }}
        />
      ) : (
        <div
          role="spinbutton"
          tabIndex={disabled ? -1 : 0}
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={format(value)}
          aria-disabled={disabled || undefined}
          className={cn(
            'rounded-chip text-center text-foreground tabular focus-visible:shadow-focus focus-visible:outline-none',
            isField
              ? 'min-w-16 text-headline-sm font-medium tracking-[-0.02em]'
              : 'min-w-24 font-mono text-reading',
          )}
          onKeyDown={onKeyDown}
        >
          {format(value)}
        </div>
      )}
      <IconButton
        variant="raised"
        size="large"
        label={t('ui.stepper.raise', 'Raise {{label}}', { label })}
        className={button}
        disabled={disabled || value >= max}
        onClick={() => {
          onChange(stepValue(value, 1, bounds));
        }}
      >
        <AppIcon id="plus" size={16} />
      </IconButton>
    </div>
  );

  if (!isField) {
    return control;
  }

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {isLabelHidden ? null : (
        <span aria-hidden="true" className="text-caption font-medium text-foreground-muted">
          {label}
        </span>
      )}
      {control}
    </div>
  );
}
