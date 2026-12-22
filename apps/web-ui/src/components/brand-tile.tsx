/**
 * A tile of the catalogue pages - an integration, a package, a container, a broker: the kit's
 * `GroupTile` washed in the thing's own colour, with how it stands in the line under its name and
 * its page behind the whole of it. What each page adds is its own: the facts at the top right and
 * the strip.
 *
 * The cover is a real link, so the middle button, "open in a new tab" and copying the address work.
 */
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';

import {
  cn,
  GROUP_TILE_COVER,
  GroupTile,
  Pill,
  type GroupTileMember,
  type PillTone,
} from '@nebulahome/ui';

/** How something stands, in a line. */
export type TileStanding = {
  readonly tone: PillTone;

  /** The word: "Running", "Needs sign-in". */
  readonly label: string;

  /** Whether something is being done to it. */
  readonly isBusy?: boolean;

  /** What goes with it: "38 devices", its version. */
  readonly detail?: string | undefined;
};

/** What the tile needs. */
export type BrandTileProps = {
  readonly name: string;

  /** The page it opens; null for something that has none yet. */
  readonly to: string | null;

  /** What the pointer is told beyond the name: a container's image. */
  readonly hint?: string | undefined;

  /** Its square: a 40 px `BrandMark`. */
  readonly mark: ReactNode;

  /** The colour of the wash; null for the accent. */
  readonly tint: string | null;

  readonly standing: TileStanding;

  /**
   * What a phone keeps of the line when the two do not fit and all is well: the `detail` - how many
   * devices - by default, or the `label`.
   */
  readonly phoneKeeps?: 'detail' | 'label';

  /** `TileFact`s, at the top right. */
  readonly facts?: ReactNode;

  /** What it holds, one glyph per kind, and how many there are in all. */
  readonly members?: readonly GroupTileMember[];
  readonly membersTotal?: number;

  /** In place of the members: figures, the next step, a progress bar. */
  readonly strip?: ReactNode;

  /** Whether the strip holds something to press or to follow, which a phone shows too. */
  readonly isStripKept?: boolean;

  /** Washed fainter: nothing in it, or not running. */
  readonly isIdle?: boolean;

  /** Rings once: it was just changed from here. */
  readonly isHighlighted?: boolean;
};

/**
 * Renders the tile, as an item of the page's list.
 *
 * @param props - See {@link BrandTileProps}.
 * @returns The tile.
 */
export function BrandTile(props: BrandTileProps) {
  const {
    name,
    to,
    hint,
    mark,
    tint,
    standing,
    phoneKeeps = 'detail',
    facts,
    members,
    membersTotal,
    strip,
    isStripKept = false,
    isIdle = false,
    isHighlighted = false,
  } = props;
  const { tone, label, isBusy = false, detail } = standing;
  const lineId = useId();
  // Something wrong is always said; only a tile where all is well can leave the word to its dot.
  const isDetailKept = phoneKeeps === 'detail' && tone === 'success' && detail !== undefined;

  return (
    // Without a link to say it, the item says what the pointer is told.
    <li className="flex min-w-0 list-none flex-col" title={to === null ? hint : undefined}>
      <GroupTile
        className="grow"
        mark={mark}
        tint={tint}
        title={name}
        cover={
          to === null ? null : (
            <Link
              to={to}
              aria-label={name}
              aria-describedby={lineId}
              title={hint}
              className={GROUP_TILE_COVER}
            />
          )
        }
        subtitle={
          <span id={lineId}>
            <Pill look="bare" tone={tone} isBusy={isBusy}>
              <span className={cn(isDetailKept && 'max-sm:sr-only')}>{label}</span>
              {detail === undefined ? null : (
                <span
                  className={cn('text-foreground-muted tabular', !isDetailKept && 'max-sm:sr-only')}
                >
                  <span className={cn(isDetailKept && 'max-sm:hidden')}> · </span>
                  {detail}
                </span>
              )}
            </Pill>
          </span>
        }
        aside={facts}
        {...(members === undefined ? {} : { members })}
        {...(membersTotal === undefined ? {} : { membersTotal })}
        {...(strip === undefined ? {} : { strip })}
        isStripKept={isStripKept}
        isIdle={isIdle}
        isHighlighted={isHighlighted}
      />
    </li>
  );
}
