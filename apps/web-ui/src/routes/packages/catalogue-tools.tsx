/**
 * The tools over the packages and the containers lists: the filter sheet's facet of states, and
 * the search with the Install action at its end. Both lists draw them alike, so they are one.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Checkbox, cn, Facet, SearchField } from '@nebulahome/ui';

/** What the facet of states needs. */
export type StateFacetProps<TState extends string> = {
  /** What the facet is called. */
  readonly title: string;

  /** Every state, in order: one no item is in stays offered. */
  readonly states: readonly TState[];

  /** The states ticked. */
  readonly chosen: readonly TState[];

  /** How many items are in each state; undefined until they are read. */
  readonly counts: ReadonlyMap<TState, number> | undefined;

  /** A state's name. */
  readonly label: (state: TState) => string;

  /** A state's dot, as its background class. */
  readonly dot: (state: TState) => string;

  /** Ticks or unticks a state. */
  readonly onToggle: (state: TState, isChecked: boolean) => void;
};

/**
 * A facet that narrows a list to the states ticked, each with its dot and its count.
 *
 * @param props - See {@link StateFacetProps}.
 * @returns The facet.
 */
export function StateFacet<TState extends string>(props: StateFacetProps<TState>) {
  const { t } = useTranslation();
  const { title, states, chosen, counts, label, dot, onToggle } = props;

  return (
    <Facet
      title={title}
      aside={
        chosen.length === 0
          ? undefined
          : t('catalogue.stateFacet.selected', {
              count: chosen.length,
              defaultValue_one: '{{count}} selected',
              defaultValue_other: '{{count}} selected',
            })
      }
    >
      <div className="flex flex-col gap-3">
        {states.map((state) => (
          <Checkbox
            key={state}
            // A state no item is in stays offered, quieter: one may yet get there.
            className={cn(counts?.has(state) === false && 'opacity-45')}
            label={
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className={cn('size-1.5 rounded-full', dot(state))} />
                {label(state)}
              </span>
            }
            {...(counts === undefined ? {} : { count: counts.get(state) ?? 0 })}
            isChecked={chosen.includes(state)}
            onChange={(isChecked) => {
              onToggle(state, isChecked);
            }}
          />
        ))}
      </div>
    </Facet>
  );
}

/** What the search with the Install action needs. */
export type SearchWithInstallProps = {
  /** What the empty field says. */
  readonly placeholder: string;

  /** The words searched. */
  readonly value: string;

  /** Takes new words. */
  readonly onChange: (value: string) => void;

  /** The Install action at the field's end; absent for someone who cannot install. */
  readonly install?: ReactNode;
};

/**
 * The list's search, with the Install action inside it when there is one.
 *
 * @param props - See {@link SearchWithInstallProps}.
 * @returns The field.
 */
export function SearchWithInstall(props: SearchWithInstallProps) {
  const { placeholder, value, onChange, install } = props;

  return (
    <SearchField
      placeholder={placeholder}
      value={value}
      // On a phone the pill takes what the page's margins and the Filter leave.
      className={install === undefined ? '' : 'w-[min(24rem,calc(100vw-12rem))] lg:w-96'}
      action={install}
      onChange={onChange}
    />
  );
}
