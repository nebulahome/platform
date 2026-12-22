/**
 * What a tree of blocks edits, and what differs from one editor to another.
 *
 * The tree - its canvas, its blocks, their panels, menus and tests - knows three lists: what wakes
 * it, what it checks, what it does. An automation is one; an alias's action is another, with no
 * triggers. Each editor keeps its own document in its own store and hands the tree this view of it;
 * what is selected, born or glowing stays in the editor's shell (`editor/document-store.ts`).
 */
import { createContext, useContext, useSyncExternalStore, type ComponentType } from 'react';

import type { AutomationTestReply, TraceStep } from '@nebulahome/contracts';
import type { MenuItem } from '@nebulahome/ui';

import type { BlockFamily, TreeDraft } from '@/library/block-path';
import type { EditOptions } from '@/routes/library/editor/document-store';
import type { FormulaScope } from '@/routes/library/set-entity/formula-params';
import type { PickKind } from '@/routes/library/targets/pick';

/** A block's test: what is wrong with the block, or what starts it. */
export type PreparedTest =
  | { readonly problem: string }
  | { readonly start: (testId: string) => Promise<AutomationTestReply> };

/** What differs between the trees of the library. */
export type TreeKind = {
  readonly id: 'automation' | 'alias';

  /** The lanes of the start card. */
  readonly Start: ComponentType;

  /** The menu of something in the start card that is no block of the tree; null for none. */
  readonly startMenu: (
    id: string,
  ) => { readonly heading: string; readonly items: readonly MenuItem[] } | null;

  /** Whether it may only be looked at: nothing is added, changed or tested. */
  readonly isReadOnly: boolean;

  /** What a block may aim at. */
  readonly targets: readonly PickKind[];

  /** Why a block copied elsewhere cannot go here, or null when it can. */
  readonly refusal: (block: object, family: BlockFamily) => string | null;

  /** What a number of a step may be worked out from, or null where steps take no formula. */
  readonly formulas: FormulaScope | null;

  /** The automation being written, which does not offer to run itself. */
  readonly ownKey: () => string | null;

  readonly prepareTest: (family: BlockFamily, block: object) => PreparedTest;
  readonly cancelTest: (testId: string) => Promise<unknown>;

  /** Its last runs, for how a step went the last time; none while it has never been saved. */
  readonly lastRuns: {
    readonly key: readonly unknown[];
    readonly read: (
      signal: AbortSignal,
    ) => Promise<readonly { readonly trace: readonly TraceStep[] }[]>;
  } | null;
};

/** A tree's document. */
export type TreeDocument = {
  /** The tree as it is now: the same object while nothing in it changed. */
  readonly getTree: () => TreeDraft;
  readonly subscribe: (listener: () => void) => () => void;

  /** Changes it, kept for Undo; the blocks a recipe leaves alone must stay the same objects. */
  readonly edit: (recipe: (tree: TreeDraft) => TreeDraft, options?: EditOptions) => void;

  /** Whether a block changed since the last save. */
  readonly isEdited: (id: string) => boolean;

  readonly kind: TreeKind;
};

/** The document of the tree something is drawn in. */
export const TreeDocumentContext = createContext<TreeDocument | null>(null);

/**
 * The tree's document itself, to act on it outside a render.
 *
 * @returns The document.
 * @throws {Error} Outside a tree.
 */
export function useTreeDocument(): TreeDocument {
  const document = useContext(TreeDocumentContext);

  if (document === null) {
    throw new Error('useTreeDocument is used outside a tree');
  }

  return document;
}

/**
 * The tree as it is now, re-rendering the caller when it changes.
 *
 * @returns The tree.
 */
export function useTree(): TreeDraft {
  const { subscribe, getTree } = useTreeDocument();

  return useSyncExternalStore(subscribe, getTree);
}

/**
 * Whether a block changed since the last save, for its mark.
 *
 * @param id - The block.
 * @returns True when it changed or is new.
 */
export function useIsEdited(id: string): boolean {
  const { subscribe, isEdited } = useTreeDocument();

  return useSyncExternalStore(subscribe, () => isEdited(id));
}
