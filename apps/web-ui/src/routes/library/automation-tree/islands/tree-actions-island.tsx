/**
 * The island at the top right of the automation editor (`ActionsIsland`): its views are the tree
 * and the code, and what it is for is Run now, which runs the saved automation as a trigger would.
 */
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import type { MenuItem } from '@nebulahome/ui';

import type { EditorView } from '@/routes/library/editor/document-store';
import { ActionsIsland } from '@/routes/library/editor/islands/actions-island';

/** What the island needs. */
export type TreeActionsIslandProps = {
  /** The automation's rarer actions: Duplicate, Export, Delete. */
  readonly menu: readonly MenuItem[];

  /** Shows the tree or the code. */
  readonly onView: (view: EditorView) => void;

  /** Runs it now. */
  readonly onRunNow: () => void;

  /** Saves it. */
  readonly onSave: () => void;

  /** Puts the saved version back. */
  readonly onDiscard: () => void;

  /** Whether it is being saved. */
  readonly isSaving: boolean;

  /** Whether a run of it is going on. */
  readonly isRunning: boolean;

  /** Whether it was never saved: there is nothing to run yet. */
  readonly isNew: boolean;

  /** Just saved: «Saved» stands beside Run now for a moment. */
  readonly isJustSaved: boolean;

  /** The island at the top left, which this one must not touch. */
  readonly identity: RefObject<HTMLElement | null>;
};

/**
 * Renders the island.
 *
 * @param props - See {@link TreeActionsIslandProps}.
 * @returns The island.
 */
export function TreeActionsIsland(props: TreeActionsIslandProps) {
  const { onRunNow, isRunning, isNew, ...rest } = props;
  const { t } = useTranslation();
  const runTitle = isRunning
    ? t('automationTree.view.runningTitle', 'It is running now')
    : isNew
      ? t('automationTree.view.runNewTitle', 'Add a trigger and an action, then save, to run it')
      : t('automationTree.view.runTitle', 'Run it now, as if a trigger fired');

  return (
    <ActionsIsland
      {...rest}
      canvas={{ label: t('automationTree.view.tree', 'Tree'), icon: 'workflow' }}
      primary={{
        label: t('automationTree.view.runNow', 'Run now'),
        busyLabel: t('automationTree.view.running', 'Running'),
        title: runTitle,
        isDisabled: isNew,
        isBusy: isRunning,
        onPress: onRunNow,
      }}
    />
  );
}
