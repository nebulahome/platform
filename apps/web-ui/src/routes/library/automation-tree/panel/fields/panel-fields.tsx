/**
 * Small fields the block panels share: an offset in minutes before or after a moment, two fields
 * side by side, and rows of names with values (an event's extra fields, an expression's readings).
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, BlockAdd, FieldShell, IconButton, Stepper, TextField } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';

/**
 * An offset in words: "15 min before", "At the moment".
 *
 * @param minutes - The offset; negative is before.
 * @returns The words.
 */
export function offsetWords(minutes: number): string {
  if (minutes === 0) {
    return translate('automationPanels.offset.at', 'At the moment');
  }

  return minutes < 0
    ? translate('automationPanels.offset.before', '{{minutes}} min before', { minutes: -minutes })
    : translate('automationPanels.offset.after', '{{minutes}} min after', { minutes });
}

/** What the offset needs. */
export type OffsetStepperProps = {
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

/**
 * Minutes before or after a moment, five at a time (Appendix C §9.8).
 *
 * @param props - See {@link OffsetStepperProps}.
 * @returns The stepper.
 */
export function OffsetStepper(props: OffsetStepperProps) {
  const { label, isLabelHidden = true, value = 0, max = 720, hint, onChange } = props;

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint}>
      {() => (
        <Stepper
          label={label}
          size="field"
          value={value}
          min={-max}
          max={max}
          step={5}
          format={offsetWords}
          onChange={(minutes) => {
            onChange(minutes === 0 ? undefined : minutes);
          }}
        />
      )}
    </FieldShell>
  );
}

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
