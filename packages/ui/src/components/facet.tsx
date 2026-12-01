/**
 * The pieces a filter sheet is built from: a facet (its title over its control), the Status
 * facet every list with standings draws the same way, and one switch of Show only.
 *
 * The sheet itself stays in the interface: it knows which dropdown lists it owns once they are
 * portalled out of it, and that is the interface's knowledge, not a shape.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { UiIconId } from '../icons/ui-set.js';
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { Checkbox } from './checkbox.js';
import { GroupLabel } from './group-label.js';
import { Switch } from './switch.js';

/** What one facet's frame needs. */
export type FacetProps = {
  /** What the facet is called, drawn in small capitals over the control. */
  readonly title: string;

  /** The control. */
  readonly children: ReactNode;

  /** On the right of the heading: "2 selected". */
  readonly aside?: ReactNode;

  /** Anything extra for the frame: two facets side by side give up their line and half a gutter. */
  readonly className?: string;
};

/**
 * Frames one facet in the sheet: its title over its control.
 *
 * @param props - See {@link FacetProps}.
 * @returns The facet.
 */
export function Facet(props: FacetProps) {
  const { title, aside, children, className } = props;

  return (
    <div
      className={cn('flex min-w-0 flex-col gap-2.5 border-t border-border px-6 py-4', className)}
    >
      <div className="flex items-baseline justify-between gap-3">
        <GroupLabel>{title}</GroupLabel>
        {aside === undefined ? null : (
          <span className="text-caption text-foreground-subtle">{aside}</span>
        )}
      </div>
      {children}
    </div>
  );
}

/** One standing the Status facet offers. */
export type StatusChoice<TValue extends string> = {
  readonly value: TValue;
  readonly label: string;

  /** The dot's colour, as a class: `bg-success`. */
  readonly dot: string;

  /** How many rows have it: a standing nobody has stays offered, quieter. */
  readonly count: number;
};

/** What the Status facet needs. */
export type StatusFacetProps<TValue extends string> = {
  /** The standings, in the order they read. */
  readonly choices: readonly StatusChoice<TValue>[];

  /** The standings ticked; none ticked is every standing. */
  readonly chosen: readonly TValue[];

  /** Called with a standing ticked or unticked. */
  readonly onToggle: (value: TValue, isChecked: boolean) => void;
};

/**
 * The Status facet: a box for each standing, its dot, its name and how many rows have it.
 *
 * @param props - See {@link StatusFacetProps}.
 * @returns The facet.
 */
export function StatusFacet<TValue extends string>(props: StatusFacetProps<TValue>) {
  const { t } = useTranslation();
  const { choices, chosen, onToggle } = props;

  return (
    <Facet
      title={t('ui.statusFacet.status', 'Status')}
      aside={
        chosen.length === 0
          ? undefined
          : t('ui.statusFacet.selected', {
              count: chosen.length,
              defaultValue_one: '{{count}} selected',
              defaultValue_other: '{{count}} selected',
            })
      }
    >
      <div className="flex flex-col gap-3">
        {choices.map((choice) => (
          <Checkbox
            key={choice.value}
            // A standing no row has stays offered, quieter: the list may yet have one.
            className={cn(choice.count === 0 && 'opacity-45')}
            label={
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className={cn('size-1.5 rounded-full', choice.dot)} />
                {choice.label}
              </span>
            }
            count={choice.count}
            isChecked={chosen.includes(choice.value)}
            onChange={(isChecked) => {
              onToggle(choice.value, isChecked);
            }}
          />
        ))}
      </div>
    </Facet>
  );
}

/** What one switch of Show only needs. */
export type ShowOnlyProps = {
  readonly icon: UiIconId;
  readonly label: string;
  readonly isOn: boolean;
  readonly onChange: (isOn: boolean) => void;

  /** The glyph's colour; the subtle grey of the sheet's other marks when not said. */
  readonly iconClassName?: string;
};

/**
 * One switch of Show only: its glyph, its words, and the switch.
 *
 * @param props - See {@link ShowOnlyProps}.
 * @returns The row.
 */
export function ShowOnly(props: ShowOnlyProps) {
  const { icon, label, isOn, onChange, iconClassName = 'text-foreground-subtle' } = props;

  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-ui text-foreground">
        <AppIcon id={icon} size={15} className={iconClassName} />
        {label}
      </span>
      <Switch label={label} isOn={isOn} onChange={onChange} />
    </div>
  );
}
