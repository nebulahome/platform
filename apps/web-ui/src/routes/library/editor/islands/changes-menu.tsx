/**
 * The subtitle while there are unsaved changes: "N unsaved changes ▾", in amber, which opens the
 * list of what changed (the kit's menu). What a row says and where it leads is the editor's; code
 * edited and not applied yet is a change like any other, and leads back to the code.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, cn, Menu, type MenuItem } from '@nebulahome/ui';

import { useEditorShell } from '@/routes/library/editor/document-store';

/** What the list needs. */
export type ChangesMenuProps = {
  /** How many changes there are; 1 when only the order of the blocks changed. */
  readonly count: number;

  /** A row for each; none when only the order changed. */
  readonly items: readonly MenuItem[];
};

/**
 * Renders the subtitle's button and its list.
 *
 * @param props - See {@link ChangesMenuProps}.
 * @returns The button.
 */
export function ChangesMenu(props: ChangesMenuProps) {
  const { t } = useTranslation();
  const isCodeEdited = useEditorShell((state) => state.codeText !== null);
  const setView = useEditorShell((state) => state.setView);
  const items: MenuItem[] = isCodeEdited
    ? [
        ...props.items,
        {
          id: 'code',
          label: t('editor.view.code', 'Code'),
          description: t('editor.changes.codeNotApplied', 'Edited, not applied yet'),
          icon: 'code-xml',
          tone: 'warning',
          /** Shows the code. */
          onSelect: () => {
            setView('code');
          },
        },
      ]
    : [...props.items];
  const words = t('editor.changes.count', {
    count: props.count + (isCodeEdited ? 1 : 0),
    defaultValue_one: '{{count}} unsaved change',
    defaultValue_other: '{{count}} unsaved changes',
  });

  return (
    <Menu
      align="start"
      width="wide"
      heading={
        items.length === 0
          ? t('editor.changes.reordered', 'The order of the blocks changed')
          : words
      }
      items={items}
      trigger={({ isOpen, toggle, buttonRef }) => (
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          title={t('editor.changes.see', 'See what changed')}
          onClick={toggle}
          // Plain words that are plainly a button: they dim under the pointer, the arrow turns
          // as the list opens, and the keyboard's focus underlines them.
          className={cn(
            'inline-flex cursor-pointer items-center gap-0.5 text-warning',
            'transition-opacity duration-150 hover:opacity-75',
            'underline-offset-2 focus-visible:underline focus-visible:outline-none',
          )}
        >
          {words}
          <AppIcon
            id="chevron-down"
            size={12}
            className={cn(
              'transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none',
              isOpen && 'rotate-180',
            )}
          />
        </button>
      )}
    />
  );
}
