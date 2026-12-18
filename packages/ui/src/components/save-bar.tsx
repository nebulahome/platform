/**
 * The bar that rises at the foot of a settings page once something is changed: how many changes
 * wait, what went wrong saving them, Discard and Save. It sticks 16px above the bottom of the
 * scroll, over the page.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon } from './app-icon.js';
import { Button } from './button.js';
import { FormMessage } from './form-message.js';
import { IconButton } from './icon-button.js';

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

  /**
   * Where it rises: at the foot of a page (the default), or centred at the bottom of a canvas it
   * floats over, in the glass of the canvas's islands (`canvas`, over a positioned parent).
   */
  readonly placement?: 'page' | 'canvas';

  /** Its words in place of the count's: "Unsaved changes". */
  readonly label?: string;

  /**
   * On a canvas, the bar is going away: it sinks and fades (360 ms) and takes no clicks. Whoever
   * shows it keeps it mounted that long.
   */
  readonly isLeaving?: boolean;

  /** Undo and Redo, before Discard: a document edited step by step. */
  readonly history?: {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly onUndo: () => void;
    readonly onRedo: () => void;
  };
};

/**
 * Renders the bar.
 *
 * @param props - See {@link SaveBarProps}.
 * @returns The bar.
 */
export function SaveBar(props: SaveBarProps) {
  const { t } = useTranslation();
  const {
    count,
    error,
    onDiscard,
    onSave,
    isBusy = false,
    isSaveDisabled = false,
    placement = 'page',
    label,
    history,
    isLeaving = false,
  } = props;

  if (placement === 'canvas') {
    return (
      <div
        {...(isLeaving ? { 'data-leaving': '', inert: true } : {})}
        className="save-bar-canvas absolute bottom-4 left-1/2 z-11 flex -translate-x-1/2 items-center gap-1 rounded-pill border border-border-strong bg-glass py-1.5 pr-1.5 pl-4 shadow-[var(--shadow-float),var(--shadow-edge)] backdrop-blur-[18px] backdrop-saturate-[1.3]"
      >
        <span aria-hidden="true" className="size-1.75 shrink-0 rounded-full bg-warning" />
        <span className="mr-2.5 ml-2 text-ui-sm whitespace-nowrap text-foreground">
          {label ??
            t('settings.data.unsaved', {
              count,
              defaultValue_one: '{{count}} unsaved change',
              defaultValue_other: '{{count}} unsaved changes',
            })}
        </span>
        {error === undefined ? null : <FormMessage as="span">{error}</FormMessage>}
        {history === undefined ? null : (
          <>
            <IconButton
              label={t('ui.saveBar.undo', 'Undo (Ctrl+Z)')}
              disabled={!history.canUndo}
              onClick={history.onUndo}
            >
              <AppIcon id="undo-2" size={16} />
            </IconButton>
            <IconButton
              label={t('ui.saveBar.redo', 'Redo (Ctrl+Shift+Z)')}
              disabled={!history.canRedo}
              onClick={history.onRedo}
            >
              <AppIcon id="redo-2" size={16} />
            </IconButton>
            <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />
          </>
        )}
        <Button variant="bare" size="compact" onClick={onDiscard}>
          {t('common.discard', 'Discard')}
        </Button>
        <Button
          size="compact"
          isBusy={isBusy}
          disabled={isSaveDisabled}
          title={t('ui.saveBar.saveKey', 'Save (Ctrl+S)')}
          onClick={onSave}
        >
          {isBusy ? null : <AppIcon id="check" size={14} />}
          {t('common.save', 'Save')}
        </Button>
      </div>
    );
  }

  return (
    <div className="reveal sticky bottom-4 flex animate-rise items-center gap-4 rounded-card border border-border-strong bg-surface-raised px-4 py-3 shadow-popover">
      <span className="grow text-ui text-foreground-muted">
        {label ??
          t('settings.data.unsaved', {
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
