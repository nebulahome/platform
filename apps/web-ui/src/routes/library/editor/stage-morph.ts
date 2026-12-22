/**
 * The editor growing out of the list and back into it (Appendix C §3, §4.8).
 *
 * The list owns the morph ({@link useMorphHost}): it knows when an opening starts, which row to
 * close onto, and whether it must show under the editor while that moves. It hands this to the
 * editor through its outlet (`<Outlet context>`), so each list keeps its own: a page with two -
 * the gallery - never mixes them up.
 *
 * Opening: the list marks the morph as opening before it navigates, so it stays in sight while the
 * editor loads, and nothing else is drawn in between. The editor's stage is one element from its
 * first frame to its last, whatever it shows - "Reading…", then the tree - and it is clipped to the
 * row before the browser first paints it ({@link useStageMorph}), then opens out to the whole page
 * in 520 ms, fading in over its first fifth, while the list under it sinks back - a little smaller,
 * half as bright. Only once it covers the list does the list hide.
 *
 * Closing: the list shows again under the stage, which closes onto the automation's row in 440 ms,
 * fading out over its last quarter, while the list comes back up; with no row to close onto it
 * fades. The stage holds its last frame until the editor is gone, so the list never blinks.
 *
 * Nothing moves with reduced motion.
 */
import {
  createContext,
  use,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useOutletContext } from 'react-router';

import { playMotion } from '@nebulahome/ui';

import type { MorphRect } from '@/routes/library/automation-row';

/** The motion's easing. */
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** How long opening and closing take. */
const OPEN_MS = 520;
const CLOSE_MS = 440;

/** How long the fade takes when there is no row to close onto. */
const FADE_MS = 240;

/** The corner of the box the stage grows from and closes onto. */
const RADIUS = 12;

/** Where the morph stands: the list shows under the editor unless it is `idle`. */
export type MorphPhase = 'idle' | 'opening' | 'closing';

/** What the list hands its editor. */
export type MorphHost = {
  /** Where the morph stands. */
  readonly phase: MorphPhase;

  /** Moves it on. */
  readonly setPhase: (phase: MorphPhase) => void;

  /** The list's own element, which sinks back and comes up again; null until it is drawn. */
  readonly list: HTMLElement | null;
};

/**
 * The morph a list owns.
 *
 * @param list - The list's own element, as drawn.
 * @returns What it hands its editor, and reads itself.
 */
export function useMorphHost(list: HTMLElement | null): MorphHost {
  const [phase, setPhase] = useState<MorphPhase>('idle');

  return useMemo(() => ({ phase, setPhase, list }), [phase, list]);
}

/**
 * The row of an automation in a list, while the list shows it (`data-automation-row`).
 *
 * @param list - The list's element.
 * @param automationId - The automation.
 * @returns The row, or undefined.
 */
function rowIn(list: HTMLElement | null, automationId: string): Element | undefined {
  return list?.querySelector(`[data-automation-row="${CSS.escape(automationId)}"]`) ?? undefined;
}

/**
 * Whether a box is one the stage can grow out of.
 *
 * @param box - The box, if any.
 * @returns True when it has a size.
 */
export function isMorphBox(box: MorphRect | undefined): box is MorphRect {
  return box !== undefined && box.width > 0 && box.height > 0;
}

/**
 * The clip that shows only a box of the stage.
 *
 * @param stage - The stage's box.
 * @param box - The box, in the viewport.
 * @returns The clip.
 */
function clipTo(stage: DOMRect, box: MorphRect): string {
  const top = Math.max(0, box.top - stage.top);
  const left = Math.max(0, box.left - stage.left);
  const right = Math.max(0, stage.right - (box.left + box.width));
  const bottom = Math.max(0, stage.bottom - (box.top + box.height));

  return `inset(${String(top)}px ${String(right)}px ${String(bottom)}px ${String(left)}px round ${String(RADIUS)}px)`;
}

/**
 * Waits for an animation, or for its time when the page is hidden and it never ends.
 *
 * @param animation - The animation, or null when nothing moved.
 * @param ms - Its length.
 * @returns When it is over.
 */
async function finished(animation: Animation | null, ms: number): Promise<void> {
  if (animation === null) {
    return;
  }

  await Promise.race([
    animation.finished.then(() => undefined).catch(() => undefined),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, ms + 60);
    }),
  ]);
}

/** What the editor's stage does for the editor in it. */
export type StageMorph = {
  /**
   * Closes the stage onto the automation's row, or fades it with no row to close onto.
   *
   * @param automationId - The automation, whose row it closes onto.
   * @returns When it is closed: the editor may go.
   */
  readonly close: (automationId: string | undefined) => Promise<void>;
};

/** Nothing to close onto: an editor outside a list (a test). */
const NO_MORPH: StageMorph = {
  /**
   * Closes at once.
   *
   * @returns Done.
   */
  close: () => Promise.resolve(),
};

/** The stage's morph, for the editor inside it. */
export const StageMorphContext = createContext<StageMorph>(NO_MORPH);

/**
 * The stage's morph, for the editor inside it.
 *
 * @returns What the stage does.
 */
export function useStage(): StageMorph {
  return use(StageMorphContext);
}

/**
 * Grows the stage out of the box it was opened from as it first appears, and closes it again.
 *
 * @param stage - The stage: the same element for as long as the editor is open.
 * @param from - The box it was opened from; nothing grows without one.
 * @returns How to close it.
 */
export function useStageMorph(
  stage: RefObject<HTMLElement | null>,
  from: MorphRect | undefined,
): StageMorph {
  // None outside a list's outlet (a test, an editor drawn on its own).
  const host = useOutletContext<MorphHost | null | undefined>() ?? undefined;

  // The host is a new object at every phase: what runs later reads the one current then.
  const current = useRef(host);

  useLayoutEffect(() => {
    current.current = host;
  });

  // Before the first paint, so not one frame of the stage shows unclipped. Once, as it appears.
  useLayoutEffect(() => {
    const element = stage.current;
    const list = current.current;

    if (element === null || list === undefined) {
      return undefined;
    }

    if (!isMorphBox(from)) {
      list.setPhase('idle');

      return undefined;
    }

    list.setPhase('opening');

    const grow = playMotion(
      element,
      [
        { clipPath: clipTo(element.getBoundingClientRect(), from), opacity: 0 },
        { opacity: 1, offset: 0.22 },
        { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 },
      ],
      { duration: OPEN_MS, easing: EASE },
    );
    const sink =
      list.list === null
        ? null
        : playMotion(
            list.list,
            [
              { scale: '1', filter: 'brightness(1)' },
              { scale: '0.985', filter: 'brightness(0.5)' },
            ],
            { duration: OPEN_MS, easing: EASE },
          );
    let isGone = false;

    void finished(grow, OPEN_MS).then(() => {
      if (!isGone) {
        list.setPhase('idle');
      }
    });

    return () => {
      isGone = true;
      grow?.cancel();
      sink?.cancel();
      list.setPhase('idle');
    };
    // Once, as the stage appears: where it opened from does not change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Closes the stage onto the automation's row, or fades it.
   *
   * @param automationId - The automation, whose row it closes onto.
   * @returns When it is closed.
   */
  const close = async (automationId: string | undefined): Promise<void> => {
    const element = stage.current;
    const list = current.current;

    if (element === null || list === undefined) {
      return;
    }

    list.setPhase('closing');

    const row = automationId === undefined ? undefined : rowIn(list.list, automationId);
    const box = row?.getBoundingClientRect();
    const shut =
      box === undefined || box.height === 0
        ? playMotion(element, [{ opacity: 1 }, { opacity: 0 }], {
            duration: FADE_MS,
            easing: 'ease-out',
            fill: 'forwards',
          })
        : playMotion(
            element,
            [
              { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 },
              { opacity: 1, offset: 0.72 },
              { clipPath: clipTo(element.getBoundingClientRect(), box), opacity: 0 },
            ],
            // Held at its last frame until the editor is gone.
            { duration: CLOSE_MS, easing: EASE, fill: 'forwards' },
          );

    if (list.list !== null && shut !== null) {
      playMotion(
        list.list,
        [
          { scale: '0.985', filter: 'brightness(0.5)' },
          { scale: '1', filter: 'brightness(1)' },
        ],
        { duration: box === undefined ? FADE_MS : CLOSE_MS, easing: EASE },
      );
    }

    await finished(shut, box === undefined ? FADE_MS : CLOSE_MS);
  };

  return { close };
}
