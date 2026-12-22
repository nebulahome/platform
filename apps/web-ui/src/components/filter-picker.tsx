/**
 * A filter in a page's toolbar: a field that says what is chosen, and the kit's picker under it.
 *
 * One value (a period) or several (people, sources). Several start from none, which is all of them,
 * and are summed up on the field - "Shelly, Core", "Shelly +2".
 */
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  PickerFooterClear,
  PickerPanel,
  PickerTrigger,
  type PickerOption,
  type PickerSection,
} from '@nebulahome/ui';

/** What the filter needs. */
export type FilterPickerProps = {
  /** What it narrows by: "Who", "Sources". */
  readonly label: string;

  /** What can be chosen, in groups; a group without a heading draws none. */
  readonly sections: readonly PickerSection[];

  /** What is chosen: one value, or several with what none of them is called ("Anyone"). */
  readonly chosen:
    | { readonly mode: 'single'; readonly value: string }
    | { readonly mode: 'multiple'; readonly values: readonly string[]; readonly none: string };

  /** Called with what is chosen from now on; one value when only one can be. */
  readonly onChange: (values: readonly string[]) => void;

  /** What its search says, for a list long enough to need one. */
  readonly searchLabel?: string;
};

/** How wide the panel is, in pixels. */
const PANEL_WIDTH = 280;

/**
 * Renders the field and its panel.
 *
 * @param props - See {@link FilterPickerProps}.
 * @returns The filter.
 */
export function FilterPicker(props: FilterPickerProps) {
  const { t } = useTranslation();
  const { label, sections, chosen, onChange, searchLabel } = props;
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const values = chosen.mode === 'single' ? [chosen.value] : chosen.values;
  const options = sections.flatMap((section) => section.options);
  const names = values.map(
    (value) => options.find((option) => option.value === value)?.label ?? value,
  );
  const said =
    names.length <= 2 ? names.join(', ') : `${names[0] ?? ''} +${String(names.length - 1)}`;
  const words = query.trim().toLowerCase();
  const found = sections
    .map((section) => ({
      ...section,
      options: section.options.filter((option) => option.label.toLowerCase().includes(words)),
    }))
    .filter((section) => section.options.length > 0);

  /**
   * Chooses an option, or leaves it out when it was one of several.
   *
   * @param option - The option.
   */
  const activate = (option: PickerOption): void => {
    if (chosen.mode === 'single') {
      onChange([option.value]);
      setOpen(false);
    } else {
      onChange(
        values.includes(option.value)
          ? values.filter((value) => value !== option.value)
          : [...values, option.value],
      );
    }
  };

  return (
    <div className="w-40 max-sm:w-auto max-sm:flex-1">
      <PickerTrigger
        ref={trigger}
        look="field"
        size="medium"
        listId={listId}
        isOpen={isOpen}
        onToggle={() => {
          setQuery('');
          setOpen(!isOpen);
        }}
        label={label}
        value={
          <span className="pl-1.5">
            {said === '' && chosen.mode === 'multiple' ? chosen.none : said}
          </span>
        }
        valueKey={said}
      />
      <PickerPanel
        anchor={trigger}
        isOpen={isOpen}
        onClose={() => {
          setOpen(false);
        }}
        listId={listId}
        label={label}
        sections={found}
        selection={
          chosen.mode === 'single'
            ? { mode: 'single', value: chosen.value }
            : { mode: 'multiple', values: new Set(values) }
        }
        onActivate={activate}
        width={PANEL_WIDTH}
        {...(searchLabel === undefined
          ? { hasSearch: false as const }
          : {
              query,
              onQueryChange: setQuery,
              searchLabel,
              searchPlaceholder: searchLabel,
              emptyText: t('common.nothingCalled', 'Nothing called “{{query}}”.', {
                query: query.trim(),
              }),
            })}
        {...(chosen.mode === 'single'
          ? {}
          : {
              footer: (
                <PickerFooterClear
                  count={values.length}
                  onClear={() => {
                    onChange([]);
                  }}
                />
              ),
            })}
      />
    </div>
  );
}
