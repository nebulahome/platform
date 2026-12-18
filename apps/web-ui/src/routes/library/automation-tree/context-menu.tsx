/**
 * A block's context menu (Appendix C §4.4, §E14): what a right-click, Shift+F10 or the Menu key
 * opens on a node of the tree or a row of the start card - Open, Test or Check now (Stop the test
 * while one runs), Duplicate, Copy, Paste after (when what was copied goes there), Disable or Enable,
 * Remove - each with its key.
 */
import { useTranslation } from 'react-i18next';

import { ContextMenu, type MenuItem } from '@nebulahome/ui';

import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { useBlockActions } from '@/routes/library/automation-tree/block-actions';
import { faceOf } from '@/routes/library/automation-tree/block-face';
import { findBlock, isBlockDisabled } from '@/routes/library/automation-tree/document-ops';
import { useEditorStore } from '@/routes/library/automation-tree/editor-store';
import { untestableOf } from '@/routes/library/automation-tree/panel/block-panel';
import { useTests } from '@/routes/library/automation-tree/test/test-store';
import type { BlockTest } from '@/routes/library/automation-tree/test/use-block-test';

/** Where the menu is open, and for which block. */
export type MenuTarget = {
  readonly id: string;
  readonly at: { readonly x: number; readonly y: number };
};

/** What the menu needs. */
export type BlockContextMenuProps = {
  readonly target: MenuTarget | null;
  readonly test: BlockTest;
  readonly onClose: () => void;
};

/**
 * Renders the menu.
 *
 * @param props - See {@link BlockContextMenuProps}.
 * @returns The menu.
 */
export function BlockContextMenu(props: BlockContextMenuProps) {
  const { target, test, onClose } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const store = useEditorStore();
  const actions = useBlockActions();
  const run = useTests((state) => state.run);
  const place = target === null ? null : findBlock(store.getState().draft, target.id);

  if (target === null || place === null) {
    return <ContextMenu label="" items={[]} at={null} onClose={onClose} />;
  }

  const { id } = target;
  const isCheck = place.family !== 'action';
  const isTesting = run?.isRunning === true && run.id === id;
  const untestable = untestableOf(place, t);
  const isDisabled = isBlockDisabled(place.block);
  const items: MenuItem[] = [
    {
      label: t('automationTree.menu.open', 'Open'),
      icon: 'panel-right',
      shortcut: '↵',
      /** Selects it, which opens its panel. */
      onSelect: () => {
        store.getState().select(id);
      },
    },
    isTesting
      ? {
          label: t('automationTree.menu.stopTest', 'Stop the test'),
          icon: 'square',
          onSelect: test.stop,
        }
      : {
          label: isCheck
            ? t('automationTree.panel.checkNow', 'Check now')
            : t('automationTree.panel.test', 'Test'),
          icon: isCheck ? 'flask-conical' : 'play',
          disabled: untestable !== undefined,
          ...(untestable === undefined ? {} : { disabledReason: untestable }),
          /** Tests it. */
          onSelect: () => {
            test.run(id);
          },
        },
    ...(place.slot === null
      ? []
      : [
          {
            label: t('automationTree.panel.duplicate', 'Duplicate'),
            icon: 'copy-plus' as const,
            shortcut: 'Ctrl D',
            /** Copies it right after itself. */
            onSelect: () => {
              actions.duplicate(id);
            },
          },
        ]),
    {
      label: t('automationTree.panel.copy', 'Copy'),
      icon: 'copy',
      shortcut: 'Ctrl C',
      /** Keeps it on the clipboard. */
      onSelect: () => {
        actions.copy(id);
      },
    },
    ...(place.slot !== null && actions.canPasteAfter(id)
      ? [
          {
            label: t('automationTree.menu.pasteAfter', 'Paste after'),
            icon: 'clipboard-paste' as const,
            shortcut: 'Ctrl V',
            /** Puts the copied block after it. */
            onSelect: () => {
              actions.pasteAfter(id);
            },
          },
        ]
      : []),
    {
      label: isDisabled
        ? t('automationTree.panel.enable', 'Enable')
        : t('automationTree.panel.disable', 'Disable'),
      icon: isDisabled ? 'circle-check' : 'circle-slash',
      /** Disables it, or enables it again. */
      onSelect: () => {
        actions.toggle(id);
      },
    },
    ...(place.slot === null
      ? []
      : [
          {
            label: t('automationTree.menu.remove', 'Remove'),
            icon: 'trash-2' as const,
            shortcut: 'Del',
            tone: 'danger' as const,
            /** Takes it out. */
            onSelect: () => {
              actions.remove(id);
            },
          },
        ]),
  ];

  return (
    <ContextMenu
      label={t('automationTree.menu.label', 'The block')}
      heading={faceOf(place.block, place.family, house.names).summary}
      items={items}
      at={target.at}
      onClose={onClose}
    />
  );
}
