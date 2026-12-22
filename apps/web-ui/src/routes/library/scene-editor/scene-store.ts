/**
 * What the scene editor holds: what every editor does (`editor/document-store.ts`), typed on the
 * scene being written, and what only a grid of blocks has - several chosen together, rows folded,
 * what a block set before it was turned off, how the last send went.
 *
 * Choosing several builds on the one selection every editor has: `selectedId` is the block last
 * chosen, always one of `picked` while there are any. Letting it go - Escape, Details, an edit
 * that takes it away - lets the others go with it.
 */
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';

import { isOffStep, sceneMemberKey, type CommandStep } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import type { SceneDraft } from '@/library/scene-draft';
import {
  documentSlice,
  EditorShellContext,
  type DocumentState,
  type PanelWidth,
} from '@/routes/library/editor/document-store';
import { memberById, setStep, type KeptSteps } from '@/routes/library/scene-editor/scene-ops';

/** The right panel's width bounds and default, in pixels. */
export const SCENE_PANEL_WIDTH: PanelWidth = {
  min: 360,
  max: 580,
  default: 384,
  storageKey: 'nebulahome.scene-editor.panel-width',
};

/** How a block fared when it was sent, or that it is on its way. */
export type SceneMark = {
  readonly tone: 'running' | 'success' | 'neutral' | 'warning' | 'danger';

  /** In words: "Applied", "2 of 3 did not answer". */
  readonly label: string;
};

/** The marks of one send. */
export type SceneMarks = {
  /** The scene they are of: an edit makes another, and they go. */
  readonly draft: SceneDraft;

  /** A new one each time, for what flashes once. */
  readonly key: number;

  readonly byId: ReadonlyMap<string, SceneMark>;
};

/** What the editor holds and does. */
export type SceneState = DocumentState<SceneDraft> & {
  /** The blocks chosen together, all of one row; none while only one is open. */
  readonly picked: ReadonlySet<string>;

  /**
   * On a phone, whether blocks are being chosen: begun by holding one down, a press then adds or
   * takes out, and the panel waits for "Set together".
   */
  readonly isHolding: boolean;

  /** The rows folded, by domain. */
  readonly folded: ReadonlySet<string>;

  /** What each block set before it was turned off, by what it stands for, while the editor is open. */
  readonly kept: KeptSteps;

  /** How the last send went, or how it is going. */
  readonly marks: SceneMarks | null;

  /** What is being sent: the saved scene, or a try of some blocks. */
  readonly sending: 'apply' | 'try' | null;

  /** Adds a block to those chosen or takes it out; the one open in the same row counts as first. */
  readonly toggle: (id: string, row: readonly string[]) => void;

  /** Chooses every block of a row between the last chosen and this one. */
  readonly pickTo: (id: string, row: readonly string[]) => void;

  /** Chooses some blocks, those chosen before let go. */
  readonly pickAll: (ids: readonly string[]) => void;

  /** Goes back from several to the last one chosen. */
  readonly unpick: () => void;

  /** Starts choosing with a block, on a phone. */
  readonly hold: (id: string) => void;

  /** Ends the choosing: with the panel of those chosen, or letting them go. */
  readonly settle: (isKept: boolean) => void;

  readonly fold: (domain: string, isFolded: boolean) => void;

  /** Sets one thing on some blocks, keeping what they set before an off. */
  readonly setOn: (ids: ReadonlySet<string>, step: CommandStep, field?: string) => void;

  readonly mark: (byId: ReadonlyMap<string, SceneMark> | null) => void;

  /** Lets the marks of what went well go, when they are still those of this send. */
  readonly fade: (byId: ReadonlyMap<string, SceneMark>) => void;
  readonly setSending: (sending: SceneState['sending']) => void;
};

/** The store. */
export type SceneStore = StoreApi<SceneState>;

/** None chosen. */
const NONE: ReadonlySet<string> = new Set();

/**
 * Makes an editor's store.
 *
 * @param draft - The scene as it opens.
 * @param saved - The version it is measured against; the draft itself unless a copy or a file
 *   opened it with changes not saved yet.
 * @returns The store.
 */
export function createSceneStore(draft: SceneDraft, saved: SceneDraft = draft): SceneStore {
  const store = createStore<SceneState>()((set, get) => {
    /**
     * Chooses some blocks, the last one the panel's.
     *
     * @param ids - Which.
     * @param last - The one last chosen.
     */
    const choose = (ids: Iterable<string>, last?: string): void => {
      const picked = new Set(ids);

      set({ picked, selectedId: last ?? [...picked].at(-1) ?? null });
    };

    return {
      ...documentSlice<SceneDraft>({
        draft,
        saved,

        /**
         * Whether a block is in the scene.
         *
         * @param document - The scene.
         * @param id - The block.
         * @returns True when it is.
         */
        has: (document, id) => memberById(document, id) !== undefined,
        panelWidth: SCENE_PANEL_WIDTH,
      })(set, get),
      picked: NONE,
      isHolding: false,
      folded: NONE,
      kept: new Map(),
      marks: null,
      sending: null,

      /**
       * Opens one block, or none, letting several go.
       *
       * @param id - The block.
       */
      select: (id) => {
        set({ selectedId: id, picked: NONE });
      },

      /**
       * Adds a block to those chosen, or takes it out.
       *
       * @param id - The block.
       * @param row - Its row's blocks.
       */
      toggle: (id, row) => {
        const { picked, selectedId } = get();
        const before = picked.size > 0 ? [...picked] : selectedId === null ? [] : [selectedId];
        const chosen = before.filter((each) => row.includes(each));

        if (picked.has(id)) {
          choose(chosen.filter((each) => each !== id));
        } else {
          choose([...chosen.filter((each) => each !== id), id], id);
        }
      },

      /**
       * Chooses from the last chosen to this one.
       *
       * @param id - The block.
       * @param row - Its row's blocks, in order.
       */
      pickTo: (id, row) => {
        const { picked, selectedId } = get();
        const from = selectedId === null ? -1 : row.indexOf(selectedId);
        const to = row.indexOf(id);
        const between = row.slice(Math.min(from === -1 ? to : from, to), Math.max(from, to) + 1);

        choose([...[...picked].filter((each) => row.includes(each)), ...between], id);
      },

      /**
       * Chooses some blocks.
       *
       * @param ids - Which.
       */
      pickAll: (ids) => {
        choose(ids);
      },

      /** Goes back to the last one chosen. */
      unpick: () => {
        set({ picked: NONE });
      },

      /**
       * Starts choosing.
       *
       * @param id - The block held down.
       */
      hold: (id) => {
        set({ picked: new Set([id]), selectedId: id, overlay: null, isHolding: true });
      },

      /**
       * Ends the choosing.
       *
       * @param isKept - Whether the panel opens for those chosen.
       */
      settle: (isKept) => {
        set(isKept ? { isHolding: false } : { isHolding: false, picked: NONE, selectedId: null });
      },

      /**
       * Folds a row, or opens it.
       *
       * @param domain - Which.
       * @param isFolded - Whether it is folded.
       */
      fold: (domain, isFolded) => {
        const folded = new Set(get().folded);

        if (isFolded) {
          folded.add(domain);
        } else {
          folded.delete(domain);
        }

        set({ folded });
      },

      /**
       * Sets one thing on some blocks.
       *
       * @param ids - Which.
       * @param step - What.
       * @param field - The control being dragged, so its changes are one step of Undo.
       */
      setOn: (ids, step, field) => {
        const { draft: current, kept, edit } = get();

        if (isOffStep(step)) {
          const next = new Map(kept);

          for (const member of current.members) {
            const id = blockIdOf(member);

            if (ids.has(id) && !member.commands.some((each) => isOffStep(each))) {
              next.set(sceneMemberKey(member.target), member.commands);
            }
          }

          set({ kept: next });
        }

        edit(
          (document) => setStep(document, ids, step, get().kept),
          field === undefined ? {} : { coalesce: `${[...ids].join(',')}:${field}` },
        );
      },

      /**
       * Shows how a send went, or is going, on the blocks.
       *
       * @param byId - The marks; null for none.
       */
      mark: (byId) => {
        const { marks, draft: current } = get();

        set({ marks: byId === null ? null : { draft: current, key: (marks?.key ?? 0) + 1, byId } });
      },

      /**
       * Lets the marks of what went well go.
       *
       * @param byId - The marks, as they were given.
       */
      fade: (byId) => {
        const { marks } = get();

        if (marks?.byId === byId) {
          const left = [...byId].filter(([, { tone }]) => tone === 'danger' || tone === 'warning');

          // Still of the same scene and the same send: one edited since shows none of them.
          set({ marks: left.length === 0 ? null : { ...marks, byId: new Map(left) } });
        }
      },

      /**
       * Says what is being sent.
       *
       * @param sending - What, or null once it has landed.
       */
      setSending: (sending) => {
        set({ sending });
      },
    };
  });

  // Whatever let the last one go, or took some away, the others follow.
  store.subscribe(({ picked, selectedId, draft: current, isHolding }) => {
    if (picked.size === 0) {
      if (isHolding) {
        store.setState({ isHolding: false });
      }

      return;
    }

    const left = [...picked].filter((id) => memberById(current, id) !== undefined);

    if (selectedId === null || !left.includes(selectedId)) {
      store.setState({ picked: NONE });
    } else if (left.length < picked.size) {
      store.setState({ picked: new Set(left) });
    }
  });

  return store;
}

/** The editor's store, for what is drawn inside it. */
const SceneStoreContext = createContext<SceneStore | null>(null);

/**
 * Holds an editor's store for what is drawn inside it, the shared pieces included.
 *
 * @param props - The store and what it wraps.
 * @param props.store - The store.
 * @param props.children - The editor.
 * @returns The provider.
 */
export function SceneStoreProvider(props: {
  readonly store: SceneStore;
  readonly children: ReactNode;
}) {
  return createElement(
    SceneStoreContext,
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
export function useSceneStore(): SceneStore {
  const store = useContext(SceneStoreContext);

  if (store === null) {
    throw new Error('useSceneStore is used outside a SceneStoreProvider');
  }

  return store;
}

/**
 * Part of the editor's state, re-rendering the caller when it changes.
 *
 * @param selector - Picks the part.
 * @returns The part.
 */
export function useScene<TPart>(selector: (state: SceneState) => TPart): TPart {
  return useStore(useSceneStore(), selector);
}

/**
 * The blocks an action is for: those chosen together, or the one given.
 *
 * @param state - The editor's state.
 * @param id - The block acted on.
 * @returns All those chosen when it is one of them, else it alone.
 */
export function withPicked(state: Pick<SceneState, 'picked'>, id: string): ReadonlySet<string> {
  return state.picked.has(id) ? state.picked : new Set([id]);
}
