/**
 * The fields of a tag - its name with its icon, its colour, and on the Tags page how it will look -
 * shared by the Tags page's New / Edit tag dialog and the tag field's Add tag form, so a tag is made
 * the same way wherever it is made.
 *
 * The icon follows the name as it is typed ("Batteria" draws a battery) until one is picked. The
 * caller owns the draft and the buttons; the fields say when the name clashes with another tag, and
 * hand Enter in the name to the caller only while the draft is valid.
 */
import { useRef, type KeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { TAG_NAME_MAXIMUM_LENGTH, type TagColor, type TagView } from '@nebulahome/contracts';
import { ColorSwatches, cn, TagChip } from '@nebulahome/ui';

import { suggestIconByName } from '@/lib/icon-from-name';
import { freshTagColor, TAG_ICON_FALLBACK, TAG_ICON_RULES, tagNamed } from '@/lib/tag-icons';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import { NameIconField } from '@/routes/library/name-icon-field';

/** A tag as it is being written. */
export type TagDraft = {
  readonly name: string;

  /** The icon shown: suggested by the name, or picked. */
  readonly icon: string;

  /** Whether the icon still follows the name. */
  readonly isIconAuto: boolean;
  readonly color: TagColor;
};

/** What the fields need. */
export type TagFormFieldsProps = {
  readonly draft: TagDraft;
  readonly onChange: (next: TagDraft) => void;

  /** Every tag, for the name clash. */
  readonly tags: readonly TagView[];

  /** The tag being edited, which the name cannot clash with. */
  readonly editing?: TagView | undefined;

  /** The tag field's form: small; the Tags page's dialog: medium. */
  readonly swatchSize: 'small' | 'medium';

  /** Whether to show how the tag will look (the Tags page's dialog). */
  readonly hasPreview: boolean;

  /** The name input, for a caller that focuses it. */
  readonly nameRef?: RefObject<HTMLInputElement | null> | undefined;

  /** Enter in the name, while the draft is valid. */
  readonly onSubmit: () => void;
};

/**
 * A new tag's draft: the first free colour, and the icon its name suggests.
 *
 * @param tags - Every tag, for the colour.
 * @param name - The name it starts with.
 * @param preset - A colour and an icon chosen for it (a suggestion): the icon counts as picked.
 * @param preset.color - The colour.
 * @param preset.icon - The icon.
 * @returns The draft.
 */
export function newTagDraft(
  tags: readonly TagView[],
  name = '',
  preset?: { readonly color: TagColor; readonly icon: string },
): TagDraft {
  return preset === undefined
    ? {
        name,
        icon: suggestIconByName(name, TAG_ICON_RULES, TAG_ICON_FALLBACK),
        isIconAuto: true,
        color: freshTagColor(tags),
      }
    : { name, icon: preset.icon, isIconAuto: false, color: preset.color };
}

/**
 * The draft of a tag that exists: its icon stays as it is.
 *
 * @param tag - The tag.
 * @returns The draft.
 */
export function tagDraftOf(tag: TagView): TagDraft {
  return {
    name: tag.name,
    icon: tag.icon ?? TAG_ICON_FALLBACK,
    isIconAuto: false,
    color: tag.color,
  };
}

/**
 * The icon to store: the one shown, except none when it is the tag glyph nobody chose (a new tag
 * whose name suggested nothing, or a tag that had no icon and still has the glyph).
 *
 * @param draft - The draft.
 * @param tag - The tag being edited.
 * @returns The icon id, or null.
 */
export function storedIconOf(draft: TagDraft, tag?: TagView): string | null {
  const isUnchosenGlyph =
    draft.icon === TAG_ICON_FALLBACK && (draft.isIconAuto || tag?.icon === null);

  return isUnchosenGlyph ? null : draft.icon;
}

/**
 * Whether a draft differs from the tag it edits.
 *
 * @param draft - The draft.
 * @param tag - The tag.
 * @returns True when Save has something to send.
 */
export function isTagDraftChanged(draft: TagDraft, tag: TagView): boolean {
  return (
    draft.name.trim() !== tag.name ||
    draft.color !== tag.color ||
    storedIconOf(draft, tag) !== tag.icon
  );
}

/**
 * The tag a draft's name clashes with.
 *
 * @param draft - The draft.
 * @param tags - Every tag.
 * @param editing - The tag being edited.
 * @returns The other tag with that name, or undefined.
 */
export function tagDraftClash(
  draft: TagDraft,
  tags: readonly TagView[],
  editing?: TagView,
): TagView | undefined {
  return tagNamed(tags, draft.name, editing?.id);
}

/**
 * Renders the fields.
 *
 * @param props - See {@link TagFormFieldsProps}.
 * @returns The name and icon, the colour, and the preview when asked for.
 */
export function TagFormFields(props: TagFormFieldsProps) {
  const { t } = useTranslation();

  const { draft, onChange, tags, editing, swatchSize, hasPreview, nameRef, onSubmit } = props;
  const ownRef = useRef<HTMLInputElement>(null);
  const name = nameRef ?? ownRef;
  const icons = useCatalogueIcons(hasPreview ? [draft.icon] : []);
  const clash = tagDraftClash(draft, tags, editing);
  const isValid = draft.name.trim() !== '' && clash === undefined;

  /**
   * Hands Enter to the caller while the draft can be saved.
   *
   * @param event - The key press in the name.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter') {
      return;
    }

    event.preventDefault();

    if (isValid) {
      onSubmit();
    }
  };

  return (
    <div className={cn('flex flex-col', hasPreview ? 'gap-5.5' : 'gap-4')}>
      <NameIconField
        value={draft.name}
        onChange={(next) => {
          onChange({
            ...draft,
            name: next,
            icon: draft.isIconAuto
              ? suggestIconByName(next, TAG_ICON_RULES, TAG_ICON_FALLBACK)
              : draft.icon,
          });
        }}
        icon={draft.icon}
        onIconChange={(view) => {
          onChange({ ...draft, icon: view.id, isIconAuto: false });
        }}
        tagColor={draft.color}
        placeholder={t('library.tagForm.namePlaceholder', 'Outdoors, Battery, Night lights…')}
        maxLength={TAG_NAME_MAXIMUM_LENGTH}
        inputRef={name}
        onKeyDown={onKeyDown}
        error={
          clash === undefined
            ? undefined
            : t('library.tagForm.clash', "There's already a tag called “{{name}}”.", {
                name: clash.name,
              })
        }
      />

      <ColorSwatches
        label={t('library.tagForm.colour', 'Colour')}
        size={swatchSize}
        value={draft.color}
        onChange={(color) => {
          onChange({ ...draft, color });
          name.current?.focus();
        }}
      />

      {hasPreview ? (
        <p className="flex items-center gap-2 text-ui-sm text-foreground-muted">
          {t('library.tagForm.shownAs', 'Shown as')}
          <TagChip color={draft.color} icon={icons.get(draft.icon)}>
            {draft.name.trim() === '' ? t('library.tagForm.newTag', 'New tag') : draft.name.trim()}
          </TagChip>
        </p>
      ) : null}
    </div>
  );
}
