/**
 * A group of the command palette whose list could not be read (board N-Command-Palette-Group-Error):
 * its name, one line and a way to try again. The rest of the palette works meanwhile.
 */
import { useTranslation } from 'react-i18next';

import type { PaletteSourceState } from '@/palette/use-palette-items';

/** What the group needs. */
export type PaletteFailedGroupProps = {
  /** The group's name. */
  readonly label: string;
  readonly source: PaletteSourceState;
};

/**
 * Renders the group.
 *
 * @param props - See {@link PaletteFailedGroupProps}.
 * @returns The group.
 */
export function PaletteFailedGroup(props: PaletteFailedGroupProps) {
  const { t } = useTranslation();
  const { label, source } = props;

  return (
    <div className="flex flex-col">
      <div className="flex h-8.5 items-center px-3 pt-2 font-mono text-label text-foreground/42 uppercase">
        {label}
      </div>
      <p className="flex h-10 items-center gap-2 px-3 text-ui-sm text-foreground-subtle">
        {t('palette.failed', '{{group}} could not be loaded.', { group: label })}
        <button
          type="button"
          tabIndex={-1}
          onPointerDown={(event) => {
            // The field keeps the focus.
            event.preventDefault();
          }}
          onClick={source.retry}
          className="rounded-check text-primary hover:underline"
        >
          {t('palette.retry', 'Try again')}
        </button>
      </p>
    </div>
  );
}
