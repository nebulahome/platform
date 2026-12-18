/**
 * A colour written as a HEX code: what a colour picker or a design hands over.
 *
 * Read as a hue and a saturation, the two a light's colour command takes. Brightness is the
 * light's level, so `#800000` reads as the same red as `#ff0000`. A code half typed waits; one
 * that cannot be a colour says so under the field, and leaving the field shows the colour again.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { TextField } from '@nebulahome/ui';

import { hexToHs, hsColor, hsToHex } from '@/library/entity-control';

/** What the field needs. */
export type HexFieldProps = {
  /** The colour's hue. */
  readonly hue: number;

  /** The colour's saturation. */
  readonly saturation: number;

  /** Called with the hue and saturation of a complete code. */
  readonly onChange: (color: { hue: number; saturation: number }) => void;

  /**
   * Beside a colour's own preview, in a colour picker: no swatch of its own, and its label
   * heard rather than shown.
   */
  readonly isBare?: boolean;
};

/**
 * A HEX code as typed, with its # whether it was typed or not.
 *
 * @param text - What is in the field.
 * @returns The code, ready for {@link hexToHs}.
 */
function written(text: string): string {
  const trimmed = text.trim();

  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

/**
 * Renders the field.
 *
 * @param props - See {@link HexFieldProps}.
 * @returns The field.
 */
export function HexField(props: HexFieldProps) {
  const { t } = useTranslation();

  const { hue, saturation, onChange, isBare = false } = props;
  const [typed, setTyped] = useState<string | null>(null);
  const hex = hsToHex(hue, saturation);
  const value = typed ?? hex;
  const isWrong = typed !== null && hexToHs(written(typed)) === null;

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
        label={t('library.actionFields.hex', 'HEX')}
        isLabelHidden={isBare}
        size="compact"
        className="font-mono uppercase"
        placeholder={t('library.actionFields.ff8800', '#ff8800')}
        spellCheck={false}
        autoComplete="off"
        value={value}
        error={
          isWrong
            ? t('library.actionFields.sixHexDigitsAs', 'Six hex digits, as #ff8800')
            : undefined
        }
        onChange={(event) => {
          const color = hexToHs(written(event.target.value));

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
