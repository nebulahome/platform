/**
 * What the tree's nodes ask of the editor around them: a picker for a place, a block opened, the
 * start card's height for the layout.
 */
import { createContext, useContext } from 'react';

import type { BlockSlot } from '@/library/block-path';
import type { BlockTest } from '@/routes/library/tree/test/use-block-test';

/** What a node can ask for. */
export type TreeActions = {
  /** Opens the Add picker for a place in a list. */
  readonly pick: (slot: BlockSlot) => void;

  /** Opens a block's context menu at a point. */
  readonly menu: (id: string, at: { readonly x: number; readonly y: number }) => void;

  /** Selects a block, which opens its panel, and brings it into sight. */
  readonly open: (id: string) => void;

  /** Brings a block to the middle of the tree and makes it glow once, selecting nothing. */
  readonly show: (id: string) => void;

  /** Tests a block, and stops the test under way. */
  readonly test: BlockTest;

  /** Says how tall the start card is drawn, for what is laid out under it. */
  readonly setStartHeight: (height: number) => void;
};

/** The editor's answers; nothing outside an editor. */
export const TreeActionsContext = createContext<TreeActions | null>(null);

/**
 * What the tree's nodes can ask for.
 *
 * @returns The editor's actions.
 * @throws {Error} Outside an editor.
 */
export function useTreeActions(): TreeActions {
  const actions = useContext(TreeActionsContext);

  if (actions === null) {
    throw new Error('useTreeActions is used outside a tree editor');
  }

  return actions;
}
