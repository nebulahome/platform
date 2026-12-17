/**
 * Tags: every word the owner groups devices and entities by, drawn as tiles - the tag's icon in its
 * colour, its name, what it is on and the icons of those things.
 *
 * What carries each tag is worked out from the devices and the entities the library already reads
 * (`useTagCarriers`), so the search covers what a tag is on as well as its name: a tag found by one
 * of its things says which ("On Luce giardino"). A tile opens the tag in a dialog that grows out of
 * it; every dialog of the page is one (`TagsDialogs`), which moves between its views.
 *
 * The tiles move as on the Areas page (`useFlip`): the first time they appear they fade up one
 * after another, and a search narrowing the grid slides the ones left into their new places.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { TAG_COLORS, type TagColor } from '@nebulahome/contracts';
import {
  AddTile,
  AppIcon,
  Button,
  Chip,
  cn,
  EmptyState,
  GROUP_TILE_GRID,
  NoMatches,
  SearchField,
  TAG_HUE_CLASSES,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { text } from '@/i18n/messages';
import { DOCS_LINKS } from '@/lib/docs-links';
import { byTagName, TAG_SUGGESTIONS } from '@/lib/tag-icons';
import { useListState, type ListCodec } from '@/lib/use-list-state';
import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { LibraryPage } from '@/routes/library/library-page';
import { tagContentsView } from '@/routes/library/tags/tag-contents-view';
import { editTagForm, newTagForm } from '@/routes/library/tags/tag-form-view';
import { tagPickView } from '@/routes/library/tags/tag-pick-view';
import { TagGlyph, TagTile } from '@/routes/library/tags/tag-tile';
import { TagsDialogs, type TagsOpening } from '@/routes/library/tags/tags-dialogs';
import { carriersOf, isTagShown, useTagCarriers } from '@/routes/library/tags/use-tag-carriers';
import { useFlip } from '@/routes/library/use-flip';
import { useTags } from '@/routes/library/use-tags';

/** The page's search, the one thing kept in the address. */
const TAGS_CODEC: ListCodec<{ readonly q: string }> = {
  keys: ['q'],

  /**
   * Reads the search.
   *
   * @param params - The query.
   * @returns The search.
   */
  read: (params) => ({ q: params.get('q') ?? '' }),

  /**
   * Writes the search, when there is one.
   *
   * @param filter - The search.
   * @returns The entries.
   */
  write: (filter) => (filter.q === '' ? {} : { q: filter.q }),
};

/** The New tag tile's sample glyphs, dropped into its slots under the pointer. */
const NEW_TAG_SLOTS = ['lightbulb', 'thermometer', 'plug', 'blinds'] as const;

/** How long a tile's ring plays after a change, and a little more. */
const PULSE_MS = 1200;

/** How long a tile takes to slide into its new place, as on the Areas page. */
const MOVE_MS = 360;

/**
 * Renders the tags page.
 *
 * @returns The page.
 */
export function TagsPage() {
  const { t, i18n } = useTranslation();

  const can = useSession((state) => state.can);
  const canWrite = can('tag:write');
  const { tags, isPending } = useTags();
  const { house, icons, roles } = useTagCarriers(tags);
  // The tags' icons, and the glyphs the New tag tile and the suggestions draw.
  const tagIcons = useCatalogueIcons([
    ...tags.map((tag) => tag.icon),
    ...NEW_TAG_SLOTS,
    ...TAG_SUGGESTIONS.map((suggestion) => suggestion.icon),
  ]);
  const [{ q }, setFilter] = useListState(TAGS_CODEC);
  const [opening, setOpening] = useState<TagsOpening | null>(null);
  const [pulsed, setPulsed] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);

  useFlip(grid, MOVE_MS);

  const shown = byTagName(tags, i18n.language).flatMap((tag) => {
    const carriers = carriersOf(tag, house);

    return isTagShown(tag, carriers, q) ? [{ tag, carriers }] : [];
  });

  // The ring plays once; cleared after it, so the next change to the same tag plays it again.
  useEffect(() => {
    if (pulsed === null) {
      return undefined;
    }

    const timer = globalThis.setTimeout(() => {
      setPulsed(null);
    }, PULSE_MS);

    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [pulsed]);

  /**
   * Opens the New tag form.
   *
   * @param origin - What it opens out of.
   * @param name - A name it starts with.
   * @param preset - A colour and an icon picked for it (a suggestion).
   * @param preset.color - The colour.
   * @param preset.icon - The icon.
   */
  const openNew = (
    origin: HTMLElement,
    name = '',
    preset?: { readonly color: TagColor; readonly icon: string },
  ): void => {
    setOpening({ view: newTagForm(tags, name, preset), origin });
  };

  const newButton = (
    <Button
      onClick={(event) => {
        openNew(event.currentTarget);
      }}
    >
      <AppIcon id="plus" size={15} />
      {t('library.tags.newTag', 'New tag')}
    </Button>
  );

  return (
    <>
      <LibraryPage
        title={t('library.tags.tags', 'Tags')}
        counted={(count) =>
          t('library.tags.count', {
            count,
            defaultValue_one: '{{count}} tag',
            defaultValue_other: '{{count}} tags',
          })
        }
        count={isPending || tags.length === 0 ? undefined : tags.length}
        shownCount={shown.length}
        tools={
          tags.length === 0 ? undefined : (
            <SearchField
              placeholder={t('library.tags.searchPlaceholder', "Search tags and what they're on…")}
              label={t('library.tags.searchLabel', 'Search tags and what they are on')}
              value={q}
              // As wide as the other pages' searches with a button in them (Automations).
              className="w-[min(24rem,calc(100vw-12rem))] lg:w-96"
              action={
                canWrite ? (
                  <Button
                    size="compact"
                    className="shrink-0"
                    onClick={(event) => {
                      openNew(event.currentTarget);
                    }}
                  >
                    <AppIcon id="plus" size={14} />
                    {/* A phone keeps the room for the search it sits in: the plus alone. */}
                    <span className="max-sm:sr-only">{t('library.tags.newTag', 'New tag')}</span>
                  </Button>
                ) : undefined
              }
              onChange={(next) => {
                setFilter({ q: next });
              }}
            />
          )
        }
        isPending={isPending}
        isEmpty={tags.length === 0}
        empty={
          <EmptyState
            icon={<AppIcon id="tags" size={32} />}
            title={t('library.tags.emptyTitle', 'Group things with tags')}
            description={t(
              'library.tags.emptyDescription',
              'A tag gathers devices and entities from any room, like everything outdoors or every sensor on a battery, so a scene or an automation can reach them all at once.',
            )}
            action={
              canWrite ? (
                <span className="flex flex-col items-center gap-4">
                  <span className="flex flex-wrap justify-center gap-1.5">
                    {TAG_SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion.icon}
                        type="button"
                        className="press rounded-pill"
                        onClick={(event) => {
                          openNew(event.currentTarget, text(suggestion.name), {
                            color: suggestion.color,
                            icon: suggestion.icon,
                          });
                        }}
                      >
                        <Chip
                          size="medium"
                          icon={
                            <span
                              className={cn('flex text-(--hue)', TAG_HUE_CLASSES[suggestion.color])}
                            >
                              <TagGlyph icon={suggestion.icon} icons={tagIcons} size={14} />
                            </span>
                          }
                        >
                          {text(suggestion.name)}
                        </Chip>
                      </button>
                    ))}
                  </span>
                  {newButton}
                </span>
              ) : undefined
            }
            learnMoreHref={DOCS_LINKS.tags}
          />
        }
      >
        {shown.length === 0 ? (
          <NoMatches
            query={q}
            message={t('library.tags.noMatch', 'No tag, and nothing tagged, matches “{{query}}”.', {
              query: q.trim(),
            })}
            clearLabel={t('library.tags.clearSearch', 'Clear search')}
            onClear={() => {
              setFilter({ q: '' });
            }}
            action={
              canWrite ? (
                <Button
                  size="compact"
                  onClick={(event) => {
                    openNew(event.currentTarget, q.trim());
                  }}
                >
                  <AppIcon id="plus" size={14} />
                  {t('library.tags.newTagNamed', 'New tag “{{name}}”', { name: q.trim() })}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div ref={grid} className={GROUP_TILE_GRID}>
            {shown.map(({ tag, carriers }) => (
              <TagTile
                key={tag.id}
                data-flip={`tag:${tag.id}`}
                tag={tag}
                carriers={carriers}
                query={q}
                icons={icons}
                tagIcons={tagIcons}
                isHighlighted={pulsed === tag.id}
                onOpen={(tile) => {
                  setOpening({ view: tagContentsView(tag), origin: tile });
                }}
                {...(canWrite
                  ? {
                      /**
                       * Opens the tag's form out of its tile.
                       *
                       * @param tile - The tile.
                       */
                      onEdit: (tile: HTMLElement) => {
                        setOpening({ view: editTagForm(tag), origin: tile });
                      },

                      /**
                       * Asks what an empty tag groups, out of its tile.
                       *
                       * @param tile - The tile.
                       */
                      onPick: (tile: HTMLElement) => {
                        setOpening({ view: tagPickView(tag, house), origin: tile });
                      },
                    }
                  : {})}
              />
            ))}
            {q.trim() === '' && canWrite ? (
              <div data-flip="add" className="grid">
                <AddTile
                  label={t('library.tags.newTag', 'New tag')}
                  colors={TAG_COLORS}
                  slots={NEW_TAG_SLOTS.map((icon) => (
                    <DeviceIcon key={icon} icon={tagIcons.get(icon)} size={15} />
                  ))}
                  slotDelay={60}
                  dotStagger={25}
                  onPress={(tile) => {
                    openNew(tile);
                  }}
                />
              </div>
            ) : null}
          </div>
        )}
      </LibraryPage>

      {/*
       * Beside the frame rather than inside it: the frame shows the empty state in place of its
       * children while there are no tags, and the first tag is made from there.
       */}
      {opening === null ? null : (
        <TagsDialogs
          opening={opening}
          tags={tags}
          house={house}
          icons={icons}
          tagIcons={tagIcons}
          roles={roles}
          onClose={() => {
            setOpening(null);
          }}
          onPulse={setPulsed}
          onCreated={() => {
            setFilter({ q: '' });
          }}
        />
      )}
    </>
  );
}
