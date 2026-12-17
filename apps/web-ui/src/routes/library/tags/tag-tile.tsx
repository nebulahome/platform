/**
 * A tag's tile on the Tags page: its icon in its colour, its name, what it is on - or, found by a
 * search through one of its things, which ("On Luce giardino") - and the icons of those things. A
 * tag on nothing is drawn fainter, with a "+" that asks what it groups.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { TagView } from '@nebulahome/contracts';
import { GroupTile, markMatch, queryWords, type GroupTileMember } from '@nebulahome/ui';

import { DeviceIcon, type DeviceIcons } from '@/routes/library/device-icon';
import {
  describeTag,
  tagHits,
  type TagCarriers,
  type TagThing,
} from '@/routes/library/tags/use-tag-carriers';

/** How a search's words are marked in a name. */
export const TAG_MARK = 'rounded-[3px] bg-primary/30 px-px text-foreground';

/**
 * Draws a tag's glyph: its icon from the catalogue, or the tag glyph.
 *
 * @param props - The icon, the icons read and the size.
 * @param props.icon - The tag's icon id.
 * @param props.icons - The icons read.
 * @param props.size - In pixels.
 * @returns The glyph.
 */
export function TagGlyph(props: {
  readonly icon: string | null;
  readonly icons: DeviceIcons;
  readonly size: number;
}) {
  const { icon, icons, size } = props;

  return (
    <DeviceIcon icon={icon === null ? undefined : icons.get(icon)} fallback="tag" size={size} />
  );
}

/**
 * Draws a device's or an entity's glyph.
 *
 * @param props - The thing, the icons read and the size.
 * @param props.thing - The device or the entity.
 * @param props.icons - The icons read.
 * @param props.size - In pixels.
 * @returns The glyph.
 */
export function ThingGlyph(props: {
  readonly thing: TagThing;
  readonly icons: DeviceIcons;
  readonly size: number;
}) {
  const { thing, icons, size } = props;

  return (
    <DeviceIcon
      icon={thing.icon === null ? undefined : icons.get(thing.icon)}
      {...(thing.device === undefined ? {} : { device: thing.device })}
      size={size}
    />
  );
}

/**
 * The things in a tile's strip: the devices' icons, then the entities'.
 *
 * @param carriers - What the tag is on.
 * @param icons - The icons read.
 * @returns The members.
 */
function membersOf(carriers: TagCarriers, icons: DeviceIcons): GroupTileMember[] {
  return [...carriers.devices, ...carriers.entities].map((thing) => ({
    key: `${thing.kind}:${thing.id}`,
    icon: <ThingGlyph thing={thing} icons={icons} size={15} />,
    isRound: thing.kind === 'entity',
  }));
}

/** What a tag's tile needs. */
export type TagTileProps = {
  readonly tag: TagView;
  readonly carriers: TagCarriers;

  /** The page's search. */
  readonly query: string;

  /** The devices' and entities' icons. */
  readonly icons: DeviceIcons;

  /** The tags' icons. */
  readonly tagIcons: DeviceIcons;

  /** Rings once: the tag was just made or saved. */
  readonly isHighlighted: boolean;

  /** Opens the tag, out of the tile. */
  readonly onOpen: (tile: HTMLElement) => void;

  /** Edits it; left out without the right to. */
  readonly onEdit?: ((tile: HTMLElement) => void) | undefined;

  /** Asks what an empty tag groups; left out without the right to. */
  readonly onPick?: ((tile: HTMLElement) => void) | undefined;

  /** The tile's key for the page's moves (`useFlip`). */
  readonly 'data-flip'?: string | undefined;
};

/**
 * Renders the tile.
 *
 * @param props - See {@link TagTileProps}.
 * @returns The tile.
 */
export function TagTile(props: TagTileProps) {
  const { t } = useTranslation();

  const { tag, carriers, query, icons, tagIcons, isHighlighted, onOpen, onEdit, onPick } = props;
  const flip = props['data-flip'];
  const words = queryWords(query);
  const hits = tagHits(tag, carriers, query);
  const total = tag.deviceCount + tag.entityCount;

  const line: ReactNode =
    hits.length === 0 ? (
      describeTag(tag)
    ) : (
      <span className="text-foreground">
        {t('library.tags.on', 'On')}{' '}
        {hits.slice(0, 2).map((hit, index) => (
          <span key={`${hit.kind}:${hit.id}`}>
            {index === 0 ? null : ', '}
            {markMatch(hit.label, words, TAG_MARK)}
          </span>
        ))}
        {hits.length > 2
          ? ` ${t('library.tags.moreHits', '+{{count}}', { count: hits.length - 2 })}`
          : null}
      </span>
    );

  return (
    <GroupTile
      data-flip={flip}
      icon={<TagGlyph icon={tag.icon} icons={tagIcons} size={20} />}
      color={tag.color}
      title={markMatch(tag.name, words, TAG_MARK)}
      subtitle={line}
      members={membersOf(carriers, icons)}
      membersMax={6}
      isIdle={total === 0}
      {...(total === 0 && onPick !== undefined
        ? {
            emptyAction: {
              label: t('library.tags.chooseWhat', 'Choose what {{name}} groups', {
                name: tag.name,
              }),
              onPress: onPick,
            },
          }
        : {})}
      openLabel={t('library.tags.openTag', 'Open {{name}}, {{describe}}', {
        name: tag.name,
        describe: describeTag(tag),
      })}
      onOpen={onOpen}
      {...(onEdit === undefined
        ? {}
        : { editLabel: t('library.tags.editTag', 'Edit {{name}}', { name: tag.name }), onEdit })}
      isHighlighted={isHighlighted}
      // The Tags page's ring: slower and a shade fainter than a room's.
      className="[--pulse-alpha:.55] [--pulse-ms:1100ms]"
    />
  );
}
