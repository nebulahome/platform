/**
 * What a `GroupTile` holds besides its name: the chips of its strip, the one thing to do next, and
 * the facts at its top right. The tile draws its own members with them; a page with something else
 * to show in the strip - figures, a step - builds it from the same parts.
 */
import type { ReactNode } from 'react';

import type { UiIconId } from '../icons/ui-set.js';
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { Spinner } from './spinner.js';

/** What a chip needs. */
export type TileChipProps = {
  /** The glyph, at 15 px; left out for a count alone ("+3"). */
  readonly icon?: ReactNode;

  /** What it stands for, on hover: the glyph alone does not say it. */
  readonly title?: string;

  /** Its figure, in mono. */
  readonly children?: ReactNode;

  /** Round: an entity rather than a device. */
  readonly isRound?: boolean;

  /** Drawn lit (warm): something on. */
  readonly isOn?: boolean;
};

/**
 * One thing a tile holds: a 28 px chip with its glyph, and its figure when it has one.
 *
 * @param props - See {@link TileChipProps}.
 * @returns The chip.
 */
export function TileChip(props: TileChipProps) {
  const { icon, title, children, isRound = false, isOn = false } = props;
  const hasFigure = children !== undefined && children !== null;

  return (
    <span
      title={title}
      className={cn(
        'flex h-7 min-w-7 shrink-0 items-center justify-center border border-border bg-surface-raised',
        isRound ? 'rounded-full' : 'rounded-chip',
        isOn ? 'text-tag-amber' : 'text-foreground-muted',
        hasFigure && (icon === undefined ? 'px-1' : 'gap-1.5 px-2'),
      )}
    >
      {icon}
      {hasFigure ? (
        <span className="font-mono text-mono-caption whitespace-nowrap tabular">{children}</span>
      ) : null}
    </span>
  );
}

/** What a tile's action needs. */
export type TileActionProps = {
  /** What it does: "Choose what Night groups", "Sign in". */
  readonly label: string;

  /** What a phone writes in its place, where the whole of it does not fit: "Add". */
  readonly shortLabel?: string;

  /** Its glyph; a "+" unless said otherwise. */
  readonly icon?: UiIconId;

  /** Writes the label beside the glyph: the tile's next step, rather than a bare "+". */
  readonly isLabelShown?: boolean;

  /** Whether it is being done. */
  readonly isBusy?: boolean;

  /** Does it. */
  readonly onPress: () => void;
};

/**
 * The one thing to do on a tile, in the place of what it does not hold yet. It sits above the
 * tile's cover, so pressing it does not open the tile.
 *
 * @param props - See {@link TileActionProps}.
 * @returns The button.
 */
export function TileAction(props: TileActionProps) {
  const { label, shortLabel, icon = 'plus', isLabelShown = false, isBusy = false, onPress } = props;
  const isShortened = isLabelShown && shortLabel !== undefined;

  return (
    <button
      type="button"
      aria-label={isLabelShown && !isShortened ? undefined : label}
      title={isLabelShown ? undefined : label}
      aria-busy={isBusy || undefined}
      disabled={isBusy}
      onClick={onPress}
      className={cn(
        'group/add press-scale relative z-2 flex h-7 min-w-7 shrink-0 items-center justify-center rounded-chip border border-primary/35',
        'bg-primary/12 text-primary enabled:hover:bg-primary enabled:hover:text-primary-foreground',
        isLabelShown && 'gap-1.5 pr-2.5 pl-2 text-caption font-medium whitespace-nowrap',
      )}
    >
      {isBusy ? (
        <Spinner size={isLabelShown ? 14 : 15} />
      ) : (
        <AppIcon
          id={icon}
          size={isLabelShown ? 14 : 15}
          className={cn(
            icon === 'plus' &&
              'transition-transform duration-320 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/add:rotate-90',
          )}
        />
      )}
      {isShortened ? (
        <>
          <span className="max-sm:hidden">{label}</span>
          <span className="sm:hidden">{shortLabel}</span>
        </>
      ) : isLabelShown ? (
        label
      ) : null}
    </button>
  );
}

/** What a tile's fact needs. */
export type TileFactProps = {
  /** The glyph. */
  readonly icon: UiIconId;

  /** What it says, read out and shown on hover. */
  readonly title: string;

  /**
   * `plain`: a constant fact - it needs the internet, it is part of the platform. `primary`:
   * something new is out. `cyan`: something was found.
   */
  readonly tone?: 'plain' | 'primary' | 'cyan';

  /** How many, beside the glyph. */
  readonly children?: ReactNode;
};

/** The ground and the colour of each tone. */
const FACT_TONES = {
  plain: 'text-foreground-subtle',
  primary: 'bg-primary/14 text-primary',
  cyan: 'bg-cyan/12 text-cyan',
} as const;

/**
 * One fact at a tile's top right: a glyph whose words are its tooltip, and a number when it counts.
 *
 * @param props - See {@link TileFactProps}.
 * @returns The fact.
 */
export function TileFact(props: TileFactProps) {
  const { icon, title, tone = 'plain', children } = props;
  const hasCount = children !== undefined && children !== null;

  return (
    <span
      role="img"
      aria-label={title}
      title={title}
      className={cn(
        // Above the tile's cover, or its tooltip would never show.
        'relative z-2 inline-flex h-6.5 min-w-6.5 shrink-0 items-center justify-center rounded-chip',
        'text-caption font-medium tabular',
        FACT_TONES[tone],
        hasCount && 'gap-1.25 px-2',
      )}
    >
      <AppIcon id={icon} size={hasCount ? 13 : 15} />
      {children}
    </span>
  );
}
