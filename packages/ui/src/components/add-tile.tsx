/**
 * The tile that makes a new group - "Add room", "New tag": the shape of a `GroupTile` with every
 * part empty. Under the pointer it fills in a little: the "+" fills and turns, the placeholder
 * reading brightens, sample icons drop into the empty slots one after another and the colour dots
 * light up. The motion is the stylesheet's (`.add-tile`); each slot and dot only says how long it
 * waits (`--d`).
 */
import type { CSSProperties, ReactNode } from 'react';

import type { TagColor } from '@nebulahome/contracts';

import { cn } from '../lib/cn.js';
import { TAG_FILL_CLASSES } from '../lib/tag-colors.js';

import { AppIcon } from './app-icon.js';

/** What the add tile needs. */
export type AddTileProps = {
  /** The visible name line: "Add room", "New tag". */
  readonly label: string;

  /** What a screen reader hears instead, when the label says too little: "Add a room to Ground floor". */
  readonly ariaLabel?: string;

  /** The colour dots, in order (8 for rooms, 12 for tags). */
  readonly colors: readonly TagColor[];

  /** The glyphs dropped into the slots (5 for rooms, 4 for tags). */
  readonly slots: readonly ReactNode[];

  /** A placeholder reading at the top right (rooms: "—°"). */
  readonly aside?: ReactNode;

  /** Makes the group, with the tile to open the form out of. */
  readonly onPress: (tile: HTMLElement) => void;

  /** How long the first slot waits, in ms; 80 by default (rooms), 60 for tags. */
  readonly slotDelay?: number;

  /** How much longer each next dot waits, in ms; 30 by default (rooms), 25 for tags. */
  readonly dotStagger?: number;
};

/** How much longer each next slot waits. */
const SLOT_STEP_MS = 55;

/**
 * The delay of one part of the tile's motion, as the variable its transition reads.
 *
 * @param ms - The delay.
 * @returns The style that sets it.
 */
function delay(ms: number): CSSProperties {
  return { ['--d' as string]: `${String(ms)}ms` };
}

/**
 * Renders the tile.
 *
 * @param props - See {@link AddTileProps}.
 * @returns The button.
 */
export function AddTile(props: AddTileProps) {
  const {
    label,
    ariaLabel,
    colors,
    slots,
    aside,
    onPress,
    slotDelay = 80,
    dotStagger = 30,
  } = props;

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={(event) => {
        onPress(event.currentTarget);
      }}
      className={cn(
        // Border and "+" colours are `.add-tile`'s, so its hover rules can change them (utilities would win).
        'add-tile reveal relative flex min-h-42 flex-col gap-3 rounded-card border p-4 text-left',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        'max-sm:min-h-35.5 max-sm:p-3.5',
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="add-tile-plus flex size-10 items-center justify-center rounded-tile border">
          <AppIcon id="plus" size={19} />
        </span>
        {aside === undefined ? null : (
          <span aria-hidden="true" className="add-tile-aside text-right">
            {aside}
          </span>
        )}
      </span>

      <span className="mt-auto flex flex-col gap-0.5">
        <span className="add-tile-label text-title font-medium">{label}</span>
        <span aria-hidden="true" className="add-tile-dots">
          {colors.map((color, index) => (
            <span
              key={color}
              className={cn('add-tile-dot', TAG_FILL_CLASSES[color])}
              // eslint-disable-next-line react/forbid-dom-props -- each dot's own delay, from its place
              style={delay(index * dotStagger)}
            />
          ))}
        </span>
      </span>

      <span aria-hidden="true" className="flex gap-1 max-sm:hidden">
        {slots.map((slot, index) => (
          <span
            // eslint-disable-next-line react/no-array-index-key -- the slots are fixed, by place
            key={index}
            className="add-tile-slot flex size-7 items-center justify-center rounded-chip"
            // eslint-disable-next-line react/forbid-dom-props -- each slot's own delay, from its place
            style={delay(slotDelay + index * SLOT_STEP_MS)}
          >
            <span className="add-tile-glyph flex">{slot}</span>
          </span>
        ))}
      </span>
    </button>
  );
}
