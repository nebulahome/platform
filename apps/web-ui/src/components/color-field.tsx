/**
 * A light's colour written as text: a Hex code or three RGB numbers, what a colour picker or a
 * design hands over.
 *
 * It reads whatever is typed or pasted (`colour-text.ts`): a Hex field takes `rgb(255, 136, 0)`
 * and an RGB field takes `#ff8800` just as well. A colour pasted whole is shown at once in the
 * field's own form; one being typed waits until it reads, and one that cannot be a colour says so
 * under the field. Leaving the field shows the colour again. Read as a hue and a saturation, the
 * two a light's colour command takes: brightness is the light's level, so `#800000` is the same
 * red as `#ff0000`.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn, TextField } from '@nebulahome/ui';

import { readColour, writeColour, type ColourFormat } from '@/library/colour-text';
import { hsColor } from '@/library/entity-control';

/** The colour an empty field shows as its example: orange. */
const EXAMPLE = { hue: 32, saturation: 100 } as const;

/** What the field needs. */
export type ColorFieldProps = {
  /** The colour's hue. */
  readonly hue: number;

  /** The colour's saturation. */
  readonly saturation: number;

  /** Called with the hue and saturation of each colour that reads. */
  readonly onChange: (color: { hue: number; saturation: number }) => void;

  /** How the colour is shown: a Hex code (the default) or three RGB numbers. */
  readonly format?: ColourFormat;

  /**
   * Beside a colour's own preview, in a colour picker: no swatch of its own, and its label
   * heard rather than shown.
   */
  readonly isBare?: boolean;
};

/**
 * Renders the field.
 *
 * @param props - See {@link ColorFieldProps}.
 * @returns The field.
 */
export function ColorField(props: ColorFieldProps) {
  const { t } = useTranslation();
  const { hue, saturation, onChange, format = 'hex', isBare = false } = props;
  const [typed, setTyped] = useState<string | null>(null);
  const isWrong = typed !== null && typed.trim() !== '' && readColour(typed) === null;

  return (
    <div className="flex min-w-0 items-start gap-2">
      {isBare ? null : (
        <span
          aria-hidden="true"
          className="mt-6 size-7 shrink-0 rounded-field border border-border"
          // eslint-disable-next-line react/forbid-dom-props -- the colour typed, which is no token
          style={{ background: hsColor(hue, saturation) }}
        />
      )}
      <TextField
        label={
          format === 'hex' ? t('library.colorField.hex', 'Hex') : t('library.colorField.rgb', 'RGB')
        }
        isLabelHidden={isBare}
        size="compact"
        className={cn('font-mono', format === 'hex' && 'uppercase')}
        placeholder={writeColour(EXAMPLE, format)}
        spellCheck={false}
        autoComplete="off"
        value={typed ?? writeColour({ hue, saturation }, format)}
        error={
          !isWrong
            ? undefined
            : format === 'hex'
              ? t('library.colorField.wrongHex', 'A colour, as #FF8800 or rgb(255, 136, 0)')
              : t('library.colorField.wrongRgb', 'Three numbers from 0 to 255, as 255, 136, 0')
        }
        onPaste={(event) => {
          const color = readColour(event.clipboardData.getData('text'));

          // A whole colour pasted takes the field's own form at once.
          if (color !== null) {
            event.preventDefault();
            setTyped(null);
            onChange(color);
          }
        }}
        onChange={(event) => {
          const color = readColour(event.target.value);

          setTyped(event.target.value);

          if (color !== null) {
            onChange(color);
          }
        }}
        onBlur={() => {
          setTyped(null);
        }}
      />
    </div>
  );
}
