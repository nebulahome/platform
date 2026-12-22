/**
 * What the right button offers on each thing of the flow, in the automations' words, icons and
 * order: Open, Test, Duplicate, Copy, Paste, Disable, Remove. Pure, so each menu is tested without a
 * page.
 */
import type { AliasAction, AliasPartConfig, AliasPartDef } from '@nebulahome/contracts';
import type { MenuItem } from '@nebulahome/ui';

import { translate } from '@/i18n/messages';
import type { AliasStart } from '@/library/alias-starts';
import type { AliasActions } from '@/routes/library/aliases/editor/alias-actions';

/** What the menus ask for, besides the page's own actions. */
export type FlowMenuActions = Pick<
  AliasActions,
  | 'openAction'
  | 'testAction'
  | 'duplicateAction'
  | 'copyAction'
  | 'toggleAction'
  | 'removeAction'
  | 'canPaste'
  | 'pasteAction'
  | 'removePart'
  | 'chooseInput'
  | 'openCode'
> & {
  /** Opens a value's panel. */
  readonly openPart: (part: string) => void;

  /** Puts words on the system's clipboard, and says so. */
  readonly copyText: (words: string) => void;

  /** Whether the alias may be changed here. */
  readonly canWrite: boolean;
};

/**
 * The choice that opens a thing.
 *
 * @param onSelect - Opens it.
 * @returns The choice.
 */
function openItem(onSelect: () => void): MenuItem {
  return {
    label: translate('automationTree.menu.open', 'Open'),
    icon: 'panel-right',
    shortcut: '↵',
    onSelect,
  };
}

/**
 * What can start an action, as a menu in two groups. On a value nobody sets, the first says so.
 *
 * @param starts - The starts.
 * @param onPick - Called with the one picked.
 * @returns The choices.
 */
export function startItems(
  starts: readonly AliasStart[],
  onPick: (start: AliasStart) => void,
): MenuItem[] {
  const groups = {
    set: translate('aliasEditor.starts.someone', 'Someone sets it'),
    change: translate('aliasEditor.starts.changes', 'Its value changes'),
  };
  const items = starts.map((start): MenuItem => ({
    id: start.id,
    group: groups[start.group],
    label: start.label,
    icon: start.icon,
    /** Adds an action that starts so. */
    onSelect: () => {
      onPick(start);
    },
  }));

  return starts.some((start) => start.group === 'set')
    ? items
    : [
        {
          id: 'nobody',
          group: groups.set,
          label: translate('aliasEditor.starts.nobody', 'Nobody can set it'),
          description: translate('aliasEditor.starts.nobodyNote', 'It only follows its input'),
          icon: 'lock',
          disabled: true,
          /**
           * Nothing to pick.
           *
           * @returns Nothing.
           */
          onSelect: () => undefined,
        },
        ...items,
      ];
}

/**
 * A value's menu.
 *
 * @param def - The value.
 * @param address - What it is called in a formula: `alias.hall.brightness`.
 * @param typeName - What the alias is, in words: a value it always has cannot go.
 * @param onAddAction - Opens what can start an action, where the menu was.
 * @param actions - What the choices do.
 * @returns The choices.
 */
export function partItems(
  def: AliasPartDef,
  address: string,
  typeName: string,
  onAddAction: () => void,
  actions: FlowMenuActions,
): MenuItem[] {
  return [
    openItem(() => {
      actions.openPart(def.key);
    }),
    ...(actions.canWrite
      ? [
          {
            label: translate('aliasEditor.addAction', 'Add an action'),
            icon: 'plus' as const,
            onSelect: onAddAction,
          },
          ...(actions.canPaste
            ? [
                {
                  label: translate('aliasEditor.menu.pasteAction', 'Paste action'),
                  icon: 'clipboard-paste' as const,
                  shortcut: 'Ctrl V',
                  /** Puts the copied action on it. */
                  onSelect: () => {
                    actions.pasteAction(def);
                  },
                },
              ]
            : []),
        ]
      : []),
    copyIdItem(address, actions),
    ...(actions.canWrite
      ? [
          {
            label: translate('automationTree.menu.remove', 'Remove'),
            icon: 'trash-2' as const,
            shortcut: 'Del',
            tone: 'danger' as const,
            disabled: def.isRequired,
            ...(def.isRequired
              ? {
                  disabledReason: translate('aliasEditor.menu.always', '{{type}}: always has it', {
                    type: typeName,
                  }),
                }
              : {}),
            /** Takes it out. */
            onSelect: () => {
              actions.removePart(def);
            },
          },
        ]
      : []),
  ];
}

/**
 * The choice that copies an address.
 *
 * @param address - The address.
 * @param actions - What puts it on the clipboard.
 * @returns The choice.
 */
export function copyIdItem(address: string, actions: Pick<FlowMenuActions, 'copyText'>): MenuItem {
  return {
    label: translate('aliasEditor.menu.copyId', 'Copy ID'),
    icon: 'copy',
    /** Copies it. */
    onSelect: () => {
      actions.copyText(address);
    },
  };
}

/**
 * An input's menu.
 *
 * @param def - The value it feeds.
 * @param config - Its configuration.
 * @param actions - What the choices do.
 * @returns The choices.
 */
export function inputItems(
  def: AliasPartDef,
  config: AliasPartConfig,
  actions: FlowMenuActions,
): MenuItem[] {
  const items: MenuItem[] = [
    openItem(() => {
      actions.openPart(def.key);
    }),
  ];

  if (actions.canWrite && (config.from === 'entity' || config.from === 'entities')) {
    items.push({
      label:
        config.from === 'entity'
          ? translate('aliasEditor.menu.chooseAnother', 'Choose another')
          : translate('aliasEditor.input.addOrChange', 'Add or change'),
      icon: config.from === 'entity' ? 'replace' : 'list-checks',
      /** Opens the picker. */
      onSelect: () => {
        actions.chooseInput(def);
      },
    });
  }

  if (config.from === 'code') {
    items.push({
      label: translate('aliasEditor.input.openCode', 'Open the code'),
      icon: 'braces',
      /** Shows the code at its function. */
      onSelect: () => {
        actions.openCode(config.function);
      },
    });
  }

  if (config.from === 'formula' && config.formula.trim() !== '') {
    items.push({
      label: translate('aliasEditor.menu.copyFormula', 'Copy formula'),
      icon: 'copy',
      /** Copies it. */
      onSelect: () => {
        actions.copyText(config.formula);
      },
    });
  }

  if (config.from === 'entity' && config.entity !== '') {
    items.push({
      label: translate('aliasEditor.menu.copyEntityId', 'Copy entity ID'),
      icon: 'copy',
      /** Copies it. */
      onSelect: () => {
        actions.copyText(config.entity);
      },
    });
  }

  return items;
}

/**
 * An action's menu.
 *
 * @param def - The value it is of.
 * @param action - The action.
 * @param isTesting - Whether it is running a test.
 * @param actions - What the choices do.
 * @returns The choices.
 */
export function actionItems(
  def: AliasPartDef,
  action: AliasAction,
  isTesting: boolean,
  actions: FlowMenuActions,
): MenuItem[] {
  const { id } = action;
  const isDisabled = action.isEnabled === false;
  const untestable = isTesting
    ? translate('aliasEditor.menu.isRunning', 'It is running')
    : action.then.length === 0
      ? translate('aliasEditor.issue.noSteps', 'No steps yet')
      : undefined;
  const items: MenuItem[] = [
    openItem(() => {
      actions.openAction(def.key, id);
    }),
  ];

  if (!actions.canWrite) {
    return items;
  }

  return [
    ...items,
    {
      label: translate('automationTree.panel.test', 'Test'),
      icon: 'play',
      disabled: untestable !== undefined,
      ...(untestable === undefined ? {} : { disabledReason: untestable }),
      /** Runs it now. */
      onSelect: () => {
        actions.testAction(def.key, id);
      },
    },
    {
      label: translate('automationTree.panel.duplicate', 'Duplicate'),
      icon: 'copy-plus',
      shortcut: 'Ctrl D',
      /** Copies it right after itself. */
      onSelect: () => {
        actions.duplicateAction(def, id);
      },
    },
    {
      label: translate('automationTree.panel.copy', 'Copy'),
      icon: 'copy',
      shortcut: 'Ctrl C',
      /** Keeps it on the clipboard. */
      onSelect: () => {
        actions.copyAction(def, id);
      },
    },
    {
      label: isDisabled
        ? translate('automationTree.panel.enable', 'Enable')
        : translate('automationTree.panel.disable', 'Disable'),
      icon: isDisabled ? 'circle-check' : 'circle-slash',
      /** Disables it, or enables it again. */
      onSelect: () => {
        actions.toggleAction(def, id);
      },
    },
    {
      label: translate('automationTree.menu.remove', 'Remove'),
      icon: 'trash-2',
      shortcut: 'Del',
      tone: 'danger',
      /** Takes it out. */
      onSelect: () => {
        actions.removeAction(def, id);
      },
    },
  ];
}
