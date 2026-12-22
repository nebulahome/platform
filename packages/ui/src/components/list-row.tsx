/**
 * The rows of a detail page's panels: its devices, what it provides, its ports, a device's
 * controls and sensors.
 *
 * A row is a 36px glyph well, a name with a line under it, a mono figure on the right, a status
 * or a control, and a chevron when the row opens something. The rows sit in a {@link RowList}:
 * `surface`, a 1px `border`, 16px round, each row drawing the line above it but the first.
 *
 * A row that opens a page is the router's link, so the caller renders it: {@link ListRow} takes
 * `wrap` and hands it the classes and the parts, the way a tile is put inside its link.
 *
 * A row that opens in place (`onToggle`) is a button whose chevron turns, with its detail sliding
 * open under it. Its title is not cut: there is no page to read the rest of it on.
 */
import { useId, type ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { Card } from './card.js';
import { Collapse } from './collapse.js';
import { IconWell } from './icon-well.js';

/** The classes of the line at the foot of a list that opens all of it: "All devices ›". */
export const ROW_LIST_MORE =
  'flex items-center gap-1.5 border-t border-border py-3 text-ui-sm text-primary ' +
  'transition-colors hover:text-primary-hover';

/** What the list needs. */
export type RowListProps = {
  /** The rows: {@link ListRow}s, then a {@link ROW_LIST_MORE} line when there are more. */
  readonly children: ReactNode;

  /** Anything extra for the outer element. */
  readonly className?: string;
};

/**
 * Renders the panel the rows sit in.
 *
 * @param props - See {@link RowListProps}.
 * @returns The panel.
 */
export function RowList(props: RowListProps) {
  const { children, className } = props;

  return <Card className={cn('flex flex-col px-5 py-0.5', className)}>{children}</Card>;
}

/** What a row needs. */
export type ListRowProps = {
  /** Before the well: the line a row behind a bridge hangs from. */
  readonly lead?: ReactNode;

  /** The glyph in its well, coloured by the caller. */
  readonly icon?: ReactNode;

  /** Its name. */
  readonly title: ReactNode;

  /** A line under it: what it is, where it is. */
  readonly subtitle?: ReactNode;

  /** On the right, in mono: a count, a reading. */
  readonly meta?: ReactNode;

  /** At the right edge: a Pill, a Switch, a value. */
  readonly trailing?: ReactNode;

  /** Whether the row opens something, and says so with a chevron. */
  readonly hasChevron?: boolean;

  /**
   * Puts the parts inside the element that opens them: a router link.
   *
   * @param className - The row's classes, for the element.
   * @param parts - What the row shows.
   * @returns The row.
   */
  readonly wrap?: (className: string, parts: ReactNode) => ReactNode;

  /** Opens or closes the row in place; `children` is what it shows. */
  readonly onToggle?: () => void;

  /** With `onToggle`: whether it is open. */
  readonly isOpen?: boolean;

  /** With `onToggle`: what it opens into. */
  readonly children?: ReactNode;

  /**
   * `divided`, the default: a line above each row but the first, as in a panel. `lit`: no lines,
   * a compact row that lights under the pointer (`.row-lit`), in a dialog's list; its trailing
   * controls can show on hover with `group-hover/row:`. `card`: a card of its own with a large
   * well, for a row that starts something, alone or beside one other - its edge lights and its
   * chevron moves on under the pointer.
   */
  readonly look?: 'divided' | 'lit' | 'card';
};

/** The classes every row shares, whether it is a link or not, by its look. */
const ROW = {
  divided: 'flex min-w-0 items-center gap-4.5 border-t border-border py-3.5 first:border-t-0',
  lit: 'row-lit group/row flex min-h-13 min-w-0 items-center gap-3 rounded-tile py-1 pr-1 pl-1.5',
  card:
    'reveal press group/row flex w-full min-w-0 items-center gap-4 rounded-dialog border ' +
    'border-border-strong bg-glass p-5 text-left backdrop-blur-xl hover:border-primary/70 ' +
    'focus-visible:border-primary/70',
} as const;

/**
 * Renders one row.
 *
 * @param props - See {@link ListRowProps}.
 * @returns The row.
 */
export function ListRow(props: ListRowProps) {
  const {
    lead,
    icon,
    title,
    subtitle,
    meta,
    trailing,
    hasChevron = false,
    wrap,
    onToggle,
    isOpen = false,
    children,
    look = 'divided',
  } = props;
  const detailId = useId();
  const isCard = look === 'card';
  const opensInPlace = onToggle !== undefined;

  const parts = (
    <>
      <span
        className={cn(
          'flex min-w-0 grow items-center',
          look === 'lit' ? 'gap-3' : isCard ? 'gap-4' : 'gap-3.5',
        )}
      >
        {lead}
        {icon === undefined ? null : (
          <IconWell {...(isCard ? { size: 48, tone: 'primary' } : {})}>{icon}</IconWell>
        )}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span
            className={cn(
              isCard ? 'text-title font-semibold' : 'text-ui font-medium',
              'text-foreground',
              opensInPlace ? 'break-words' : 'truncate',
            )}
          >
            {title}
          </span>
          {subtitle === undefined ? null : (
            <span
              className={cn(
                'truncate',
                isCard ? 'text-ui text-foreground-muted' : 'text-ui-sm text-foreground-subtle',
              )}
            >
              {subtitle}
            </span>
          )}
        </span>
      </span>
      {meta === undefined ? null : (
        <span className="shrink-0 font-mono text-mono-ui text-foreground-subtle tabular">
          {meta}
        </span>
      )}
      {trailing === undefined && !hasChevron && !opensInPlace ? null : (
        <span className="flex shrink-0 items-center gap-2.5">
          {trailing}
          {hasChevron || opensInPlace ? (
            <AppIcon
              id="chevron-right"
              size={16}
              className={cn(
                'text-foreground-subtle transition-transform duration-200 motion-reduce:transition-none',
                isOpen && 'rotate-90',
                isCard && 'group-hover/row:translate-x-1 group-focus-visible/row:translate-x-1',
              )}
            />
          ) : null}
        </span>
      )}
    </>
  );

  if (opensInPlace) {
    return (
      <div className={look === 'divided' ? 'border-t border-border first:border-t-0' : undefined}>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={detailId}
          onClick={onToggle}
          className={cn(
            ROW[look],
            'w-full cursor-pointer text-left transition-colors hover:text-foreground',
            look === 'divided' && 'border-t-0',
          )}
        >
          {parts}
        </button>
        <Collapse isOpen={isOpen} id={detailId}>
          {children}
        </Collapse>
      </div>
    );
  }

  if (wrap !== undefined) {
    return wrap(cn(ROW[look], !isCard && 'transition-colors hover:text-foreground'), parts);
  }

  return <div className={ROW[look]}>{parts}</div>;
}
