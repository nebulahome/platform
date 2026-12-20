/**
 * What the tree editor holds: the automation being written, its history, and what is selected,
 * open and shown.
 *
 * One store per editor, made when it opens and dropped when it closes, so an automation opened
 * again starts clean (Appendix C §3, "Entry resets"). Every change to the document goes through
 * `edit`, which keeps the version it replaces for Undo (100 steps) and clears what tests said:
 * they spoke of blocks that may no longer be as they were. The block selected is kept by id, so it
 * stays selected through any edit that keeps it.
 *
 * The On/Off switch is not an edit: it is saved at once, so it moves the saved version and the
 * draft together (`setEnabled`), and the save bar does not rise for it.
 */
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';

import type { AutomationDraft } from '@/library/automation-draft';
import { findBlock } from '@/routes/library/automation-tree/document-ops';

/** How many edits Undo goes back through. */
export const UNDO_STEPS = 100;

/** The right panel's width bounds and default, in pixels. */
export const PANEL_WIDTH = { min: 360, max: 580, default: 360 } as const;

/** Session storage key holding the user's chosen panel width. */
const PANEL_WIDTH_STORAGE_KEY = 'nebulahome.automation-tree.panel-width';

/** What a test of a block said of it: running, or how it ended. */
export type TestTag = 'testing' | 'worked' | 'failed' | 'skipped';

/** The test being run. */
export type TestRun = {
  /** The block tested. */
  readonly id: string;

  /** The test's id, to cancel it by. */
  readonly testId: string;
};

/** What the panel at the right shows when no block is selected. */
export type EditorOverlay = 'details' | 'history';

/** What the editor holds. */
export type EditorState = {
  /** The automation as it is being written. */
  readonly draft: AutomationDraft;

  /** The draft as last saved, as JSON: what "changed" is measured from. */
  readonly saved: string;

  /**
   * The draft as last saved, as the objects it was: their block ids are the ones the draft's
   * blocks carry, so what changed can be told block by block.
   */
  readonly savedDraft: AutomationDraft;

  /** The drafts Undo goes back to, the newest last. */
  readonly past: readonly AutomationDraft[];

  /** The drafts Redo goes forward to, the nearest last. */
  readonly future: readonly AutomationDraft[];

  /** The selected block's id, whose panel is open. */
  readonly selectedId: string | null;

  /** Details or History, shown when no block is selected. */
  readonly overlay: EditorOverlay | null;

  /** The tree, or the document as code. */
  readonly view: 'tree' | 'code';

  /** Whether the map shows when the tree is bigger than the view. */
  readonly isMapOn: boolean;

  /** The run drawn on the tree, by its place in the runs (0 is the newest), or none. */
  readonly traceIndex: number | null;

  /** The run open in History; it follows the run drawn on the tree. */
  readonly openRunIndex: number;

  /** What tests said, by block id. */
  readonly tests: ReadonlyMap<string, TestTag>;

  /** The test under way. */
  readonly testRun: TestRun | null;

  /** The blocks the last edit put on the tree, which pop in. */
  readonly born: ReadonlySet<string>;

  /** The Code view's text as edited, not applied yet; null while it is the tree's own. */
  readonly codeText: string | null;

  /** History's period, in days, and which runs it shows. */
  readonly historyDays: HistoryDays;
  readonly historyFilter: HistoryFilter;

  /** The right panel's width, in pixels. */
  readonly panelWidth: number;

  /** Whether the right panel's resize edge is currently being dragged. */
  readonly isPanelResizing: boolean;

  /** The block just pointed at from the list of changes, which glows once: a new key each time. */
  readonly glow: { readonly id: string; readonly key: number } | null;
};

/** The periods History looks back over, in days. */
export type HistoryDays = 1 | 7 | 30;

/** Which runs History shows. */
export type HistoryFilter = 'all' | 'done' | 'skipped' | 'failed';

/** How an edit is made. */
export type EditOptions = {
  /** The blocks it puts on the tree, which pop in. */
  readonly born?: readonly string[];

  /** The block to select once it is made; undefined keeps the selection. */
  readonly select?: string | null;

  /**
   * Typing in one field: edits with the same key within a moment of each other are one step for
   * Undo, not one per key pressed.
   */
  readonly coalesce?: string;
};

/** How close together two edits of one field are one step for Undo. */
const COALESCE_MS = 1000;

/** The last edit that asked to be joined with the next, and when. */
// Kept by the Undo list it left: any other edit, Undo or Redo makes a new list, which ends the join.
let lastCoalesce: { readonly past: object; readonly key: string; readonly at: number } | null =
  null;

/** What the editor can do. */
export type EditorActions = {
  /** Changes the document, kept for Undo. */
  readonly edit: (
    recipe: (draft: AutomationDraft) => AutomationDraft,
    options?: EditOptions,
  ) => void;

  /** Goes back one edit. */
  readonly undo: () => void;

  /** Goes forward one edit. */
  readonly redo: () => void;

  /** Puts the saved version back, kept for Undo like any edit. */
  readonly discard: () => void;

  /** Says the document is saved as it now is (or as given). */
  readonly markSaved: (draft?: AutomationDraft) => void;

  /** Turns the automation on or off, already saved. */
  readonly setEnabled: (isEnabled: boolean) => void;

  /** Selects a block, or none. */
  readonly select: (id: string | null) => void;

  /** Shows Details or History, or neither. */
  readonly openOverlay: (overlay: EditorOverlay | null) => void;

  /** Shows the tree or the code. */
  readonly setView: (view: 'tree' | 'code') => void;

  /** Shows or hides the map. */
  readonly toggleMap: () => void;

  /** Draws a run on the tree, or none. */
  readonly showRun: (index: number | null) => void;

  /** Opens a run in History. */
  readonly openRun: (index: number) => void;

  /** Sets what tests say, and the test under way. */
  readonly setTests: (tests: ReadonlyMap<string, TestTag>, testRun: TestRun | null) => void;

  /** Forgets which blocks were just put on the tree. */
  readonly clearBorn: () => void;

  /** Keeps the Code view's edited text, or null to drop it. */
  readonly setCodeText: (text: string | null) => void;

  /** Sets History's period and filter. */
  readonly setHistory: (change: {
    readonly days?: HistoryDays;
    readonly filter?: HistoryFilter;
  }) => void;

  /** Sets the right panel's width, rounded, clamped, and persisted for the session. */
  readonly setPanelWidth: (width: number) => void;

  /** Sets whether the right panel's resize edge is currently being dragged. */
  readonly setPanelResizing: (isResizing: boolean) => void;

  /** Makes a block glow once. */
  readonly glowAt: (id: string) => void;
};

/** The store. */
export type EditorStore = StoreApi<EditorState & EditorActions>;

/** No tests yet. */
const NO_TESTS: ReadonlyMap<string, TestTag> = new Map();

/** No blocks just born. */
const NO_BORN: ReadonlySet<string> = new Set();

/**
 * Whether the document has changes the saved version has not.
 *
 * @param state - The editor's state.
 * @returns True when it differs from the saved version.
 */
export function isDirty(state: Pick<EditorState, 'draft' | 'saved'>): boolean {
  return JSON.stringify(state.draft) !== state.saved;
}

/**
 * The list with one more at the end, the oldest let go past the limit.
 *
 * @param list - The list.
 * @param item - What to add.
 * @returns The new list.
 */
function pushed(list: readonly AutomationDraft[], item: AutomationDraft): AutomationDraft[] {
  return [...list, item].slice(-UNDO_STEPS);
}

/**
 * Rounds and clamps a panel width into {@link PANEL_WIDTH}.
 *
 * @param width - Candidate width in pixels.
 * @returns The clamped integer width, or the default when non-finite.
 */
function clampPanelWidth(width: number): number {
  if (!Number.isFinite(width)) {
    return PANEL_WIDTH.default;
  }

  return Math.min(PANEL_WIDTH.max, Math.max(PANEL_WIDTH.min, Math.round(width)));
}

/**
 * Reads the persisted panel width from `sessionStorage`, falling back to {@link PANEL_WIDTH.default}.
 *
 * @returns Initial panel width in pixels.
 */
function readPanelWidth(): number {
  try {
    const raw = globalThis.sessionStorage.getItem(PANEL_WIDTH_STORAGE_KEY);

    return raw === null ? PANEL_WIDTH.default : clampPanelWidth(Number(raw));
  } catch {
    return PANEL_WIDTH.default;
  }
}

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
  return createStore<EditorState & EditorActions>()((set, get) => ({
    draft,
    saved: JSON.stringify(saved),
    savedDraft: saved,
    past: [],
    future: [],
    selectedId: null,
    overlay: null,
    view: 'tree',
    isMapOn: true,
    traceIndex: null,
    openRunIndex: 0,
    tests: NO_TESTS,
    testRun: null,
    born: NO_BORN,
    codeText: null,
    historyDays: 7,
    historyFilter: 'all',
    panelWidth: readPanelWidth(),
    isPanelResizing: false,
    glow: null,

    /**
     * Changes the document, keeping the version it replaces for Undo.
     *
     * @param recipe - The new draft from the old.
     * @param options - What the edit puts on the tree, and what it selects.
     */
    edit: (recipe, options = {}) => {
      const state = get();
      const next = recipe(state.draft);

      if (next === state.draft) {
        return;
      }

      const now = Date.now();
      const isJoined =
        options.coalesce !== undefined &&
        lastCoalesce?.past === state.past &&
        lastCoalesce.key === options.coalesce &&
        now - lastCoalesce.at < COALESCE_MS;
      const past = isJoined ? state.past : pushed(state.past, state.draft);

      lastCoalesce =
        options.coalesce === undefined ? null : { past, key: options.coalesce, at: now };
      const nextSelectedId =
        options.select !== undefined
          ? options.select
          : state.selectedId !== null && findBlock(next, state.selectedId) === null
            ? null
            : state.selectedId;

      set({
        draft: next,
        past,
        future: [],
        tests: NO_TESTS,
        testRun: null,
        born: options.born === undefined ? NO_BORN : new Set(options.born),
        ...(nextSelectedId === state.selectedId ? {} : { selectedId: nextSelectedId }),
      });
    },

    /** Goes back one edit. */
    undo: () => {
      const { past, future, draft: current, selectedId } = get();
      const previous = past.at(-1);

      if (previous !== undefined) {
        set({
          draft: previous,
          past: past.slice(0, -1),
          future: [...future, current],
          tests: NO_TESTS,
          testRun: null,
          born: NO_BORN,
          ...(selectedId !== null && findBlock(previous, selectedId) === null
            ? { selectedId: null }
            : {}),
        });
      }
    },

    /** Goes forward one edit. */
    redo: () => {
      const { past, future, draft: current, selectedId } = get();
      const next = future.at(-1);

      if (next !== undefined) {
        set({
          draft: next,
          past: pushed(past, current),
          future: future.slice(0, -1),
          tests: NO_TESTS,
          testRun: null,
          born: NO_BORN,
          ...(selectedId !== null && findBlock(next, selectedId) === null
            ? { selectedId: null }
            : {}),
        });
      }
    },

    /** Puts the saved version back, as an edit Undo can take back. */
    discard: () => {
      const state = get();

      // The saved objects themselves, so every block comes back with its id.
      if (isDirty(state)) {
        get().edit(() => state.savedDraft, { select: null });
      }
    },

    /**
     * Says the document is saved.
     *
     * @param savedDraft - What was saved; the draft as it is when not given.
     */
    markSaved: (savedDraft) => {
      const next = savedDraft ?? get().draft;

      set({ saved: JSON.stringify(next), savedDraft: next });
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

    /**
     * Selects a block.
     *
     * @param id - Its id, or null for none.
     */
    select: (id) => {
      set({ selectedId: id });
    },

    /**
     * Shows Details or History, letting the selection go.
     *
     * @param overlay - Which, or null for neither.
     */
    openOverlay: (overlay) => {
      set({ overlay, selectedId: null });
    },

    /**
     * Shows the tree or the code.
     *
     * @param view - Which.
     */
    setView: (view) => {
      set({ view });
    },

    /** Shows or hides the map. */
    toggleMap: () => {
      set({ isMapOn: !get().isMapOn });
    },

    /**
     * Draws a run on the tree, and opens it in History.
     *
     * @param index - Its place in the runs, or null for none.
     */
    showRun: (index) => {
      set(index === null ? { traceIndex: null } : { traceIndex: index, openRunIndex: index });
    },

    /**
     * Opens a run in History.
     *
     * @param index - Its place in the runs.
     */
    openRun: (index) => {
      set({ openRunIndex: index });
    },

    /**
     * Sets what tests say.
     *
     * @param tests - By block id.
     * @param testRun - The test under way, or null.
     */
    setTests: (tests, testRun) => {
      set({ tests, testRun });
    },

    /** Forgets which blocks were just put on the tree. */
    clearBorn: () => {
      set({ born: NO_BORN });
    },

    /**
     * Keeps the Code view's edited text.
     *
     * @param text - The text, or null.
     */
    setCodeText: (text) => {
      set({ codeText: text });
    },

    /**
     * Sets History's period and filter.
     *
     * @param change - What changes.
     * @param change.days - The period.
     * @param change.filter - Which runs.
     */
    setHistory: (change) => {
      set({
        ...(change.days === undefined ? {} : { historyDays: change.days }),
        ...(change.filter === undefined ? {} : { historyFilter: change.filter }),
      });
    },

    /**
     * Updates the right panel width, clamped to {@link PANEL_WIDTH} and saved in `sessionStorage`.
     *
     * @param width - Requested width in pixels.
     */
    setPanelWidth: (width) => {
      const next = clampPanelWidth(width);

      try {
        globalThis.sessionStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(next));
      } catch {
        // Storage may be unavailable; still update in-memory state.
      }

      set({ panelWidth: next });
    },

    /**
     * Records whether the user is dragging the panel's resize handle.
     *
     * @param isPanelResizing - Drag state.
     */
    setPanelResizing: (isPanelResizing) => {
      set({ isPanelResizing });
    },

    /**
     * Makes a block glow once.
     *
     * @param id - The block.
     */
    glowAt: (id) => {
      set({ glow: { id, key: (get().glow?.key ?? 0) + 1 } });
    },
  }));
}

/** The editor's store, for what is drawn inside it. */
const EditorStoreContext = createContext<EditorStore | null>(null);

/**
 * Holds an editor's store for what is drawn inside it.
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
  return createElement(EditorStoreContext, { value: props.store }, props.children);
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
export function useEditor<TPart>(selector: (state: EditorState & EditorActions) => TPart): TPart {
  return useStore(useEditorStore(), selector);
}
