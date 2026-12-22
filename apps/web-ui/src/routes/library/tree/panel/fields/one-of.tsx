/**
 * The choice rule of the block panels, in one place (AT7): one choice from up to four options is a
 * `Segmented` in the block's lane colour, from five or more a `SelectField`; several choices from up
 * to four are `ChoiceChips`, from five or more a `PickerTrigger` opening a `PickerPanel` with no
 * search.
 */
import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  ChoiceChips,
  FieldShell,
  matchesQuery,
  PickerFooterClear,
  PickerPanel,
  PickerTrigger,
  Segmented,
  SelectField,
  type PickerSection,
  type UiIconId,
} from '@nebulahome/ui';

/** How many options a row of buttons holds before a menu takes over. */
const ROW_LIMIT = 4;

/** One option. */
export type ChoiceOption = {
  readonly value: string;
  readonly label: string;

  /** Its glyph. */
  readonly icon?: UiIconId;

  /** A drawn mark in place of a glyph: a coloured dot. */
  readonly leading?: ReactNode;

  /** A line under it, in a menu. */
  readonly note?: string;

  /** Short count or reading shown after the label or at the row's trailing edge. */
  readonly meta?: string;

  /** Tooltip text shown on a chip. */
  readonly title?: string;

  /** The heading it sits under, in a menu. */
  readonly group?: string;
};

/** What one choice needs. */
export type OneOfProps = {
  readonly label: string;
  readonly isLabelHidden?: boolean;
  readonly options: readonly ChoiceOption[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: ReactNode;
  readonly disabled?: boolean;

  /** A menu whatever the count: a long list known to grow (a device's modes). */
  readonly isMenu?: boolean;

  /** What a menu says while the value is none of its options: "Mixed". */
  readonly placeholder?: string | undefined;
};

/**
 * The leading mark of an option in a menu.
 *
 * @param option - The option.
 * @returns Its glyph or mark.
 */
function leadingOf(option: ChoiceOption): ReactNode {
  return (
    option.leading ??
    (option.icon === undefined ? undefined : <AppIcon id={option.icon} size={16} />)
  );
}

/**
 * One choice of several.
 *
 * @param props - See {@link OneOfProps}.
 * @returns The control.
 */
export function OneOf(props: OneOfProps) {
  const {
    label,
    isLabelHidden = false,
    options,
    value,
    onChange,
    hint,
    disabled = false,
    placeholder,
  } = props;

  if (options.length > ROW_LIMIT || props.isMenu === true) {
    return (
      <SelectField
        label={label}
        isLabelHidden={isLabelHidden}
        tone="lane"
        // The face shows the chosen option's line too, as the board's dropdowns do.
        hasNote={options.some((option) => option.note !== undefined)}
        options={options.map((option) => ({
          value: option.value,
          label: option.label,
          ...(leadingOf(option) === undefined ? {} : { leading: leadingOf(option) }),
          ...(option.note === undefined ? {} : { note: option.note }),
          ...(option.meta === undefined ? {} : { meta: option.meta }),
          ...(option.group === undefined ? {} : { group: option.group }),
        }))}
        value={value}
        onChange={onChange}
        hint={hint}
        disabled={disabled}
        {...(placeholder === undefined ? {} : { placeholder })}
      />
    );
  }

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint}>
      {() => (
        <Segmented
          label={label}
          isFilled
          size="compact"
          tone="lane"
          options={options.map((option) => ({
            value: option.value,
            label: option.label,
            ...(option.icon === undefined ? {} : { icon: option.icon }),
            ...(option.meta === undefined ? {} : { meta: option.meta }),
          }))}
          value={value}
          onChange={onChange}
          disabled={disabled}
        />
      )}
    </FieldShell>
  );
}

/** What several choices need. */
export type ManyOfProps = {
  readonly label: string;
  readonly isLabelHidden?: boolean;
  readonly options: readonly ChoiceOption[];
  readonly value: readonly string[];
  readonly onChange: (value: string[]) => void;
  readonly hint?: ReactNode;

  /** The face of the menu: what is chosen, in a few words. */
  readonly summary: (chosen: readonly ChoiceOption[]) => string;

  /** Chip visual tone when rendered inline. */
  readonly tone?: 'neutral' | 'exclude';

  /** Whether the dropdown includes a search box. */
  readonly hasSearch?: boolean;

  /** Placeholder shown inside the dropdown search box. */
  readonly searchPlaceholder?: string;

  /** Whether the dropdown footer renders a clear button. */
  readonly hasClear?: boolean;

  /** Whether dropdown options are grouped into sections using `ChoiceOption.group`. */
  readonly isGrouped?: boolean;

  /** Where option notes appear in the dropdown: inline after the label or as a subline. */
  readonly noteLayout?: 'inline' | 'subline';
};

/**
 * Builds picker sections from options, preserving order and omitting headings for ungrouped items.
 *
 * @param options - Filtered options to render.
 * @param isGrouped - Whether to split options into sections by `option.group`.
 * @returns Sections for {@link PickerPanel}.
 */
function sectionsOf(options: readonly ChoiceOption[], isGrouped: boolean): PickerSection[] {
  /**
   * Converts a choice option into the row shape expected by {@link PickerPanel}.
   *
   * @param option - Source choice option.
   * @returns Picker row option.
   */
  const toPickerOption = (option: ChoiceOption) => ({
    value: option.value,
    label: option.label,
    lead: leadingOf(option) ?? null,
    ...(option.note === undefined ? {} : { note: option.note }),
    ...(option.meta === undefined ? {} : { meta: option.meta }),
  });

  if (!isGrouped) {
    return [{ id: 'options', options: options.map(toPickerOption) }];
  }

  const buckets: {
    readonly id: string;
    readonly heading?: string;
    readonly options: ChoiceOption[];
  }[] = [];
  const byKey = new Map<string, ChoiceOption[]>();

  for (const option of options) {
    const key = option.group ?? '';
    const existing = byKey.get(key);

    if (existing === undefined) {
      const list = [option];
      byKey.set(key, list);
      buckets.push(
        key === ''
          ? { id: 'ungrouped', options: list }
          : { id: `group-${key}`, heading: key, options: list },
      );
    } else {
      existing.push(option);
    }
  }

  return buckets.map((bucket) => ({
    id: bucket.id,
    ...(bucket.heading === undefined ? {} : { heading: bucket.heading }),
    options: bucket.options.map(toPickerOption),
  }));
}

/**
 * Several choices of a list.
 *
 * @param props - See {@link ManyOfProps}.
 * @returns The control.
 */
export function ManyOf(props: ManyOfProps) {
  const {
    label,
    isLabelHidden = false,
    options,
    value,
    onChange,
    hint,
    summary,
    tone = 'neutral',
    hasSearch = false,
    searchPlaceholder = '',
    hasClear = false,
    isGrouped = false,
    noteLayout = 'inline',
  } = props;
  const { t } = useTranslation();
  const listId = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  if (options.length <= ROW_LIMIT) {
    return (
      <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint}>
        {() => (
          <ChoiceChips
            label={label}
            tone={tone}
            options={options.map((option) => ({
              value: option.value,
              label: option.label,
              ...(leadingOf(option) === undefined ? {} : { leading: leadingOf(option) }),
              ...(option.note === undefined ? {} : { note: option.note }),
              ...(option.title === undefined ? {} : { title: option.title }),
            }))}
            value={value}
            onChange={onChange}
          />
        )}
      </FieldShell>
    );
  }

  const chosen = options.filter((option) => value.includes(option.value));
  const filtered =
    hasSearch && query.trim() !== ''
      ? options.filter((option) =>
          matchesQuery([option.label, option.note ?? '', option.group ?? ''], query),
        )
      : options;

  return (
    <FieldShell label={label} isLabelHidden={isLabelHidden} hint={hint}>
      {(ids) => (
        <div ref={anchor}>
          <PickerTrigger
            look="field"
            size="medium"
            id={ids.id}
            listId={listId}
            isOpen={isOpen}
            onToggle={() => {
              setOpen(!isOpen);
            }}
            label={label}
            describedBy={ids.describedBy}
            value={summary(chosen)}
          />
          <PickerPanel
            anchor={anchor}
            isOpen={isOpen}
            onClose={() => {
              setOpen(false);
              setQuery('');
            }}
            listId={listId}
            label={label}
            noteLayout={noteLayout}
            {...(hasSearch
              ? {
                  hasSearch: true,
                  query,
                  onQueryChange: setQuery,
                  searchLabel: searchPlaceholder || label,
                  searchPlaceholder,
                  emptyText: t('targets.picker.noEntities', 'No entities'),
                }
              : { hasSearch: false })}
            sections={sectionsOf(filtered, isGrouped)}
            selection={{ mode: 'multiple', values: new Set(value) }}
            {...(hasClear
              ? {
                  footer: (
                    <PickerFooterClear
                      count={value.length}
                      onClear={() => {
                        onChange([]);
                      }}
                    />
                  ),
                }
              : {})}
            onActivate={(option) => {
              onChange(
                value.includes(option.value)
                  ? value.filter((each) => each !== option.value)
                  : // Kept in the list's own order, not the order they were picked in.
                    options.flatMap((each) =>
                      each.value === option.value || value.includes(each.value) ? [each.value] : [],
                    ),
              );
            }}
          />
        </div>
      )}
    </FieldShell>
  );
}
