/**
 * Small fields the block panels share: an offset in minutes before or after a moment, two fields
 * side by side, and rows of names with values (an event's extra fields, an expression's readings).
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  BlockAdd,
  cn,
  controlFace,
  FieldShell,
  IconButton,
  Menu,
  Segmented,
  TextField,
} from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import { formatDuration } from '@/lib/duration';

/**
 * An offset in words: "15 min before", "At the moment".
 *
 * @param minutes - The offset; negative is before.
 * @returns The words.
 */
export function offsetWords(minutes: number): string {
  if (minutes === 0) {
    return translate('automationPanels.offset.at', 'Exact time');
  }

  return minutes < 0
    ? translate('automationPanels.offset.before', '{{minutes}} min before', { minutes: -minutes })
    : translate('automationPanels.offset.after', '{{minutes}} min after', { minutes });
}

/** Direction of an offset relative to a moment. */
type OffsetMode = 'before' | 'at' | 'after';

/** Units accepted by the offset input. */
type OffsetUnit = 'min' | 'h';

/** Non-negative integer digits only. */
const OFFSET_DIGITS = /^\d*$/u;

/** Default magnitude seeded when switching away from `Exact time`. */
const DEFAULT_OFFSET_MINUTES = 15;

/** Internal editor state kept in sync with external value changes. */
type OffsetState = {
  readonly lastValue: number;
  readonly mode: OffsetMode;
  readonly text: string;
  readonly unit: OffsetUnit;
};

/**
 * Minutes per offset unit.
 *
 * @param unit - Unit id.
 * @returns Minutes represented by one unit.
 */
function offsetUnitMinutes(unit: OffsetUnit): number {
  return unit === 'h' ? 60 : 1;
}

/**
 * Decomposes a signed minute offset into direction, digit string, and unit.
 *
 * @param value - Signed minutes (`0` is at the moment).
 * @param max - Maximum absolute offset in minutes.
 * @param fallback - Last non-zero magnitude kept for switching back from `Exact time`.
 * @param fallback.text - Non-negative digit string to restore.
 * @param fallback.unit - Unit id to restore.
 * @returns Decomposed offset state.
 */
function decomposeOffset(
  value: number,
  max: number,
  fallback: { readonly text: string; readonly unit: OffsetUnit },
): OffsetState {
  if (value === 0) {
    return { lastValue: 0, mode: 'at', text: fallback.text, unit: fallback.unit };
  }

  const abs = Math.abs(value);
  const mode: OffsetMode = value < 0 ? 'before' : 'after';

  if (max >= 60 && abs % 60 === 0) {
    return { lastValue: value, mode, text: String(abs / 60), unit: 'h' };
  }

  return { lastValue: value, mode, text: String(abs), unit: 'min' };
}

/** What the offset needs. */
export type OffsetFieldProps = {
  readonly label: string;
  readonly isLabelHidden?: boolean;

  /** Minutes; absent is at the moment. */
  readonly value: number | undefined;

  /** The most minutes either way. */
  readonly max?: number;
  readonly hint?: ReactNode;

  /** Called with the minutes, or undefined for at the moment. */
  readonly onChange: (minutes: number | undefined) => void;
};

/** Backward-compatible prop type alias for {@link OffsetField}. */
export type OffsetStepperProps = OffsetFieldProps;

/**
 * Custom offset before or after a moment, with direction buttons and a minute/hour input.
 *
 * @param props - See {@link OffsetFieldProps}.
 * @returns The offset field.
 */
export function OffsetField(props: OffsetFieldProps) {
  const { label, isLabelHidden = true, value = 0, max = 720, hint, onChange } = props;
  const { t } = useTranslation();

  const initialSeed = {
    text: String(Math.min(DEFAULT_OFFSET_MINUTES, max)),
    unit: 'min' as OffsetUnit,
  };
  const [lastNonZero, setLastNonZero] = useState<{
    readonly text: string;
    readonly unit: OffsetUnit;
  }>(initialSeed);
  const [state, setState] = useState<OffsetState>(() => decomposeOffset(value, max, initialSeed));
  const [error, setError] = useState<string | undefined>(undefined);

  // Sync external value changes during render (RULES.md 15.2).
  if (state.lastValue !== value) {
    const next = decomposeOffset(value, max, lastNonZero);

    setState(next);
    setError(undefined);

    if (value !== 0) {
      setLastNonZero({ text: next.text, unit: next.unit });
    }
  }

  const units: readonly OffsetUnit[] = max >= 60 ? ['min', 'h'] : ['min'];

  /**
   * Validates and emits an offset for a direction, digit string, and unit.
   *
   * @param mode - Direction (`before` or `after`).
   * @param nextText - Non-negative digit string.
   * @param nextUnit - Unit id (`min` or `h`).
   */
  const applyAmount = (mode: 'before' | 'after', nextText: string, nextUnit: OffsetUnit): void => {
    if (nextText === '') {
      setError(undefined);
      setState({ lastValue: value, mode, text: '', unit: nextUnit });

      return;
    }

    const absMinutes = Number(nextText) * offsetUnitMinutes(nextUnit);

    if (!Number.isSafeInteger(absMinutes) || absMinutes > max) {
      setState({ lastValue: value, mode, text: nextText, unit: nextUnit });
      setError(
        t('automationPanels.offset.atMost', 'At most {{max}}.', {
          max: formatDuration(max * 60_000),
        }),
      );

      return;
    }

    const signed = absMinutes === 0 ? 0 : mode === 'before' ? -absMinutes : absMinutes;

    setError(undefined);
    setState({ lastValue: signed, mode, text: nextText, unit: nextUnit });

    if (absMinutes > 0) {
      setLastNonZero({ text: nextText, unit: nextUnit });
    }

    onChange(signed === 0 ? undefined : signed);
  };

  /**
   * Handles switching between `Before`, `Exact time`, and `After`.
   *
   * @param nextMode - Chosen direction.
   */
  const onModeChange = (nextMode: OffsetMode): void => {
    if (nextMode === 'at') {
      setError(undefined);
      setState({ lastValue: 0, mode: 'at', text: state.text, unit: state.unit });
      onChange(undefined);

      return;
    }

    const seedText = state.mode === 'at' ? lastNonZero.text : state.text;
    const seedUnit = state.mode === 'at' ? lastNonZero.unit : state.unit;

    if (seedText === '' && state.mode !== 'at') {
      setError(undefined);
      setState({ lastValue: value, mode: nextMode, text: '', unit: seedUnit });

      return;
    }

    const resolvedText = seedText === '' ? String(Math.min(DEFAULT_OFFSET_MINUTES, max)) : seedText;
    const resolvedUnit = units.includes(seedUnit) ? seedUnit : 'min';

    applyAmount(nextMode, resolvedText, resolvedUnit);
  };

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint} error={error}>
      {(ids) => (
        <div className="flex flex-col gap-2">
          <Segmented
            label={label}
            isFilled
            size="compact"
            tone="lane"
            value={state.mode}
            onChange={onModeChange}
            options={[
              { value: 'before', label: t('automationPanels.offset.modeBefore', 'Before') },
              { value: 'at', label: t('automationPanels.offset.modeExact', 'Exact time') },
              { value: 'after', label: t('automationPanels.offset.modeAfter', 'After') },
            ]}
          />
          {state.mode === 'at' ? null : (
            <div
              className={cn(
                controlFace({ size: 'medium', isInvalid: ids.isInvalid }),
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
                placeholder="0"
                className="h-full min-w-0 flex-1 bg-transparent px-3 font-mono text-ui-sm text-foreground outline-none placeholder:text-foreground-subtle focus-visible:outline-none"
                onChange={(event) => {
                  const nextText = event.target.value;

                  if (!OFFSET_DIGITS.test(nextText) || state.mode === 'at') {
                    return;
                  }

                  applyAmount(state.mode, nextText, state.unit);
                }}
                onBlur={() => {
                  if (state.text === '') {
                    setError(undefined);
                    setState(
                      value === 0
                        ? { lastValue: 0, mode: state.mode, text: '0', unit: state.unit }
                        : decomposeOffset(value, max, lastNonZero),
                    );
                  }
                }}
              />
              <Menu
                align="end"
                className="flex h-full shrink-0"
                items={units.map((option) => ({
                  label: option,
                  isChosen: option === state.unit,
                  /** Switches offset unit and recomputes minutes. */
                  onSelect: () => {
                    if (option === state.unit || state.mode === 'at') {
                      return;
                    }

                    if (state.text === '') {
                      setError(undefined);
                      setState({ lastValue: value, mode: state.mode, text: '', unit: option });

                      return;
                    }

                    applyAmount(state.mode, state.text, option);
                  },
                }))}
                trigger={(menu) => (
                  <button
                    ref={menu.buttonRef}
                    type="button"
                    aria-label={t('automationPanels.offset.unit', 'Unit: {{unit}}', {
                      unit: state.unit,
                    })}
                    aria-expanded={menu.isOpen}
                    onClick={menu.toggle}
                    className="flex h-full shrink-0 items-center gap-1.5 border-l border-border px-3 text-ui-sm font-medium text-foreground-muted transition-colors hover:bg-surface-high hover:text-foreground focus-visible:bg-surface-high focus-visible:outline-none"
                  >
                    <span>{state.unit}</span>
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
        </div>
      )}
    </FieldShell>
  );
}

export { OffsetField as OffsetStepper };

/**
 * Two fields side by side.
 *
 * @param props - The two fields.
 * @param props.children - The fields.
 * @returns The row.
 */
export function TwoColumns(props: { readonly children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{props.children}</div>;
}

/** What rows of names need. */
export type NameRowsProps = {
  /** The headings over the two columns: Field and Value, Name and Entity. */
  readonly headings: readonly [string, string];

  /** The names, in order. */
  readonly names: readonly string[];

  /** The name's own field, by row. */
  readonly nameOf: (name: string) => ReactNode;

  /** The value's field, by row. */
  readonly valueOf: (name: string) => ReactNode;

  /** Takes a row away. */
  readonly onRemove: (name: string) => void;

  /** The Add under them, and what it says. */
  readonly addLabel: string;
  readonly onAdd: () => void;

  /** Whether no more rows may be added. */
  readonly isFull?: boolean;
};

/**
 * Rows of a name and a value, each removable, with an Add under them (Appendix C §9.14).
 *
 * @param props - See {@link NameRowsProps}.
 * @returns The rows.
 */
export function NameRows(props: NameRowsProps) {
  const { headings, names, nameOf, valueOf, onRemove, addLabel, onAdd, isFull = false } = props;
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-1.5">
      {names.length === 0 ? null : (
        <div className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)_30px] gap-1.5 px-0.5 font-mono text-[10.5px] tracking-[0.07em] text-foreground-subtle uppercase">
          <span>{headings[0]}</span>
          <span>{headings[1]}</span>
        </div>
      )}
      {names.map((name) => (
        <div
          key={name}
          className="grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.25fr)_30px] items-center gap-1.5"
        >
          {nameOf(name)}
          {valueOf(name)}
          <IconButton
            size="small"
            label={t('automationPanels.rows.remove', 'Remove {{name}}', { name })}
            onClick={() => {
              onRemove(name);
            }}
          >
            <AppIcon id="x" size={14} />
          </IconButton>
        </div>
      ))}
      {isFull ? null : (
        <BlockAdd size="small" onClick={onAdd}>
          {addLabel}
        </BlockAdd>
      )}
    </div>
  );
}

/** What a number typed with its unit needs. */
export type NumberTextProps = {
  readonly label: string;
  readonly value: number;

  /** The unit at the right of the box. */
  readonly unit?: string | null | undefined;
  readonly hint?: ReactNode;

  /** Called with each number typed that reads as one. */
  readonly onChange: (value: number) => void;
};

/**
 * A number typed with its unit (`.nu`): what is typed stays as typed - "0." on its way to "0.5" -
 * and each number it reads as is handed on.
 *
 * @param props - See {@link NumberTextProps}.
 * @returns The field.
 */
export function NumberText(props: NumberTextProps) {
  const { label, value, unit, hint, onChange } = props;
  const [typed, setTyped] = useState({ text: String(value), value });

  // The number changed from elsewhere - Undo, a new entity: the box shows it (RULES.md 15.2).
  if (typed.value !== value && Number(typed.text.replace(',', '.')) !== value) {
    setTyped({ text: String(value), value });
  }

  return (
    <TextField
      label={label}
      inputMode="decimal"
      className="font-mono"
      value={typed.text}
      hint={hint}
      {...(unit === null || unit === undefined || unit === '' ? {} : { trail: unit })}
      onChange={(event) => {
        const text = event.target.value;
        const parsed = Number(text.replace(',', '.'));

        if (text.trim() !== '' && Number.isFinite(parsed)) {
          setTyped({ text, value: parsed });
          onChange(parsed);
        } else {
          setTyped({ text, value });
        }
      }}
    />
  );
}
