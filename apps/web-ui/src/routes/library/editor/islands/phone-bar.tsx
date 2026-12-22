/**
 * An editor's actions on a phone: a bar along the bottom, each a glyph over its word, and the one
 * primary action at its end - what the document is for, or Save while there are changes, with Undo
 * and Redo beside it. The rarer ones, the code and Discard among them, are under More.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, cn, Island, Menu, type MenuItem, type UiIconId } from '@nebulahome/ui';

import { isDirty, useEditorShell } from '@/routes/library/editor/document-store';
import type { ActionsIslandProps } from '@/routes/library/editor/islands/actions-island';

/** What the bar needs. */
export type PhoneBarProps = Pick<
  ActionsIslandProps,
  'primary' | 'onSave' | 'isSaving' | 'isJustSaved'
> & {
  readonly menu: readonly MenuItem[];
};

/** The bar's place: over what is drawn, under the sheet. */
export const PHONE_BAR =
  'absolute right-2.5 bottom-2.5 left-[calc(var(--rail-inset,0px)+10px)] z-10 rounded-[20px]';

/** A button of the bar. */
const TILE =
  'flex h-12 min-w-0 grow basis-0 flex-col items-center justify-center gap-1 rounded-inner text-caption text-foreground-muted transition-colors focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-40';

/**
 * Renders the bar.
 *
 * @param props - See {@link PhoneBarProps}.
 * @returns The bar.
 */
export function PhoneBar(props: PhoneBarProps) {
  const { menu, primary, onSave, isSaving, isJustSaved } = props;
  const { t } = useTranslation();
  const overlay = useEditorShell((state) => (state.selectedId === null ? state.overlay : null));
  const openOverlay = useEditorShell((state) => state.openOverlay);
  const hasChanges = useEditorShell(isDirty);
  const canUndo = useEditorShell((state) => state.past.length > 0);
  const canRedo = useEditorShell((state) => state.future.length > 0);
  const undo = useEditorShell((state) => state.undo);
  const redo = useEditorShell((state) => state.redo);

  /**
   * A button of the bar.
   *
   * @param icon - Its glyph.
   * @param label - Its word.
   * @param onPress - What it does.
   * @param state - Whether it is pressed, or cannot be.
   * @param state.isPressed - Whether what it opens is open.
   * @param state.isDisabled - Whether it cannot be pressed.
   * @returns The button.
   */
  const tile = (
    icon: UiIconId,
    label: string,
    onPress: () => void,
    state: { readonly isPressed?: boolean; readonly isDisabled?: boolean } = {},
  ) => (
    <button
      type="button"
      aria-pressed={state.isPressed}
      disabled={state.isDisabled}
      className={cn(TILE, state.isPressed === true && 'bg-surface-high text-foreground')}
      onClick={onPress}
    >
      <AppIcon id={icon} size={17} />
      <span className="max-w-full truncate">{label}</span>
    </button>
  );

  return (
    <Island label={t('editor.view.label', 'Views and actions')} className={PHONE_BAR}>
      {tile(
        'rotate-ccw-clock',
        t('editor.view.history', 'History'),
        () => {
          openOverlay('history');
        },
        { isPressed: overlay === 'history' },
      )}
      {tile(
        'sliders-horizontal',
        t('editor.view.details', 'Details'),
        () => {
          openOverlay('details');
        },
        { isPressed: overlay === 'details' },
      )}
      <Menu
        items={menu}
        className="flex min-w-0 grow basis-0"
        trigger={({ isOpen, toggle, buttonRef }) => (
          <button
            ref={buttonRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={isOpen}
            className={TILE}
            onClick={toggle}
          >
            <AppIcon id="ellipsis-vertical" size={17} />
            <span className="max-w-full truncate">{t('editor.view.more', 'More')}</span>
          </button>
        )}
      />
      {hasChanges ? (
        <>
          {tile('undo-2', t('common.undo', 'Undo'), undo, { isDisabled: !canUndo })}
          {tile('redo-2', t('editor.view.redo', 'Redo'), redo, { isDisabled: !canRedo })}
          <Button className="h-12 shrink-0 rounded-[14px]" isBusy={isSaving} onClick={onSave}>
            {isSaving ? null : <AppIcon id="check" size={15} />}
            {t('common.save', 'Save')}
          </Button>
        </>
      ) : primary === undefined ? null : (
        <Button
          variant="ghost"
          className="h-12 shrink-0 rounded-[14px]"
          disabled={primary.isBusy || primary.isDisabled}
          title={primary.title}
          onClick={primary.onPress}
        >
          {primary.isBusy ? (
            <AppIcon id="loader-circle" size={15} className="animate-spin text-cyan" />
          ) : (
            <AppIcon id={isJustSaved ? 'check' : 'play'} size={15} />
          )}
          {primary.isBusy ? primary.busyLabel : primary.label}
        </Button>
      )}
    </Island>
  );
}
