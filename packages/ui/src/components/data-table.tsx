/**
 * A table on a card: mono capitals over its columns, rows split by lines, scrolled sideways when
 * the page is narrower than it. The rows are the caller's `<tr>`s, each starting its first cell
 * at `pl-5` as the first heading does.
 */
import type { ReactNode } from 'react';

import { cn } from '../lib/cn.js';

import { Card } from './card.js';

/** A column heading's cell: mono, upper case, subtle. */
const HEAD_CELL = 'py-3.5 pr-4 font-mono text-label font-normal text-foreground-subtle uppercase';

/** The narrowest each table may get before it scrolls. */
const MIN_WIDTH = { 160: 'min-w-160', 200: 'min-w-200', 220: 'min-w-220' } as const;

/** A column heading a screen reader reads and the eye does not need: the actions' column. */
export type HiddenHeading = { readonly label: string; readonly isHidden: true };

/** What a table needs. */
export type DataTableProps = {
  /** The column headings, in order. */
  readonly headings: readonly (string | HiddenHeading)[];

  /** Without a card of its own: a table inside a card that is already there. */
  readonly isBare?: boolean;

  /** The rows: `<tr>`s. */
  readonly children: ReactNode;

  /** How narrow it may get, in steps of the spacing scale, before it scrolls sideways. */
  readonly minWidth?: keyof typeof MIN_WIDTH;
};

/**
 * Renders a table.
 *
 * @param props - See {@link DataTableProps}.
 * @returns The table.
 */
export function DataTable(props: DataTableProps) {
  const { headings, children, minWidth = 200, isBare = false } = props;
  const table = (
    <table className={cn('w-full border-collapse text-left', MIN_WIDTH[minWidth])}>
      <thead>
        <tr className="border-b border-border">
          {headings.map((heading, index) =>
            typeof heading === 'string' ? (
              <th
                key={heading}
                scope="col"
                className={cn(HEAD_CELL, index === 0 && !isBare && 'pl-5')}
              >
                {heading}
              </th>
            ) : (
              <th key={heading.label} scope="col" className="p-0">
                <span className="sr-only">{heading.label}</span>
              </th>
            ),
          )}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );

  return isBare ? (
    <div className="overflow-x-auto">{table}</div>
  ) : (
    <Card className="overflow-x-auto">{table}</Card>
  );
}
