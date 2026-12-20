/**
 * A field that holds a duration: a non-negative integer beside a unit menu (`s`, `min`, `h`, `d`,
 * and `ms` when a value is sub-second or the maximum is under one second).
 *
 * The document stores milliseconds while the field shows the largest unit that divides the value
 * evenly. External changes re-decompose the value during render (RULES.md 15.2); while the person
 * edits the integer or switches unit, the typed unit stays put so numbers can be entered smoothly.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, cn, controlFace, FieldShell, Menu } from '@nebulahome/ui';

import { formatDuration } from '@/lib/duration';

/** The supported duration units. */
type DurationUnit = 'ms' | 's' | 'min' | 'h' | 'd';

/** Multiplier in milliseconds for each unit, ascending. */
const DURATION_UNITS: readonly { readonly id: DurationUnit; readonly ms: number }[] = [
  { id: 'ms', ms: 1 },
  { id: 's', ms: 1_000 },
  { id: 'min', ms: 60_000 },
  { id: 'h', ms: 3_600_000 },
  { id: 'd', ms: 86_400_000 },
];

/** Fallback unit used when no unit fits. */
const MS_UNIT = { id: 'ms', ms: 1 } as const;

/** Non-negative integer digits only. */
const DIGITS_ONLY = /^\d*$/u;

/** Internal editor state kept in sync with external value changes. */
type DurationState = {
  readonly lastValue: number | null;
  readonly text: string;
  readonly unit: DurationUnit;
};

/**
 * Whether `ms` should be offered for the given duration value and bound.
 *
 * @param value - Current duration in milliseconds.
 * @param maxMs - Optional upper bound in milliseconds.
 * @returns True when sub-second precision is needed.
 */
function needsMsUnit(value: number | null, maxMs: number | undefined): boolean {
  return (
    (value !== null && value > 0 && value % 1_000 !== 0) || (maxMs !== undefined && maxMs < 1_000)
  );
}

/**
 * Units available for selection under the given precision and upper bound.
 *
 * @param includeMs - Whether `ms` should be included.
 * @param maxMs - Optional upper bound in milliseconds.
 * @returns Available unit definitions.
 */
function unitsFor(
  includeMs: boolean,
  maxMs: number | undefined,
): readonly { readonly id: DurationUnit; readonly ms: number }[] {
  const list = DURATION_UNITS.filter(
    (unit) => (unit.id !== 'ms' || includeMs) && (maxMs === undefined || unit.ms <= maxMs),
  );

  return list.length === 0 ? [MS_UNIT] : list;
}

/**
 * Multiplier in milliseconds for a unit.
 *
 * @param unit - Unit id.
 * @returns Milliseconds per unit.
 */
function unitMsOf(unit: DurationUnit): number {
  return DURATION_UNITS.find((entry) => entry.id === unit)?.ms ?? 1_000;
}

/**
 * Breaks a duration in milliseconds into an integer string and the largest unit that divides it
 * evenly.
 *
 * @param value - Duration in milliseconds, or null.
 * @param currentUnit - Previously selected unit, kept for `0` and `null` when still allowed.
 * @param maxMs - Optional upper bound in milliseconds.
 * @returns Decomposed editor state.
 */
function decompose(
  value: number | null,
  currentUnit: DurationUnit,
  maxMs: number | undefined,
): DurationState {
  const units = unitsFor(needsMsUnit(value, maxMs), maxMs);
  const keep = units.some((unit) => unit.id === currentUnit)
    ? currentUnit
    : (units.find((unit) => unit.id === 's')?.id ?? units[0]?.id ?? 's');

  if (value === null) {
    return { lastValue: null, text: '', unit: keep };
  }

  if (value <= 0) {
    return { lastValue: value, text: '0', unit: keep };
  }

  let chosen = units[0] ?? MS_UNIT;

  for (const unit of units) {
    if (value % unit.ms === 0) {
      chosen = unit;
    }
  }

  return { lastValue: value, text: String(value / chosen.ms), unit: chosen.id };
}

/** What the field needs. */
export type DurationFieldProps = {
  readonly label: string;

  /** Whether the label is visually hidden while remaining announced. */
  readonly isLabelHidden?: boolean;

  /** Control height variant; defaults to `medium` (38px). */
  readonly size?: 'compact' | 'medium';

  /** The duration, in milliseconds; null for none. */
  readonly value: number | null;

  /** Called with the new duration; null when the field was emptied and may be. */
  readonly onChange: (value: number | null) => void;

  /** Whether it may be left empty, which means none. */
  readonly isOptional?: boolean;

  /** The longest it may be. */
  readonly maxMs?: number;

  /** A line under it. */
  readonly hint?: string;
};

/**
 * Renders a duration field with an integer input and an inline unit dropdown.
 *
 * @param props - See {@link DurationFieldProps}.
 * @returns The field.
 */
export function DurationField(props: DurationFieldProps) {
  const { t } = useTranslation();

  const {
    label,
    isLabelHidden = false,
    size = 'medium',
    value,
    onChange,
    isOptional = false,
    maxMs,
    hint,
  } = props;

  const [state, setState] = useState<DurationState>(() => decompose(value, 's', maxMs));
  const [error, setError] = useState<string | undefined>(undefined);

  // Sync external value changes during render (RULES.md 15.2) without touching in-progress edits.
  if (state.lastValue !== value) {
    setState(decompose(value, state.unit, maxMs));
    setError(undefined);
  }

  /**
   * Localized short label for a duration unit.
   *
   * @param unit - Unit id.
   * @returns Short unit text.
   */
  const unitLabel = (unit: DurationUnit): string => {
    if (unit === 'd') {
      return t('duration.day', 'd');
    }

    return unit;
  };

  /**
   * Validates and emits the duration for an integer text and unit.
   *
   * @param nextText - Non-negative digit string.
   * @param nextUnit - Selected unit id.
   */
  const apply = (nextText: string, nextUnit: DurationUnit): void => {
    if (nextText === '') {
      if (isOptional) {
        setError(undefined);
        setState({ lastValue: null, text: '', unit: nextUnit });
        onChange(null);
      } else {
        setError(undefined);
        setState({ lastValue: value, text: '', unit: nextUnit });
      }

      return;
    }

    const ms = Number(nextText) * unitMsOf(nextUnit);

    if (!Number.isSafeInteger(ms) || (maxMs !== undefined && ms > maxMs)) {
      setState({ lastValue: value, text: nextText, unit: nextUnit });
      setError(
        maxMs === undefined
          ? t('automation.durationField.tooLarge', 'Value is too large.')
          : t('automation.durationField.atMostMaxms', 'At most {{maxMs}}.', {
              maxMs: formatDuration(maxMs),
            }),
      );

      return;
    }

    setError(undefined);
    setState({ lastValue: ms, text: nextText, unit: nextUnit });
    onChange(ms);
  };

  const units = unitsFor(needsMsUnit(value, maxMs) || state.unit === 'ms', maxMs);
  const currentUnitLabel = unitLabel(state.unit);

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint} error={error}>
      {(ids) => (
        <div
          className={cn(
            controlFace({ size, isInvalid: ids.isInvalid }),
            'flex items-center overflow-hidden p-0 focus-within:shadow-focus',
            ids.isInvalid ? 'focus-within:border-danger' : 'focus-within:border-primary',
          )}
        >
          <input
            id={ids.id}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={ids.isInvalid}
            aria-describedby={ids.describedBy}
            value={state.text}
            placeholder={isOptional ? '0' : undefined}
            className="h-full min-w-0 flex-1 bg-transparent px-3 font-mono text-ui-sm text-foreground outline-none placeholder:text-foreground-subtle focus-visible:outline-none"
            onChange={(event) => {
              const nextText = event.target.value;

              if (!DIGITS_ONLY.test(nextText)) {
                return;
              }

              apply(nextText, state.unit);
            }}
            onBlur={() => {
              if (state.text === '' && !isOptional) {
                setState(decompose(value, state.unit, maxMs));
                setError(undefined);
              }
            }}
          />
          <Menu
            align="end"
            className="flex h-full shrink-0"
            items={units.map((option) => ({
              label: unitLabel(option.id),
              isChosen: option.id === state.unit,
              /** Switches to this unit and recomputes the duration in milliseconds. */
              onSelect: () => {
                if (option.id === state.unit) {
                  return;
                }

                if (state.text === '') {
                  setError(undefined);
                  setState({ lastValue: value, text: '', unit: option.id });

                  return;
                }

                apply(state.text, option.id);
              },
            }))}
            trigger={(menu) => (
              <button
                ref={menu.buttonRef}
                type="button"
                aria-label={t('automation.durationField.unit', 'Unit: {{unit}}', {
                  unit: currentUnitLabel,
                })}
                aria-expanded={menu.isOpen}
                onClick={menu.toggle}
                className="flex h-full shrink-0 items-center gap-1.5 border-l border-border px-3 text-ui-sm font-medium text-foreground-muted transition-colors hover:bg-surface-high hover:text-foreground focus-visible:bg-surface-high focus-visible:outline-none"
              >
                <span>{currentUnitLabel}</span>
                <AppIcon
                  id="chevron-down"
                  size={14}
                  className={cn(
                    'text-foreground-subtle transition-transform',
                    menu.isOpen ? 'rotate-180' : undefined,
                  )}
                />
              </button>
            )}
          />
        </div>
      )}
    </FieldShell>
  );
}
