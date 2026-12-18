/**
 * The editor growing out of the list and back into it (Appendix C §3, §4.8).
 *
 * Opening: the editor's stage is clipped to the row (or starter, or New automation) it was opened
 * from and opens out to the whole page in 520 ms, fading in over its first fifth, while the list
 * under it sinks back - a little smaller, half as bright. Closing: the stage closes onto the
 * automation's row in 440 ms, fading out over its last quarter, and the list comes back; with no
 * row to close onto it fades. While it moves, the list under it shows; otherwise it is hidden.
 * Nothing moves with reduced motion.
 */
import { create } from 'zustand';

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

/** Where the morph stands, and the list's rows to close onto. */
type MorphState = {
  /** Whether the stage is moving: the list shows under it meanwhile. */
  readonly phase: 'idle' | 'in' | 'out';

  /** A row of the list, by automation, while the list shows it. */
  readonly rowOf: ((automationId: string) => Element | undefined) | null;
};

/** Where the morph stands. */
export const useMorph = create<MorphState>()(() => ({ phase: 'idle', rowOf: null }));

/**
 * The list's frame and the editor's stage, when both are on the page.
 *
 * @returns The two, or null.
 */
function partsOf(): { readonly stage: HTMLElement; readonly list: HTMLElement | null } | null {
  const stage = document.querySelector<HTMLElement>('[data-tree-stage]');

  return stage === null
    ? null
    : { stage, list: document.querySelector<HTMLElement>('[data-automation-list]') };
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

/**
 * Grows the stage out of the box it was opened from.
 *
 * @param from - The box, in the viewport; empty for none.
 */
export function morphIn(from: MorphRect | undefined): void {
  const parts = partsOf();

  if (parts === null || from === undefined || from.width === 0 || from.height === 0) {
    return;
  }

  useMorph.setState({ phase: 'in' });

  const grow = playMotion(
    parts.stage,
    [
      { clipPath: clipTo(parts.stage.getBoundingClientRect(), from), opacity: 0 },
      { opacity: 1, offset: 0.22 },
      { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 },
    ],
    { duration: OPEN_MS, easing: EASE },
  );

  if (parts.list !== null) {
    playMotion(
      parts.list,
      [
        { scale: '1', filter: 'brightness(1)' },
        { scale: '0.985', filter: 'brightness(0.5)' },
      ],
      { duration: OPEN_MS, easing: EASE },
    );
  }

  void finished(grow, OPEN_MS).then(() => {
    useMorph.setState({ phase: 'idle' });
  });
}

/**
 * Closes the stage onto the automation's row, or fades it when the list does not show it.
 *
 * @param automationId - The automation, whose row it closes onto.
 * @returns When it is closed.
 */
export async function morphOut(automationId: string | undefined): Promise<void> {
  const parts = partsOf();

  if (parts === null) {
    return;
  }

  useMorph.setState({ phase: 'out' });

  const row = automationId === undefined ? undefined : useMorph.getState().rowOf?.(automationId);
  const rect = row?.getBoundingClientRect();
  const close =
    rect === undefined || rect.height === 0
      ? playMotion(parts.stage, [{ opacity: 1 }, { opacity: 0 }], {
          duration: FADE_MS,
          easing: 'ease-out',
          fill: 'forwards',
        })
      : playMotion(
          parts.stage,
          [
            { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1 },
            { opacity: 1, offset: 0.72 },
            {
              clipPath: clipTo(parts.stage.getBoundingClientRect(), {
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
              }),
              opacity: 0,
            },
          ],
          { duration: CLOSE_MS, easing: EASE, fill: 'forwards' },
        );

  if (parts.list !== null) {
    playMotion(
      parts.list,
      [
        { scale: '0.985', filter: 'brightness(0.5)' },
        { scale: '1', filter: 'brightness(1)' },
      ],
      { duration: close === null ? 0 : CLOSE_MS, easing: EASE },
    );
  }

  await finished(close, CLOSE_MS);
  useMorph.setState({ phase: 'idle' });
}
