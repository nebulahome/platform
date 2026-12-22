/**
 * A tile for a group of things - a room, a tag, an integration with its devices: its icon in its
 * colour or its logo, a reading or a few facts at the top right, its name and a line under it, and
 * the icons of what it holds. Pressing it opens the group - its dialog, or its page; a pencil edits
 * it.
 *
 * The tile is washed in its colour from the top left (`.group-tile` in the stylesheet mixes it from
 * `--hue`), lifts a little under the pointer, and rings once when it has just been made, saved or
 * moved (`isHighlighted`). The whole tile is one button for a screen reader - its name and line
 * are read from the button's label - and the pencil is a second one above it. Where the group has a
 * page, the page renders the cover itself as the router's link, with {@link GROUP_TILE_COVER}.
 */
import { useRef, type HTMLAttributes, type ReactNode } from 'react';

import type { TagColor } from '@nebulahome/contracts';

import { brandOf } from '../lib/brand.js';
import { cn } from '../lib/cn.js';
import { NEUTRAL_HUE_CLASS, TAG_HUE_CLASSES } from '../lib/tag-colors.js';

import { AppIcon } from './app-icon.js';
import { IconButton } from './icon-button.js';
import { IconWell } from './icon-well.js';
import { TileAction, TileChip } from './tile-parts.js';

/** Tiles of groups laid out in a grid: as many columns as fit, two on a phone. */
export const GROUP_TILE_GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(14.5rem,1fr))] gap-3 max-sm:grid-cols-2 max-sm:gap-2.5';

/** The same grid with narrower tiles: rooms, of which a floor holds many. */
export const GROUP_TILE_GRID_DENSE =
  'grid grid-cols-[repeat(auto-fill,minmax(13.25rem,1fr))] gap-3 max-sm:grid-cols-2 max-sm:gap-2.5';

/** What covers a tile and opens it: the tile's own button, or the page's link. */
export const GROUP_TILE_COVER =
  'absolute inset-0 z-1 rounded-[inherit] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary';

/** One thing the group holds, drawn in the tile's strip. */
export type GroupTileMember = {
  readonly key: string;

  /** The glyph (a `CatalogueIcon` at 15 px). */
  readonly icon: ReactNode;

  /** Round chip: an entity rather than a device. */
  readonly isRound?: boolean;

  /** Drawn lit (warm): something on. */
  readonly isOn?: boolean;
};

/** What the tile is known by, and the colour it is washed in. */
type GroupTileFace =
  | {
      /** The glyph for the 40 px well, at 20 px. */
      readonly icon: ReactNode;

      /** The wash and the well's tint; null is a neutral grey. */
      readonly color: TagColor | null;

      readonly mark?: never;
      readonly tint?: never;
    }
  | {
      /** A logo in a 40 px square of its own, in place of the glyph's well. */
      readonly mark: ReactNode;

      /** The wash: any CSS colour, a brand's own (calmed by `.brand-hue`); null for the accent. */
      readonly tint: string | null;

      readonly icon?: never;
      readonly color?: never;
    };

/** How the tile is opened. */
type GroupTileWay =
  | {
      /** What the cover button is called: "Open Kitchen". */
      readonly openLabel: string;

      /** Opens the group, with the tile to open it out of. */
      readonly onOpen: (tile: HTMLElement) => void;

      readonly cover?: never;
    }
  | {
      /**
       * The page's own link, with {@link GROUP_TILE_COVER}: the kit knows no router. Null when
       * there is nothing to open yet.
       */
      readonly cover: ReactNode;

      readonly openLabel?: never;
      readonly onOpen?: never;
    };

/** What a group tile needs. */
export type GroupTileProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  'title' | 'color' | 'children' | 'style'
> &
  GroupTileFace &
  GroupTileWay & {
    /** The name; it may hold a `<mark>`. */
    readonly title: ReactNode;

    /** The line under it: "14 devices · 4 on", or a search hit. */
    readonly subtitle: ReactNode;

    /** At the top right: a reading (a room's temperature), or `TileFact`s. */
    readonly aside?: ReactNode;

    /** What it holds, drawn as chips in the strip. */
    readonly members?: readonly GroupTileMember[];

    /** How many chips fit; more draws the first `membersMax - 1` and a "+N". Six by default. */
    readonly membersMax?: number;

    /** How many it holds in all, when `members` shows one per kind: "+N" counts up to it. */
    readonly membersTotal?: number;

    /** In place of the members: chips with figures, the next step, a progress bar. */
    readonly strip?: ReactNode;

    /** Keeps the strip on a phone, where it is hidden: it holds something to press or to follow. */
    readonly isStripKept?: boolean;

    /** Empty group: a 28 px "+" in the strip instead of members (tags). */
    readonly emptyAction?: {
      readonly label: string;
      readonly onPress: (tile: HTMLElement) => void;
    };

    /** What the pencil is called, and its tooltip. */
    readonly editLabel?: string;

    /** Edits the group, with the tile to open the form out of. */
    readonly onEdit?: (tile: HTMLElement) => void;

    /**
     * Where the pencil sits: at the bottom right (rooms), or at the top right (tags). By default at
     * the top, or at the bottom when the top right holds a reading.
     */
    readonly editAt?: 'top' | 'bottom';

    /** Nothing in it: a fainter wash (tags). */
    readonly isIdle?: boolean;

    /** Plays the ring once when it turns true. */
    readonly isHighlighted?: boolean;

    /** Being dragged: faint. */
    readonly isGhost?: boolean;
  };

/**
 * Renders the tile.
 *
 * @param props - See {@link GroupTileProps}.
 * @returns The tile.
 */
export function GroupTile(props: GroupTileProps) {
  const {
    icon,
    color,
    mark,
    tint,
    title,
    subtitle,
    aside,
    members = [],
    membersMax = 6,
    membersTotal,
    strip,
    isStripKept = false,
    emptyAction,
    openLabel,
    onOpen,
    cover,
    editLabel,
    onEdit,
    editAt,
    isIdle = false,
    isHighlighted = false,
    isGhost = false,
    className,
    ...rest
  } = props;
  const root = useRef<HTMLDivElement>(null);

  const total = Math.max(membersTotal ?? 0, members.length);
  // A "+N" takes a chip's place, so it is one of those that fit.
  const shown = members.slice(
    0,
    total > membersMax || total > members.length ? membersMax - 1 : membersMax,
  );
  const more = total - shown.length;
  const hasAside = aside !== undefined && aside !== null;

  /**
   * Hands the tile to a callback.
   *
   * @param callback - What to call with it.
   */
  const withTile = (callback: (tile: HTMLElement) => void): void => {
    if (root.current !== null) {
      callback(root.current);
    }
  };

  return (
    <div
      {...rest}
      ref={root}
      data-idle={isIdle ? '' : undefined}
      className={cn(
        // The border's colour is `.group-tile`'s, so its hover rule can change it (a utility would win).
        'group-tile reveal group/tile relative flex min-h-42 flex-col gap-3 rounded-card border p-4',
        'max-sm:min-h-35.5 max-sm:p-3.5',
        color === undefined
          ? 'brand-hue'
          : color === null
            ? NEUTRAL_HUE_CLASS
            : TAG_HUE_CLASSES[color],
        isHighlighted && 'animate-tile-pulse',
        isGhost && 'opacity-35',
        className,
      )}
      {...(tint == null ? {} : { style: brandOf(tint) })}
    >
      {onOpen === undefined ? (
        cover
      ) : (
        <button
          type="button"
          aria-label={openLabel}
          onClick={() => {
            withTile(onOpen);
          }}
          className={GROUP_TILE_COVER}
        />
      )}

      <div className="flex items-start justify-between gap-2">
        {mark ?? (
          <IconWell size={40} tagColor={color ?? undefined}>
            {icon}
          </IconWell>
        )}
        {hasAside ? <div className="flex items-center gap-1.5 text-right">{aside}</div> : null}
      </div>

      <div className="mt-auto flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-title font-semibold">{title}</span>
        <span className="truncate text-ui-sm text-foreground-muted">{subtitle}</span>
      </div>

      <div
        className={cn(
          'flex min-h-7 items-center gap-1',
          !isStripKept && 'max-sm:hidden',
          onEdit !== undefined && 'pr-9.5',
        )}
      >
        {strip !== undefined ? (
          strip
        ) : members.length === 0 && emptyAction !== undefined ? (
          <TileAction
            label={emptyAction.label}
            onPress={() => {
              withTile(emptyAction.onPress);
            }}
          />
        ) : (
          <span aria-hidden="true" className="flex gap-1">
            {shown.map((member) => (
              <TileChip
                key={member.key}
                icon={member.icon}
                isRound={member.isRound ?? false}
                isOn={member.isOn ?? false}
              />
            ))}
            {more > 0 ? <TileChip>+{more}</TileChip> : null}
          </span>
        )}
      </div>

      {onEdit === undefined || editLabel === undefined ? null : (
        <IconButton
          label={editLabel}
          onClick={() => {
            withTile(onEdit);
          }}
          className={cn(
            'absolute right-2.5 z-2 size-8.5 bg-surface/60 opacity-0 transition-opacity duration-140',
            'group-hover/tile:opacity-100 focus-visible:opacity-100 max-sm:hidden [@media(hover:none)]:opacity-100',
            (editAt ?? (hasAside ? 'bottom' : 'top')) === 'bottom' ? 'bottom-2.5' : 'top-2.5',
          )}
        >
          <AppIcon id="pencil" size={15} />
        </IconButton>
      )}
    </div>
  );
}
