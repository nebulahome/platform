/**
 * A block's context menu (Appendix C §4.4, §E14): what a right-click, Shift+F10 or the Menu key
 * opens on a node of the tree or a row of the start card - Open, Test or Check now (Stop the test
 * while one runs), Duplicate, Copy, Paste after (when what was copied goes there), Disable or Enable,
 * Remove - each with its key.
 */
import { useTranslation } from 'react-i18next';

import { ContextMenu, type MenuItem } from '@nebulahome/ui';

import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { useEditorShellStore } from '@/routes/library/editor/document-store';
import { useBlockActions } from '@/routes/library/tree/block-actions';
import { faceOf } from '@/routes/library/tree/block-face';
import { findBlock, isBlockDisabled } from '@/routes/library/tree/document-ops';
import { untestableOf } from '@/routes/library/tree/panel/block-panel';
import { useTests } from '@/routes/library/tree/test/test-store';
import type { BlockTest } from '@/routes/library/tree/test/use-block-test';
import { useTreeDocument } from '@/routes/library/tree/tree-document';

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
  const store = useEditorShellStore();
  const tree = useTreeDocument();
  const actions = useBlockActions();
  const run = useTests((state) => state.run);
  const place = target === null ? null : findBlock(tree.getTree(), target.id);

  if (target === null || place === null) {
    const start = target === null ? null : tree.kind.startMenu(target.id);

    return (
      <ContextMenu
        label={t('automationTree.menu.label', 'Block actions')}
        heading={start?.heading}
        items={start?.items ?? []}
        at={start === null || target === null ? null : target.at}
        onClose={onClose}
      />
    );
  }

  const { id } = target;
  const isCheck = place.family !== 'action';
  const isTesting = run?.isRunning === true && run.id === id;
  const untestable = untestableOf(place, t);
  const isDisabled = isBlockDisabled(place.block);
  const open: MenuItem = {
    label: t('automationTree.menu.open', 'Open'),
    icon: 'panel-right',
    shortcut: '↵',
    /** Selects it, which opens its panel. */
    onSelect: () => {
      store.getState().select(id);
    },
  };
  const copy: MenuItem = {
    label: t('automationTree.panel.copy', 'Copy'),
    icon: 'copy',
    shortcut: 'Ctrl C',
    /** Keeps it on the clipboard. */
    onSelect: () => {
      actions.copy(id);
    },
  };
  const items: MenuItem[] = [
    open,
    isTesting
      ? {
          label: t('automationTree.menu.stopTest', 'Stop test'),
          icon: 'square',
          onSelect: test.stop,
        }
      : {
          label: isCheck
            ? t('automationTree.panel.checkNow', 'Check')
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
    copy,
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
      label={t('automationTree.menu.label', 'Block actions')}
      heading={faceOf(place.block, place.family, house.names).summary}
      items={tree.kind.isReadOnly ? [open, copy] : items}
      at={target.at}
      onClose={onClose}
    />
  );
}
