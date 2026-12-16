/**
 * The Tag facet of a filter: a trigger that says what is chosen ("Any", "Esterno, Notte",
 * "Esterno +2") and the tag picker panel with a tick per tag, "No tag" for things with none, and
 * Clear. Several tags mean any of them; the choice applies as it is ticked.
 *
 * It lists the tags the caller counts (those in use where it filters), plus any chosen tag no longer
 * counted, so it can still be unticked.
 */
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { TagView } from '@nebulahome/contracts';
import {
  AppIcon,
  CatalogueIcon,
  IconWell,
  PickerFooterClear,
  PickerPanel,
  PickerTrigger,
  type PickerOption,
} from '@nebulahome/ui';

import { foldForSearch } from '@/lib/search-text';
import { byTagName, NO_TAG, TAG_ICON_FALLBACK } from '@/lib/tag-icons';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { useTags } from '@/routes/library/use-tags';

/** What the facet needs. */
export type TagFilterProps = {
  /** The facet's name: "Tag". */
  readonly label: string;

  /** The chosen tag ids; {@link NO_TAG} for "No tag". */
  readonly values: readonly string[];

  /** Called with the choice as it should now be. */
  readonly onChange: (values: string[]) => void;

  /** How many things each tag id is on, where this filters; {@link NO_TAG}: how many have none. */
  readonly counts: ReadonlyMap<string, number>;

  /** Says a count: "3 devices". */
  readonly countWord: (count: number) => string;

  /** The "No tag" row's name; null for no such row. "No tag" when not said. */
  readonly none?: string | null;
};

/**
 * Renders the facet.
 *
 * @param props - See {@link TagFilterProps}.
 * @returns The trigger, and its panel when open.
 */
export function TagFilter(props: TagFilterProps) {
  const { t, i18n } = useTranslation();
  const { label, values, onChange, counts, countWord } = props;
  const noneLabel = props.none === undefined ? t('library.tagFilter.noTag', 'No tag') : props.none;

  const { tags } = useTags();
  const icons = useCatalogueIcons(tags.map((tag) => tag.icon));
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const chosen = new Set(values);
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const folded = foldForSearch(query.trim());

  /**
   * Draws a tag's glyph.
   *
   * @param tag - The tag.
   * @returns Its catalogue icon, or the tag glyph.
   */
  const glyphOf = (tag: TagView) => {
    const icon = tag.icon === null ? undefined : icons.get(tag.icon);

    return icon === undefined ? (
      <AppIcon id={TAG_ICON_FALLBACK} size={15} />
    ) : (
      <CatalogueIcon node={icon.node} frame={icon.frame} size={15} />
    );
  };

  const options: PickerOption[] = byTagName(tags, i18n.language)
    .filter((tag) => counts.has(tag.id) || chosen.has(tag.id))
    .filter((tag) => foldForSearch(tag.name).includes(folded))
    .map((tag) => ({
      value: tag.id,
      label: tag.name,
      lead: (
        <IconWell size={28} tagColor={tag.color}>
          {glyphOf(tag)}
        </IconWell>
      ),
      meta: countWord(counts.get(tag.id) ?? 0),
    }));

  const leading: PickerOption[] =
    noneLabel !== null && counts.has(NO_TAG)
      ? [
          {
            value: NO_TAG,
            label: noneLabel,
            lead: (
              <IconWell size={28} look="dashed">
                <AppIcon id="tag-x" size={15} />
              </IconWell>
            ),
            meta: countWord(counts.get(NO_TAG) ?? 0),
          },
        ]
      : [];

  const names = values.flatMap((value) => {
    const name = value === NO_TAG ? noneLabel : byId.get(value)?.name;

    return name === undefined || name === null ? [] : [name];
  });
  const summary =
    names.length === 0
      ? { text: t('library.tagFilter.any', 'Any'), more: 0, isEmpty: true }
      : names.length <= 2
        ? { text: names.join(', '), more: 0, isEmpty: false }
        : { text: names[0] ?? '', more: names.length - 1, isEmpty: false };

  return (
    <>
      <PickerTrigger
        ref={trigger}
        look="facet"
        listId={listId}
        isOpen={isOpen}
        onToggle={() => {
          setQuery('');
          setOpen(!isOpen);
        }}
        label={label}
        summary={summary}
      />
      <PickerPanel
        anchor={trigger}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        listId={listId}
        label={label}
        query={query}
        onQueryChange={setQuery}
        searchLabel={t('library.tagFilter.searchTags', 'Search tags')}
        searchPlaceholder={t('library.tagFilter.searchTags', 'Search tags')}
        leading={leading}
        sections={[{ id: 'tags', options }]}
        emptyText={t('library.tagFilter.noTagCalled', 'No tag called “{{name}}”.', {
          name: query.trim(),
        })}
        selection={{ mode: 'multiple', values: chosen }}
        onActivate={(option) => {
          onChange(
            chosen.has(option.value)
              ? values.filter((value) => value !== option.value)
              : [...values, option.value],
          );
        }}
        footer={
          <PickerFooterClear
            count={values.length}
            onClear={() => {
              onChange([]);
            }}
          />
        }
        width={340}
      />
    </>
  );
}
