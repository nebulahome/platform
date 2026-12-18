/**
 * The few things a panel does to its subject, as tiles: the glyph over a word.
 *
 * A block's panel opens on three of them - Test (or Check now), Duplicate, Copy - each a 60px
 * tile with its glyph in the block's lane colour over a short word. A tile at work shows a
 * spinner where its glyph was and says what it is doing.
 */
import type { ReactNode } from 'react';

import type { UiIconId } from '../icons/ui-set.js';
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';

/** What the row of tiles needs. */
export type ActionTilesProps = {
  /** Its tiles: three `ActionTile`s. */
  readonly children: ReactNode;
};

/**
 * The row of tiles: three equal columns.
 *
 * @param props - See {@link ActionTilesProps}.
 * @returns The row.
 */
export function ActionTiles(props: ActionTilesProps) {
  return <div className="grid grid-cols-3 gap-2 px-4 pt-0.5 pb-4">{props.children}</div>;
}

/** What a tile needs. */
export type ActionTileProps = {
  /** Its glyph. */
  readonly icon: UiIconId;

  /** Its word: "Test", "Testing…", "Duplicate". */
  readonly label: string;

  /** What pressing it does. */
  readonly onPress: () => void;

  /** A longer line on hover: "Run only this block, now". */
  readonly title?: string;

  readonly disabled?: boolean;

  /** At work: a spinner in place of the glyph, and the tile cannot be pressed again. */
  readonly isBusy?: boolean;
};

/**
 * Renders one tile.
 *
 * @param props - See {@link ActionTileProps}.
 * @returns The tile.
 */
export function ActionTile(props: ActionTileProps) {
  const { icon, label, onPress, title, disabled = false, isBusy = false } = props;

  return (
    <button
      type="button"
      title={title}
      disabled={disabled || isBusy}
      aria-busy={isBusy}
      onClick={onPress}
      className={cn(
        'press flex h-15 flex-col items-center justify-center gap-1.5 rounded-tile border border-border-strong bg-surface-raised',
        'text-caption font-medium text-foreground',
        'enabled:hover:border-[color-mix(in_srgb,var(--color-foreground-subtle)_45%,var(--color-border-strong))] enabled:hover:bg-surface-high',
        'disabled:cursor-not-allowed',
        disabled && !isBusy ? 'opacity-50' : undefined,
      )}
    >
      {isBusy ? (
        <AppIcon
          id="loader-circle"
          size={18}
          className="animate-[spin_0.9s_linear_infinite] text-cyan"
        />
      ) : (
        <AppIcon id={icon} size={18} className="text-[var(--lane,var(--color-primary))]" />
      )}
      {label}
    </button>
  );
}
