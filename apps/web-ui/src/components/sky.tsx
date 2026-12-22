/**
 * The sky behind the sign-in and first-run screens: the welcome, never the ground of a working
 * screen.
 *
 * Three layers over `canvas` - far clouds, near clouds, stars - each drifting on its own slow
 * loop there and back, then a vignette to `canvas` so the card stands on quiet ground. The layers
 * are pictures (`assets/sky`, from the design) that carry their own colours: decorative art, the
 * one kind of drawing RULES.md 15.4 lets the interface hold.
 *
 * In the light theme the same layers become Dawn - the night sky a few hours later: lit lavender
 * to peach, the clouds multiplied and desaturated, the last stars fading out up high, a warm glow
 * below. The theme's own selectors decide it (`styles/globals.css`), so the sky follows the
 * interface's theme without a prop. Reduced motion stops the drift and keeps the picture.
 *
 * The first run brings stars of its own, which move together, in place of the picture's; it goes a
 * little further into the clouds at each step, and through them at the end.
 */
import type { CSSProperties, ReactNode } from 'react';

import { cn } from '@nebulahome/ui';

import cloudsFar from '@/assets/sky/nebula-clouds-far.svg';
import cloudsNear from '@/assets/sky/nebula-clouds-near.svg';
import pictureStars from '@/assets/sky/nebula-stars.svg';

/** What the first run's sky is told. */
export type SkyProps = {
  /** Stars of one's own, over the clouds, in place of the picture's. */
  readonly stars?: ReactNode;

  /** With `stars`: how many steps into the sky one is. */
  readonly depth?: number;

  /** With `stars`: whether one is passing through, into the application. */
  readonly isLeaving?: boolean;
};

/**
 * Renders the sky.
 *
 * @param props - See {@link SkyProps}.
 * @returns The layers, behind everything and out of reach of the pointer and screen readers.
 */
export function Sky(props: SkyProps) {
  const { stars, depth = 0, isLeaving = false } = props;
  const hasOwnStars = stars !== undefined;
  const deep: CSSProperties & Record<'--sky-depth', number> = { '--sky-depth': depth };

  return (
    <>
      <div
        aria-hidden="true"
        data-leaving={isLeaving || undefined}
        className={cn(
          'sky pointer-events-none fixed inset-0 overflow-hidden',
          hasOwnStars && 'sky-deep',
        )}
        /* eslint-disable-next-line react/forbid-dom-props -- how far in one is: a number only the
           page knows, for the rule in `globals.css` (RULES.md 15.3). */
        style={hasOwnStars ? deep : undefined}
      >
        <img alt="" src={cloudsFar} className="sky-cloud sky-far animate-sky-far" />
        <img alt="" src={cloudsNear} className="sky-cloud sky-near animate-sky-near" />
        {hasOwnStars ? null : (
          <img
            alt=""
            src={pictureStars}
            className="sky-stars absolute inset-0 size-full animate-sky-stars object-cover"
          />
        )}
        <div className="sky-sunrise" />
        <div className="sky-vignette absolute inset-0" />
      </div>
      {stars}
    </>
  );
}
