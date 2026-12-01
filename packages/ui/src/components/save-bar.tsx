/**
 * The bar that rises at the foot of a settings page once something is changed: how many changes
 * wait, what went wrong saving them, Discard and Save. It sticks 16px above the bottom of the
 * scroll, over the page.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from './button.js';
import { FormMessage } from './form-message.js';

/** What the bar needs. */
export type SaveBarProps = {
  /** How many changes wait to be saved. */
  readonly count: number;

  /** What went wrong the last time they were saved. */
  readonly error?: ReactNode;

  /** Throws the changes away. */
  readonly onDiscard: () => void;

  /** Saves them. */
  readonly onSave: () => void;

  /** Whether they are being saved. */
  readonly isBusy?: boolean;

  /** Whether they cannot be saved as they are. */
  readonly isSaveDisabled?: boolean;
};

/**
 * Renders the bar.
 *
 * @param props - See {@link SaveBarProps}.
 * @returns The bar.
 */
export function SaveBar(props: SaveBarProps) {
  const { t } = useTranslation();
  const { count, error, onDiscard, onSave, isBusy = false, isSaveDisabled = false } = props;

  return (
    <div className="reveal sticky bottom-4 flex animate-rise items-center gap-4 rounded-card border border-border-strong bg-surface-raised px-4 py-3 shadow-popover">
      <span className="grow text-ui text-foreground-muted">
        {t('settings.data.unsaved', {
          count,
          defaultValue_one: '{{count}} unsaved change',
          defaultValue_other: '{{count}} unsaved changes',
        })}
      </span>
      {error === undefined ? null : <FormMessage as="span">{error}</FormMessage>}
      <Button variant="ghost" onClick={onDiscard}>
        {t('common.discard', 'Discard')}
      </Button>
      <Button isBusy={isBusy} disabled={isSaveDisabled} onClick={onSave}>
        {t('common.save', 'Save')}
      </Button>
    </div>
  );
}
