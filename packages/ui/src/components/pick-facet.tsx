/**
 * A facet of a filter sheet that folds, for a list too long to show open: countries, services. Closed it is one
 * line that says what is ticked; open it has a search and the list of boxes, the ticked ones first, scrolling past
 * six. Several can be ticked, where the sheets' dropdown facets pick only one.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { Checkbox } from './checkbox.js';
import { GroupLabel } from './group-label.js';
import { SearchField } from './search-field.js';

/** One choice of the list. */
export type PickOption = {
  readonly value: string;

  /** Its name: what the search matches. */
  readonly label: string;

  /** Before the name: a country code, an icon. It also stands for the choice in the closed line. */
  readonly lead?: ReactNode;

  /** On the right, in mono: how many it holds. */
  readonly count?: ReactNode;
};

/** What a folding facet needs. */
export type PickFacetProps = {
  /** What the facet is called, in small capitals. */
  readonly title: string;

  /** Every choice, in the order they read. */
  readonly options: readonly PickOption[];

  /** The values ticked; none is every one. */
  readonly chosen: readonly string[];

  /** Called with a choice ticked or unticked. */
  readonly onToggle: (value: string, isChecked: boolean) => void;

  /** Whether it is open. */
  readonly isOpen: boolean;

  /** Called to open or fold it. */
  readonly onOpenChange: (isOpen: boolean) => void;

  /** The search's placeholder: "Find a country". */
  readonly searchPlaceholder: string;

  /** The closed line for several ticked: "2 countries". */
  readonly manyLabel: (count: number) => string;

  /** The note under the open list: "21 countries · the ticked ones on top". */
  readonly totalLabel: (count: number) => string;
};

/** Boxes shown before the list scrolls. */
const VISIBLE = 6;

/**
 * Renders the facet, closed or open.
 *
 * @param props - See {@link PickFacetProps}.
 * @returns The facet.
 */
export function PickFacet(props: PickFacetProps) {
  const { t } = useTranslation();
  const {
    title,
    options,
    chosen,
    onToggle,
    isOpen,
    onOpenChange,
    searchPlaceholder,
    manyLabel,
    totalLabel,
  } = props;
  const [query, setQuery] = useState('');

  const ticked = options.filter((option) => chosen.includes(option.value));
  const needle = query.trim().toLocaleLowerCase();
  const shown = options
    .filter((option) => needle === '' || option.label.toLocaleLowerCase().includes(needle))
    .sort(
      (left, right) => Number(chosen.includes(right.value)) - Number(chosen.includes(left.value)),
    );

  /**
   * What the closed line says: Any, the one ticked, or a few leads and a number.
   *
   * @returns The summary.
   */
  const summary = (): ReactNode => {
    const [first] = ticked;
    if (first === undefined)
      return <span className="text-foreground-subtle">{t('ui.pickFacet.any', 'Any')}</span>;
    if (ticked.length === 1)
      return (
        <>
          {first.lead}
          <span className="truncate">{first.label}</span>
        </>
      );
    return (
      <>
        {ticked.slice(0, 3).map((option) => (
          <span key={option.value} className="inline-flex">
            {option.lead}
          </span>
        ))}
        <span>{manyLabel(ticked.length)}</span>
      </>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-3 border-t border-border px-6 py-3.5">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          onOpenChange(!isOpen);
        }}
        className="flex min-h-5 w-full min-w-0 items-center gap-2.5 rounded-chip text-left"
      >
        <GroupLabel>{title}</GroupLabel>
        <span className="ml-auto inline-flex min-w-0 items-center gap-1.5 text-ui-sm whitespace-nowrap text-foreground">
          {summary()}
        </span>
        <AppIcon
          id={isOpen ? 'chevron-up' : 'chevron-down'}
          size={15}
          className="shrink-0 text-foreground-subtle"
        />
      </button>

      {isOpen ? (
        <>
          <SearchField
            label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={query}
            onChange={setQuery}
            className="w-full lg:w-full"
          />
          <div
            className={cn(
              'flex flex-col gap-3',
              // About six boxes, then it scrolls; the fade says there is more below.
              shown.length > VISIBLE &&
                'max-h-51 overflow-y-auto [mask-image:linear-gradient(to_bottom,black_75%,transparent)] pb-4',
            )}
          >
            {shown.map((option) => (
              <Checkbox
                key={option.value}
                label={
                  <span className="flex items-center gap-2">
                    {option.lead}
                    {option.label}
                  </span>
                }
                count={option.count}
                isChecked={chosen.includes(option.value)}
                onChange={(isChecked) => {
                  onToggle(option.value, isChecked);
                }}
              />
            ))}
          </div>
          <span className="text-caption text-foreground-subtle">
            {needle === ''
              ? totalLabel(options.length)
              : t('ui.pickFacet.matches', '{{n}} of {{total}} match “{{query}}”', {
                  n: shown.length,
                  total: options.length,
                  query: query.trim(),
                })}
          </span>
        </>
      ) : null}
    </div>
  );
}
