/**
 * What the alias editor holds: what every editor does (`editor/document-store.ts`), typed on the
 * alias being written.
 *
 * A value of it is chosen by `p:brightness`, what starts an action by `when`, and a block inside an
 * action by its own id, as in every tree. Which action is open is in the address, not here.
 */
import { createContext, createElement, useContext, type ReactNode } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';

import type { AliasPartConfig } from '@nebulahome/contracts';

import { stableJson } from '@/lib/stable-json';
import { actionOf, treeOfAction, type AliasDraft } from '@/library/alias-draft';
import {
  documentSlice,
  EditorShellContext,
  isSameDocument,
  type DocumentState,
  type PanelWidth,
} from '@/routes/library/editor/document-store';
import { carryDraftBlockIds, findBlock } from '@/routes/library/tree/document-ops';

/** The right panel's width bounds and default, in pixels. */
export const ALIAS_PANEL_WIDTH: PanelWidth = {
  min: 360,
  max: 580,
  default: 380,
  storageKey: 'nebulahome.alias-editor.panel-width',
};

/** What starts the open action, where a block's id goes. */
export const WHEN_ID = 'when';

/** What a value is chosen by. */
const PART_PREFIX = 'p:';

/**
 * What a value is chosen by.
 *
 * @param part - The value's key.
 * @returns Its id in the editor.
 */
export function partId(part: string): string {
  return `${PART_PREFIX}${part}`;
}

/**
 * The value an id names.
 *
 * @param id - What is chosen.
 * @returns The value's key, or null when it is something else.
 */
export function partOfId(id: string | null): string | null {
  return id?.startsWith(PART_PREFIX) === true ? id.slice(PART_PREFIX.length) : null;
}

/**
 * What an action is known by, in the list of changes and where it glows.
 *
 * @param part - The value it is of.
 * @param id - Its id.
 * @returns What it is known by.
 */
export function actionKey(part: string, id: string): string {
  return `a:${part}/${id}`;
}

/** What the editor holds and does. */
export type AliasEditorState = DocumentState<AliasDraft> & {
  /**
   * Takes what the server has now as the saved version. What is being written stays, and is
   * measured from it: a change made elsewhere is neither lost nor put back.
   */
  readonly rebase: (saved: AliasDraft) => void;
};

/** The store. */
export type AliasStore = StoreApi<AliasEditorState>;

/**
 * Carries the ids of an alias's blocks onto a fresh draft of the same alias, action by action - the
 * server's answer, or a text - so the blocks that stayed where they were stay the same blocks.
 *
 * @param previous - The draft as it was.
 * @param next - The fresh draft.
 * @returns `next`.
 */
export function carryAliasIds(previous: AliasDraft, next: AliasDraft): AliasDraft {
  for (const [part, config] of Object.entries(next.parts)) {
    for (const action of config.actions ?? []) {
      const before = actionOf(previous, part, action.id);

      if (before !== undefined && before !== action) {
        carryDraftBlockIds(treeOfAction(before), treeOfAction(action));
      }
    }
  }

  return next;
}

/**
 * A version being written, over a saved version that changed: each thing changed here stays, and
 * the others - the details, and the values one by one - are as they were saved.
 *
 * @param before - The saved version it was made from.
 * @param mine - The version.
 * @param saved - The saved version now.
 * @returns The version, over what is saved now.
 */
function mergeDraft(before: AliasDraft, mine: AliasDraft, saved: AliasDraft): AliasDraft {
  /**
   * One thing of both.
   *
   * @param was - As it was saved.
   * @param written - As it is here.
   * @param now - As it is saved now.
   * @returns The one that stands.
   */
  const pick = <T>(was: T, written: T, now: T): T =>
    stableJson(was ?? null) === stableJson(written ?? null) ? now : written;
  const parts: Record<string, AliasPartConfig> = {};

  // In the order they are here, the new ones last.
  for (const key of new Set([...Object.keys(mine.parts), ...Object.keys(saved.parts)])) {
    const config = pick<AliasPartConfig | undefined>(
      before.parts[key],
      mine.parts[key],
      saved.parts[key],
    );

    if (config !== undefined) {
      parts[key] = config;
    }
  }

  return {
    name: pick(before.name, mine.name, saved.name),
    icon: pick(before.icon, mine.icon, saved.icon),
    area: pick(before.area, mine.area, saved.area),
    parts,
    code: pick(before.code, mine.code, saved.code),
    cases: pick(before.cases, mine.cases, saved.cases),
    ifOneStops: pick(before.ifOneStops, mine.ifOneStops, saved.ifOneStops),
    debounceMs: pick(before.debounceMs, mine.debounceMs, saved.debounceMs),
    display: pick(before.display, mine.display, saved.display),
    clearsMemory: pick(before.clearsMemory, mine.clearsMemory, saved.clearsMemory),
  };
}

/**
 * Whether something chosen is still in the alias.
 *
 * @param draft - The alias.
 * @param id - What is chosen.
 * @returns True while it is.
 */
export function hasInAlias(draft: AliasDraft, id: string): boolean {
  const part = partOfId(id);

  return part === null
    ? id === WHEN_ID ||
        Object.values(draft.parts).some((config) =>
          (config.actions ?? []).some((action) => findBlock(treeOfAction(action), id) !== null),
        )
    : draft.parts[part] !== undefined;
}

/**
 * Makes an editor's store.
 *
 * @param draft - The alias as it opens.
 * @returns The store.
 */
export function createAliasStore(draft: AliasDraft): AliasStore {
  return createStore<AliasEditorState>()((set, get) => ({
    ...documentSlice<AliasDraft>({ draft, has: hasInAlias, panelWidth: ALIAS_PANEL_WIDTH })(
      set,
      get,
    ),

    /**
     * Takes what the server has now as the saved version, under what is being written: what was not
     * touched here follows it, in every version Undo goes back to as well.
     *
     * @param saved - The alias as the server has it.
     */
    rebase: (saved) => {
      const { draft: current, savedDraft, past, future } = get();

      if (isSameDocument(saved, savedDraft)) {
        return;
      }

      const next = carryAliasIds(savedDraft, saved);
      /**
       * A version over what is saved now.
       *
       * @param version - The version.
       * @returns It.
       */
      const onto = (version: AliasDraft): AliasDraft => mergeDraft(savedDraft, version, next);

      set({
        savedDraft: next,
        draft: onto(current),
        past: past.map(onto),
        future: future.map(onto),
      });
    },
  }));
}

/** The editor's store, for what is drawn inside it. */
const AliasStoreContext = createContext<AliasStore | null>(null);

/**
 * Holds an editor's store for what is drawn inside it, the shared pieces included.
 *
 * @param props - The store and what it wraps.
 * @param props.store - The store.
 * @param props.children - The editor.
 * @returns The provider.
 */
export function AliasStoreProvider(props: {
  readonly store: AliasStore;
  readonly children: ReactNode;
}) {
  return createElement(
    AliasStoreContext,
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
export function useAliasStore(): AliasStore {
  const store = useContext(AliasStoreContext);

  if (store === null) {
    throw new Error('useAliasStore is used outside an AliasStoreProvider');
  }

  return store;
}

/**
 * Part of the editor's state, re-rendering the caller when it changes.
 *
 * @param selector - Picks the part.
 * @returns The part.
 */
export function useAlias<TPart>(selector: (state: AliasEditorState) => TPart): TPart {
  return useStore(useAliasStore(), selector);
}
