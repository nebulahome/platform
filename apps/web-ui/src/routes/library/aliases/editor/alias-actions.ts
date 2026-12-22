/**
 * What the pieces of the alias editor ask of the page around them: a value opened, an action
 * opened in its tree, a device chosen, the code shown.
 */
import { createContext, useContext } from 'react';

import type { AliasPartDef } from '@nebulahome/contracts';
import type { MenuItem } from '@nebulahome/ui';

import type { AliasEdits } from '@/routes/library/aliases/editor/use-alias-edits';

/** What a piece can ask for. */
export type AliasActions = AliasEdits & {
  /** Opens an action in its tree, on what starts it when it was just added. */
  readonly openAction: (part: string, id: string, isNew?: boolean) => void;

  /** Runs an action now with the value as it is, and stops the run under way. */
  readonly testAction: (part: string, id: string) => void;

  /** Opens the picker for what a value comes from; a value the alias has not is added with it. */
  readonly chooseInput: (def: AliasPartDef) => void;

  /** Adds a value: at once, or after choosing what it comes from when it can be nothing else. */
  readonly addPart: (def: AliasPartDef) => void;

  /** Shows the code, at a function when one is named. */
  readonly openCode: (functionName?: string) => void;

  /** Brings a piece into sight and makes it glow once. */
  readonly show: (id: string) => void;

  /** What can be done to the alias itself, for the head of its card. */
  readonly aliasMenu: readonly MenuItem[];
};

/** The page's answers; nothing outside an editor. */
export const AliasActionsContext = createContext<AliasActions | null>(null);

/**
 * What the editor's pieces can ask for.
 *
 * @returns The page's actions.
 * @throws {Error} Outside an editor.
 */
export function useAliasActions(): AliasActions {
  const actions = useContext(AliasActionsContext);

  if (actions === null) {
    throw new Error('useAliasActions is used outside an alias editor');
  }

  return actions;
}
