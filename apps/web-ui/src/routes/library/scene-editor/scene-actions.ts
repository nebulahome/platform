/**
 * What is done to the blocks of a scene from more than one place - the panel's foot, a block's
 * menu, the keys, the ⋮ menu: tried, set as their entities are now, taken out, shown.
 */
import { createContext, useContext } from 'react';

/** The actions; each is for the blocks given, by id. */
export type SceneActions = {
  /** Whether the scene is this person's to change; if not, it is only shown. */
  readonly canWrite: boolean;

  /** Whether they may send a part of it to the house. */
  readonly canTry: boolean;

  /** Sends them to the house as they stand, saving nothing. */
  readonly tryBlocks: (ids: ReadonlySet<string>) => void;

  /** Sets each as its entity is now; a room or a tag, which is many things, stays as it is. */
  readonly capture: (ids: ReadonlySet<string>) => void;

  readonly remove: (ids: ReadonlySet<string>) => void;

  /** Opens the picker, for one kind of thing or for any. */
  readonly add: (domain: string | null) => void;

  /** Brings a block into sight and makes it glow. */
  readonly show: (id: string) => void;
};

/** The actions, for what is drawn inside the editor. */
export const SceneActionsContext = createContext<SceneActions | null>(null);

/**
 * The editor's actions.
 *
 * @returns The actions.
 * @throws {Error} Outside the editor.
 */
export function useSceneActions(): SceneActions {
  const actions = useContext(SceneActionsContext);

  if (actions === null) {
    throw new Error('useSceneActions is used outside a SceneActionsContext');
  }

  return actions;
}
