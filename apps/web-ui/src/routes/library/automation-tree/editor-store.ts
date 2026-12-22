/**
 * What the tree editor holds: what every editor does (`editor/document-store.ts`), typed on the
 * automation being written, and the map over its tree.
 *
 * The On/Off switch is not an edit: it is saved at once, so it moves the saved version and the
 * draft together (`setEnabled`), and Save does not show for it.
 */
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';

import type { AutomationDraft } from '@/library/automation-draft';
import { findBlock } from '@/routes/library/automation-tree/document-ops';
import {
  documentSlice,
  EditorShellContext,
  type DocumentState,
  type PanelWidth,
} from '@/routes/library/editor/document-store';

/** The right panel's width bounds and default, in pixels. */
export const PANEL_WIDTH: PanelWidth = {
  min: 360,
  max: 580,
  default: 360,
  storageKey: 'nebulahome.automation-tree.panel-width',
};

/** What the editor holds and does. */
export type EditorState = DocumentState<AutomationDraft> & {
  /** Whether the map shows when the tree is bigger than the view. */
  readonly isMapOn: boolean;

  /** Shows or hides the map. */
  readonly toggleMap: () => void;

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
    isMapOn: true,

    /** Shows or hides the map. */
    toggleMap: () => {
      set({ isMapOn: !get().isMapOn });
    },

    /**
     * Turns the automation on or off, in the saved version and the draft together.
     *
     * @param isEnabled - Whether it is on.
     */
    setEnabled: (isEnabled) => {
      const { draft: current, savedDraft } = get();
      const nextSaved = { ...savedDraft, isEnabled };

      set({
        draft: { ...current, isEnabled },
        saved: JSON.stringify(nextSaved),
        savedDraft: nextSaved,
      });
    },
  }));
}

/** The editor's store, for what is drawn inside it. */
const EditorStoreContext = createContext<EditorStore | null>(null);

/**
 * Holds an editor's store for what is drawn inside it, the shared pieces included.
 *
 * @param props - The store's first draft and what it wraps.
 * @param props.store - The store.
 * @param props.children - The editor.
 * @returns The provider.
 */
export function EditorStoreProvider(props: {
  readonly store: EditorStore;
  readonly children: ReactNode;
}) {
  return createElement(
    EditorStoreContext,
    { value: props.store },
    createElement(EditorShellContext, { value: props.store }, props.children),
  );
}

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
