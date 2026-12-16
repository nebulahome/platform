/**
 * The tags on a device or an entity, as a field: their chips in a box, and the tag picker that
 * drops from it - every tag with a tick, a search that can turn into "Add “x”", and an Add tag form
 * that takes the panel's place.
 *
 * The box is the combobox (a `div`, since it holds the chips and their buttons): a press or the
 * arrows open the panel, a letter opens it searching for that letter, Backspace takes the last tag
 * off. The chips keep to two rows; what does not fit folds into one "+N tags" chip at the end.
 *
 * It reads the tags itself (`useTags`), as `EntityField` reads entities, so its callers only say
 * which tags are on the row.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';

import type { TagView } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  CatalogueIcon,
  cn,
  FieldShell,
  FormMessage,
  IconWell,
  PickerFooterAction,
  PickerPanel,
  TagChip,
  type PickerOption,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { toMessage } from '@/lib/error-message';
import { foldForSearch } from '@/lib/search-text';
import { byTagName, TAG_ICON_FALLBACK, tagNamed } from '@/lib/tag-icons';
import { useCatalogueIcons } from '@/routes/library/device-icon';
import {
  newTagDraft,
  storedIconOf,
  tagDraftClash,
  TagFormFields,
  type TagDraft,
} from '@/routes/library/tag-form';
import { useTags } from '@/routes/library/use-tags';

/** The distance between two rows of chips: a chip (26 px) and the gap (6 px). */
const ROW_PX = 32;

/** The value of the "Add “x”" row. */
const ADD_VALUE = '+add';

/** What the field needs. */
export type TagFieldProps = {
  /** What the field is for; `Tags` unless said otherwise. */
  readonly label?: string;

  /** The tags on the row, by id, in order. */
  readonly value: readonly string[];

  /** Called with the whole set as it should now be. */
  readonly onChange: (next: string[]) => void;

  /** What the rows count: the devices a tag is on (tagging a device), or the entities. */
  readonly counts?: 'devices' | 'entities';

  /** Whether a tag can be made from here; whether the person may change tags when not said. */
  readonly canCreate?: boolean;

  /** A line under the control, for what the label cannot say. */
  readonly hint?: string;

  /** What is wrong, when something is. */
  readonly error?: string | undefined;

  /** Whether the tags can be changed at all. */
  readonly disabled?: boolean;
};

/**
 * Where the chips fold: every chip is shown and measured, those past the second row are hidden,
 * and one more goes while the "+N" chip would land on a third. Done in the DOM before the paint;
 * the caller keeps the answer in state so the render agrees.
 *
 * @param element - The box.
 * @returns The index of the first hidden chip, or null when every chip fits.
 */
function foldIndexOf(element: HTMLElement): number | null {
  const chips = [...element.querySelectorAll<HTMLElement>('[data-chip]')];
  const more = element.querySelector<HTMLElement>('[data-more]');
  const first = chips[0];

  if (first === undefined || more === null) {
    return null;
  }

  for (const chip of chips) {
    chip.hidden = false;
  }

  more.hidden = true;

  /**
   * The row a chip sits on.
   *
   * @param chip - The chip.
   * @returns 0 for the first row.
   */
  const rowOf = (chip: HTMLElement): number =>
    Math.round((chip.offsetTop - first.offsetTop) / ROW_PX);
  let at = chips.findIndex((chip) => rowOf(chip) >= 2);

  if (at < 0) {
    return null;
  }

  for (const chip of chips.slice(at)) {
    chip.hidden = true;
  }

  // Measured with the text it had last: a count that grows a digit is caught on the next pass.
  more.hidden = false;

  while (at > 0 && rowOf(more) >= 2) {
    at -= 1;

    const chip = chips[at];

    if (chip !== undefined) {
      chip.hidden = true;
    }
  }

  return at;
}

/**
 * Renders the field.
 *
 * @param props - See {@link TagFieldProps}.
 * @returns The field, and its panel when open.
 */
export function TagField(props: TagFieldProps) {
  const { t, i18n } = useTranslation();
  const can = useSession((state) => state.can);

  const {
    label = t('library.tagField.tags', 'Tags'),
    value,
    onChange,
    counts = 'devices',
    canCreate = can('tag:write'),
    hint,
    error,
    disabled = false,
  } = props;

  const { tags, create } = useTags();
  const icons = useCatalogueIcons(tags.map((tag) => tag.icon));
  const box = useRef<HTMLDivElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<TagDraft | null>(null);
  const [isCreating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<string | undefined>(undefined);
  const [foldAt, setFoldAt] = useState<number | null>(null);
  const isForm = draft !== null;

  // The form takes the panel with its name ready to type in.
  useEffect(() => {
    if (isForm) {
      nameInput.current?.focus();
    }
  }, [isForm]);

  // Chips put on after the field appeared pop in; those it started with simply show.
  const [startedWith] = useState(() => new Set(value));

  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const chosen = value.flatMap((id) => {
    const tag = byId.get(id);

    return tag === undefined ? [] : [tag];
  });
  const hidden = foldAt === null ? [] : chosen.slice(foldAt);

  /**
   * Says "+N tags".
   *
   * @param count - How many are folded.
   * @returns The chip's text.
   */
  const moreText = (count: number): string =>
    t('library.tagField.more', {
      count,
      defaultValue_one: '+{{count}} tag',
      defaultValue_other: '+{{count}} tags',
    });

  /**
   * Draws a tag's glyph.
   *
   * @param tag - The tag.
   * @param size - In pixels.
   * @returns Its catalogue icon, or the tag glyph.
   */
  const glyphOf = (tag: TagView, size: number) => {
    const icon = tag.icon === null ? undefined : icons.get(tag.icon);

    return icon === undefined ? (
      <AppIcon id={TAG_ICON_FALLBACK} size={size} />
    ) : (
      <CatalogueIcon node={icon.node} frame={icon.frame} size={size} />
    );
  };

  /** Folds the chips past the second row, as measured now. */
  const refit = (): void => {
    if (box.current !== null) {
      setFoldAt(foldIndexOf(box.current));
    }
  };

  useLayoutEffect(refit);

  useLayoutEffect(() => {
    const element = box.current;

    if (element === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    // Observed once: `refit` reads the box as it stands each time.
    const observer = new ResizeObserver(refit);

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, []);

  /**
   * Opens the panel.
   *
   * @param startQuery - What the search starts with.
   */
  const show = (startQuery = ''): void => {
    if (disabled) {
      return;
    }

    setQuery(startQuery);
    setMade(undefined);
    setDraft(null);
    setOpen(true);
  };

  /** Shuts the panel and forgets a tag being made. */
  const shut = (): void => {
    setOpen(false);
    setDraft(null);
    setProblem(null);
  };

  /**
   * Takes a tag off the row.
   *
   * @param id - Which tag.
   */
  const take = (id: string): void => {
    onChange(value.filter((each) => each !== id));
  };

  /**
   * Starts the Add tag form.
   *
   * @param name - The name it starts with.
   */
  const startForm = (name: string): void => {
    setDraft(newTagDraft(tags, name.trim()));
    setProblem(null);
  };

  /** Leaves the form for the list. */
  const backToList = (): void => {
    setDraft(null);
    setProblem(null);
  };

  /** Makes the drafted tag, ticks it, and goes back to the list with it lit. */
  const submit = async (): Promise<void> => {
    if (draft === null || draft.name.trim() === '' || tagDraftClash(draft, tags) !== undefined) {
      return;
    }

    const icon = storedIconOf(draft);

    setCreating(true);
    setProblem(null);

    try {
      const tag = await create({
        name: draft.name.trim(),
        color: draft.color,
        ...(icon === null ? {} : { icon }),
      });

      onChange([...value, tag.id]);
      setMade(tag.id);
      setDraft(null);
    } catch (failure: unknown) {
      setProblem(toMessage(failure));
    } finally {
      setCreating(false);
    }
  };

  /**
   * The keys of the closed box: open, open searching, take the last tag off.
   *
   * @param event - The key press.
   */
  const onBoxKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || isOpen || event.target !== event.currentTarget) {
      return;
    }

    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      show();
    } else if (event.key === 'Backspace' && value.length > 0) {
      event.preventDefault();
      take(value.at(-1) ?? '');
    } else if (
      event.key.length === 1 &&
      event.key !== ' ' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      show(event.key);
    }
  };

  /**
   * A press on the box opens or shuts the panel, unless it was on a chip's ×.
   *
   * @param event - The press.
   */
  const onBoxClick = (event: MouseEvent<HTMLDivElement>): void => {
    if ((event.target as HTMLElement).closest('button') !== null) {
      return;
    }

    if (isOpen) {
      shut();
    } else {
      show();
    }
  };

  const folded = foldForSearch(query.trim());
  const listed = byTagName(tags, i18n.language).filter((tag) =>
    foldForSearch(tag.name).includes(folded),
  );
  const options: PickerOption[] = listed.map((tag) => {
    const count = counts === 'devices' ? tag.deviceCount : tag.entityCount;

    return {
      value: tag.id,
      label: tag.name,
      lead: (
        <IconWell size={28} tagColor={tag.color}>
          {glyphOf(tag, 15)}
        </IconWell>
      ),
      meta:
        counts === 'devices'
          ? count === 0
            ? t('library.tagField.noDevices', 'No devices')
            : t('library.tagField.devices', {
                count,
                defaultValue_one: '{{count}} device',
                defaultValue_other: '{{count}} devices',
              })
          : count === 0
            ? t('library.tagField.noEntities', 'No entities')
            : t('library.tagField.entities', {
                count,
                defaultValue_one: '{{count}} entity',
                defaultValue_other: '{{count}} entities',
              }),
    };
  });
  const canAdd = canCreate && folded !== '' && tagNamed(tags, query) === undefined;
  const isValid =
    draft !== null && draft.name.trim() !== '' && tagDraftClash(draft, tags) === undefined;

  return (
    <FieldShell label={label} hint={hint} error={error}>
      {(ids) => (
        <>
          <div
            ref={box}
            id={ids.id}
            role="combobox"
            tabIndex={disabled ? -1 : 0}
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            aria-controls={listId}
            aria-labelledby={ids.labelId}
            aria-describedby={ids.describedBy}
            aria-invalid={ids.isInvalid}
            aria-disabled={disabled}
            onKeyDown={onBoxKeyDown}
            onClick={onBoxClick}
            className={cn(
              'flex min-h-11 w-full cursor-pointer items-start gap-2 rounded-field border border-border-strong bg-surface-raised py-1.75 pr-3 pl-1.75 transition-[border-color,box-shadow] duration-150',
              'hover:border-primary/40 focus-visible:border-primary focus-visible:shadow-focus focus-visible:outline-none',
              isOpen && 'border-primary shadow-focus',
              ids.isInvalid && 'border-danger',
              disabled && 'cursor-not-allowed opacity-50 hover:border-border-strong',
            )}
          >
            <span className="flex min-h-7 grow flex-wrap items-center gap-1.5">
              {chosen.length === 0 ? (
                <span className="flex items-center text-ui text-foreground-muted">
                  <IconWell size={28} look="dashed">
                    <AppIcon id={TAG_ICON_FALLBACK} size={15} />
                  </IconWell>
                  <span className="ml-3">{t('library.tagField.noTags', 'No tags')}</span>
                </span>
              ) : null}
              {chosen.map((tag, index) => (
                <span
                  key={tag.id}
                  data-chip=""
                  hidden={foldAt !== null && index >= foldAt}
                  className={cn('flex', !startedWith.has(tag.id) && 'animate-chip-pop')}
                >
                  <TagChip
                    color={tag.color}
                    icon={tag.icon === null ? undefined : icons.get(tag.icon)}
                    onRemove={
                      disabled
                        ? undefined
                        : () => {
                            take(tag.id);
                          }
                    }
                  >
                    {tag.name}
                  </TagChip>
                </span>
              ))}
              <button
                type="button"
                data-more=""
                hidden={hidden.length === 0}
                tabIndex={-1}
                title={hidden.map((tag) => tag.name).join(', ')}
                onClick={() => {
                  if (!isOpen) {
                    show();
                  }
                }}
                className="h-6.5 rounded-pill border border-border-strong bg-surface-high px-2.5 text-ui-sm font-medium text-foreground-muted transition-colors duration-120 hover:border-primary/40 hover:text-foreground"
              >
                {moreText(hidden.length)}
              </button>
            </span>
            <AppIcon
              id="chevron-down"
              size={16}
              className={cn(
                'mt-1.5 shrink-0 text-foreground-subtle transition-transform duration-220 ease-[cubic-bezier(0.16,1,0.3,1)]',
                isOpen && 'rotate-180',
              )}
            />
          </div>

          <PickerPanel
            anchor={box}
            isOpen={isOpen}
            onClose={shut}
            listId={listId}
            label={t('library.tagField.tags', 'Tags')}
            query={query}
            onQueryChange={(next) => {
              setQuery(next);
              setMade(undefined);
            }}
            searchLabel={t('library.tagField.searchTags', 'Search tags')}
            searchPlaceholder={t('library.tagField.searchOrAdd', 'Search or add a tag')}
            sections={[{ id: 'tags', options }]}
            trailing={
              canAdd
                ? {
                    value: ADD_VALUE,
                    label: t('library.tagField.addName', 'Add “{{name}}”', { name: query.trim() }),
                    lead: (
                      <IconWell size={28} tone="primary">
                        <AppIcon id="plus" size={15} />
                      </IconWell>
                    ),
                    isAction: true,
                  }
                : undefined
            }
            emptyText={t('library.tagField.noTagCalled', 'No tag called “{{name}}”.', {
              name: query.trim(),
            })}
            empty={
              tags.length === 0 ? (
                <div className="flex flex-col items-center gap-2 text-center">
                  <IconWell size={40}>
                    <AppIcon id="tags" size={20} />
                  </IconWell>
                  <p className="text-ui font-medium text-foreground">
                    {t('library.tagField.noTagsYet', 'No tags yet')}
                  </p>
                  <p className="max-w-[34ch] text-caption text-foreground-subtle">
                    {t(
                      'library.tagField.whatTagsDo',
                      'Tags group devices and entities across rooms, for automations, scenes and filters.',
                    )}
                  </p>
                </div>
              ) : undefined
            }
            selection={{ mode: 'multiple', values: new Set(value) }}
            onActivate={(option) => {
              if (option.isAction === true) {
                startForm(query);
              } else if (value.includes(option.value)) {
                take(option.value);
              } else {
                onChange([...value, option.value]);
              }
            }}
            footer={
              canCreate ? (
                <PickerFooterAction
                  label={t('library.tagField.addTag', 'Add tag')}
                  onPress={() => {
                    startForm(query);
                  }}
                />
              ) : undefined
            }
            startValue={made}
            onSearchKeyDown={(event) => {
              if (event.key === 'Backspace' && query === '' && value.length > 0) {
                event.preventDefault();
                take(value.at(-1) ?? '');
              } else if (event.key === 'Escape') {
                box.current?.focus();
              }
            }}
            form={
              draft === null ? undefined : (
                // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape in any of the form's fields goes back to the list.
                <div
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.stopPropagation();
                      backToList();
                    }
                  }}
                >
                  <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-3 text-ui">
                    <IconWell size={28} tone="primary">
                      <AppIcon id="plus" size={15} />
                    </IconWell>
                    <span className="font-semibold text-foreground">
                      {t('library.tagField.addTag', 'Add tag')}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <TagFormFields
                      draft={draft}
                      onChange={setDraft}
                      tags={tags}
                      swatchSize="small"
                      hasPreview={false}
                      nameRef={nameInput}
                      onSubmit={() => {
                        void submit();
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 border-t border-border px-3.5 py-3">
                    <Button variant="ghost" disabled={isCreating} onClick={backToList}>
                      {t('common.cancel', 'Cancel')}
                    </Button>
                    <Button
                      disabled={!isValid}
                      isBusy={isCreating}
                      onClick={() => {
                        void submit();
                      }}
                    >
                      {t('library.tagField.addTag', 'Add tag')}
                    </Button>
                  </div>
                  {problem === null ? null : (
                    <FormMessage className="px-3.5 pb-3">{problem}</FormMessage>
                  )}
                </div>
              )
            }
          />
        </>
      )}
    </FieldShell>
  );
}
