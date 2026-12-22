/**
 * A number typed in a row of the panel: what is typed stays while it does not read as one yet, so
 * `4,` can become `4,5`.
 */
import { useState } from 'react';

import { TextField } from '@nebulahome/ui';

/** What the field needs. */
export type NumberInputProps = {
  readonly label: string;

  /** The number; undefined for none. */
  readonly value: number | undefined;

  /** Called with each number that reads, or undefined once it is cleared. */
  readonly onChange: (value: number | undefined) => void;

  /** A unit after it. */
  readonly suffix?: string | undefined;
};

/**
 * Renders the field.
 *
 * @param props - See {@link NumberInputProps}.
 * @returns The field.
 */
export function NumberInput(props: NumberInputProps) {
  const { label, value, onChange, suffix } = props;
  const [typed, setTyped] = useState<string | null>(null);

  return (
    <span className="w-24 shrink-0">
      <TextField
        label={label}
        isLabelHidden
        size="compact"
        inputMode="decimal"
        autoComplete="off"
        value={typed ?? (value === undefined ? '' : String(value))}
        // A unit is a few letters: the field's room for a long one would hide the number.
        {...(suffix === undefined ? {} : { trail: suffix, className: 'pr-10' })}
        onChange={(event) => {
          const text = event.target.value;
          const number = Number(text.replace(',', '.'));

          setTyped(text);

          if (text.trim() === '') {
            onChange(undefined);
          } else if (Number.isFinite(number)) {
            onChange(number);
          }
        }}
        onBlur={() => {
          setTyped(null);
        }}
      />
    </span>
  );
}
