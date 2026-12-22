/**
 * A starting point: a dashed card that opens where something begins - an automation's starters, on
 * a page that has none yet. What adds one more to a grid of tiles is an `AddTile`.
 */
import type { UiIconId } from '../icons/ui-set.js';

import { AppIcon } from './app-icon.js';

/** The grid these cards are laid out on. */
export const TILE_GRID = 'grid grid-tiles gap-3.5';

/** What the browse tile needs. */
export type BrowseTileProps = {
  /** What it starts: "Lights with motion". */
  readonly title: string;

  /** A line under it: what it does. */
  readonly note: string;

  /** The glyph in its dashed well. */
  readonly icon: UiIconId;

  /** Opens it. */
  readonly onClick: () => void;
};

/**
 * Renders the card.
 *
 * @param props - See {@link BrowseTileProps}.
 * @returns The card, as a button.
 */
export function BrowseTile(props: BrowseTileProps) {
  const { title, note, icon, onClick } = props;

  return (
    <button
      type="button"
      onClick={onClick}
      className="reveal flex h-full min-h-41 flex-col gap-3.5 rounded-panel border border-dashed border-border bg-transparent p-4.5 text-left text-foreground-subtle transition-colors hover:border-border-strong hover:text-foreground-muted"
    >
      <span className="flex size-11 items-center justify-center rounded-tile border border-dashed border-border-strong">
        <AppIcon id={icon} size={18} />
      </span>
      <span className="flex flex-col gap-1">
        <span className="text-title font-medium text-foreground-muted">{title}</span>
        <span className="text-ui-sm">{note}</span>
      </span>
      <span className="mt-auto flex justify-end">
        <AppIcon id="arrow-right" size={16} />
      </span>
    </button>
  );
}
