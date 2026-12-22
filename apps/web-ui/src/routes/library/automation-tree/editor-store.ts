/**
 * What the automation editor holds: what every editor does (`editor/document-store.ts`), typed on
 * the automation being written.
 *
 * The On/Off switch is not an edit: it is saved at once, so it moves the saved version and the
 * draft together (`setEnabled`), and Save does not show for it.
 */
import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';

import type { AutomationDraft } from '@/library/automation-draft';
import {
  documentSlice,
  type DocumentState,
  type PanelWidth,
} from '@/routes/library/editor/document-store';
import { findBlock } from '@/routes/library/tree/document-ops';

/** The right panel's width bounds and default, in pixels. */
export const PANEL_WIDTH: PanelWidth = {
  min: 360,
  max: 580,
  default: 360,
  storageKey: 'nebulahome.automation-tree.panel-width',
};

/** What the editor holds and does. */
export type EditorState = DocumentState<AutomationDraft> & {
  /** Turns the automation on or off, already saved. */
  readonly setEnabled: (isEnabled: boolean) => void;
};

/** The store. */
export type EditorStore = StoreApi<EditorState>;

/**
 * Makes an editor's store.
 *
 * @param draft - The automation as it opens.
 * @param saved - The version it is measured against; the draft itself unless a starter or a file
 *   opened it with changes not saved yet.
 * @returns The store.
 */
export function createEditorStore(
  draft: AutomationDraft,
  saved: AutomationDraft = draft,
): EditorStore {
  return createStore<EditorState>()((set, get) => ({
    ...documentSlice<AutomationDraft>({
      draft,
      saved,
      /**
       * Whether a block is on the tree.
       *
       * @param document - The automation.
       * @param id - The block.
       * @returns True when it is.
       */
      has: (document, id) => findBlock(document, id) !== null,
      panelWidth: PANEL_WIDTH,
    })(set, get),

    /**
     * Turns the automation on or off, in every version there is.
     *
     * @param isEnabled - Whether it is on.
     */
    setEnabled: (isEnabled) => {
      get().revise((version) => ({ ...version, isEnabled }));
    },
  }));
}

/** The editor's store, for what is drawn inside it. */
export const EditorStoreContext = createContext<EditorStore | null>(null);

/**
 * The editor's store itself, to act on it outside a render.
 *
 * @returns The store.
 * @throws {Error} Outside an editor.
 */
export function useEditorStore(): EditorStore {
  const store = useContext(EditorStoreContext);

  if (store === null) {
    throw new Error('useEditorStore is used outside an EditorStoreProvider');
  }

  return store;
}

/**
 * Part of the editor's state, re-rendering the caller when it changes.
 *
 * @param selector - Picks the part.
 * @returns The part.
 */
export function useEditor<TPart>(selector: (state: EditorState) => TPart): TPart {
  return useStore(useEditorStore(), selector);
}
