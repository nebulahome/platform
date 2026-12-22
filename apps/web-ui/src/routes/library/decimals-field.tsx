/**
 * How many decimals a number is written with: the usual ones, or a count from 0 to 6.
 *
 * The one field for it, whoever's number it is: an entity's, in its settings, and an alias's, on
 * its page.
 */
import { SelectField, type SelectFieldProps } from '@nebulahome/ui';

/** The counts offered, as the contract takes them. */
const COUNTS = [0, 1, 2, 3, 4, 5, 6] as const;

/** What the field needs. */
export type DecimalsFieldProps = Pick<SelectFieldProps, 'label' | 'size'> & {
  /** The count; null for the usual ones. */
  readonly value: number | null;

  /** Called with the count picked, or null. */
  readonly onChange: (decimals: number | null) => void;

  /** What leaving it to the usual ones is called. */
  readonly autoLabel: string;

  /** A line under it in the list. */
  readonly autoNote?: string;

  /** Writes the number as each choice would have it; undefined while there is none. */
  readonly preview?: (decimals: number | null) => string | undefined;
};

/**
 * Renders the field.
 *
 * @param props - See {@link DecimalsFieldProps}.
 * @returns The field.
 */
export function DecimalsField(props: DecimalsFieldProps) {
  const { label, size, value, onChange, autoLabel, autoNote, preview } = props;

  /**
   * How the number reads with a choice.
   *
   * @param decimals - The choice.
   * @returns What the option shows beside its label.
   */
  const metaOf = (decimals: number | null): { readonly meta?: string } => {
    const meta = preview?.(decimals);

    return meta === undefined ? {} : { meta };
  };

  return (
    <SelectField
      label={label}
      size={size}
      options={[
        {
          value: '',
          label: autoLabel,
          ...(autoNote === undefined ? {} : { note: autoNote }),
          ...metaOf(null),
        },
        ...COUNTS.map((count) => ({
          value: String(count),
          label: String(count),
          ...metaOf(count),
        })),
      ]}
      value={value === null ? '' : String(value)}
      onChange={(next) => {
        onChange(next === '' ? null : Number(next));
      }}
    />
  );
}
