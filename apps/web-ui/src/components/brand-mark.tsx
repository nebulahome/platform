/**
 * The square something is known by - an integration, a package, a container: its logo, a glyph, or
 * the first letter of its name, on a tint of its own colour. One drawing at every size, from the
 * sidebar's 16 px to an install dialog's 80, so a brand looks the same wherever it is met.
 */
import type { ReactNode } from 'react';

import { AppIcon, brandOf, cn, type UiIconId } from '@nebulahome/ui';

/** How much of the side the margin round a logo takes, before what the bundle asks for. */
const MARGIN = 0.17;

/** What each step of a bundle's own padding adds to it. */
const MARGIN_STEP = 0.012;

/** What the square needs. */
export type BrandMarkProps = {
  /** Its name: the letter of something with neither a logo nor a glyph. */
  readonly name: string;

  /** The side, in pixels. */
  readonly size: number;

  /** Its colour; the accent for something without one. */
  readonly color?: string | null | undefined;

  /** The logo's address. */
  readonly logo?: string | undefined;

  /** More margin round the logo, in steps, as its bundle asks. */
  readonly padding?: number;

  /** A glyph, for something that has no logo of its own. */
  readonly icon?: UiIconId;

  /** A drawing of its own in place of all these: the platform's mark. */
  readonly children?: ReactNode;
};

/**
 * Renders the square. It says nothing to a screen reader: the name is always beside it.
 *
 * @param props - See {@link BrandMarkProps}.
 * @returns The square.
 */
export function BrandMark(props: BrandMarkProps) {
  const { name, size, color, logo, padding = 0, icon, children } = props;
  const inner = Math.round(size * (1 - 2 * (MARGIN + padding * MARGIN_STEP)));

  return (
    <span
      aria-hidden="true"
      className={cn(
        'brand-hue brand-ground flex shrink-0 items-center justify-center overflow-hidden text-(--hue)',
        size <= 28 ? 'rounded-chip' : size >= 72 ? 'rounded-panel' : 'rounded-tile',
      )}
      /* eslint-disable-next-line react/forbid-dom-props -- the side is a value, per place, and the
         colour the bundle's own. */
      style={{ width: size, height: size, ...(color == null ? {} : brandOf(color)) }}
    >
      {children ??
        (logo !== undefined ? (
          <img src={logo} alt="" width={inner} height={inner} className="block rounded-[18%]" />
        ) : icon !== undefined ? (
          <AppIcon id={icon} size={Math.round(size * 0.48)} />
        ) : (
          <span
            className="font-mono leading-none"
            // eslint-disable-next-line react/forbid-dom-props -- scaled from the square's side
            style={{ fontSize: Math.round(size * 0.42) }}
          >
            {name.charAt(0).toUpperCase()}
          </span>
        ))}
    </span>
  );
}
