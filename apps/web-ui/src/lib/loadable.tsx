/**
 * A component whose code is read apart from the app's: a page, an editor, a map (RULES.md 15.8).
 *
 * Read when it is first drawn, or ahead of it (`preload`). Drawn at once when its code is here;
 * until then it draws its wait, and what was pressed has been answered: the address, the menu and
 * the page have moved.
 *
 * Not `React.lazy`, twice over. The router moves inside a transition, which keeps the old page on
 * screen, with nothing to say so, until a lazy one is ready. And a `Suspense` that shows its
 * fallback for an instant keeps it for 300 ms, however soon the code comes.
 */
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

import { Loading } from '@nebulahome/ui';

import { reloadForBuild } from '@/lib/reload-for-build';

/** A component read apart, which can be read ahead. */
export type Loadable<TProps extends object> = ComponentType<TProps> & {
  /** Reads its code ahead of its being drawn. A failure is nobody's yet: it is read again then. */
  readonly preload: () => Promise<void>;
};

/** One reading of a component's code. */
type Reading = {
  /** How many are on screen waiting for it: none while it is only read ahead. */
  waiting: number;

  /** Once the code is here; rejected when it could not be had. */
  readonly done: Promise<void>;
};

/** What a drawn component knows: that it waits, that its code is here, or why it is not. */
type Standing = 'waiting' | 'here' | { readonly error: unknown };

/** The readings under way. */
const underWay = new Set<Reading>();

/** What Vite says of a stylesheet that could not be read, which it never asks for again. */
const STYLES_LOST = /Unable to preload CSS/iu;

/**
 * Whether all that is being read is being read ahead, so a failure has nobody to tell. An editor or
 * a map read in the same instant without this is taken for one of them.
 *
 * @returns True while something is read, and nothing on screen waits for it.
 */
export function isOnlyPreloading(): boolean {
  return underWay.size > 0 && [...underWay].every((reading) => reading.waiting === 0);
}

/**
 * Makes a component of code read apart.
 *
 * @param load - Reads the code: a dynamic import, and the component in it.
 * @param renderWait - Draws its place until then: a page's mark, unless told otherwise.
 * @returns The component.
 */
export function loadable<TProps extends object>(
  load: () => Promise<ComponentType<TProps>>,
  renderWait: (props: TProps) => ReactNode = () => <Loading size="page" />,
): Loadable<TProps> {
  let Here: ComponentType<TProps> | null = null;
  let reading: Reading | null = null;
  let isStyleLost = false;

  /**
   * Reads the code, once: whoever asks while it is read shares the reading. A failure is forgotten,
   * so that the next to ask tries again.
   *
   * @returns The reading.
   */
  const read = (): Reading => {
    if (reading !== null) {
      return reading;
    }

    const own: Reading = {
      waiting: 0,
      done: load().then(
        (component) => {
          Here = component;
          underWay.delete(own);
        },
        (error: unknown) => {
          isStyleLost = error instanceof Error && STYLES_LOST.test(error.message);
          reading = null;
          underWay.delete(own);

          throw error;
        },
      ),
    };

    reading = own;
    underWay.add(own);

    return own;
  };

  /**
   * The component, or its wait.
   *
   * @param props - The component's own.
   * @returns What is drawn.
   * @throws {Error} When it was to be drawn and its code could not be had.
   */
  function Loadable(props: TProps) {
    const [standing, setStanding] = useState<Standing>(() => (Here === null ? 'waiting' : 'here'));

    useEffect(() => {
      // Read ahead without its styles, it would open undressed, its code here or not: the page is
      // read again for them. The code is read all the same, for whoever chooses to stay.
      if (isStyleLost) {
        reloadForBuild();
      }

      if (standing !== 'waiting') {
        return undefined;
      }

      let isDrawn = true;
      const own = read();

      own.waiting += 1;
      own.done.then(
        () => {
          if (isDrawn) {
            setStanding('here');
          }
        },
        (error: unknown) => {
          if (isDrawn) {
            setStanding({ error });
          }
        },
      );

      return () => {
        isDrawn = false;
        own.waiting -= 1;
      };
    }, [standing]);

    if (typeof standing === 'object') {
      throw standing.error;
    }

    return Here === null ? renderWait(props) : <Here {...props} />;
  }

  return Object.assign(Loadable, {
    /**
     * Reads the code ahead.
     *
     * @returns Once it is here, or could not be had.
     */
    preload: async (): Promise<void> => read().done.catch(() => undefined),
  });
}
