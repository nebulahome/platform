/**
 * What an editor of the library holds, whatever it edits: the document being written, its history,
 * and what is selected, open and shown.
 *
 * One store per editor, made when it opens and dropped when it closes, so a document opened again
 * starts clean. Every change to the document goes through `edit`, which keeps the version it
 * replaces for Undo (100 steps). The block selected is kept by id, so it stays selected through any
 * edit that keeps it.
 *
 * An editor makes its own store from {@link documentSlice}, with what only it needs beside it, and
 * reads it typed on its own document. The pieces every editor shares - the islands, the panel,
 * History, the Code view, the keys - read the same store as an {@link EditorShell}, which knows
 * nothing of the document.
 */
import { createContext, useContext } from 'react';
import { useStore, type StoreApi } from 'zustand';

import { stableJson } from '@/lib/stable-json';

/** How many edits Undo goes back through. */
export const UNDO_STEPS = 100;

/** What the panel at the right shows when no block is selected. */
export type EditorOverlay = 'details' | 'history';

/** The document drawn, or as code; or a program it holds, where it holds one. */
export type EditorView = 'canvas' | 'code' | 'script';

/** The periods History looks back over, in days. */
export type HistoryDays = 1 | 7 | 30;

/** How wide the right panel may be, and where the choice is kept for the session. */
export type PanelWidth = {
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly storageKey: string;
};

/** What every editor holds and does, whatever its document is. */
export type EditorShell = {
  /** The document as it is being written. */
  readonly draft: unknown;

  /**
   * The document as last saved, what "changed" is measured from, as the objects it was: their block
   * ids are the ones the draft's blocks carry, so what changed can be told block by block.
   */
  readonly savedDraft: unknown;

  /** The versions Undo goes back to, the newest last. */
  readonly past: readonly unknown[];

  /** The versions Redo goes forward to, the nearest last. */
  readonly future: readonly unknown[];

  /** The selected block's id, whose panel is open. */
  readonly selectedId: string | null;

  /** Details or History, shown when no block is selected. */
  readonly overlay: EditorOverlay | null;

  readonly view: EditorView;

  /** The run drawn over the document, by its id: a newer one arriving does not change it. */
  readonly traceId: string | null;

  /** The run open in History, which follows the run drawn; {@link NEWEST_RUN} until one is chosen. */
  readonly openRunId: string | null;

  /** The blocks the last edit put there, which pop in. */
  readonly born: ReadonlySet<string>;

  /** The Code view's text as edited, not applied yet; null while it is the document's own. */
  readonly codeText: string | null;

  /** History's period, in days, and which runs it shows: `all`, or one of the editor's filters. */
  readonly historyDays: HistoryDays;
  readonly historyFilter: string;

  /** The right panel's width, in pixels. */
  readonly panelWidth: number;

  /** Whether the right panel's resize edge is currently being dragged. */
  readonly isPanelResizing: boolean;

  /** The block just pointed at from the list of changes, which glows once: a new key each time. */
  readonly glow: { readonly id: string; readonly key: number } | null;

  /** Goes back one edit. */
  readonly undo: () => void;

  /** Goes forward one edit. */
  readonly redo: () => void;

  /** Puts the saved version back, kept for Undo like any edit; code not applied is let go. */
  readonly discard: () => void;

  /** Selects a block, or none. */
  readonly select: (id: string | null) => void;

  /** Shows Details or History, or neither. */
  readonly openOverlay: (overlay: EditorOverlay | null) => void;

  /** Shows the document drawn, or as code. */
  readonly setView: (view: EditorView) => void;

  /** Draws a run over the document, or none. */
  readonly showRun: (id: string | null) => void;

  /** Opens a run in History, or none. */
  readonly openRun: (id: string | null) => void;

  /** Forgets which blocks were just put there. */
  readonly clearBorn: () => void;

  /** Keeps the Code view's edited text, or null to drop it. */
  readonly setCodeText: (text: string | null) => void;

  /** Gives the store the Code view's way to make its text the document's (`use-code-switch.ts`). */
  readonly bindCode: (applyCode: () => boolean) => void;

  /** Sets History's period and filter. */
  readonly setHistory: (change: { readonly days?: HistoryDays; readonly filter?: string }) => void;

  /** Sets the right panel's width, rounded, clamped, and persisted for the session. */
  readonly setPanelWidth: (width: number) => void;

  /** Sets whether the right panel's resize edge is currently being dragged. */
  readonly setPanelResizing: (isResizing: boolean) => void;

  /** Makes a block glow once. */
  readonly glowAt: (id: string) => void;
};

/** How an edit is made. */
export type EditOptions = {
  /** The blocks it puts there, which pop in. */
  readonly born?: readonly string[];

  /** The block to select once it is made; undefined keeps the selection. */
  readonly select?: string | null;

  /**
   * Typing in one field: edits with the same key within a moment of each other are one step for
   * Undo, not one per key pressed.
   */
  readonly coalesce?: string;
};

/** What an editor holds and does, typed on its document. */
export type DocumentState<TDraft> = Omit<
  EditorShell,
  'draft' | 'savedDraft' | 'past' | 'future'
> & {
  readonly draft: TDraft;
  readonly savedDraft: TDraft;
  readonly past: readonly TDraft[];
  readonly future: readonly TDraft[];

  /**
   * Changes the document, kept for Undo. Code typed and not applied is applied first, so neither
   * loses the other; while it has a problem, which is said, nothing is changed.
   */
  readonly edit: (recipe: (draft: TDraft) => TDraft, options?: EditOptions) => void;

  /**
   * Changes every version there is, Undo's included: what the server decided and is no edit of
   * anybody's, such as the key a first save gives.
   */
  readonly revise: (recipe: (draft: TDraft) => TDraft) => void;

  /** Says the document is saved as it now is (or as given). */
  readonly markSaved: (draft?: TDraft) => void;
};

/** What a store starts from. */
export type DocumentOptions<TDraft> = {
  /** The document as it opens. */
  readonly draft: TDraft;

  /** The version it is measured against, when it opens with changes not saved yet. */
  readonly saved?: TDraft;

  /** Whether a block is in the document: the selection is let go when it no longer is. */
  readonly has: (draft: TDraft, id: string) => boolean;

  readonly panelWidth: PanelWidth;
};

/** What History opens until somebody chooses: the newest run, whichever it is. */
export const NEWEST_RUN = 'newest';

/** How close together two edits of one field are one step for Undo. */
const COALESCE_MS = 1000;

/** The last edit that asked to be joined with the next, and when. */
// Kept by the Undo list it left: any other edit, Undo or Redo makes a new list, which ends the join.
let lastCoalesce: { readonly past: object; readonly key: string; readonly at: number } | null =
  null;

/** Each version's JSON, worked out once: every change of the store asks for it. */
const written = new WeakMap<object, string>();

/**
 * Whether two versions of a document say the same.
 *
 * @param one - A version.
 * @param other - Another.
 * @returns True when they do, whatever order their keys are in.
 */
export function isSameDocument(one: unknown, other: unknown): boolean {
  /**
   * Writes a version as JSON.
   *
   * @param version - The version; never changed once made.
   * @returns The JSON.
   */
  const jsonOf = (version: unknown): string => {
    if (typeof version !== 'object' || version === null) {
      return stableJson(version);
    }

    const known = written.get(version) ?? stableJson(version);

    written.set(version, known);

    return known;
  };

  return one === other || jsonOf(one) === jsonOf(other);
}

/** No blocks just born. */
const NO_BORN: ReadonlySet<string> = new Set();

/**
 * Whether there is something to save: the document differs from the saved version, or the Code view
 * holds text not applied yet.
 *
 * @param state - The editor's state.
 * @returns True when there is.
 */
export function isDirty(state: Pick<EditorShell, 'draft' | 'savedDraft' | 'codeText'>): boolean {
  return state.codeText !== null || !isSameDocument(state.draft, state.savedDraft);
}

/**
 * Rounds and clamps a panel width into its bounds.
 *
 * @param width - Candidate width in pixels.
 * @param bounds - The panel's bounds.
 * @returns The clamped integer width, or the default when non-finite.
 */
function clampPanelWidth(width: number, bounds: PanelWidth): number {
  return Number.isFinite(width)
    ? Math.min(bounds.max, Math.max(bounds.min, Math.round(width)))
    : bounds.default;
}

/**
 * Reads the panel width kept for the session.
 *
 * @param bounds - The panel's bounds.
 * @returns The width, or the default.
 */
function readPanelWidth(bounds: PanelWidth): number {
  try {
    const raw = globalThis.sessionStorage.getItem(bounds.storageKey);

    return raw === null ? bounds.default : clampPanelWidth(Number(raw), bounds);
  } catch {
    return bounds.default;
  }
}

/**
 * The part of an editor's store every editor has.
 *
 * @param options - The document, and what the store cannot know of it.
 * @returns Makes the state and what it does, given the store's own `set` and `get`.
 */
export function documentSlice<TDraft>(
  options: DocumentOptions<TDraft>,
): (
  set: (change: Partial<DocumentState<TDraft>>) => void,
  get: () => DocumentState<TDraft>,
) => DocumentState<TDraft> {
  const { draft, saved = draft, has, panelWidth } = options;

  return (set, get) => {
    /**
     * Applies the Code view's text, once the view has said how.
     *
     * @returns True: there is none before it does.
     */
    let applyCode = (): boolean => true;

    /**
     * The selection, let go when the document no longer has its block.
     *
     * @param next - The document.
     * @returns What to change in the state, if anything.
     */
    const keepSelection = (next: TDraft): Partial<DocumentState<TDraft>> => {
      const { selectedId } = get();

      return selectedId === null || has(next, selectedId) ? {} : { selectedId: null };
    };

    return {
      draft,
      savedDraft: saved,
      past: [],
      future: [],
      selectedId: null,
      overlay: null,
      view: 'canvas',
      traceId: null,
      openRunId: NEWEST_RUN,
      born: NO_BORN,
      codeText: null,
      historyDays: 7,
      historyFilter: 'all',
      panelWidth: readPanelWidth(panelWidth),
      isPanelResizing: false,
      glow: null,

      /**
       * Changes the document, keeping the version it replaces for Undo.
       *
       * @param recipe - The new document from the old.
       * @param how - What the edit puts there, and what it selects.
       */
      edit: (recipe, how = {}) => {
        if (get().codeText !== null && !applyCode()) {
          return;
        }

        const state = get();
        const next = recipe(state.draft);

        if (next === state.draft) {
          return;
        }

        const now = Date.now();
        const isJoined =
          how.coalesce !== undefined &&
          lastCoalesce?.past === state.past &&
          lastCoalesce.key === how.coalesce &&
          now - lastCoalesce.at < COALESCE_MS;
        const past = isJoined ? state.past : [...state.past, state.draft].slice(-UNDO_STEPS);

        lastCoalesce = how.coalesce === undefined ? null : { past, key: how.coalesce, at: now };

        set({
          ...(how.select === undefined ? keepSelection(next) : { selectedId: how.select }),
          draft: next,
          past,
          future: [],
          born: how.born === undefined ? NO_BORN : new Set(how.born),
        });
      },

      /**
       * Changes every version there is.
       *
       * @param recipe - A version from what it was.
       */
      revise: (recipe) => {
        const { draft: current, savedDraft, past, future } = get();

        set({
          draft: recipe(current),
          savedDraft: recipe(savedDraft),
          past: past.map((version) => recipe(version)),
          future: future.map((version) => recipe(version)),
        });
      },

      /** Goes back one edit. */
      undo: () => {
        const { past, future, draft: current } = get();
        const previous = past.at(-1);

        if (previous !== undefined) {
          set({
            ...keepSelection(previous),
            draft: previous,
            past: past.slice(0, -1),
            future: [...future, current],
            born: NO_BORN,
          });
        }
      },

      /** Goes forward one edit. */
      redo: () => {
        const { past, future, draft: current } = get();
        const next = future.at(-1);

        if (next !== undefined) {
          set({
            ...keepSelection(next),
            draft: next,
            past: [...past, current].slice(-UNDO_STEPS),
            future: future.slice(0, -1),
            born: NO_BORN,
          });
        }
      },

      /** Puts the saved version back, as an edit Undo can take back. */
      discard: () => {
        const { savedDraft } = get();

        set({ codeText: null });

        // The saved objects themselves, so every block comes back with its id.
        if (isDirty(get())) {
          get().edit(() => savedDraft, { select: null });
        }
      },

      /**
       * Says the document is saved.
       *
       * @param savedDraft - What was saved; the draft as it is when not given.
       */
      markSaved: (savedDraft = get().draft) => {
        set({ savedDraft });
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
       * Shows the document drawn, or as code.
       *
       * @param view - Which.
       */
      setView: (view) => {
        set({ view });
      },

      /**
       * Draws a run over the document, and opens it in History.
       *
       * @param id - The run, or null for none.
       */
      showRun: (id) => {
        set(id === null ? { traceId: null } : { traceId: id, openRunId: id });
      },

      /**
       * Opens a run in History.
       *
       * @param id - The run, or null for none.
       */
      openRun: (id) => {
        set({ openRunId: id });
      },

      /** Forgets which blocks were just put there. */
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
       * Takes the Code view's way to apply its text.
       *
       * @param apply - Applies it; false when it has a problem.
       */
      bindCode: (apply) => {
        applyCode = apply;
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
       * Updates the right panel's width, clamped to its bounds and kept for the session.
       *
       * @param width - Requested width in pixels.
       */
      setPanelWidth: (width) => {
        const next = clampPanelWidth(width, panelWidth);

        try {
          globalThis.sessionStorage.setItem(panelWidth.storageKey, String(next));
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
    };
  };
}

/** An editor's store as the shared pieces see it: they read it, so any editor's fits. */
export type EditorShellStore = Pick<
  StoreApi<EditorShell>,
  'getState' | 'getInitialState' | 'subscribe'
>;

/** The store of the editor something is drawn in, as an {@link EditorShell}. */
export const EditorShellContext = createContext<EditorShellStore | null>(null);

/**
 * The editor's store itself, to act on it outside a render.
 *
 * @returns The store.
 * @throws {Error} Outside an editor.
 */
export function useEditorShellStore(): EditorShellStore {
  const store = useContext(EditorShellContext);

  if (store === null) {
    throw new Error('useEditorShell is used outside an editor');
  }

  return store;
}

/**
 * Part of what every editor holds, re-rendering the caller when it changes.
 *
 * @param selector - Picks the part.
 * @returns The part.
 */
export function useEditorShell<TPart>(selector: (state: EditorShell) => TPart): TPart {
  return useStore(useEditorShellStore(), selector);
}
